# BreakMyCode

BreakMyCode finds a small input where a student's Python solution gives the wrong answer. It shows the smallest failing input it can find, the expected and actual output, then offers three progressive hints. It never gives corrected code and never says the solution is correct.

## Problem

Competitive-programming solutions often pass the visible samples but fail on a boundary case, a duplicate, a negative value, or a repeated character. BreakMyCode treats the student's program as something to break: it builds a trusted-enough reference for tiny inputs, searches from the smallest cases upward, and marks the first disagreement with a red pen.

The app supports problems with one correct output for array, string, or integer inputs. The three built-in examples are saved so they work without an API key; two contain bugs and one passes all generated cases.

## How it works

```text
Browser (React answer sheet)
  |
  +-- Input: problem, student Python, sample tests
  |
  +-- Pyodide Web Worker (Python runs here)
  |     +-- run student code with 2s timeout
  |     +-- run reference brute force and generator
  |     +-- compare outputs token by token
  |     +-- cap captured stdout/stderr at 100 KB
  |
  +-- POST /api/analyze (Vercel serverless function)
        +-- strict JSON analysis: brute_force_python + gen(seed, size)
        +-- strict JSON hints: special input, flawed idea, line to look at
        +-- LLM key stays server-side
        `-- built-in saved examples skip this call entirely
```

Flow:

1. The browser loads Pyodide in a module Web Worker and asks the API for a brute force and a deterministic input generator. The three built-in examples use a saved analysis and saved hints instead.
2. The brute force must match every sample twice, the second pass in reverse. If it disagrees for an AI-generated reference, the model gets one regeneration attempt; then the run stops rather than trusting a bad reference.
3. The app generates up to 200 cases, smallest sizes first. A student timeout, runtime error, or output mismatch counts as a failure. The first failure is reported with its size, seed, expected output, and actual output.
4. Hints are revealed one at a time and stop before the fix. Invalid hint output is regenerated once, then replaced with a generic hint.

The API key is only read by `api/analyze.js`. Nothing prefixed with `VITE_` is used for secrets.

## Stack

- React + Vite for the single-page answer-sheet UI
- Pyodide 0.29.5 in a module Web Worker for Python execution
- Vercel serverless function at `api/analyze.js` with a 60-second `maxDuration` in `vercel.json`
- OpenAI-compatible Chat Completions API (configurable for Gemini or other providers)
- Node's built-in test runner (`node --test`)

## Setup

```bash
npm install
cp .env.example .env
```

Fill in `.env` locally, or set the same values as environment variables in Vercel:

| Variable | Required | Purpose |
| --- | --- | --- |
| `LLM_API_KEY` | Yes | Server-only API key for the chat completions provider |
| `LLM_MODEL` | Yes | Model id, for example a Gemini or GPT model |
| `LLM_BASE_URL` | No | OpenAI-compatible base URL; defaults to `https://api.openai.com/v1` |
| `LLM_REASONING_EFFORT` | No | `low`, `medium`, or `high`; Gemini 3 defaults to `low` here |

Then run the app locally with `npm run dev`, or build it with `npm run build`. Do not commit `.env`; it is ignored by Git.

## Limitations

- The brute force is AI-generated and can be wrong. Passing the sample tests only makes it a plausible reference for generated cases. A failing case is evidence of disagreement, not proof that the student is wrong, and passing all cases is not proof that the student is correct.
- The code blocklist is basic, not a full sandbox. It rejects `import js`, `from js`, `pyodide`, `os`, `sys`, `subprocess`, `socket`, `importlib`, `__import__`, and `open(` before execution, but it is not a security boundary. The Pyodide worker, per-run state reset, 2-second timeout, and 100 KB output cap are the practical containment measures. Do not treat this as safe for hostile production input without stronger isolation.
- The per-IP rate limit is an in-memory, best-effort burst guard. Serverless instances are short-lived and independent, so it is not a global or distributed quota.
- LLM calls can be slow, rate-limited, or unavailable. The UI handles busy and timeout responses with manual retry, and built-in examples work without the API.

## Tests

Run all tests and a production build:

```bash
npm test
npm run build
```

The tests cover output comparison, sample verification, the generated-case loop, code blocklisting, hint validation and fallback, API 429/504 handling, the rate limiter, saved examples, and the Vercel duration config.
