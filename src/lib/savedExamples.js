/** Saved reference analyses for the three built-in examples. */

const BN = String.fromCharCode(92) + 'n';
const py = (...lines) => `${lines.join('\n')}\n`;

export const SAVED_EXAMPLES = [
  {
    id: 'subarray-sum',
    label: 'Subarray sum · bug',
    shouldFail: true,
    problem:
      'The first line contains two integers n and k (1 <= n <= 100000, -100000 <= k <= 100000). The second line contains n integers a_i (-1000 <= a_i <= 1000). Print how many contiguous subarrays have sum exactly k. Duplicates and negative values are allowed, and k may be zero.',
    solution: py(
      'import sys',
      'data = list(map(int, sys.stdin.read().split()))',
      'n, k = data[0], data[1]',
      'a = data[2:2 + n]',
      'prefix = 0',
      'seen = {0: 1}',
      'answer = 0',
      'for value in a:',
      '    prefix += value',
      '    seen[prefix] = seen.get(prefix, 0) + 1',
      '    answer += seen.get(prefix - k, 0)',
      'print(answer)',
    ),
    samples: [
      { input: '5 3\n1 2 3 0 1\n', output: '3\n' },
      { input: '4 -2\n-1 -1 2 -2\n', output: '3\n' },
    ],
    analysis: {
      brute_force_python: py(
        'import sys',
        'data = list(map(int, sys.stdin.read().split()))',
        'n = data[0]',
        'k = data[1]',
        'a = data[2:2 + n]',
        'answer = 0',
        'for i in range(n):',
        '    total = 0',
        '    for j in range(i, n):',
        '        total += a[j]',
        '        if total == k:',
        '            answer += 1',
        'print(answer)',
      ),
      generator_python: py(
        'def gen(seed, size):',
        '    vals = [((seed * 3 + i * 5) % 7) - 3 for i in range(size)]',
        '    k = (seed % 3) - 1',
        '    return str(size) + " " + str(k) + "' + BN + '" + " ".join(str(x) for x in vals) + "' + BN + '"',
      ),
      reasoning_summary: '',
    },
    hints: {
      special_input:
        'The smallest failing case has one element, k = 0, and that element is 0. The empty prefix already has sum 0, so this input tests both the starting prefix and the single element.',
      flawed_idea:
        'The code records the current prefix as if it were an earlier prefix before it asks how many matching earlier prefixes exist. On this input, one valid subarray is counted twice.',
      line_to_look_at:
        'Line 10: `    seen[prefix] = seen.get(prefix, 0) + 1` — trace what the next line can see at that moment.',
    },
  },
  {
    id: 'inversions',
    label: 'Inversions · correct',
    shouldFail: false,
    problem:
      'The first line contains an integer n (1 <= n <= 100000). The second line contains n integers a_i (-10^9 <= a_i <= 10^9). Print the number of pairs (i, j) with i < j and a_i > a_j. Equal values do not count.',
    solution: py(
      'import sys',
      'data = list(map(int, sys.stdin.read().split()))',
      'n = data[0]',
      'a = data[1:1 + n]',
      'answer = 0',
      'for i in range(n):',
      '    for j in range(i + 1, n):',
      '        if a[i] > a[j]:',
      '            answer += 1',
      'print(answer)',
    ),
    samples: [
      { input: '5\n2 4 1 3 5\n', output: '3\n' },
      { input: '4\n3 3 1 2\n', output: '4\n' },
    ],
    analysis: {
      brute_force_python: py(
        'import sys',
        'data = list(map(int, sys.stdin.read().split()))',
        'n = data[0]',
        'a = data[1:1 + n]',
        'answer = 0',
        'for i in range(n):',
        '    for j in range(i + 1, n):',
        '        if a[i] > a[j]:',
        '            answer += 1',
        'print(answer)',
      ),
      generator_python: py(
        'def gen(seed, size):',
        '    vals = [((seed + i * i * 2) % 7) - 3 for i in range(size)]',
        '    return str(size) + "' + BN + '" + " ".join(str(x) for x in vals) + "' + BN + '"',
      ),
      reasoning_summary: '',
    },
    hints: {
      special_input:
        'No failing input was found for this saved example, so there is no counterexample to explain. The saved reference and the student solution agreed on every generated case.',
      flawed_idea:
        'No flawed idea was exposed by these tests. If a later run finds a failing case, re-check that case against the problem statement before changing any line.',
      line_to_look_at:
        'No line is implicated by this run. Revisit the numbered solution only if a failing case is found.',
    },
  },
  {
    id: 'distinct-substring',
    label: 'Distinct substring · bug',
    shouldFail: true,
    problem:
      'Read one line containing only lowercase letters a, b or c. Its length is between 1 and 100000. Print the length of the longest contiguous substring in which every character appears at most once.',
    solution: py(
      's = input().strip()',
      'last = {}',
      'start = 0',
      'best = 0',
      'for i, ch in enumerate(s):',
      '    if ch in last and last[ch] >= start:',
      '        start = last[ch]',
      '    last[ch] = i',
      '    best = max(best, i - start + 1)',
      'print(best)',
    ),
    samples: [
      { input: 'abc\n', output: '3\n' },
      { input: 'cba\n', output: '3\n' },
    ],
    analysis: {
      brute_force_python: py(
        's = input().strip()',
        'answer = 0',
        'for i in range(len(s)):',
        '    seen = set()',
        '    for j in range(i, len(s)):',
        '        if s[j] in seen:',
        '            break',
        '        seen.add(s[j])',
        '        answer = max(answer, j - i + 1)',
        'print(answer)',
      ),
      generator_python: py(
        'def gen(seed, size):',
        '    alphabet = "abc"',
        '    s = "".join(alphabet[(seed + i) % 3] for i in range(size))',
        '    return s + "' + BN + '"',
      ),
      reasoning_summary: '',
    },
    hints: {
      special_input:
        'The failing string repeats its very first character after three different letters. The shorter samples never bring the left edge and a repeated character back together.',
      flawed_idea:
        'The code moves the left edge to the old position of the repeated character. That position still includes the earlier occurrence, so the measured window is one character too long.',
      line_to_look_at:
        'Line 7: `        start = last[ch]` — trace whether the repeated character itself is still inside the window being measured.',
    },
  },
];
