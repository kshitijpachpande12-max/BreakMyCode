import test from 'node:test';
import assert from 'node:assert/strict';
import { compareOutputs, tokenize } from '../src/lib/compare.js';

test('tokenize collapses whitespace and trims', () => {
  assert.deepEqual(tokenize(' 1  2\n3\t4 \n'), ['1', '2', '3', '4']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize('   \n\t '), []);
});

test('equal outputs with different whitespace compare equal', () => {
  assert.equal(compareOutputs('1 2\n3\n', '1\t2 3').equal, true);
});

test('multi-line output compares token by token', () => {
  assert.equal(compareOutputs('a\nb\nc\n', 'a b c').equal, true);
});

test('reports the first different token', () => {
  const result = compareOutputs('1 2 3', '1 9 3');
  assert.equal(result.equal, false);
  assert.deepEqual(result.firstDiff, {
    index: 1,
    expected: '2',
    actual: '9',
    expectedTokens: 3,
    actualTokens: 3,
  });
});

test('missing token is a mismatch', () => {
  const result = compareOutputs('1 2 3', '1 2');
  assert.equal(result.equal, false);
  assert.equal(result.firstDiff.index, 2);
  assert.equal(result.firstDiff.expected, '3');
  assert.equal(result.firstDiff.actual, null);
});

test('extra token is a mismatch', () => {
  const result = compareOutputs('1 2', '1 2 3');
  assert.equal(result.equal, false);
  assert.equal(result.firstDiff.index, 2);
  assert.equal(result.firstDiff.expected, null);
  assert.equal(result.firstDiff.actual, '3');
});

test('empty output equals empty expected', () => {
  assert.equal(compareOutputs('', ' \n').equal, true);
});

test('empty expected does not equal non-empty output', () => {
  assert.equal(compareOutputs('', '0').equal, false);
});

test('comparison is case-sensitive', () => {
  assert.equal(compareOutputs('YES', 'yes').equal, false);
});
