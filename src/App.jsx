import { useEffect, useRef, useState } from 'react';
import { blockedCodeReason } from '../shared/schema.js';
import DevHarness from './dev/DevHarness.jsx';
import InputPane from './components/InputPane.jsx';
import ResultsPane from './components/ResultsPane.jsx';
import { PyRunner } from './lib/runner.js';
import {
  AI_BUSY_MESSAGE,
  AI_TIMEOUT_MESSAGE,
  AI_UNAVAILABLE_MESSAGE,
  requestHints,
} from './lib/api.js';
import { SAVED_EXAMPLES } from './lib/savedExamples.js';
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

function isBusyError(error) {
  return error?.status === 429 || error?.message === AI_BUSY_MESSAGE;
}

function isTimeoutError(error) {
  return (
    error?.status === 504 ||
    error?.message === AI_TIMEOUT_MESSAGE ||
    /took too long/i.test(error?.message || '')
  );
}

function isUnavailableError(error) {
  return error?.code === 'AI_UNAVAILABLE' || error?.message === AI_UNAVAILABLE_MESSAGE;
}

function retryableRequestError(error) {
  return isBusyError(error) || isTimeoutError(error);
}

function requestErrorMessage(error, fallback) {
  if (isBusyError(error)) return AI_BUSY_MESSAGE;
  if (isTimeoutError(error)) return AI_TIMEOUT_MESSAGE;
  if (isUnavailableError(error)) return AI_UNAVAILABLE_MESSAGE;
  return error?.message || fallback;
}

const IDLE_RUN = {
  status: 'idle',
  message: '',
  progress: null,
  outcome: null,
  error: '',
  retryable: false,
};

const IDLE_HINTS = {
  status: 'idle',
  hints: null,
  revealed: 0,
  error: '',
  retryable: false,
  analysisSource: 'AI-generated',
};

function validateForm({ problem, solution, samples }) {
  if (!problem.trim()) return 'Paste the problem statement first.';
  if (!solution.trim()) return 'Paste your Python solution first.';

  const blocked = blockedCodeReason(solution);
  if (blocked) return blocked;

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
  const [savedExample, setSavedExample] = useState(null);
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

  function editProblem(value) {
    setSavedExample(null);
    setProblem(value);
  }

  function editSolution(value) {
    setSavedExample(null);
    setSolution(value);
  }

  function changeSample(index, field, value) {
    setSavedExample(null);
    setSamples((current) =>
      current.map((sample, sampleIndex) =>
        sampleIndex === index ? { ...sample, [field]: value } : sample,
      ),
    );
  }

  function addSample() {
    setSavedExample(null);
    setSamples((current) =>
      current.length >= MAX_SAMPLES ? current : [...current, { input: '', output: '' }],
    );
  }

  function removeSample(index) {
    setSavedExample(null);
    setSamples((current) =>
      current.length <= 1 ? current : current.filter((_, sampleIndex) => sampleIndex !== index),
    );
  }

  function loadExample(example) {
    setProblem(example.problem);
    setSolution(example.solution);
    setSamples(example.samples.map((sample) => ({ ...sample })));
    setSavedExample(example);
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
      retryable: false,
    });

    try {
      await runner.init();
      if (cancelledRef.current) return;

      const outcome = await runAnalysis({
        problem,
        samples: activeSamples,
        solution,
        runner,
        savedAnalysis: savedExample?.analysis ?? null,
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
        retryable: false,
      });
    } catch (error) {
      if (cancelledRef.current || error?.name === 'AbortError') return;
      setRunState({
        status: 'error',
        message: '',
        progress: null,
        outcome: null,
        error: requestErrorMessage(error, 'Something went wrong.'),
        retryable: retryableRequestError(error),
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

    if (savedExample?.hints) {
      setHintState({
        status: 'ready',
        hints: savedExample.hints,
        revealed: 1,
        error: '',
        retryable: false,
        analysisSource: 'saved example',
      });
      return;
    }

    const controller = new AbortController();
    hintsAbortRef.current?.abort();
    hintsAbortRef.current = controller;
    hintsLoadingRef.current = true;
    setHintState({
      status: 'loading',
      hints: null,
      revealed: 0,
      error: '',
      retryable: false,
      analysisSource: 'AI-generated',
    });

    try {
      const hints = await requestHints({
        ...context,
        failing: runState.outcome,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setHintState({
        status: 'ready',
        hints,
        revealed: 1,
        error: '',
        retryable: false,
        analysisSource: 'AI-generated',
      });
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError') return;
      setHintState({
        status: 'error',
        hints: null,
        revealed: 0,
        error: requestErrorMessage(error, 'Could not load hints.'),
        retryable: retryableRequestError(error),
        analysisSource: 'AI-generated',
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
          examples={SAVED_EXAMPLES}
          savedExample={savedExample}
          suspectLine={suspectLine}
          onLoadExample={loadExample}
          onProblemChange={editProblem}
          onSolutionChange={editSolution}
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
          onRetry={handleRun}
        />
      </main>
    </div>
  );
}
