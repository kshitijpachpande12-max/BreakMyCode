import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractJsonObject,
  parseAnalysis,
  validateAnalysis,
} from '../shared/schema.js';

const VALID = {
  brute_force_python: 'import sys\nprint(len(sys.stdin.read().split()))\n',
  generator_python: 'def gen(seed, size):\n    return "a " * size + "\\n"\n',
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

test('validateAnalysis allows normal stdlib imports', () => {
  const result = validateAnalysis({
    ...VALID,
    brute_force_python:
      'import sys, math, itertools, collections, heapq, bisect, random, re\nprint(1)\n',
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
