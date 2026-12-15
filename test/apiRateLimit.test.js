import assert from 'node:assert/strict';
import test from 'node:test';
import { createIpRateLimiter } from '../api/analyze.js';

test('per-IP limiter blocks bursts and resets after the window', () => {
  const check = createIpRateLimiter({ limit: 2, windowMs: 60000 });
  const now = 1000;

  assert.deepEqual(check('1.2.3.4', now), {
    allowed: true,
    remaining: 1,
    retryAfterSeconds: 60,
  });
  assert.deepEqual(check('1.2.3.4', now), {
    allowed: true,
    remaining: 0,
    retryAfterSeconds: 60,
  });
  assert.equal(check('1.2.3.4', now).allowed, false);

  assert.equal(check('5.6.7.8', now).allowed, true);
  assert.equal(check('1.2.3.4', now + 60000).allowed, true);
});
