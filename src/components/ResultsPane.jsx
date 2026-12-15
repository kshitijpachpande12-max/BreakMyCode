import { tokenize } from '../lib/compare.js';

function Progress({ progress, message }) {
  const percent = progress ? Math.round((progress.completed / progress.total) * 100) : 0;

  return (
    <div className="progress-note">
      <p className="note-status">{message || 'Working…'}</p>
      {progress ? (
        <>
          <p className="progress-count" aria-live="polite">
            {progress.completed} <span>/ {progress.total} cases</span>
          </p>
          <div
            className="progress-line"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={`${progress.completed} of ${progress.total} cases checked`}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <p className="small pencil">
            Size {progress.size} / 10 · {progress.phase}
          </p>
        </>
      ) : (
        <p className="small pencil">Building the reference and generator. No tests yet.</p>
      )}
    </div>
  );
}

function SampleCheckLine({ outcome }) {
  if (!outcome?.verification?.ok) return null;
  const count = outcome.verification.sampleCount;
  const referenceLabel = outcome.analysisSource === 'saved example' ? 'Saved example' : 'AI';
  return (
    <p className="small pencil">
      {referenceLabel} brute force matched {count} sample test{count === 1 ? '' : 's'}, twice each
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
    <div className="note-stack">
      {mismatches.slice(0, 3).map((mismatch, position) => (
        <p key={`${mismatch.index}-${mismatch.pass}-${position}`} className="small">
          Sample {mismatch.index + 1} mismatch{mismatch.pass === 2 ? ' (repeat run)' : ''}: expected{' '}
          <code>{JSON.stringify(mismatch.expected)}</code>, got{' '}
          <code>{JSON.stringify(mismatch.actual)}</code>.
          {mismatch.error ? ` ${mismatch.error}` : ''}
        </p>
      ))}
    </div>
  );
}

function TokenOutput({ title, tokens, otherTokens, emptyLabel }) {
  const missingCount = Math.max(0, otherTokens.length - tokens.length);

  return (
    <div className="output-line">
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
            <span key={`missing-${index}`} className="token token-missing">
              (none)
            </span>
          ))}
        </div>
      ) : (
        <p className="output-empty">{emptyLabel}</p>
      )}
    </div>
  );
}

function CircledInput({ input }) {
  return (
    <div className="circled-input">
      <span className="circle-target">
        <pre>{input || '(empty input)'}</pre>
        <svg
          className="pen-circle"
          viewBox="0 0 320 90"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M160 8 C232 5 302 14 308 42 C314 70 238 82 156 81 C68 80 13 65 16 39 C19 17 82 10 160 8"
            pathLength="100"
          />
        </svg>
        <span className="pen-note">fails here</span>
      </span>
    </div>
  );
}

function FailingCase({ outcome }) {
  const skipped = outcome.skipped ?? 0;
  const expectedTokens = tokenize(outcome.expected);
  const actualTokens = tokenize(outcome.actual);
  const saved = outcome.analysisSource === 'saved example';
  const referenceLabel = saved ? 'saved example' : 'AI-generated';

  return (
    <div className="margin-note note-fail">
      <h3 className="pen-heading">Failing case found</h3>
      <p className="note-reason">{outcome.reason}</p>
      <p className="small pencil">Reference: {referenceLabel} brute force</p>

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

      <h4>Smallest failing input</h4>
      <CircledInput input={outcome.input} />

      <div className="output-compare">
        <TokenOutput
          title={`Expected · ${referenceLabel} brute force`}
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
          <h4>
            {outcome.reason === 'timeout'
              ? 'Timeout'
              : outcome.reason === 'too much output'
                ? 'Too much output'
                : 'Runtime error'}
          </h4>
          <pre className="error-pre">{outcome.error}</pre>
        </div>
      ) : null}

      {outcome.firstDiff ? (
        <p className="small diff-note">
          First difference — token #{outcome.firstDiff.index + 1}: expected{' '}
          <code>{outcome.firstDiff.expected ?? '(nothing)'}</code>, got{' '}
          <code>{outcome.firstDiff.actual ?? '(nothing)'}</code>.
        </p>
      ) : null}

      <p className="caveat">
        {saved
          ? 'This example uses a saved brute force, not a live AI call. It is checked against your samples, but it can still be wrong.'
          : 'The expected output comes from an AI-generated brute force. It is checked against your samples, but it can still be wrong.'}
      </p>
    </div>
  );
}

