/** Shared strict-JSON parsing/validation used by the API and the browser. */

export const LIMITS = {
  problem: 10000,
  solution: 20000,
  sample: 5000,
  feedback: 3000,
  code: 30000,
  maxSamples: 5,
  hint: 1200,
  failingInput: 100000,
  failingOutput: 20000,
  failingError: 4000,
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function looksFenced(code) {
  return /^\s*```/.test(code);
}

function stripCommentsAndStrings(code) {
  let out = '';
  let quote = null;
  let i = 0;

  while (i < code.length) {
    const char = code[i];
    const next = code[i + 1];
    const nextTwo = code.slice(i, i + 3);

    if (quote) {
      if (char === '\\') {
        out += '  ';
        i += 2;
        continue;
      }
      if (quote.length === 3) {
        if (code.slice(i, i + 3) === quote) {
          out += '   ';
          i += 3;
          quote = null;
        } else {
          out += char === '\n' ? '\n' : ' ';
          i += 1;
        }
        continue;
      }
      if (char === quote) {
        out += ' ';
        i += 1;
        quote = null;
        continue;
      }
      if (char === '\n') {
        out += '\n';
        i += 1;
        quote = null;
        continue;
      }
      out += ' ';
      i += 1;
      continue;
    }

    if (char === '#') {
      while (i < code.length && code[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      if (nextTwo === char.repeat(3)) {
        quote = nextTwo;
        out += '   ';
        i += 3;
      } else {
        quote = char;
        out += ' ';
        i += 1;
      }
      continue;
    }

    out += char;
    i += 1;
  }

  return out;
}

/** Shared blocklist for student, brute-force and generator Python code. */
export const CODE_BLOCKLIST = [
  { pattern: /\bimport\s+js\b/i, token: 'import js' },
  { pattern: /\bfrom\s+js\b/i, token: 'from js' },
  { pattern: /\bpyodide\b/i, token: 'pyodide' },
  { pattern: /\b(?:import|from)\s+os\b/i, token: 'os import' },
  { pattern: /\b(?:import|from)\s+sys\b/i, token: 'sys import' },
  { pattern: /\b(?:import|from)\s+subprocess\b/i, token: 'subprocess import' },
  { pattern: /\b(?:import|from)\s+socket\b/i, token: 'socket import' },
  { pattern: /\b(?:import|from)\s+importlib\b/i, token: 'importlib import' },
  { pattern: /\bos\s*\./i, token: 'os.' },
  { pattern: /\bsys\s*\./i, token: 'sys.' },
  { pattern: /\bsubprocess\s*\./i, token: 'subprocess.' },
  { pattern: /\bsocket\s*\./i, token: 'socket.' },
  { pattern: /\bimportlib\s*\./i, token: 'importlib.' },
  { pattern: /__import__/i, token: '__import__' },
  { pattern: /\bopen\s*\(/i, token: 'open(' },
  { pattern: /(?<!\.)\b(?:eval|exec|compile)\s*\(/i, token: 'eval/exec/compile' },
  { pattern: /\b(?:import|from)\s+builtins\b/i, token: 'import builtins' },
];

/** Return a UI-ready reason when code contains a blocked token. */
export function blockedCodeReason(code) {
  if (typeof code !== 'string') return '';
  const scanned = stripCommentsAndStrings(code);
  for (const rule of CODE_BLOCKLIST) {
    if (rule.pattern.test(scanned)) return `${rule.token} is not allowed in this tool.`;
  }
  return '';
}

/** Parse a JSON object even if the model wrapped it in a markdown fence. */
export function extractJsonObject(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('The model returned an empty response.');
  }

  let cleaned = text.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned
      .replace(/^```[a-zA-Z0-9_-]*\s*/, '')
      .replace(/\s*```$/, '')
      .trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) {
      throw new Error('The model response did not contain a JSON object.');
    }
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      throw new Error('The model response was not valid JSON.');
    }
  }
}

export function validateAnalysis(value) {
  if (!isPlainObject(value)) {
    return { ok: false, errors: ['Expected a JSON object.'] };
  }

  const errors = [];
  const brute = value.brute_force_python;
  const generator = value.generator_python;

  if (typeof brute !== 'string' || !brute.trim()) {
    errors.push('brute_force_python must be a non-empty string.');
  } else if (brute.length > LIMITS.code) {
    errors.push(`brute_force_python is longer than ${LIMITS.code} characters.`);
  } else if (looksFenced(brute)) {
    errors.push('brute_force_python must be raw Python, not a markdown code block.');
  }

  if (typeof generator !== 'string' || !generator.trim()) {
    errors.push('generator_python must be a non-empty string.');
  } else if (generator.length > LIMITS.code) {
    errors.push(`generator_python is longer than ${LIMITS.code} characters.`);
  } else if (looksFenced(generator)) {
    errors.push('generator_python must be raw Python, not a markdown code block.');
  } else if (!/\bdef\s+gen\s*\(/.test(generator)) {
    errors.push('generator_python must define gen(seed, size).');
  }

  if (typeof brute === 'string' && brute.trim() && !looksFenced(brute)) {
    const reason = blockedCodeReason(brute);
    if (reason) errors.push(`brute_force_python: ${reason}`);
  }

  if (typeof generator === 'string' && generator.trim() && !looksFenced(generator)) {
    const reason = blockedCodeReason(generator);
    if (reason) errors.push(`generator_python: ${reason}`);
  }

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    value: {
      brute_force_python: brute,
      generator_python: generator,
      reasoning_summary:
        typeof value.reasoning_summary === 'string' ? value.reasoning_summary.slice(0, 2000) : '',
    },
  };
}

export function parseAnalysis(text) {
  try {
    return validateAnalysis(extractJsonObject(text));
  } catch (error) {
    return { ok: false, errors: [error.message] };
  }
}

export const HINT_FIELDS = ['special_input', 'flawed_idea', 'line_to_look_at'];

export const HINT_CODE_LINE = /^\s*(?:def\b|return\b|for\b[^:\n]{0,120}\bin\b[^:\n]{0,120}:|while\b[^:\n]{0,120}:|if\b[^:\n]{0,120}:)/m;
export const HINT_ASSIGNMENT =
  /(^|[\s(,;])([A-Za-z_][A-Za-z0-9_.\[\]]*)\s*=(?!=)\s*[^=\s]/m;

export function validateHints(value) {
  if (!isPlainObject(value)) {
    return { ok: false, errors: ['Expected a JSON object.'] };
  }

  const errors = [];
  const hints = {};

  for (const field of HINT_FIELDS) {
    const text = value[field];
    if (typeof text !== 'string' || !text.trim()) {
      errors.push(`${field} must be a non-empty string.`);
      continue;
    }
    if (text.length > LIMITS.hint) {
      errors.push(`${field} is longer than ${LIMITS.hint} characters.`);
      continue;
    }
    if (text.includes('`')) {
      errors.push(`${field} must be plain prose without backticks.`);
      continue;
    }
    if (HINT_CODE_LINE.test(text)) {
      errors.push(
        `${field} must not contain a line starting with def, return, for, while or if.`,
      );
      continue;
    }
    if (HINT_ASSIGNMENT.test(text)) {
      errors.push(`${field} must not contain assignment-like symbols.`);
      continue;
    }
    hints[field] = text.trim();
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: hints };
}

export function parseHints(text) {
  try {
    return validateHints(extractJsonObject(text));
  } catch (error) {
    return { ok: false, errors: [error.message] };
  }
}
