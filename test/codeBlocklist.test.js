import assert from 'node:assert/strict';
import test from 'node:test';
import { blockedCodeReason } from '../shared/schema.js';
import { blockedCodeInMessage } from '../src/lib/pyodide.worker.js';

const BLOCKED_SAMPLES = [
  ['import js\n', 'import js'],
  ['from js import Something\n', 'from js'],
  ['value = pyodide.globals.get("x")\n', 'pyodide'],
  ['import os\n', 'os import'],
  ['import sys\n', 'sys import'],
  ['from os import path\n', 'os import'],
  ['os.system("x")\n', 'os.'],
  ['import subprocess\n', 'subprocess import'],
  ['import socket\n', 'socket import'],
  ['import importlib\n', 'importlib import'],
  ['x = __import__("math")\n', '__import__'],
  ['f = open("/tmp/x")\n', 'open('],
  ['eval("1")\n', 'eval/exec/compile'],
  ['exec("1")\n', 'eval/exec/compile'],
];

test('every listed token is rejected with a clear UI message', () => {
  for (const [code, token] of BLOCKED_SAMPLES) {
    const reason = blockedCodeReason(code);
    assert.ok(reason.startsWith(token), `${code}: ${reason}`);
    assert.match(reason, /not allowed in this tool/);
  }
});

test('word boundaries avoid false positives in ordinary code', () => {
  assert.equal(blockedCodeReason('cost = 3\npost = cost + 1\nprint(post)\n'), '');
  assert.equal(blockedCodeReason('def gen(seed, size):\n    return str(seed + size)\n'), '');
  assert.equal(blockedCodeReason('print("OS")\n'), '');
  assert.equal(blockedCodeReason('# check sys edge\nprint(1)\n'), '');
  assert.equal(blockedCodeReason('def solve(os):\n    return os\n'), '');
  assert.equal(blockedCodeReason('import re\nre.compile("a")\n'), '');
});

test('the worker guards both run and generate messages', () => {
  assert.match(
    blockedCodeInMessage({ type: 'run', code: 'import sys\nprint(1)' }),
    /not allowed in this tool/,
  );
  assert.match(
    blockedCodeInMessage({ type: 'generate', generatorCode: 'import os\n' }),
    /not allowed in this tool/,
  );
  assert.equal(blockedCodeInMessage({ type: 'init' }), '');
  assert.equal(blockedCodeInMessage({ type: 'run', code: 'print(1)' }), '');
});