function NoFailure({ outcome }) {
  const skipped = outcome.skipped ?? 0;
  const saved = outcome.analysisSource === 'saved example';

  if (outcome.status === 'inconclusive') {
    return (
      <div className="margin-note">
        <h3 className="pen-heading">No usable failing case found.</h3>
        <p>
          Every generated case was skipped because the {saved ? 'saved' : 'AI'} brute force failed
          or timed out on it. This run is inconclusive; try again or simplify the problem statement.
        </p>
        <p className="caveat">
          The brute force is {saved ? 'saved for this example' : 'AI-generated'} and can be wrong.
        </p>
      </div>
    );
  }

  return (
    <div className="margin-note">
      <div className="stamp">No failing case found</div>
      <p>
        Tested {outcome.completed} generated cases, smallest sizes first.
        {skipped > 0 ? ` ${skipped} case(s) were skipped because the brute force failed or timed out.` : ''}
      </p>
      <p className="caveat">
        This does not mean your solution is correct. It only means this run did not find a
        counterexample. The brute force is {saved ? 'saved for this example' : 'AI-generated'} and
        can be wrong.
      </p>
    </div>
  );
}

function OutcomeError({ outcome }) {
  return (
    <div className="margin-note note-error">
      <h3 className="pen-heading">
        Could not verify the {outcome.analysisSource === 'saved example' ? 'saved example' : 'AI'}{' '}
        reference.
      </h3>
      <p>{outcome.message || outcome.error}</p>
      <p className="small pencil">No verdict was given, so nothing is blamed on your code.</p>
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
  const { status, hints, revealed, error, retryable, analysisSource } = hintState;
  const saved = analysisSource === 'saved example';
  const loading = status === 'loading';
  const exhausted = revealed >= HINT_ITEMS.length;

  let buttonLabel = `Reveal hint ${revealed + 1} of ${HINT_ITEMS.length}`;
  if (loading) buttonLabel = 'Preparing hints…';
  else if (exhausted) buttonLabel = 'All hints revealed';
  else if (status === 'error') buttonLabel = retryable ? 'Retry hints now' : 'Try hints again';

  return (
    <section className="hints" aria-labelledby="hints-heading">
      <div className="hints-head">
        <h3 id="hints-heading" className="pen-heading">
          Hints
        </h3>
        <span className="small pencil">
          {revealed} of {HINT_ITEMS.length} revealed
        </span>
      </div>
      <p className="small pencil">
        Revealed one at a time. No corrected code.
        {saved ? ' Saved for this example — no AI call.' : ''}
      </p>

      {loading ? <p className="small pencil">Writing the hints in the margin…</p> : null}

      {hints && revealed > 0 ? (
        <ol className="hint-list">
          {HINT_ITEMS.slice(0, revealed).map((item, index) => (
            <li key={item.key} className={index === 2 ? 'hint-item hint-final' : 'hint-item'}>
              <strong>{item.title}</strong>
              <p>{hints[item.key]}</p>
            </li>
          ))}
        </ol>
      ) : null}

      {status === 'error' ? (
        <div className="note-error">
          <strong>Could not load hints.</strong>
          <p>{error}</p>
        </div>
      ) : null}

      <div className="hint-actions">
        <button
          type="button"
          className="main-button hint-button"
          onClick={onReveal}
          disabled={loading || exhausted}
        >
          {buttonLabel}
        </button>
      </div>

      <p className="caveat">
        Hints are {saved ? 'saved for this example' : 'AI-generated'} and can miss the real issue.
        They deliberately stop before the fix.
      </p>
    </section>
  );
}

export default function ResultsPane({ state, hintState, onRevealHint, onRetry }) {
  const { status, message, progress, outcome, error, retryable } = state;
  const referenceLabel =
    outcome?.analysisSource === 'saved example' ? 'Saved example' : 'AI-generated';

  return (
    <aside className="margin-notes" aria-labelledby="results-heading">
      <div className="notes-head">
        <span className="section-number">03</span>
        <h2 id="results-heading">Red pen notes</h2>
        <p className="small pencil">{referenceLabel} brute force · can be wrong</p>
      </div>

      {status === 'idle' ? (
        <div className="empty-note">
          <p>Nothing marked yet.</p>
          <p className="small pencil">
            Add a problem and one sample, or grab a sample answer, then check my code.
          </p>
        </div>
      ) : null}

      {status === 'running' ? <Progress progress={progress} message={message} /> : null}

      {status === 'error' ? (
        <div className="margin-note note-error">
          <h3 className="pen-heading">That run didn’t finish.</h3>
          <p>{error}</p>
          {retryable ? (
            <button type="button" className="main-button retry-button" onClick={onRetry}>
              Retry now
            </button>
          ) : (
            <p className="small pencil">Try again in a moment — the AI provider can be slow.</p>
          )}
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
    </aside>
  );
}
