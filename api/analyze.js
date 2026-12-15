import { LIMITS, parseAnalysis, parseHints } from '../shared/schema.js';

export const config = { maxDuration: 60 };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

const AI_BUSY_MESSAGE = 'AI is busy, retry in a minute.';

/**
 * Best-effort in-memory limiter. Serverless instances are short-lived, so this
 * is not a global guarantee; it only smooths bursts reaching one instance.
 */
export function createIpRateLimiter({ limit = 10, windowMs = 60000, maxKeys = 5000 } = {}) {
  const buckets = new Map();

  return function check(ip, now = Date.now()) {
    const key = String(ip || 'unknown');

    for (const [entryKey, bucket] of buckets) {
      if (now >= bucket.resetAt) buckets.delete(entryKey);
    }

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    } else if (now >= bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + windowMs;
    }

    bucket.count += 1;
    if (buckets.size > maxKeys) {
      const oldest = buckets.keys().next().value;
      if (oldest !== key) buckets.delete(oldest);
    }

    return {
      allowed: bucket.count <= limit,
      remaining: Math.max(0, limit - bucket.count),
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  };
}

const rateLimiter = createIpRateLimiter();

function requestIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return (
    req.headers?.['x-real-ip'] ||
    req.socket?.remoteAddress ||
    'unknown'
  );
}

function requireString(body, name, { max, allowBlank = false }) {
  const value = body[name];
  if (typeof value !== 'string') {
    throw new HttpError(400, `${name} must be a string.`);
  }
  if (!allowBlank && !value.trim()) {
    throw new HttpError(400, `${name} is required.`);
  }
  if (value.length > max) {
    throw new HttpError(400, `${name} is longer than ${max} characters.`);
  }
  return value;
}

function parseSamples(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > LIMITS.maxSamples) {
    throw new HttpError(400, `samples must be an array with 1 to ${LIMITS.maxSamples} entries.`);
  }

  return value.map((sample, index) => {
    if (!sample || typeof sample !== 'object' || Array.isArray(sample)) {
      throw new HttpError(400, `Sample ${index + 1} must be an object with input and output.`);
    }
    if (typeof sample.input !== 'string') {
      throw new HttpError(400, `Sample ${index + 1} input must be a string.`);
    }
    if (typeof sample.output !== 'string' || !sample.output.trim()) {
      throw new HttpError(400, `Sample ${index + 1} needs a non-empty expected output.`);
    }
    if (sample.input.length > LIMITS.sample || sample.output.length > LIMITS.sample) {
      throw new HttpError(400, `Sample ${index + 1} is too large.`);
    }
    return { input: sample.input, output: sample.output };
  });
}

function requireEnv() {
  const key = process.env.LLM_API_KEY?.trim();
  const model = process.env.LLM_MODEL?.trim();
  const base = (process.env.LLM_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');

  if (!key) {
    throw new HttpError(503, 'Server is missing LLM_API_KEY. Add it to the server environment.');
  }
  if (!model) {
    throw new HttpError(503, 'Server is missing LLM_MODEL. Add it to the server environment.');
  }
  return { key, model, base };
}

function messageContent(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join('');
  }
  return '';
}

function trimProviderDetail(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > 600 ? `${clean.slice(0, 600)}...` : clean;
}

async function callModel({ messages, maxTokens = 4000 }) {
  const { key, model, base } = requireEnv();
  const url = `${base}/chat/completions`;
  const reasoningEffort = process.env.LLM_REASONING_EFFORT?.trim();
  const isGemini = /generativelanguage\.googleapis\.com/i.test(base);
  // Keep the whole request (including one fallback/retry) inside the
  // serverless function's 60s budget.
  const deadline = Date.now() + 55000;

  async function post(useJsonMode) {
    const remaining = deadline - Date.now();
    if (remaining < 1500) {
      throw new HttpError(504, 'The model took too long to respond. Try again.');
    }
    const body = {
      model,
      messages,
      temperature: 0.2,
      max_tokens: maxTokens,
    };
    if (reasoningEffort) {
      body.reasoning_effort = reasoningEffort;
    } else if (isGemini && /^gemini-3/i.test(model)) {
      // Gemini 3 models always reason. "minimal" is rejected by some of them;
      // "low" is the lowest supported level and keeps latency down.
      body.reasoning_effort = 'low';
    }
    if (useJsonMode) body.response_format = { type: 'json_object' };

    try {
      return await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.min(45000, remaining)),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new HttpError(504, 'The model took too long to respond. Try again.');
      }
      throw new HttpError(502, `Could not reach the model provider: ${error.message}`);
    }
  }

  let response = await post(true);
  let firstFailureDetail = '';

  if (!response.ok && (response.status === 400 || response.status === 422)) {
    // Some OpenAI-compatible providers reject response_format. Fall back once
    // without it and rely on prompt instructions + JSON extraction.
    firstFailureDetail = trimProviderDetail(await response.text());
    response = await post(false);
  }

  if (!response.ok) {
    const detail = firstFailureDetail || trimProviderDetail(await response.text());
    if (response.status === 401 || response.status === 403) {
      throw new HttpError(502, 'The model provider rejected the API key.');
    }
    if (response.status === 429) {
      throw new HttpError(429, AI_BUSY_MESSAGE);
    }
    throw new HttpError(502, `The model provider returned HTTP ${response.status}. ${detail}`);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new HttpError(502, 'The model provider returned a non-JSON API response.');
  }

  const content = messageContent(data);
  if (!content.trim()) {
    throw new HttpError(502, 'The model returned an empty response.');
  }

  return { content, finishReason: data?.choices?.[0]?.finish_reason || null };
}

