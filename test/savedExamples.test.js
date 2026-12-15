import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAnalysis, validateHints } from '../shared/schema.js';
import { SAVED_EXAMPLES } from '../src/lib/savedExamples.js';

test('built-in examples have valid saved analyses and hints', () => {
  assert.equal(SAVED_EXAMPLES.length, 3);
  assert.equal(SAVED_EXAMPLES.filter((example) => example.shouldFail).length, 2);

  for (const example of SAVED_EXAMPLES) {
    assert.ok(example.id, `${example.label} needs an id`);
    assert.ok(example.samples.length >= 1, `${example.label} needs sample tests`);

    const analysis = validateAnalysis(example.analysis);
    assert.equal(
      analysis.ok,
      true,
      `${example.label}: ${analysis.errors?.join(' ') ?? ''}`,
    );

    const hints = validateHints(example.hints);
    assert.equal(hints.ok, true, `${example.label}: ${hints.errors?.join(' ') ?? ''}`);
  }
});
