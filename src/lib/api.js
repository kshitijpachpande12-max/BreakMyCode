import { validateAnalysis } from '../../shared/schema.js';

async function postJson(path, payload, signal) {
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
