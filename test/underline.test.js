import test from 'node:test';
import assert from 'node:assert/strict';
import { underlineTarget } from '../src/lib/underline.js';

test('underlineTarget points at a real code line', () => {
  assert.deepEqual(underlineTarget(['first', '    second', ''], 2), {
    line: 2,
    text: '    second',
  });
});

test('underlineTarget ignores blank and out-of-range lines', () => {
  assert.equal(underlineTarget(['first', '', ''], 2), null);
  assert.equal(underlineTarget(['first', '   ', ''], 2), null);
  assert.equal(underlineTarget(['first'], 2), null);
  assert.equal(underlineTarget(['first'], 0), null);
  assert.equal(underlineTarget(['first'], 1.5), null);
});
