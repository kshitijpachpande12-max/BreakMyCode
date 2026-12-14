/**
 * Hardcoded data for the clearly-labelled `?dev=1` self-test only.
 * It is NOT used during a normal run and it is NOT an LLM result.
 */

export const coreFixture = {
  title: 'Count vowels (misses uppercase)',
  problem: `Read one line containing letters and spaces. Print the number of vowels (a, e, i, o, u) in it, ignoring case.`,
  samples: [{ input: 'abc\n', output: '1\n' }],
  bruteForce: `import sys
s = sys.stdin.readline().strip()
print(sum(1 for ch in s if ch.lower() in "aeiou"))
`,
  generator: `def gen(seed, size):
    # Deterministic. Every fifth seed introduces an uppercase vowel.
    n = max(1, int(size))
    if seed % 5 == 4:
        return "A" + "b" * (n - 1) + "\\n"
    return "bcdxyz"[seed % 6] * n + "\\n"
`,
  solution: `s = input().strip()
print(sum(1 for ch in s if ch in "aeiou"))
`,
};

export const timeoutFixture = {
  title: 'Infinite loop (timeout recovery)',
  bruteForce: `print(0)
`,
  generator: `def gen(seed, size):
    return "x\\n"
`,
  solution: `while True:
    pass
`,
};
