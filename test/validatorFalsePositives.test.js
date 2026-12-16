import assert from 'node:assert/strict';
import test from 'node:test';
import { blockedCodeReason, validateHints } from '../shared/schema.js';

const VALID_HINTS = {
  special_input: 'The input includes a boundary case that the code does not separate from the normal path.',
  flawed_idea: 'The code assumes the window can only shrink once and misses the repeated boundary.',
  line_to_look_at: 'Look at the line that updates the left edge when a repeat is found.',
};

test('hint prose with capitalized For/If and equals comparisons is accepted', () => {
  assert.equal(
    validateHints({
      ...VALID_HINTS,
      special_input: 'For this input, the two equal values sit next to each other.',
    }).ok,
    true,
  );
  assert.equal(
    validateHints({
      ...VALID_HINTS,
      special_input: 'If you trace the loop on this input, the count goes wrong.',
    }).ok,
    true,
  );
  assert.equal(
    validateHints({
      ...VALID_HINTS,
      special_input: 'Notice the case where the sum is >= the target value.',
    }).ok,
    true,
  );
});

test('code-style hint lines and assignments are still rejected', () => {
  assert.equal(validateHints({ ...VALID_HINTS, special_input: 'for x in arr:' }).ok, false);
  assert.equal(validateHints({ ...VALID_HINTS, special_input: 'return total' }).ok, false);
  assert.equal(validateHints({ ...VALID_HINTS, special_input: 'total = total + 1' }).ok, false);
});

test('blocked code scan ignores comments, strings and safe names', () => {
  assert.equal(blockedCodeReason('print("OS")\n'), '');
  assert.equal(blockedCodeReason('# check sys edge\nprint(1)\n'), '');
  assert.equal(blockedCodeReason('def solve(os):\n    return os\n'), '');
  assert.equal(blockedCodeReason('import re\nre.compile("a")\n'), '');
});

test('real dangerous code tokens are still blocked', () => {
  for (const code of [
    'import os\n',
    'import sys\n',
    'from os import path\n',
    'os.system("x")\n',
    'import js\n',
    'from js import x\n',
    '__import__("os")\n',
    'open("f")\n',
    'eval("1")\n',
    'exec("1")\n',
  ]) {
    assert.notEqual(blockedCodeReason(code), '', code);
  }
});
