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
const THEME_KEY = 'bmc-theme';

function initialTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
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
    label: 'Vowels · case bug',
    problem:
      'Read one line containing letters and spaces. Print the number of vowels (a, e, i, o, u) in it, ignoring case.',
    solution: 's = input().strip()\nprint(sum(1 for ch in s if ch in "aeiou"))\n',
    samples: [{ input: 'abc\n', output: '1\n' }],
  },
  {
    label: 'Maximum · off by one',
    problem:
      'The first line contains an integer n (1 <= n <= 100000). The second line contains n integers separated by spaces. Print the maximum of the n integers.',
    solution: 'n = int(input())\na = list(map(int, input().split()))\nprint(max(a[1:]))\n',
    samples: [{ input: '3\n1 5 2\n', output: '5\n' }],
  },
  {
    label: 'Sum · wrong operator',
    problem: 'Read two integers a and b on one line. Print their sum.',
    solution: 'a, b = map(int, input().split())\nprint(a - b)\n',
    samples: [{ input: '2 3\n', output: '5\n' }],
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

  const [theme, setTheme] = useState(initialTheme);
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

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#070c16' : '#f3f6fb');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Storage can be unavailable in private browsing; the toggle still works.
    }
  }, [theme]);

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

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand-block">
          <h1 className="brand">
            <span className="brand-mark" aria-hidden="true">
              ⌁
            </span>
            BreakMyCode
          </h1>
          <p className="tagline">
            Find the smallest input that breaks your solution — then hints, not answers.
          </p>
        </div>
        <div className="header-actions">
          {import.meta.env.DEV ? (
            <a className="text-link" href="/?dev=1">
              Dev self-test
            </a>
          ) : null}
          <button
            type="button"
            className="theme-toggle"
            onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
            aria-pressed={theme === 'light'}
          >
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </header>

      <main className="panes">
        <InputPane
          problem={problem}
          solution={solution}
          samples={samples}
          running={running}
          formError={formError}
          examples={EXAMPLES}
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