const ANALYZE_SYSTEM = `You generate reference code for BreakMyCode, a tool that finds counterexamples to students' competitive-programming solutions.

Given a problem statement and sample tests, return ONE JSON object with exactly these keys:
{"brute_force_python": "<complete Python 3 program>", "generator_python": "<Python module>"}

brute_force_python:
- A complete Python 3 program that reads stdin in the exact format described by the problem and prints exactly one correct answer.
- It is used as a judge, so it must be correct, not clever or fast. Prefer the simplest exhaustive or direct approach.
- Handle all valid cases in the problem constraints: duplicates, negative numbers, zero, all-equal values, one element, empty strings/arrays where allowed, uppercase/lowercase, etc.
- Read stdin with input() and write results with print(). Do not use sys.stdin.
- Blocked in both programs: import js, from js, pyodide, os, sys, subprocess, socket, importlib, __import__, open(.
- Also no eval/exec/compile, no file I/O, no network access, no import builtins, and no printed explanations or prompts. Stdin and stdout only.
- Be deterministic: for the same stdin, the program must always print the same output. Do not detect the test harness, sample number, or call count, and do not keep state between runs through files, environment variables, builtins or module globals.
- Formatting just has to match the sample outputs token-for-token (whitespace is ignored).

generator_python:
- Defines exactly: def gen(seed: int, size: int) -> str
- Returns one complete valid stdin test case as a string (include a trailing newline).
- Deterministic: the same seed and size must always produce the same input.
- Use random.Random(seed * 1000003 + size) or simple deterministic logic if randomness is useful.
- size is an integer from 1 to 10. Treat it as the main size: array length, string length, or magnitude/bit-length for integer inputs. Size 1 must be a minimal valid input; size 10 is still tiny.
- Generate varied edge cases across seeds (duplicates, negatives, boundaries, mixed case, spaces, repeated characters, extreme allowed values).
- Never print or write anything. The returned string must match the problem's exact input format.
- Keep every generated input small enough that the brute force finishes in well under two seconds.
- No file I/O, os/pathlib, subprocess, network access, eval/exec, or Pyodide/JavaScript access.

The app supports array, string and integer problems with one correct output. If the statement is ambiguous, pick the most literal reading consistent with the samples.

Return only the JSON object: no markdown fences, no comments, no text before or after.`;

function sampleTextFor(samples) {
  return samples
    .map(
      (sample, index) => `--- SAMPLE ${index + 1} INPUT (stdin) ---
${sample.input}
--- SAMPLE ${index + 1} EXPECTED OUTPUT ---
${sample.output}`,
    )
    .join('\n\n');
}

function numberedSolution(solution) {
  return solution
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line, index) => `${String(index + 1).padStart(3, ' ')} | ${line}`)
    .join('\n');
}

function buildAnalyzeMessages({ problem, samples, feedback }) {
  const sampleText = sampleTextFor(samples);

  const feedbackText = feedback
    ? `\n\nA previous attempt failed sample verification. Fix it in this attempt.
--- REGENERATION FEEDBACK ---
${feedback}`
    : '';

  return [
    { role: 'system', content: ANALYZE_SYSTEM },
    {
      role: 'user',
      content: `--- PROBLEM STATEMENT ---
${problem}

--- SAMPLE TESTS ---
${sampleText}${feedbackText}

Return the JSON object now.`,
    },
  ];
}

const HINTS_SYSTEM = `You give progressive hints to a student whose Python solution fails one small test case. You are a tutor, not a code generator.

Return ONE JSON object with exactly these keys:
{"special_input":"...", "flawed_idea":"...", "line_to_look_at":"..."}

Each value is plain prose, one to three sentences, at most 1200 characters. Do not use backticks, code blocks, code-like lines or equals signs anywhere.

special_input:
- Explain what is special or easy to miss about this exact failing input.
- Point at the concrete value, pattern or boundary that triggers the bug.

flawed_idea:
- Explain the flawed assumption or approach in the student's code that this input exposes.
- Describe the idea, not a replacement algorithm.

line_to_look_at:
- Name the 1-based line number from the numbered solution.
- Say in one sentence what to trace. Do not quote the line, because code-like text is rejected.

Hard rules:
- NEVER provide corrected code, a corrected line, pseudo-code for the fix, or a complete solution.
- No lines beginning with def, return, for, while or if. No backticks and no equals signs.
- Do not tell the student what to change the line into. Point at the issue; the student must find the fix.
- The expected output came from an AI-generated brute force. If it seems suspicious, say to re-check the samples, but do not invent a different answer.
- Be concrete, calm and encouraging. Do not pad with generic advice.

Return only the JSON object: no markdown fences, no text before or after.`;

