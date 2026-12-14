import { useEffect, useRef, useState } from 'react';
import DevHarness from './dev/DevHarness.jsx';
import InputPane from './components/InputPane.jsx';
import ResultsPane from './components/ResultsPane.jsx';
import { PyRunner } from './lib/runner.js';
import { requestHints } from './lib/api.js';
import {
  describeContradictions,
  findContradictorySamples,
  runAnalysis,
} from './lib/runAnalysis.js';

const MAX_SAMPLES = 3;

function suspectLineFromHints(hintState) {
  if (hintState.status !== 'ready' || hintState.revealed < 3) return null;
  const text = hintState.hints?.line_to_look_at || '';
  const match = text.match(/\bline\s*#?\s*(\d+)\b/i);
  return match ? Number(match[1]) : null;
}

const IDLE_RUN = {
  status: 'idle',
  message: '',
  progress: null,
  outcome: null,
  error: '',
};

const IDLE_HINTS = {
  status: 'idle',
  hints: null,
  revealed: 0,
  error: '',
};

const EXAMPLES = [
  {
    label: 'Subarray sum · bug',
    problem:
      'The first line contains two integers n and k (1 <= n <= 100000, -100000 <= k <= 100000). The second line contains n integers a_i (-1000 <= a_i <= 1000). Print how many contiguous subarrays have sum exactly k. Duplicates and negative values are allowed, and k may be zero.',
    solution: `import sys
data = list(map(int, sys.stdin.read().split()))
n, k = data[0], data[1]
a = data[2:2 + n]
prefix = 0
seen = {0: 1}
answer = 0
for value in a:
    prefix += value
    seen[prefix] = seen.get(prefix, 0) + 1
    answer += seen.get(prefix - k, 0)
print(answer)
`,
    samples: [
      { input: '5 3\n1 2 3 0 1\n', output: '3\n' },
      { input: '4 -2\n-1 -1 2 -2\n', output: '3\n' },
    ],
  },
  {
    label: 'Inversions · correct',
    problem:
      'The first line contains an integer n (1 <= n <= 100000). The second line contains n integers a_i (-10^9 <= a_i <= 10^9). Print the number of pairs (i, j) with i < j and a_i > a_j. Equal values do not count.',
    solution: `import sys
data = list(map(int, sys.stdin.read().split()))
n = data[0]
a = data[1:1 + n]
answer = 0
for i in range(n):
    for j in range(i + 1, n):
        if a[i] > a[j]:
            answer += 1
print(answer)
`,
    samples: [
      { input: '5\n2 4 1 3 5\n', output: '3\n' },
      { input: '4\n3 3 1 2\n', output: '4\n' },
    ],
  },
  {
    label: 'Distinct substring · bug',
    problem:
      'Read one line containing only lowercase letters a, b or c. Its length is between 1 and 100000. Print the length of the longest contiguous substring in which every character appears at most once.',
    solution: `s = input().strip()
last = {}
start = 0
best = 0
for i, ch in enumerate(s):
    if ch in last and last[ch] >= start:
        start = last[ch]
    last[ch] = i
    best = max(best, i - start + 1)
print(best)
`,
    samples: [
      { input: 'abc\n', output: '3\n' },
      { input: 'cba\n', output: '3\n' },
    ],
  },
];

function validateForm({ problem, solution, samples }) {
  if (!problem.trim()) return 'Paste the problem statement first.';
  if (!solution.trim()) return 'Paste your Python solution first.';

  const active = samples.filter((sample) => sample.input.trim() || sample.output.trim());
  if (!active.length) return 'Add at least one sample test with an expected output.';

  const missingOutput = samples.findIndex(
    (sample) => (sample.input.trim() || sample.output.trim()) && !sample.output.trim(),
  );
  if (missingOutput !== -1) return `Sample ${missingOutput + 1} needs an expected output.`;

  const contradictions = findContradictorySamples(active);
  if (contradictions.length) return describeContradictions(contradictions);

  return '';
}

export default function App() {
  const isDev = new URLSearchParams(window.location.search).get('dev') === '1';

  const [problem, setProblem] = useState('');
  const [solution, setSolution] = useState('');
  const [samples, setSamples] = useState([{ input: '', output: '' }]);
  const [formError, setFormError] = useState('');
  const [runState, setRunState] = useState(IDLE_RUN);
  const [hintState, setHintState] = useState(IDLE_HINTS);

  const runnerRef = useRef(null);
  const abortRef = useRef(null);
  const cancelledRef = useRef(false);
  const runningRef = useRef(false);
  const hintsAbortRef = useRef(null);
  const hintsLoadingRef = useRef(false);
  const runContextRef = useRef(null);

  useEffect(
    () => () => {
      cancelledRef.current = true;
      abortRef.current?.abort();
      hintsAbortRef.current?.abort();
      runnerRef.current?.dispose();
    },
    [],
  );

  function resetHints() {
    hintsAbortRef.current?.abort();
    hintsAbortRef.current = null;
    hintsLoadingRef.current = false;
    setHintState(IDLE_HINTS);
  }

  function changeSample(index, field, value) {
    setSamples((current) =>
      current.map((sample, sampleIndex) =>
        sampleIndex === index ? { ...sample, [field]: value } : sample,
      ),
    );
  }

  function addSample() {
    setSamples((current) =>
      current.length >= MAX_SAMPLES ? current : [...current, { input: '', output: '' }],
    );
  }

  function removeSample(index) {
    setSamples((current) =>
      current.length <= 1 ? current : current.filter((_, sampleIndex) => sampleIndex !== index),
    );
  }

  function loadExample(example) {
    setProblem(example.problem);
    setSolution(example.solution);
    setSamples(example.samples.map((sample) => ({ ...sample })));
    setFormError('');
    runContextRef.current = null;
    resetHints();
    setRunState(IDLE_RUN);
  }

  async function handleRun() {
    if (runningRef.current) return;

    const validationError = validateForm({ problem, solution, samples });
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const activeSamples = samples.filter((sample) => sample.input.trim() || sample.output.trim());

    setFormError('');
    runningRef.current = true;
    cancelledRef.current = false;
    resetHints();
    runContextRef.current = { problem, samples: activeSamples, solution };

    const controller = new AbortController();
    abortRef.current = controller;

    runnerRef.current?.dispose();
    const runner = new PyRunner({ timeoutMs: 2000 });
    runnerRef.current = runner;

    setRunState({
      status: 'running',
      message: 'Loading Python in a Web Worker…',
      progress: null,
      outcome: null,
      error: '',
    });

    try {
      await runner.init();
      if (cancelledRef.current) return;

      const outcome = await runAnalysis({
        problem,
        samples: activeSamples,
        solution,
        runner,
        signal: controller.signal,
        onUpdate: (update) => {
          if (cancelledRef.current) return;
          setRunState((current) => ({
            ...current,
            message: update.message ?? current.message,
            progress: update.progress ?? current.progress,
          }));
        },
      });

      if (cancelledRef.current) return;
      setRunState({
        status: 'done',
        message: '',
        progress: null,
        outcome,
        error: '',
      });
    } catch (error) {
      if (cancelledRef.current || error?.name === 'AbortError') return;
      setRunState({
        status: 'error',
        message: '',
        progress: null,
        outcome: null,
        error: error?.message || 'Something went wrong.',
      });
    } finally {
      runningRef.current = false;
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  async function handleRevealHint() {
    if (runState.status !== 'done' || runState.outcome?.status !== 'failed') return;
    if (hintsLoadingRef.current) return;

    if (hintState.status === 'ready') {
      setHintState((current) =>
        current.status === 'ready'
          ? { ...current, revealed: Math.min(3, current.revealed + 1) }
          : current,
      );
      return;
    }

    const context = runContextRef.current;
    if (!context) return;

    const controller = new AbortController();
    hintsAbortRef.current?.abort();
    hintsAbortRef.current = controller;
    hintsLoadingRef.current = true;
    setHintState({ status: 'loading', hints: null, revealed: 0, error: '' });

    try {
      const hints = await requestHints({
        ...context,
        failing: runState.outcome,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setHintState({ status: 'ready', hints, revealed: 1, error: '' });
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError') return;
      setHintState({
        status: 'error',
        hints: null,
        revealed: 0,
        error: error?.message || 'Could not load hints.',
      });
    } finally {
      hintsLoadingRef.current = false;
      if (hintsAbortRef.current === controller) hintsAbortRef.current = null;
    }
  }

  function handleCancel() {
    cancelledRef.current = true;
    abortRef.current?.abort();
    runnerRef.current?.dispose();
    runningRef.current = false;
    runContextRef.current = null;
    resetHints();
    setRunState(IDLE_RUN);
  }

  if (isDev) return <DevHarness />;

  const running = runState.status === 'running';
  const suspectLine = suspectLineFromHints(hintState);

  return (
    <div className="sheet">
      <header className="sheet-head">
        <div>
          <h1>BreakMyCode</h1>
          <p className="sheet-subtitle">
            A student answer sheet, checked with a red pen. Find the smallest input that breaks
            your solution — then get hints, not answers.
          </p>
        </div>
        {import.meta.env.DEV ? (
          <a className="dev-link" href="/?dev=1">
            Dev self-test
          </a>
        ) : null}
      </header>

      <main className="sheet-body">
        <InputPane
          problem={problem}
          solution={solution}
          samples={samples}
          running={running}
          formError={formError}
          examples={EXAMPLES}
          suspectLine={suspectLine}
          onLoadExample={loadExample}
          onProblemChange={setProblem}
          onSolutionChange={setSolution}
          onSampleChange={changeSample}
          onAddSample={addSample}
          onRemoveSample={removeSample}
          onRun={handleRun}
          onCancel={handleCancel}
        />
        <ResultsPane
          state={runState}
          hintState={hintState}
          onRevealHint={handleRevealHint}
        />
      </main>
    </div>
  );
}
