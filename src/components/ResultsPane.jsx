import { tokenize } from '../lib/compare.js';

function Progress({ progress, message }) {
  const percent = progress ? Math.round((progress.completed / progress.total) * 100) : 0;

  return (
    <div className="stack">
      <p className="status">
        <span className="spinner" aria-hidden="true" /> {message || 'Working…'}
      </p>
      {progress ? (
        <div className="progress-card" aria-live="polite">
          <div className="progress-top">
            <div>
              <span className="progress-count">{progress.completed}</span>
              <span className="progress-of"> / {progress.total} cases</span>
            </div>
            <span className="progress-phase">{progress.phase}</span>
          </div>
          <div
            className="progress"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={`${progress.completed} of ${progress.total} cases checked`}
          >
            <div className="progress-bar" style={{ width: `${percent}%` }} />
          </div>
          <p className="progress-label">Size {progress.size} / 10 · {progress.phase}</p>
        </div>
      ) : (
        <div className="ai-loading" role="status" aria-live="polite">
          <div className="skeleton skeleton-line short" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-block" />
          <p className="small muted">Building a reference and generator. No tests yet.</p>
        </div>
      )}
    </div>
  );
}

function SampleCheckLine({ outcome }) {
  if (!outcome?.verification?.ok) return null;
  const count = outcome.verification.sampleCount;
  return (
    <p className="small muted">
      <span className="check-dot" aria-hidden="true">
        ✓
      </span>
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

function TokenOutput({ title, tokens, otherTokens, emptyLabel }) {
  const missingCount = Math.max(0, otherTokens.length - tokens.length);

  return (
    <div className="output-card">
      <h4>{title}</h4>
      {tokens.length ? (
        <div className="token-list">
          {tokens.map((token, index) => (
            <span
              key={`${index}-${token}`}
              className={`token${token !== otherTokens[index] ? ' token-diff' : ''}`}
            >
              {token}
            </span>
          ))}
          {Array.from({ length: missingCount }, (_, index) => (
            <span key={`missing-${index}`} className="token token-diff token-missing">
              ∅
            </span>
          ))}
        </div>
      ) : (
        <p className="output-empty">{emptyLabel}</p>
      )}
    </div>
  );
}

function FailingCase({ outcome }) {
  const skipped = outcome.skipped ?? 0;
  const expectedTokens = tokenize(outcome.expected);
  const actualTokens = tokenize(outcome.actual);

  return (
    <div className="failure-card">
      <div className="broken-banner">
        <span className="broken-dot" aria-hidden="true" />
        Broken!
      </div>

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

      <div className="input-block">
        <h3>Smallest failing input</h3>
        <pre>{outcome.input || '(empty input)'}</pre>
      </div>

      <div className="output-grid">
        <TokenOutput
          title="Expected · AI brute force"
          tokens={expectedTokens}
          otherTokens={actualTokens}
          emptyLabel="(empty output)"
        />
        <TokenOutput
          title="Your output"
          tokens={actualTokens}
          otherTokens={expectedTokens}
          emptyLabel="(empty output)"
        />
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
        <strong>Could not verify the AI reference.</strong>
        <p>{outcome.message || outcome.error}</p>
        <p className="small muted">No verdict was given, so nothing is blamed on your code.</p>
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

      {loading ? (
        <div className="hint-skeleton" aria-hidden="true">
          <div className="skeleton skeleton-line short" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-block" />
        </div>
      ) : null}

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
        <button
          type="button"
          className="primary hint-button"
          onClick={onReveal}
          disabled={loading || exhausted}
        >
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
    <section className="pane results-pane" aria-labelledby="results-heading">
      <div className="results-head">
        <div className="pane-heading">
          <span className="eyebrow">02 / Results</span>
          <h2 id="results-heading">Results</h2>
        </div>
        <span className="badge">AI reference · can be wrong</span>
      </div>

      {status === 'idle' ? (
        <div className="empty-state">
          <div className="empty-mark" aria-hidden="true">
            ⌁
          </div>
          <p>
            <strong>Ready to break your code.</strong>
          </p>
          <p>Add a problem and one sample, or grab a buggy example on the left.</p>
        </div>
      ) : null}

      {status === 'running' ? <Progress progress={progress} message={message} /> : null}

      {status === 'error' ? (
        <div className="notice notice-error">
          <strong>That run didn’t finish.</strong>
          <p>{error}</p>
          <p className="small muted">Try again in a moment — the AI provider can be slow.</p>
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
