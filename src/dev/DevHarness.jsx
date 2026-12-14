import { useRef, useState } from 'react';
import { PyRunner } from '../lib/runner.js';
import { findFailingCase } from '../lib/testLoop.js';
import { coreFixture, timeoutFixture } from '../lib/devFixture.js';

function CaseResult({ result }) {
  if (!result) return null;

  if (result.status === 'error') {
    return (
      <div className="notice notice-error">
        <strong>Could not complete the test run.</strong>
        <p>{result.error}</p>
      </div>
    );
  }

  if (result.status === 'failed') {
    return (
      <div className="stack">
        <div className="notice notice-fail">
          <strong>Failing case found</strong> — {result.reason}
        </div>
        <dl className="meta">
          <div>
            <dt>Size / seed</dt>
            <dd>
              {result.job?.size} / {result.job?.seed}
            </dd>
          </div>
          <div>
            <dt>Cases checked</dt>
            <dd>
              {result.completed} of {result.total}
            </dd>
          </div>
          <div>
            <dt>Skipped</dt>
            <dd>{result.skipped ?? 0}</dd>
          </div>
        </dl>
        <div>
          <h3>Smallest failing input</h3>
          <pre>{result.input || '(empty input)'}</pre>
        </div>
        <div>
          <h3>Expected output</h3>
          <pre>{result.expected || '(empty output)'}</pre>
        </div>
        <div>
          <h3>Your output</h3>
          <pre>{result.actual || '(empty output)'}</pre>
        </div>
        {result.error ? (
          <div>
            <h3>Error</h3>
            <pre>{result.error}</pre>
          </div>
        ) : null}
        {result.firstDiff ? (
          <p className="diff-note">
            First difference — token #{result.firstDiff.index + 1}: expected{' '}
            <code>{result.firstDiff.expected ?? '(nothing)'}</code>, got{' '}
            <code>{result.firstDiff.actual ?? '(nothing)'}</code>.
          </p>
        ) : null}
      </div>
    );
  }

  if (result.status === 'no-failure' || result.status === 'inconclusive') {
    return (
      <div className="notice notice-ok">
        <strong>No failing case found</strong> in {result.total} generated cases.
        {result.skipped > 0 ? ` ${result.skipped} case(s) were skipped.` : ''}
        <p>This is not proof that the solution is correct.</p>
      </div>
    );
  }

  return null;
}

