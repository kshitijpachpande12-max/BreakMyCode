import { validateAnalysis, validateHints } from '../../shared/schema.js';

export const AI_BUSY_MESSAGE = 'AI is busy, retry in a minute.';
export const AI_TIMEOUT_MESSAGE = 'The AI took too long to respond. Please retry.';
export const AI_UNAVAILABLE_MESSAGE =
  'The AI service is unavailable. Pasted problems need it; saved examples still work. Try again later.';

function unavailableError(status) {
  const error = new Error(AI_UNAVAILABLE_MESSAGE);
  error.code = 'AI_UNAVAILABLE';
  error.status = status;
  return error;
}

async function postJson(path, payload, signal) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw unavailableError(0);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Keep data null; the status check below produces a useful message.
  }

  if (response.status === 429) {
    const error = new Error(AI_BUSY_MESSAGE);
    error.status = 429;
    throw error;
  }

  if (response.status === 504) {
    const error = new Error(AI_TIMEOUT_MESSAGE);
    error.status = 504;
    throw error;
  }

  if (!response.ok) {
    if (response.status === 404 || response.status >= 500) {
      throw unavailableError(response.status);
    }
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