/** Used when two model attempts still fail deterministic hint validation. */
export const GENERIC_HINTS = {
  special_input:
    'The failing input is small, so inspect each value and compare it with the problem statement. Look for the earliest value that behaves differently from the samples.',
  flawed_idea:
    'The solution probably relies on an assumption that holds for the samples but not for this case. Trace the program on the failing input without changing it.',
  line_to_look_at:
    'Line 1 is a good place to begin. Follow how the input is read, then step through each line until the output is produced.',
};

function buildHintsMessages({ problem, samples, solution, failing, feedback = '' }) {
  const feedbackText = feedback
    ? `\n\n--- VALIDATION FEEDBACK ---\n${feedback}\nReturn a fresh valid JSON object.`
    : '';

  return [
    { role: 'system', content: HINTS_SYSTEM },
    {
      role: 'user',
      content: `--- PROBLEM STATEMENT ---
${problem}

--- SAMPLE TESTS ---
${sampleTextFor(samples)}

--- STUDENT SOLUTION (numbers are line numbers) ---
${numberedSolution(solution)}

--- SMALLEST FAILING CASE ---
Reason: ${failing.reason || 'the outputs differ'}
Input (stdin):
${failing.input || '(empty input)'}
Expected output (AI brute force):
${failing.expected || '(empty output)'}
Student output:
${failing.actual || '(empty output)'}
Error:
${failing.error || '(none)'}

The expected output comes from an AI-generated reference that was checked against the samples, but it can still be wrong.${feedbackText}

Return the JSON object now.`,
    },
  ];
}

function parseFailing(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'failing must be an object describing the failing case.');
  }
  return {
    input: requireString(value, 'input', { max: LIMITS.failingInput, allowBlank: true }),
    expected: requireString(value, 'expected', { max: LIMITS.failingOutput, allowBlank: true }),
    actual: requireString(value, 'actual', { max: LIMITS.failingOutput, allowBlank: true }),
    error:
      value.error == null
        ? ''
        : requireString(value, 'error', { max: LIMITS.failingError, allowBlank: true }),
    reason:
      value.reason == null
        ? ''
        : requireString(value, 'reason', { max: 200, allowBlank: true }),
  };
}

async function handleHints(body, res) {
  const problem = requireString(body, 'problem', { max: LIMITS.problem });
  const solution = requireString(body, 'solution', { max: LIMITS.solution });
  const samples = parseSamples(body.samples);
  const failing = parseFailing(body.failing);

  const first = await callModel({
    messages: buildHintsMessages({ problem, samples, solution, failing }),
    maxTokens: 2000,
  });
  let parsed = parseHints(first.content);

  if (!parsed.ok) {
    const detail = parsed.errors.join(' ');
    const second = await callModel({
      messages: buildHintsMessages({
        problem,
        samples,
        solution,
        failing,
        feedback: `The previous hint response failed deterministic validation: ${detail} Use plain prose only. No backticks, no code-like lines and no equals signs.`,
      }),
      maxTokens: 2000,
    });
    parsed = parseHints(second.content);
  }

  if (!parsed.ok) {
    return sendJson(res, 200, { hints: GENERIC_HINTS, fallback: true });
  }

  return sendJson(res, 200, { hints: parsed.value });
}

async function handleAnalyze(body, res) {
  const problem = requireString(body, 'problem', { max: LIMITS.problem });
  const solution = requireString(body, 'solution', { max: LIMITS.solution });
  const samples = parseSamples(body.samples);

  let feedback = '';
  if (body.feedback != null) {
    feedback = requireString(body, 'feedback', { max: LIMITS.feedback, allowBlank: true });
  }

  const { content, finishReason } = await callModel({
    messages: buildAnalyzeMessages({ problem, samples, feedback }),
  });

  const parsed = parseAnalysis(content);
  if (!parsed.ok) {
    const suffix = finishReason === 'length' ? ' The response was cut off for length.' : '';
    throw new HttpError(502, `The model did not return valid analysis JSON. ${parsed.errors.join(' ')}${suffix}`);
  }

  return sendJson(res, 200, { analysis: parsed.value });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Use POST for this endpoint.' });
  }

  const decision = rateLimiter(requestIp(req));
  if (!decision.allowed) {
    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    return sendJson(res, 429, { error: AI_BUSY_MESSAGE });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        throw new HttpError(400, 'Request body is not valid JSON.');
      }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new HttpError(400, 'Request body must be a JSON object.');
    }

    const mode = body.mode || 'analyze';
    if (mode === 'analyze') {
      await handleAnalyze(body, res);
      return;
    }
    if (mode === 'hints') {
      await handleHints(body, res);
      return;
    }

    throw new HttpError(400, `Unknown mode: ${mode}`);
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 429) res.setHeader('Retry-After', '60');
      return sendJson(res, error.status, { error: error.message });
    }
    console.error('[api/analyze] unexpected error', error);
    return sendJson(res, 500, { error: 'Unexpected server error.' });
  }
}
