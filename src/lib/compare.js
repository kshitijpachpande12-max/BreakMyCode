/** Whitespace-separated token comparison, as required for stdin/stdout judging. */
export function tokenize(text) {
  const trimmed = String(text ?? '').trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

export function compareOutputs(expected, actual) {
  const expectedTokens = tokenize(expected);
  const actualTokens = tokenize(actual);
  const length = Math.max(expectedTokens.length, actualTokens.length);

  for (let i = 0; i < length; i += 1) {
    if (expectedTokens[i] !== actualTokens[i]) {
      return {
        equal: false,
        firstDiff: {
          index: i,
          expected: expectedTokens[i] ?? null,
          actual: actualTokens[i] ?? null,
          expectedTokens: expectedTokens.length,
          actualTokens: actualTokens.length,
        },
      };
    }
  }

  return { equal: true, firstDiff: null };
}
