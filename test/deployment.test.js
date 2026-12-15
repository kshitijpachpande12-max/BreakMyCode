import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('Vercel gives the analyze function a 60 second budget', async () => {
  const raw = await readFile(new URL('../vercel.json', import.meta.url), 'utf8');
  const config = JSON.parse(raw);
  assert.equal(config.functions['api/analyze.js'].maxDuration, 60);
});
