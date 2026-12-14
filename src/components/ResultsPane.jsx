function Progress({ progress, message }) {
  const percent = progress ? Math.round((progress.completed / progress.total) * 100) : 0;

  return (
    <div className="stack">
      <p className="status">
        <span className="spinner" aria-hidden="true" /> {message || 'Working…'}
      </p>
      {progress ? (
        <div className="progress-wrap">
          <div
            className="progress"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="progress-bar" style={{ width: `${percent}%` }} />
          </div>
          <p className="progress-label">
            Case {progress.completed} / {progress.total} · size {progress.size} / 10 ·{' '}
            {progress.phase}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function SampleCheckLine({ outcome }) {
  if (!outcome?.verification?.ok) return null;
  const count = outcome.verification.sampleCount;
  return (
    <p className="small muted">
      AI brute force matched {count} sample test{count === 1 ? '' : 's'}, twice each
      {outcome.verification.runs
        ? ` (${outcome.verification.runs} runs, second pass reversed)`
        : ''}
      .{outcome.regenerated ? ' One regeneration was used after a sample mismatch.' : ''}
    </p>
  );
}

function MismatchList({ mismatches }) {
  if (!mismatches?.length) return null;
  return (
    <div className="stack">
      {mismatches.slice(0, 3).map((mismatch, position) => (
        <div key={`${mismatch.index}-${mismatch.pass}-${position}`} className="notice">
          <strong>
            Sample {mismatch.index + 1} mismatch{mismatch.pass === 2 ? ' (repeat run)' : ''}.
          </strong>
          <p>
            Expected <code>{JSON.stringify(mismatch.expected)}</code>, got{' '}
            <code>{JSON.stringify(mismatch.actual)}</code>.
          </p>
          {mismatch.error ? <p className="small muted">{mismatch.error}</p> : null}
        </div>
      ))}
    </div>
  );
}

function FailingCase({ outcome }) {
  const skipped = outcome.skipped ?? 0;

  return (
    <div className="stack">
      <div className="notice notice-fail">
        <strong>Failing case found</strong> — {outcome.reason}
      </div>

      <SampleCheckLine outcome={outcome} />

      <dl className="meta">
        <div>
          <dt>Size / seed</dt>
          <dd>
            {outcome.job?.size} / {outcome.job?.seed}
          </dd>
        </div>
        <div>
          <dt>Cases checked</dt>
          <dd>
            {outcome.completed} of {outcome.total}
          </dd>
        </div>
        <div>
          <dt>Skipped</dt>
          <dd>{skipped}</dd>
        </div>
      </dl>

      <div>
        <h3>Smallest failing input</h3>
        <pre>{outcome.input || '(empty input)'}</pre>
      </div>

      <div>
        <h3>Expected output (AI brute force)</h3>
        <pre>{outcome.expected || '(empty output)'}</pre>
      </div>

      <div>
        <h3>Your output</h3>
        <pre>{outcome.actual || '(empty output)'}</pre>
      </div>

      {outcome.error ? (
        <div>
          <h3>{outcome.reason === 'timeout' ? 'Timeout' : 'Runtime error'}</h3>
          <pre>{outcome.error}</pre>
        </div>
      ) : null}

      {outcome.firstDiff ? (
        <p className="diff-note">
          First difference — token #{outcome.firstDiff.index + 1}: expected{' '}
          <code>{outcome.firstDiff.expected ?? '(nothing)'}</code>, got{' '}
          <code>{outcome.firstDiff.actual ?? '(nothing)'}</code>.
        </p>
      ) : null}

      <p className="caveat">
        The expected output comes from an AI-generated brute force. It is checked against your
        samples, but it can still be wrong.
      </p>
    </div>
  );
}

function NoFailure({ outcome }) {
  const skipped = outcome.skipped ?? 0;

  if (outcome.status === 'inconclusive') {
    return (
      <div className="notice">
        <strong>No usable failing case found.</strong>
        <p>
          Every generated case was skipped because the AI brute force failed or timed out on it.
          This run is inconclusive; try again or simplify the problem statement.
        </p>
        <p className="caveat">
          The brute force is AI-generated and can be wrong.
        </p>
      </div>
    );
  }

  return (
    <div className="notice notice-ok">
      <strong>No failing case found.</strong>
      <p>
        Tested {outcome.completed} generated cases, smallest sizes first.
        {skipped > 0 ? ` ${skipped} case(s) were skipped because the brute force failed or timed out.` : ''}
      </p>
      <p className="caveat">
        This does not mean your solution is correct. It only means this run did not find a
        counterexample, and the AI brute force can be wrong.
      </p>
    </div>
  );
}

function OutcomeError({ outcome }) {
  return (
    <div className="stack">
      <div className="notice notice-error">
        <strong>Could not test against a trusted reference.</strong>
        <p>{outcome.message || outcome.error}</p>
      </div>
      <SampleCheckLine outcome={{ ...outcome, regenerated: outcome.regenerated }} />
      <MismatchList mismatches={outcome.verification?.mismatches} />
    </div>
  );
}

const HINT_ITEMS = [
  { key: 'special_input', title: "What's special about this input" },
  { key: 'flawed_idea', title: 'The flawed idea' },
  { key: 'line_to_look_at', title: 'Line to look at' },
];

function Hints({ hintState, onReveal }) {
  const { status, hints, revealed, error } = hintState;
  const loading = status === 'loading';
  const exhausted = revealed >= HINT_ITEMS.length;

  let buttonLabel = `Reveal hint ${revealed + 1} of ${HINT_ITEMS.length}`;
  if (loading) buttonLabel = 'Preparing hints…';
  else if (exhausted) buttonLabel = 'All hints revealed';
  else if (status === 'error') buttonLabel = 'Try hints again';

  return (
    <section className="hints" aria-labelledby="hints-heading">
      <div className="hints-head">
        <h3 id="hints-heading">Hints</h3>
        <span className="small muted">
          {revealed} of {HINT_ITEMS.length} revealed
        </span>
      </div>
      <p className="small muted">
        Revealed one at a time. The app will not give you corrected code.
      </p>

      {hints && revealed > 0 ? (
        <ol className="hint-list">
          {HINT_ITEMS.slice(0, revealed).map((item) => (
            <li key={item.key} className="hint-item">
              <strong>{item.title}</strong>
              <p>{hints[item.key]}</p>
            </li>
          ))}
        </ol>
      ) : null}

      {status === 'error' ? (
        <div className="notice notice-error">
          <strong>Could not load hints.</strong>
          <p>{error}</p>
        </div>
      ) : null}

      <div className="hint-actions">
        <button type="button" className="primary" onClick={onReveal} disabled={loading || exhausted}>
          {loading ? <span className="spinner" aria-hidden="true" /> : null}
          {buttonLabel}
        </button>
      </div>

      {loading ? (
        <p className="small muted">
          The AI is writing the hints. This can take about 30 seconds.
        </p>
      ) : null}

      <p className="caveat">
        Hints are AI-generated and can miss the real issue. They deliberately stop before the fix.
      </p>
    </section>
  );
}

export default function ResultsPane({ state, hintState, onRevealHint }) {
  const { status, message, progress, outcome, error } = state;

  return (
    <section className="pane" aria-labelledby="results-heading">
      <div className="results-head">
        <h2 id="results-heading">Results</h2>
        <span className="badge">AI reference · can be wrong</span>
      </div>

      {status === 'idle' ? (
        <p className="muted">
          Paste a problem, at least one sample test and your solution. The app will look for a
          small input that breaks your code, then give hints instead of the answer.
        </p>
      ) : null}

      {status === 'running' ? <Progress progress={progress} message={message} /> : null}

      {status === 'error' ? (
        <div className="notice notice-error">
          <strong>Something went wrong.</strong>
          <p>{error}</p>
        </div>
      ) : null}

      {status === 'done' && outcome ? (
        <>
          {outcome.status === 'failed' ? <FailingCase outcome={outcome} /> : null}
          {outcome.status === 'no-failure' || outcome.status === 'inconclusive' ? (
            <NoFailure outcome={outcome} />
          ) : null}
          {outcome.status === 'error' ? <OutcomeError outcome={outcome} /> : null}
        </>
      ) : null}

      {status === 'done' && outcome?.status === 'failed' && hintState ? (
        <Hints hintState={hintState} onReveal={onRevealHint} />
      ) : null}
    </section>
  );
}
