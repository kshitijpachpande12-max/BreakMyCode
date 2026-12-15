import { compareOutputs } from './compare.js';
import { requestAnalysis as requestAnalysisApi } from './api.js';
import { findFailingCase } from './testLoop.js';

function normalizedInput(input) {
  return String(input).replace(/\r\n/g, '\n');
}

/**
 * Two samples with the same stdin but different expected output cannot both be
 * true. Catching that here avoids asking a model to reconcile the impossible.
 */
export function findContradictorySamples(samples) {
  const seen = new Map();
  const contradictions = [];

  samples.forEach((sample, index) => {
    const key = normalizedInput(sample.input);
    const prior = seen.get(key);
    if (!prior) {
      seen.set(key, { index, output: sample.output });
      return;
    }
    if (!compareOutputs(prior.output, sample.output).equal) {
      contradictions.push({ first: prior.index, second: index });
    }
  });

  return contradictions;
}

export function describeContradictions(contradictions) {
  const pairs = contradictions
    .map((entry) => `Sample ${entry.first + 1} and sample ${entry.second + 1}`)
    .join(', ');
  return `Your samples contradict each other: ${pairs} use the same input but expect different outputs. No program can satisfy both, so I stopped before generating a reference.`;
}

/**
 * Run every sample twice, the second pass in reverse order. Repeated runs catch
 * a reference that tries to remember which sample it is answering (for
 * example, by counting calls) instead of computing from stdin alone.
 */
export async function verifyBruteOnSamples({ runner, bruteForce, samples }) {
  const mismatches = [];
  const order = samples.map((_, index) => index);
  const passes = [order, [...order].reverse()];

  for (let passIndex = 0; passIndex < passes.length; passIndex += 1) {
    for (const index of passes[passIndex]) {
      const sample = samples[index];
      let result;

      try {
        result = await runner.run(bruteForce, sample.input);
      } catch (error) {
        mismatches.push({
          index,
          pass: passIndex + 1,
          expected: sample.output,
          actual: '',
          error: error.message,
          reason: 'timeout or worker failure',
        });
        continue;
      }

      if (result.too_much_output) {
        mismatches.push({
          index,
          pass: passIndex + 1,
          expected: sample.output,
          actual: result.stdout,
          error: 'too much output',
          reason: 'too much output',
        });
        continue;
      }

      if (result.error) {
        mismatches.push({
          index,
          pass: passIndex + 1,
          expected: sample.output,
          actual: result.stdout,
          error: result.error,
          reason: 'runtime error',
        });
        continue;
      }

      const comparison = compareOutputs(sample.output, result.stdout);
      if (!comparison.equal) {
        mismatches.push({
          index,
          pass: passIndex + 1,
          expected: sample.output,
          actual: result.stdout,
          error: null,
          reason: 'wrong output',
          firstDiff: comparison.firstDiff,
        });
      }
    }
  }

  return {
    ok: mismatches.length === 0,
    mismatches,
    sampleCount: samples.length,
    runs: samples.length * passes.length,
  };
}

function feedbackForMismatches(mismatches) {
  return mismatches
    .slice(0, 6)
    .map((mismatch) => {
      const number = mismatch.index + 1;
      const attempt = mismatch.pass === 2 ? ' (repeat run)' : '';
      if (mismatch.error) {
        return `Sample ${number}${attempt}: expected ${JSON.stringify(mismatch.expected)}, but the previous brute force raised: ${mismatch.error}`;
      }
      return `Sample ${number}${attempt}: expected ${JSON.stringify(mismatch.expected)}, but the previous brute force printed ${JSON.stringify(mismatch.actual)}.`;
    })
    .join('\n');
}

/**
 * Full reference-generation flow:
 * ask the model -> verify brute force on the user's samples -> one regeneration
 * if needed -> search generated cases smallest-first.
 */
export async function runAnalysis({
  problem,
  samples,
  solution,
  runner,
  onUpdate = () => {},
  signal,
  requestAnalysis = requestAnalysisApi,
  savedAnalysis = null,
}) {
  const analysisSource = savedAnalysis ? 'saved example' : 'AI-generated';
  const contradictions = findContradictorySamples(samples);
  if (contradictions.length) {
    return {
      status: 'error',
      stage: 'samples',
      message: describeContradictions(contradictions),
      contradictions,
      regenerated: false,
      analysisSource,
    };
  }

  if (savedAnalysis) {
    onUpdate({ message: 'Using the saved example reference — no AI request needed.' });
  } else {
    onUpdate({ message: 'Asking the model for an AI brute force and input generator…' });
  }
  let analysis = savedAnalysis ?? (await requestAnalysis({ problem, samples, solution, signal }));
  let regenerated = false;

  onUpdate({
    message: savedAnalysis
      ? 'Checking the saved example brute force against your sample tests…'
      : 'Checking the AI brute force against your sample tests…',
  });
  let verification = await verifyBruteOnSamples({
    runner,
    bruteForce: analysis.brute_force_python,
    samples,
  });

  if (!verification.ok) {
    if (savedAnalysis) {
      return {
        status: 'error',
        stage: 'samples',
        message:
          'The saved example brute force disagrees with your sample tests, so I stopped rather than test against a reference I cannot trust.',
        verification,
        analysis,
        regenerated: false,
        analysisSource,
      };
    }

    regenerated = true;
    onUpdate({
      message:
        'The AI brute force disagrees with your sample. Asking the model to regenerate it once…',
    });

    let regeneratedAnalysis;
    try {
      regeneratedAnalysis = await requestAnalysis({
        problem,
        samples,
        solution,
        signal,
        feedback: `A previous brute force failed the user's sample tests:\n${feedbackForMismatches(
          verification.mismatches,
        )}\nReturn a corrected brute force and generator.`,
      });
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      return {
        status: 'error',
        stage: 'samples',
        message: `The AI brute force disagreed with your samples, and the one regeneration attempt failed: ${error.message}`,
        verification,
        analysis,
        regenerated: true,
        analysisSource,
      };
    }
    analysis = regeneratedAnalysis;

    onUpdate({ message: 'Re-checking the regenerated brute force against your samples…' });
    verification = await verifyBruteOnSamples({
      runner,
      bruteForce: analysis.brute_force_python,
      samples,
    });

    if (!verification.ok) {
      return {
        status: 'error',
        stage: 'samples',
        message:
          'The AI brute force still disagrees with your samples, so I stopped rather than test against a reference I cannot trust. Check that the sample outputs are correct, or try again for a fresh reference.',
        verification,
        analysis,
        regenerated,
        analysisSource,
      };
    }
  }

  onUpdate({ message: 'Searching for the smallest failing case…' });
  const outcome = await findFailingCase({
    runner,
    bruteForce: analysis.brute_force_python,
    generator: analysis.generator_python,
    solution,
    onProgress: (progress) => onUpdate({ progress }),
    signal,
  });

  return { ...outcome, analysis, verification, regenerated, analysisSource };
}
