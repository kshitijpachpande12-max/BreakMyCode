import { validateAnalysis, validateHints } from '../../shared/schema.js';

async function postJson(path, payload, signal, attempt = 0) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Keep data null; the status check below produces a useful message.
  }

  if (response.status === 504 && attempt === 0 && !signal?.aborted) {
    // Gemini can occasionally reason past the serverless time budget. Give
    // the user one fresh request rather than failing the whole run.
    await new Promise((resolve) => setTimeout(resolve, 600));
    return postJson(path, payload, signal, 1);
  }

  if (!response.ok) {
    throw new Error(data?.error || `Request failed with HTTP ${response.status}.`);
  }
  return data;
}

export async function requestAnalysis({ problem, samples, solution, feedback, signal }) {
  const data = await postJson(
    '/api/analyze',
    { mode: 'analyze', problem, samples, solution, ...(feedback ? { feedback } : {}) },
    signal,
  );

  const checked = validateAnalysis(data?.analysis);
  if (!checked.ok) {
    throw new Error(`The server returned invalid analysis data. ${checked.errors.join(' ')}`);
  }
  return checked.value;
}

export async function requestHints({ problem, samples, solution, failing, signal }) {
  const data = await postJson(
    '/api/analyze',
    {
      mode: 'hints',
      problem,
      samples,
      solution,
      failing: {
        input: failing.input ?? '',
        expected: failing.expected ?? '',
        actual: failing.actual ?? '',
        error: failing.error ?? '',
        reason: failing.reason ?? '',
      },
    },
    signal,
  );

  const checked = validateHints(data?.hints);
  if (!checked.ok) {
    throw new Error(`The server returned invalid hint data. ${checked.errors.join(' ')}`);
  }
  return checked.value;
}
