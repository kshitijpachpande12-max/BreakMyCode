import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findContradictorySamples,
  runAnalysis,
  verifyBruteOnSamples,
} from '../src/lib/runAnalysis.js';

test('identical sample input with different output is contradictory', () => {
  const contradictions = findContradictorySamples([
    { input: '1\n', output: '2\n' },
    { input: '1\n', output: '3\n' },
  ]);
  assert.deepEqual(contradictions, [{ first: 0, second: 1 }]);
});

test('outputs that differ only in whitespace are not contradictory', () => {
  const contradictions = findContradictorySamples([
    { input: '1\r\n', output: '2 3\n' },
    { input: '1\n', output: '2   3' },
  ]);
  assert.deepEqual(contradictions, []);
});

test('different inputs can share an output', () => {
  const contradictions = findContradictorySamples([
    { input: '1\n', output: '0\n' },
    { input: '-1\n', output: '0\n' },
  ]);
  assert.deepEqual(contradictions, []);
});

test('sample verification repeats each sample in reverse order', async () => {
  const seen = [];
  const runner = {
    async run(_code, input) {
      seen.push(input);
      return { stdout: `${Number(input.trim()) + 1}\n`, stderr: '', error: null };
    },
  };

  const result = await verifyBruteOnSamples({
    runner,
    bruteForce: 'irrelevant',
    samples: [
      { input: '1\n', output: '2\n' },
      { input: '2\n', output: '3\n' },
    ],
  });

  assert.equal(result.ok, true);
  assert.equal(result.runs, 4);
  assert.deepEqual(seen, ['1\n', '2\n', '2\n', '1\n']);
});

test('a call-counting brute force fails the repeated sample check', async () => {
  let calls = 0;
  const runner = {
    async run() {
      calls += 1;
      return { stdout: calls === 1 ? '2\n' : '3\n', stderr: '', error: null };
    },
  };

  const result = await verifyBruteOnSamples({
    runner,
    bruteForce: 'irrelevant',
    samples: [
      { input: '1\n', output: '2\n' },
      { input: '1\n', output: '3\n' },
    ],
  });

  assert.equal(result.ok, false);
  assert.equal(result.mismatches[0].index, 0);
  assert.equal(result.mismatches[0].pass, 2);
});

test('runAnalysis regenerates once then stops when samples still disagree', async () => {
  let modelCalls = 0;
  const updates = [];

  const runner = {
    async run() {
      return { stdout: '0\n', stderr: '', error: null };
    },
  };

  const result = await runAnalysis({
    problem: 'Read x and print x + 1.',
    samples: [{ input: '1\n', output: '2\n' }],
    solution: 'print(int(input()) + 1)',
    runner,
    onUpdate: (update) => updates.push(update.message ?? update.progress?.phase),
    requestAnalysis: async () => {
      modelCalls += 1;
      return {
        brute_force_python: `attempt_${modelCalls}`,
        generator_python: 'def gen(seed, size):\n    return "1\\n"',
        reasoning_summary: '',
      };
    },
  });

  assert.equal(modelCalls, 2);
  assert.equal(result.status, 'error');
  assert.equal(result.stage, 'samples');
  assert.equal(result.regenerated, true);
  assert.match(result.message, /still disagrees/);
  assert.equal(result.analysis.brute_force_python, 'attempt_2');
  assert.ok(updates.some((line) => /regenerate it once/.test(line)));
});

test('runAnalysis stops before calling the model for contradictory samples', async () => {
  let modelCalls = 0;

  const result = await runAnalysis({
    problem: 'Read x and print x + 1.',
    samples: [
      { input: '1\n', output: '2\n' },
      { input: '1\n', output: '3\n' },
    ],
    solution: 'print(int(input()) + 1)',
    runner: { async run() { throw new Error('should not run'); } },
    requestAnalysis: async () => {
      modelCalls += 1;
      throw new Error('should not call the model');
    },
  });

  assert.equal(modelCalls, 0);
  assert.equal(result.status, 'error');
  assert.match(result.message, /contradict each other/);
});

test('saved analysis skips the model but still verifies samples and runs generated cases', async () => {
  const seen = [];
  const runner = {
    async run(code, input) {
      seen.push(input);
      return { stdout: '2\n', stderr: '', error: null };
    },
    async generate() {
      return { input: '1\n' };
    },
  };

  let modelCalls = 0;
  const result = await runAnalysis({
    problem: 'Read x and print x + 1.',
    samples: [{ input: '1\n', output: '2\n' }],
    solution: 'print(int(input()) + 1)',
    runner,
    savedAnalysis: {
      brute_force_python: 'print(int(input()) + 1)',
      generator_python: 'def gen(seed, size):\n    return "1\\n"',
      reasoning_summary: '',
    },
    requestAnalysis: async () => {
      modelCalls += 1;
      throw new Error('should not call the model');
    },
  });

  assert.equal(modelCalls, 0);
  assert.equal(result.analysisSource, 'saved example');
  assert.equal(result.status, 'no-failure');
  assert.equal(result.verification.runs, 2);
  assert.equal(result.completed, 200);
  assert.equal(seen.length, 402);
  assert.deepEqual(seen.slice(0, 2), ['1\n', '1\n']);
});
