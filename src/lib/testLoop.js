import { compareOutputs } from './compare.js';
import { RunnerTimeoutError } from './runner.js';

export const SIZES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const SEEDS_PER_SIZE = 20;
export const MAX_TESTS = SIZES.length * SEEDS_PER_SIZE;

/**
 * (size, seed) pairs in ascending size order. The loop stops at the first
 * failure, so the failing input it reports is the smallest one we tried.
 */
export function buildTestPlan(limit = MAX_TESTS) {
  const plan = [];
  for (const size of SIZES) {
    for (let seed = 0; seed < SEEDS_PER_SIZE; seed += 1) {
      if (plan.length >= limit) return plan;
      plan.push({ size, seed });
    }
  }
  return plan;
}

function abortError() {
  return typeof DOMException !== 'undefined'
    ? new DOMException('Run cancelled.', 'AbortError')
    : Object.assign(new Error('Run cancelled.'), { name: 'AbortError' });
}

/**
 * Generate cases smallest-first, compute expected output with the AI brute
 * force, then run the student's solution. A student timeout or runtime error
 * is a failure. A brute force failure/timeout means we cannot know the
 * expected answer, so that case is skipped.
 */
export async function findFailingCase({
  runner,
  bruteForce,
  generator,
  solution,
  maxTests = MAX_TESTS,
  onProgress,
  signal,
}) {
  const plan = buildTestPlan(maxTests);
  let completed = 0;
  let skipped = 0;
  let passed = 0;

  for (const job of plan) {
    if (signal?.aborted) throw abortError();
    onProgress?.({
      phase: 'generating',
      completed,
      total: plan.length,
      size: job.size,
      seed: job.seed,
    });

    let input;
    try {
      ({ input } = await runner.generate(generator, job.seed, job.size));
    } catch (error) {
      if (error instanceof RunnerTimeoutError) {
        completed += 1;
        skipped += 1;
        continue;
      }
      return {
        status: 'error',
        stage: 'generator',
        error: `The AI-generated input generator failed: ${error.message}`,
        completed,
        total: plan.length,
      };
    }

    if (signal?.aborted) throw abortError();

    let brute;
    try {
      brute = await runner.run(bruteForce, input);
    } catch (error) {
      if (error instanceof RunnerTimeoutError) {
        completed += 1;
        skipped += 1;
        continue;
      }
      return {
        status: 'error',
        stage: 'brute-force',
        error: `The AI-generated brute force could not run: ${error.message}`,
        completed,
        total: plan.length,
      };
    }

    if (brute.too_much_output) {
      return {
        status: 'error',
        stage: 'brute-force',
        error: 'The AI-generated brute force produced too much output on a generated input.',
        input,
        completed,
        total: plan.length,
      };
    }

    if (brute.error) {
      return {
        status: 'error',
        stage: 'brute-force',
        error: `The AI-generated brute force crashed on a generated input: ${brute.error}`,
        input,
        completed,
        total: plan.length,
      };
    }

    if (signal?.aborted) throw abortError();
    onProgress?.({
      phase: 'testing your code',
      completed,
      total: plan.length,
      size: job.size,
      seed: job.seed,
    });

    let actual;
    try {
      actual = await runner.run(solution, input);
    } catch (error) {
      if (error instanceof RunnerTimeoutError) {
        completed += 1;
        return {
          status: 'failed',
          reason: 'timeout',
          input,
          expected: brute.stdout,
          actual: '',
          error: error.message,
          completed,
          total: plan.length,
          skipped,
          job,
        };
      }
      return {
        status: 'error',
        stage: 'your code',
        error: `The Python worker failed while testing your code: ${error.message}`,
        input,
        completed,
        total: plan.length,
      };
    }

    completed += 1;

    if (actual.too_much_output) {
      return {
        status: 'failed',
        reason: 'too much output',
        input,
        expected: brute.stdout,
        actual: actual.stdout,
        stderr: actual.stderr,
        error: 'too much output',
        completed,
        total: plan.length,
        skipped,
        job,
      };
    }

    if (actual.error) {
      return {
        status: 'failed',
        reason: 'runtime error',
        input,
        expected: brute.stdout,
        actual: actual.stdout,
        stderr: actual.stderr,
        error: actual.error,
        completed,
        total: plan.length,
        skipped,
        job,
      };
    }

    const comparison = compareOutputs(brute.stdout, actual.stdout);
    if (!comparison.equal) {
      return {
        status: 'failed',
        reason: 'wrong output',
        input,
        expected: brute.stdout,
        actual: actual.stdout,
        stderr: actual.stderr,
        error: null,
        firstDiff: comparison.firstDiff,
        completed,
        total: plan.length,
        skipped,
        job,
      };
    }

    passed += 1;
    onProgress?.({
      phase: 'passed a case',
      completed,
      total: plan.length,
      size: job.size,
      seed: job.seed,
    });
  }

  return {
    status: passed === 0 ? 'inconclusive' : 'no-failure',
    completed,
    total: plan.length,
    passed,
    skipped,
  };
}
