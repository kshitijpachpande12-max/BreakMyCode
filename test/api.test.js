import assert from 'node:assert/strict';
import test from 'node:test';
import { AI_BUSY_MESSAGE, AI_TIMEOUT_MESSAGE, requestAnalysis } from '../src/lib/api.js';

function mockFetch(response) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args);
    return response;
  };
  return {
    calls,
    restore() {
      globalThis.fetch = originalFetch;
    },
  };
}

test('429 shows the busy message and does not retry automatically', async () => {
  const mock = mockFetch({
    status: 429,
    ok: false,
    json: async () => ({ error: 'rate limited' }),
  });

  try {
    await assert.rejects(
      () =>
        requestAnalysis({
          problem: 'Read x and print x.',
          samples: [{ input: '1\n', output: '1\n' }],
          solution: 'print(input())',
        }),
      (error) => error.status === 429 && error.message === AI_BUSY_MESSAGE,
    );
    assert.equal(mock.calls.length, 1);
  } finally {
    mock.restore();
  }
});

test('504 is not retried automatically either', async () => {
  const mock = mockFetch({
    status: 504,
    ok: false,
    json: async () => ({ error: 'The model took too long to respond.' }),
  });

  try {
    await assert.rejects(
      () =>
        requestAnalysis({
          problem: 'Read x and print x.',
          samples: [{ input: '1\n', output: '1\n' }],
          solution: 'print(input())',
        }),
      (error) => error.status === 504 && error.message === AI_TIMEOUT_MESSAGE,
    );
    assert.equal(mock.calls.length, 1);
  } finally {
    mock.restore();
  }
});

test('a 504 gateway timeout without JSON still shows the timeout message', async () => {
  const mock = mockFetch({
    status: 504,
    ok: false,
    json: async () => {
      throw new Error('no body');
    },
  });

  try {
    await assert.rejects(
      () =>
        requestAnalysis({
          problem: 'Read x and print x.',
          samples: [{ input: '1\n', output: '1\n' }],
          solution: 'print(input())',
        }),
      (error) => error.status === 504 && error.message === AI_TIMEOUT_MESSAGE,
    );
    assert.equal(mock.calls.length, 1);
  } finally {
    mock.restore();
  }
});
