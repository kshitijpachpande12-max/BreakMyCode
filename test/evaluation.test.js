import assert from 'node:assert/strict';
import test from 'node:test';
import { blockedCodeReason } from '../shared/schema.js';
import { compareOutputs } from '../src/lib/compare.js';
import { runAnalysis } from '../src/lib/runAnalysis.js';
import { SAVED_EXAMPLES } from '../src/lib/savedExamples.js';
import { BUGGY_FIXTURES, CORRECT_FIXTURES, FIXTURES } from './fixtures/index.js';
import { CPythonRunner, PYTHON, pythonAvailable } from './helpers/cpythonRunner.js';

const EXAMPLES = new Map(SAVED_EXAMPLES.map((example) => [example.id, example]));
const measured = [];

async function assertSamplesPass(runner, fixture, example) {
  for (const sample of example.samples) {
    const result = await runner.run(fixture.code, sample.input);
    assert.equal(result.error, null, `${fixture.file}: sample crashed: ${result.error}`);
    assert.equal(
      compareOutputs(sample.output, result.stdout).equal,
      true,
      `${fixture.file}: expected ${JSON.stringify(sample.output)}, got ${JSON.stringify(result.stdout)}`,
    );
  }
}

async function evaluateFixture(fixture) {
  const example = EXAMPLES.get(fixture.exampleId);
  assert.ok(example, `No saved example for ${fixture.exampleId}`);

  const runner = new CPythonRunner();
  let apiCalls = 0;
  await runner.init();
  try {
    await assertSamplesPass(runner, fixture, example);

    const outcome = await runAnalysis({
      problem: example.problem,
      samples: example.samples,
      solution: fixture.code,
      runner,
      savedAnalysis: example.analysis,
      requestAnalysis: async () => {
        apiCalls += 1;
        throw new Error('The evaluation must not call the API.');
      },
    });

    assert.equal(apiCalls, 0, `${fixture.file} called the API`);
    assert.equal(outcome.analysisSource, 'saved example');

    if (fixture.expected === 'buggy') {
      assert.equal(outcome.status, 'failed', `${fixture.file}: ${JSON.stringify(outcome)}`);
      measured.push({
        name: fixture.file,
        kind: 'buggy',
        result: 'found',
        reason: outcome.reason,
        size: outcome.job?.size,
        seed: outcome.job?.seed,
        completed: outcome.completed,
        input: JSON.stringify(outcome.input),
        expected: JSON.stringify(outcome.expected),
        actual: JSON.stringify(outcome.actual),
      });
    } else {
      assert.ok(
        outcome.status === 'no-failure' || outcome.status === 'inconclusive',
        `${fixture.file}: ${JSON.stringify(outcome)}`,
      );
      measured.push({
        name: fixture.file,
        kind: 'correct',
        result: 'no failure',
        reason: outcome.status,
        size: '-',
        seed: '-',
        completed: outcome.completed,
        input: '-',
        expected: '-',
        actual: '-',
      });
    }
  } finally {
    runner.dispose();
  }
}

test('evaluation fixtures are distributed across all three saved problems', () => {
  assert.equal(FIXTURES.length, 12);
  assert.equal(BUGGY_FIXTURES.length, 8);
  assert.equal(CORRECT_FIXTURES.length, 4);
  for (const id of EXAMPLES.keys()) {
    assert.ok(FIXTURES.some((fixture) => fixture.exampleId === id), `${id} has no fixtures`);
  }
  for (const fixture of FIXTURES) {
    assert.equal(blockedCodeReason(fixture.code), '', `${fixture.file} uses a blocked token`);
  }
});

test('real test loop, saved references, no API', async (t) => {
  if (!pythonAvailable()) {
    t.skip(`CPython is not available as ${PYTHON}; set PYTHON to a Python 3 executable.`);
    return;
  }

  for (const fixture of FIXTURES) {
    await t.test(`${fixture.expected} · ${fixture.file}`, async () => evaluateFixture(fixture));
  }

  console.log('\nEVAL|name|kind|result|reason|size|seed|completed|input|expected|actual');
  for (const row of measured) {
    console.log(
      [
        'EVAL',
        row.name,
        row.kind,
        row.result,
        row.reason,
        row.size,
        row.seed,
        row.completed,
        row.input,
        row.expected,
        row.actual,
      ].join('|'),
    );
  }

  const buggy = measured.filter((row) => row.kind === 'buggy');
  const correct = measured.filter((row) => row.kind === 'correct');
  assert.equal(buggy.filter((row) => row.result === 'found').length, 8);
  assert.equal(correct.filter((row) => row.result === 'no failure').length, 4);
  assert.ok(correct.every((row) => row.completed === 200));
});
