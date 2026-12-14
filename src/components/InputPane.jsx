const MAX_SAMPLES = 3;

export default function InputPane({
  problem,
  solution,
  samples,
  running,
  formError,
  examples,
  onLoadExample,
  onProblemChange,
  onSolutionChange,
  onSampleChange,
  onAddSample,
  onRemoveSample,
  onRun,
  onCancel,
}) {
  return (
    <section className="pane input-pane" aria-labelledby="input-heading">
      <div className="pane-heading">
        <span className="eyebrow">01 / Input</span>
        <h2 id="input-heading">Your problem</h2>
      </div>
      <p className="muted small">
        Array, string or integer problems with one correct output. Python, stdin/stdout only.
      </p>

      <div className="examples" aria-label="Buggy examples">
        <span className="examples-label">One-click buggy examples</span>
        {examples.map((example) => (
          <button
            type="button"
            key={example.label}
            className="ghost small-btn example-chip"
            onClick={() => onLoadExample(example)}
            disabled={running}
          >
            {example.label}
          </button>
        ))}
      </div>

      <div className="stack">
        <label className="field">
          <span>Problem statement</span>
          <textarea
            rows={7}
            maxLength={10000}
            value={problem}
            disabled={running}
            onChange={(event) => onProblemChange(event.target.value)}
            placeholder="Paste the full statement, including input format, output format and constraints."
          />
        </label>

        <div className="samples-head">
          <h3>Sample tests</h3>
          <button
            type="button"
            className="ghost small-btn"
            onClick={onAddSample}
            disabled={running || samples.length >= MAX_SAMPLES}
          >
            + Add sample
          </button>
        </div>

        {samples.map((sample, index) => (
          <fieldset className="sample" key={index} disabled={running}>
            <legend>Sample {index + 1}</legend>
            <label className="field">
              <span>Input (stdin)</span>
              <textarea
                rows={2}
                maxLength={5000}
                value={sample.input}
                onChange={(event) => onSampleChange(index, 'input', event.target.value)}
                placeholder={'e.g. 3\\n1 2 3'}
                spellCheck={false}
                className="code-input"
              />
            </label>
            <label className="field">
              <span>Expected output</span>
              <textarea
                rows={2}
                maxLength={5000}
                value={sample.output}
                onChange={(event) => onSampleChange(index, 'output', event.target.value)}
                placeholder="e.g. 6"
                spellCheck={false}
                className="code-input"
              />
            </label>
            {samples.length > 1 ? (
              <button
                type="button"
                className="ghost small-btn remove-sample"
                onClick={() => onRemoveSample(index)}
              >
                Remove sample {index + 1}
              </button>
            ) : null}
          </fieldset>
        ))}

        <label className="field">
          <span>Your Python solution</span>
          <textarea
            rows={11}
            maxLength={20000}
            value={solution}
            disabled={running}
            onChange={(event) => onSolutionChange(event.target.value)}
            placeholder={'import sys\n\ndef main():\n    ...\n\nmain()'}
            spellCheck={false}
            className="code-input"
          />
        </label>

        {formError ? <div className="notice notice-error">{formError}</div> : null}

        <div className="button-row">
          <button type="button" className="primary" onClick={onRun} disabled={running}>
            Find a failing case
          </button>
          {running ? (
            <button type="button" onClick={onCancel}>
              Cancel
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
