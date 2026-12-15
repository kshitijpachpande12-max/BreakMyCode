import { useLayoutEffect, useRef, useState } from 'react';
import { underlineTarget } from '../lib/underline.js';

const MAX_SAMPLES = 3;
const LINE_HEIGHT = 24;
const CODE_TOP_PADDING = 10;

function CodeEditor({ value, onChange, disabled, suspectLine }) {
  const gutterRef = useRef(null);
  const textareaRef = useRef(null);
  const editorRef = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [underlineWidth, setUnderlineWidth] = useState(0);
  const lines = value.split('\n');
  const lineCount = lines.length;
  const target = underlineTarget(lines, suspectLine);

  useLayoutEffect(() => {
    if (!target) {
      setUnderlineWidth(0);
      return;
    }

    const textarea = textareaRef.current;
    const editor = editorRef.current;
    if (!textarea || !editor) return;

    const style = getComputedStyle(textarea);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;

    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const editorStyle = getComputedStyle(editor);
    const gutter = parseFloat(editorStyle.getPropertyValue('--gutter')) * 16 || 48;
    const maxWidth = Math.max(0, editor.clientWidth - gutter - 28);
    const measured = Math.ceil(context.measureText(target.text).width) + 14;
    setUnderlineWidth(Math.min(maxWidth, Math.max(24, measured)));
  }, [target?.line, target?.text, value]);

  function handleScroll(event) {
    const top = event.currentTarget.scrollTop;
    setScrollTop(top);
    setScrollLeft(event.currentTarget.scrollLeft);
    if (gutterRef.current) gutterRef.current.scrollTop = top;
  }

  return (
    <div className="code-editor" ref={editorRef}>
      <div className="line-gutter" ref={gutterRef} aria-hidden="true">
        {Array.from({ length: lineCount }, (_, index) => (
          <span key={index}>{index + 1}</span>
        ))}
      </div>
      <textarea
        ref={textareaRef}
        className="code-area"
        rows={12}
        maxLength={20000}
        wrap="off"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onScroll={handleScroll}
        placeholder={'n = int(input())\nanswer = 0\nfor i in range(n):\n    ...\nprint(answer)'}
        spellCheck={false}
        aria-label="Your Python solution"
      />
      {target && underlineWidth > 0 ? (
        <svg
          className="pen-underline"
          style={{
            top: CODE_TOP_PADDING + (target.line - 1) * LINE_HEIGHT + 17 - scrollTop,
            left: `calc(var(--gutter) + 8px - ${scrollLeft}px)`,
            width: underlineWidth,
          }}
          viewBox="0 0 100 8"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M2 5 Q 25 3 50 5 T 98 4" pathLength="100" />
        </svg>
      ) : null}
    </div>
  );
}

export default function InputPane({
  problem,
  solution,
  samples,
  running,
  formError,
  examples,
  savedExample,
  suspectLine,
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
    <section className="input-sheet" aria-labelledby="input-heading">
      <div className="section-heading">
        <span className="section-number">01</span>
        <div>
          <h2 id="input-heading">The question</h2>
          <p className="section-note">Fill this in like an answer sheet.</p>
        </div>
      </div>

      <div className="examples" aria-label="Saved examples">
        <span className="examples-label">Or start with a saved example (two have bugs):</span>
        {examples.map((example) => (
          <button
            type="button"
            key={example.id || example.label}
            className={`text-button example-chip${savedExample?.id === example.id ? ' selected' : ''}`}
            onClick={() => onLoadExample(example)}
            disabled={running}
            aria-pressed={savedExample?.id === example.id}
          >
            <span>{example.label}</span>
            <span className="example-badge">saved example</span>
          </button>
        ))}
      </div>

      <p className="section-note">
        Pasting your own problem needs the AI service. Saved examples work without it.
      </p>

      <label className="field">
        <span>Problem statement</span>
        <textarea
          rows={6}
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
          className="text-button"
          onClick={onAddSample}
          disabled={running || samples.length >= MAX_SAMPLES}
        >
          + Add sample
        </button>
      </div>

      <div className="samples-list">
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
                placeholder={'e.g. 3\n1 2 3'}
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
                className="text-button remove-sample"
                onClick={() => onRemoveSample(index)}
              >
                Remove sample {index + 1}
              </button>
            ) : null}
          </fieldset>
        ))}
      </div>

      <div className="solution-head">
        <span className="section-number">02</span>
        <div>
          <h3>Your Python solution</h3>
          <p className="section-note">This is the answer being checked.</p>
        </div>
      </div>

      <CodeEditor
        value={solution}
        onChange={onSolutionChange}
        disabled={running}
        suspectLine={suspectLine}
      />

      {formError ? <p className="form-error">{formError}</p> : null}

      <div className="button-row">
        <button type="button" className="main-button" onClick={onRun} disabled={running}>
          Check my code
        </button>
        {running ? (
          <button type="button" className="text-button" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </section>
  );
}
