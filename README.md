# BreakMyCode

BreakMyCode finds a small input where a student's Python solution gives the wrong answer. It shows the smallest failing input it can find, the expected and actual output, then offers three progressive hints. It never gives corrected code and never says the solution is correct.

**Live demo:** https://break-my-code.vercel.app/

**Demo video:** [breakmycode-demo.mp4](demo/breakmycode-demo.mp4)  
**Screenshots:** [failing case](demo/screenshots/03-failure.png) · [three hints](demo/screenshots/06-hint-3.png) · [correct example](demo/screenshots/07-correct-example.png) · [all screenshots](demo/README.md)

## Who it's for

- **Students learning programming and competitive programming** who pass the samples but want to know *why* their solution breaks on hidden cases.
- **Self-learners without mentors** who need a tutor-style nudge instead of a copied answer.
- **Instructors** who want a quick way to demonstrate boundary cases, duplicates, negative values and off-by-one errors to a class.

## Why it matters

- You learn by finding and fixing your own bug, not by pasting someone else's corrected code.
- It works in the browser: paste a problem, run the search, reveal hints one at a time.
- It is free to run: the three saved examples need no API key, and there is no login or database.

## Try it in 60 seconds

1. Open the [live demo](https://break-my-code.vercel.app/).
2. Click the **Subarray sum · bug** saved example.
3. Click **Check my code**.
4. Reveal the 3 hints one by one.
5. Load the **Inversions · correct** example and see 200 cases pass with no failure.

Pasted problems use the AI service, which may be slow or rate-limited on the free tier. The three saved examples still work without it.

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

Pasted problems need a working AI service. If it is unavailable, the UI says so clearly and points to the saved examples, which still run entirely in the browser.

## Stack

- React + Vite for the single-page answer-sheet UI
- Pyodide 0.29.5 in a module Web Worker for Python execution
- Vercel serverless function at `api/analyze.js` with a 60-second `maxDuration` in `vercel.json`
- OpenAI-compatible Chat Completions API (configurable for Gemini or other providers)
- Node's built-in test runner (`node --test`)

## Deployment

BreakMyCode is deployed on Vercel: the React/Vite frontend is served as a static site and `/api/analyze` runs as a Vercel serverless function with a 60-second limit (`vercel.json`). The LLM API key is stored only in server environment variables (`LLM_API_KEY` / `LLM_MODEL` / optional `LLM_BASE_URL`); nothing prefixed with `VITE_` is used for secrets. The [live demo](https://break-my-code.vercel.app/) uses the same setup.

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

## Evaluation

`test/fixtures/` contains 12 Python solutions for the three saved problems: 8 buggy and 4 correct. `test/evaluation.test.js` runs every fixture through the **real** `runAnalysis` loop with that problem's saved reference analysis and saved samples; no API call is made and no analysis logic is reimplemented. In Node, a small CPython-backed runner stands in for the browser's Pyodide worker (same `run` / `generate` interface).

Measured with `node --test test/evaluation.test.js` on 15 Dec 2026 using CPython 3.14.2. Every fixture passed its visible samples before the search. "Cases" is the number of generated cases completed when the loop stopped.

| Fixture | Kind | Measured result | First failing case (size, seed) | Cases | Expected → actual |
| --- | --- | --- | --- | ---: | --- |
| `subarray-sum-correct-prefix.py` | correct | no failure | — | 200 | — |
| `subarray-sum-correct-bruteforce.py` | correct | no failure | — | 200 | — |
| `subarray-sum-bug-record-first.py` | buggy | found, wrong output | 1, 1 — `1 0` / `0` | 2 | `1` → `2` |
| `subarray-sum-bug-empty-prefix-per-element.py` | buggy | found, wrong output | 1, 4 — `1 0` / `2` | 5 | `0` → `1` |
| `inversions-correct.py` | correct | no failure | — | 200 | — |
| `inversions-bug-lexicographic.py` | buggy | found, wrong output | 2, 0 — `2` / `-3 -1` | 21 | `0` → `1` |
| `inversions-bug-positive-only.py` | buggy | found, wrong output | 3, 0 — `3` / `-3 -1 -2` | 41 | `1` → `0` |
| `distinct-substring-correct.py` | correct | no failure | — | 200 | — |
| `distinct-substring-bug-off-by-one.py` | buggy | found, wrong output | 4, 0 — `abca` | 61 | `3` → `4` |
| `distinct-substring-bug-strict-repeat.py` | buggy | found, wrong output | 4, 0 — `abca` | 61 | `3` → `4` |
| `distinct-substring-bug-ignore-repeats.py` | buggy | found, wrong output | 4, 0 — `abca` | 61 | `3` → `4` |
| `distinct-substring-bug-globally-unique.py` | buggy | found, wrong output | 4, 0 — `abca` | 61 | `3` → `2` |

Result: **8 of 8 buggy fixtures were found** and **4 of 4 correct fixtures completed all 200 cases without a false failure**. The test asserts those outcomes, so the table can be regenerated by running it.

## Limitations

- The brute force is AI-generated and can be wrong. Passing the sample tests only makes it a plausible reference for generated cases. A failing case is evidence of disagreement, not proof that the student is wrong, and passing all cases is not proof that the student is correct.
- The code blocklist is basic, not a full sandbox. It ignores comments and string literals, blocks dangerous imports/attribute use (`import js`, `from js`, `pyodide`, `os`/`sys`/`subprocess`/`socket`/`importlib` imports and attribute access, `__import__`, `open(`, `eval`/`exec`/bare `compile(`) before execution, but it is still not a security boundary. The Pyodide worker, per-run state reset, 2-second timeout, and 100 KB output cap are the practical containment measures. Do not treat this as safe for hostile production input without stronger isolation.
- The per-IP rate limit is an in-memory, best-effort burst guard. Serverless instances are short-lived and independent, so it is not a global or distributed quota.
- LLM calls can be slow, rate-limited, or unavailable. The UI handles busy and timeout responses with manual retry; unavailable service shows a clear message, and built-in examples work without the API.
- The Node evaluation uses CPython, not Pyodide. It exercises the same analysis loop and saved references, but the browser runtime has its own worker and timeout behaviour.

## Demo assets

Devpost-ready media is in [`demo/`](demo/README.md): a 44-second, 60 fps MP4 with crossfades showing the real app flow, plus seven full-page screenshots of the initial sheet, saved example, failing case, three hints, and correct example. The saved examples in the video need no API key.

- [Watch the demo video](demo/breakmycode-demo.mp4)
- [Failing case screenshot](demo/screenshots/03-failure.png)
- [All three hints screenshot](demo/screenshots/06-hint-3.png)
- [Correct example screenshot](demo/screenshots/07-correct-example.png)

## Tests

Run all tests and a production build:

```bash
npm test
npm run build
```

The tests cover output comparison, sample verification, the generated-case loop, code blocklisting, hint validation and fallback, API 429/504/unavailable handling, the rate limiter, saved examples, the Vercel duration config, validator false positives, and the fixture evaluation (69 tests). The evaluation fixtures skip themselves if Python 3 is not installed.

## Roadmap

- **Stronger sandboxing** — replace the basic token blocklist with a properly isolated, resource-limited execution environment for untrusted code.
- **More languages** — extend the worker and the analysis prompts beyond Python to languages such as JavaScript and C++.
- **Classroom mode** — let instructors share problem sets and see where students get stuck, without adding accounts or a database today.

## Team

**Kshitij Pachpande** — solo. Product idea, implementation, visuals and tests.

## License

MIT. See [LICENSE](LICENSE).
