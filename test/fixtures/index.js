import { readFileSync } from 'node:fs';

/** Fixture solutions for the three saved problems in src/lib/savedExamples.js. */
const DEFINITIONS = [
  {
    file: 'subarray-sum-correct-prefix.py',
    exampleId: 'subarray-sum',
    expected: 'correct',
    note: 'Prefix sums, query before recording',
  },
  {
    file: 'subarray-sum-correct-bruteforce.py',
    exampleId: 'subarray-sum',
    expected: 'correct',
    note: 'All start/end pairs, recomputed from scratch',
  },
  {
    file: 'subarray-sum-bug-record-first.py',
    exampleId: 'subarray-sum',
    expected: 'buggy',
    note: 'Records the current prefix before querying it',
  },
  {
    file: 'subarray-sum-bug-empty-prefix-per-element.py',
    exampleId: 'subarray-sum',
    expected: 'buggy',
    note: 'Counts the empty prefix once per element when k is zero',
  },
  {
    file: 'inversions-correct.py',
    exampleId: 'inversions',
    expected: 'correct',
    note: 'Every pair with the smaller index first',
  },
  {
    file: 'inversions-bug-lexicographic.py',
    exampleId: 'inversions',
    expected: 'buggy',
    note: 'Compares values as strings instead of integers',
  },
  {
    file: 'inversions-bug-positive-only.py',
    exampleId: 'inversions',
    expected: 'buggy',
    note: 'Skips inversions whose larger value is not positive',
  },
  {
    file: 'distinct-substring-correct.py',
    exampleId: 'distinct-substring',
    expected: 'correct',
    note: 'Sliding window, left edge moves past the repeat',
  },
  {
    file: 'distinct-substring-bug-off-by-one.py',
    exampleId: 'distinct-substring',
    expected: 'buggy',
    note: 'Leaves the repeated character inside the window',
  },
  {
    file: 'distinct-substring-bug-strict-repeat.py',
    exampleId: 'distinct-substring',
    expected: 'buggy',
    note: 'Uses a strict comparison when moving the left edge',
  },
  {
    file: 'distinct-substring-bug-ignore-repeats.py',
    exampleId: 'distinct-substring',
    expected: 'buggy',
    note: 'Counts every character instead of a unique window',
  },
  {
    file: 'distinct-substring-bug-globally-unique.py',
    exampleId: 'distinct-substring',
    expected: 'buggy',
    note: 'Counts characters that occur once in the whole string',
  },
];

export const FIXTURES = DEFINITIONS.map((definition) => ({
  ...definition,
  code: readFileSync(new URL(`./${definition.file}`, import.meta.url), 'utf8'),
}));

export const BUGGY_FIXTURES = FIXTURES.filter((fixture) => fixture.expected === 'buggy');
export const CORRECT_FIXTURES = FIXTURES.filter((fixture) => fixture.expected === 'correct');
