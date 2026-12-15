import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractJsonObject,
  parseAnalysis,
  parseHints,
  validateAnalysis,
  validateHints,
} from '../shared/schema.js';

const VALID = {
  brute_force_python: 'parts = input().split()\nprint(len(parts))\n',
  generator_python: 'def gen(seed, size):\n    return "a " * size + "\\n"\n',
};

const VALID_HINTS = {
  special_input: 'The input is a single uppercase A, but the vowel check only looks for lowercase letters.',
  flawed_idea:
    'The code assumes every vowel is lowercase. It never normalizes the input before comparing characters.',
  line_to_look_at: 'Line 2: the sum print statement — trace which characters ch can take.',
};

test('extractJsonObject parses plain JSON', () => {
  assert.deepEqual(extractJsonObject('{"a":1}'), { a: 1 });
});

test('extractJsonObject strips markdown fences', () => {
  assert.deepEqual(extractJsonObject('```json\n{"a": 2}\n```'), { a: 2 });
});

test('extractJsonObject finds an object inside surrounding text', () => {
  assert.deepEqual(extractJsonObject('Here you go:\n{"a": 3}\nDone.'), { a: 3 });
});

test('extractJsonObject rejects text without JSON', () => {
  assert.throws(() => extractJsonObject('no object here'), /did not contain a JSON object/);
});

test('validateAnalysis accepts the required shape', () => {
  const result = validateAnalysis(VALID);
  assert.equal(result.ok, true);
  assert.equal(result.value.brute_force_python, VALID.brute_force_python);
  assert.equal(result.value.generator_python, VALID.generator_python);
});

test('validateAnalysis rejects missing fields', () => {
  const result = validateAnalysis({});
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /brute_force_python/);
  assert.match(result.errors.join(' '), /generator_python/);
});

test('validateAnalysis rejects a generator without gen(seed, size)', () => {
  const result = validateAnalysis({
    ...VALID,
    generator_python: 'def generate(seed, size):\n    return ""\n',
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /gen\(seed, size\)/);
});

test('validateAnalysis rejects file, OS and network access in generated code', () => {
  for (const code of [
    'import os\nprint(os.listdir("/tmp"))\n',
    'f = open("/tmp/x", "w")\n',
    'import subprocess\nsubprocess.run(["ls"])\n',
    'eval("1+1")\n',
    'import js\n',
    'import builtins\nbuiltins.counter = 1\n',
  ]) {
    const result = validateAnalysis({ ...VALID, brute_force_python: code });
    assert.equal(result.ok, false, code);
    assert.match(result.errors.join(' '), /not allowed/);
  }
});

test('validateAnalysis allows normal stdlib imports without sys', () => {
  const result = validateAnalysis({
    ...VALID,
    brute_force_python:
      'import math, itertools, collections, heapq, bisect, random, re\nprint(1)\n',
  });
  assert.equal(result.ok, true);
});

test('validateAnalysis rejects markdown-fenced code', () => {
  const result = validateAnalysis({
    ...VALID,
    brute_force_python: '```python\nprint(1)\n```',
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /markdown code block/);
});

test('validateAnalysis rejects non-objects', () => {
  assert.equal(validateAnalysis(null).ok, false);
  assert.equal(validateAnalysis([]).ok, false);
  assert.equal(validateAnalysis('{}').ok, false);
});

test('parseAnalysis reports invalid JSON without throwing', () => {
  const result = parseAnalysis('totally not json');
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /JSON/);
});

test('validateHints accepts the three required hints', () => {
  const result = validateHints(VALID_HINTS);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, VALID_HINTS);
});

test('validateHints rejects missing, empty and oversized hints', () => {
  const missing = validateHints({ special_input: 'x' });
  assert.equal(missing.ok, false);
  assert.match(missing.errors.join(' '), /flawed_idea/);
  assert.match(missing.errors.join(' '), /line_to_look_at/);

  const empty = validateHints({ ...VALID_HINTS, flawed_idea: '   ' });
  assert.equal(empty.ok, false);
  assert.match(empty.errors.join(' '), /non-empty/);

  const oversized = validateHints({ ...VALID_HINTS, special_input: 'x'.repeat(2000) });
  assert.equal(oversized.ok, false);
  assert.match(oversized.errors.join(' '), /longer than/);
});

test('validateHints rejects markdown code blocks', () => {
  const result = validateHints({
    ...VALID_HINTS,
    line_to_look_at: '```python\nprint(sum(...))\n```',
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /backticks/);
});

test('validateHints rejects code-like lines and assignments', () => {
  const injections = [
    { field: 'special_input', value: 'Try `x` in the failing case.' },
    { field: 'flawed_idea', value: 'def solve():\n    return 1' },
    { field: 'line_to_look_at', value: 'for i in range(3):\n    print(i)' },
    { field: 'special_input', value: 'Set x = 1 before continuing.' },
    { field: 'flawed_idea', value: 'return corrected_code' },
  ];

  for (const { field, value } of injections) {
    const result = validateHints({ ...VALID_HINTS, [field]: value });
    assert.equal(result.ok, false, value);
  }
});

test('parseHints parses fenced JSON and rejects non-objects', () => {
  const parsed = parseHints('```json\n' + JSON.stringify(VALID_HINTS) + '\n```');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.special_input, VALID_HINTS.special_input);

  const bad = parseHints('[]');
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(' '), /JSON object/);
});
