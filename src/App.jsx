import { useEffect, useRef, useState } from 'react';
import DevHarness from './dev/DevHarness.jsx';
import InputPane from './components/InputPane.jsx';
import ResultsPane from './components/ResultsPane.jsx';
import { PyRunner } from './lib/runner.js';
import {
  describeContradictions,
  findContradictorySamples,
  runAnalysis,
} from './lib/runAnalysis.js';

const MAX_SAMPLES = 3;

const IDLE_RUN = {
  status: 'idle',
  message: '',
  progress: null,
  outcome: null,
  error: '',
};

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

  const runnerRef = useRef(null);
  const abortRef = useRef(null);
  const cancelledRef = useRef(false);
  const runningRef = useRef(false);

  useEffect(
    () => () => {
      cancelledRef.current = true;
      abortRef.current?.abort();
      runnerRef.current?.dispose();
    },
    [],
  );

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

  function handleCancel() {
    cancelledRef.current = true;
    abortRef.current?.abort();
    runnerRef.current?.dispose();
    runningRef.current = false;
    setRunState(IDLE_RUN);
  }

  if (isDev) return <DevHarness />;

  const running = runState.status === 'running';

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <p className="brand">BreakMyCode</p>
          <p className="tagline">
            Find the smallest input that breaks your solution — then hints, not answers.
          </p>
        </div>
        {import.meta.env.DEV ? (
          <a className="text-link" href="/?dev=1">
            Dev self-test
          </a>
        ) : null}
      </header>

      <main className="panes">
        <InputPane
          problem={problem}
          solution={solution}
          samples={samples}
          running={running}
          formError={formError}
          onProblemChange={setProblem}
          onSolutionChange={setSolution}
          onSampleChange={changeSample}
          onAddSample={addSample}
          onRemoveSample={removeSample}
          onRun={handleRun}
          onCancel={handleCancel}
        />
        <ResultsPane state={runState} />
      </main>
    </div>
  );
}