export default function DevHarness() {
  const runnerRef = useRef(null);
  const cancelledRef = useRef(false);
  const [phase, setPhase] = useState('idle');
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [timeoutResult, setTimeoutResult] = useState(null);
  const [error, setError] = useState('');

  function freshRunner() {
    runnerRef.current?.dispose();
    const runner = new PyRunner({ timeoutMs: 2000 });
    runnerRef.current = runner;
    return runner;
  }

  async function prepare() {
    cancelledRef.current = false;
    setError('');
    setResult(null);
    setTimeoutResult(null);
    setPhase('loading');
    const runner = freshRunner();
    await runner.init();
    setPhase('running');
    return runner;
  }

  async function runCore() {
    try {
      const runner = await prepare();
      const outcome = await findFailingCase({
        runner,
        bruteForce: coreFixture.bruteForce,
        generator: coreFixture.generator,
        solution: coreFixture.solution,
        onProgress: setProgress,
      });
      if (cancelledRef.current) return;
      setResult(outcome);
      setPhase('done');
    } catch (err) {
      if (cancelledRef.current) return;
      setError(err.message);
      setPhase('error');
    }
  }

  async function runTimeout() {
    try {
      const runner = await prepare();
      const failure = await findFailingCase({
        runner,
        bruteForce: timeoutFixture.bruteForce,
        generator: timeoutFixture.generator,
        solution: timeoutFixture.solution,
        maxTests: 1,
      });
      if (cancelledRef.current) return;

      let recovery;
      try {
        const after = await runner.run('print(42)', '');
        recovery = {
          ok: after.stdout.trim() === '42' && !after.error,
          detail: after.error || `Fresh worker printed ${JSON.stringify(after.stdout.trim())}.`,
        };
      } catch (err) {
        recovery = { ok: false, detail: err.message };
      }

      setTimeoutResult({
        failure,
        recovery,
        pass: failure.status === 'failed' && failure.reason === 'timeout' && recovery.ok,
      });
      setPhase('done');
    } catch (err) {
      if (cancelledRef.current) return;
      setError(err.message);
      setPhase('error');
    }
  }

  function cancel() {
    cancelledRef.current = true;
    runnerRef.current?.dispose();
    setPhase('idle');
    setProgress(null);
  }

  const pct = progress ? Math.round((progress.completed / progress.total) * 100) : 0;
  const busy = phase === 'loading' || phase === 'running';

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <p className="brand">BreakMyCode</p>
          <p className="tagline">Find the input that breaks your solution.</p>
        </div>
        <a className="text-link" href="/">
          Normal app
        </a>
      </header>

      <div className="dev-banner">
        <strong>DEV SELF-TEST</strong> — hardcoded brute force and generator, not an AI response, not a
        real analysis. Used to verify the Python worker and test loop.
      </div>

      <main className="panes">
        <section className="pane">
          <h2>Fixture under test</h2>
          <p className="muted">{coreFixture.title}</p>
          <div className="stack">
            <div>
              <h3>Problem</h3>
              <pre>{coreFixture.problem}</pre>
            </div>
            <div>
              <h3>Your solution (buggy on purpose)</h3>
              <pre>{coreFixture.solution}</pre>
            </div>
            <div>
              <h3>Sample</h3>
              <pre>
                input: {JSON.stringify(coreFixture.samples[0].input)} | expected:{' '}
                {JSON.stringify(coreFixture.samples[0].output)}
              </pre>
            </div>
            <div className="button-row">
              <button type="button" className="primary" onClick={runCore} disabled={busy}>
                Run self-test
              </button>
              <button type="button" onClick={runTimeout} disabled={busy}>
                Test timeout + recovery
              </button>
              {busy ? (
                <button type="button" className="ghost" onClick={cancel}>
                  Cancel
                </button>
              ) : null}
            </div>
          </div>
        </section>

        <section className="pane">
          <h2>Results</h2>

          {phase === 'idle' ? (
            <p className="muted">
              Run the self-test. Python loads from a pinned Pyodide CDN build inside a Web Worker.
            </p>
          ) : null}

          {phase === 'loading' ? (
            <p className="status">Loading Python (Pyodide) in a Web Worker…</p>
          ) : null}

          {phase === 'running' ? (
            <div className="stack">
              <div className="progress-wrap">
                <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="progress-bar" style={{ width: `${pct}%` }} />
                </div>
                <p className="progress-label">
                  {progress
                    ? `${progress.completed} / ${progress.total} cases · size ${progress.size} · seed ${progress.seed} · ${progress.phase}`
                    : 'Starting…'}
                </p>
              </div>
            </div>
          ) : null}

          {phase === 'error' ? (
            <div className="notice notice-error">
              <strong>The self-test could not run.</strong>
              <p>{error}</p>
            </div>
          ) : null}

          {result ? <CaseResult result={result} /> : null}

          {timeoutResult ? (
            <div className="stack timeout-check">
              <div className={`notice ${timeoutResult.pass ? 'notice-ok' : 'notice-error'}`}>
                <strong>{timeoutResult.pass ? 'Timeout + recovery works' : 'Timeout check failed'}</strong>
              </div>
              <dl className="meta">
                <div>
                  <dt>Test outcome</dt>
                  <dd>
                    {timeoutResult.failure?.status ?? 'unknown'}
                    {timeoutResult.failure?.reason ? ` (${timeoutResult.failure.reason})` : ''}
                  </dd>
                </div>
                <div>
                  <dt>Fresh worker after kill</dt>
                  <dd>{timeoutResult.recovery.ok ? 'worked' : 'failed'}</dd>
                </div>
              </dl>
              <pre>{timeoutResult.recovery.detail}</pre>
              {timeoutResult.failure?.error ? (
                <div>
                  <h3>Timeout message</h3>
                  <pre>{timeoutResult.failure.error}</pre>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}
