/** Shared strict-JSON parsing/validation used by the API and the browser. */

export const LIMITS = {
  problem: 10000,
  solution: 20000,
  sample: 5000,
  feedback: 3000,
  code: 30000,
  maxSamples: 5,
  hint: 1200,
  failingInput: 100000,
  failingOutput: 20000,
  failingError: 4000,
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function looksFenced(code) {
  return /^\s*```/.test(code);
}

const FORBIDDEN_GENERATED_CODE = [
  {
    pattern:
      /\b(?:import|from)\s+(?:os|pathlib|shutil|subprocess|socket|requests|urllib|http|ftplib|pickle|ctypes|tempfile)\b/,
    reason: 'file, OS or network access',
  },
  { pattern: /\bopen\s*\(/, reason: 'file access' },
  {
    pattern: /\b(?:eval|exec|compile|__import__)\s*\(/,
    reason: 'dynamic code execution',
  },
  {
    pattern: /\bpyodide\b|\bimport\s+js\b|\bfrom\s+js\s+import\b/,
    reason: 'Pyodide/JavaScript access',
  },
  {
    pattern: /\b(?:import|from)\s+builtins\b/,
    reason: 'access to global interpreter state',
  },
];

function forbiddenReason(code) {
  for (const rule of FORBIDDEN_GENERATED_CODE) {
    if (rule.pattern.test(code)) return rule.reason;
  }
  return '';
}

/** Parse a JSON object even if the model wrapped it in a markdown fence. */
export function extractJsonObject(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('The model returned an empty response.');
  }

  let cleaned = text.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned
      .replace(/^```[a-zA-Z0-9_-]*\s*/, '')
      .replace(/\s*```$/, '')
      .trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) {
      throw new Error('The model response did not contain a JSON object.');
    }
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      throw new Error('The model response was not valid JSON.');
    }
  }
}

export function validateAnalysis(value) {
  if (!isPlainObject(value)) {
    return { ok: false, errors: ['Expected a JSON object.'] };
  }

  const errors = [];
  const brute = value.brute_force_python;
  const generator = value.generator_python;

  if (typeof brute !== 'string' || !brute.trim()) {
    errors.push('brute_force_python must be a non-empty string.');
  } else if (brute.length > LIMITS.code) {
    errors.push(`brute_force_python is longer than ${LIMITS.code} characters.`);
  } else if (looksFenced(brute)) {
    errors.push('brute_force_python must be raw Python, not a markdown code block.');
  }

  if (typeof generator !== 'string' || !generator.trim()) {
    errors.push('generator_python must be a non-empty string.');
  } else if (generator.length > LIMITS.code) {
    errors.push(`generator_python is longer than ${LIMITS.code} characters.`);
  } else if (looksFenced(generator)) {
    errors.push('generator_python must be raw Python, not a markdown code block.');
  } else if (!/\bdef\s+gen\s*\(/.test(generator)) {
    errors.push('generator_python must define gen(seed, size).');
  }

  if (typeof brute === 'string' && brute.trim() && !looksFenced(brute)) {
    const reason = forbiddenReason(brute);
    if (reason) {
      errors.push(`brute_force_python uses ${reason}, which is not allowed in generated code.`);
    }
  }

  if (typeof generator === 'string' && generator.trim() && !looksFenced(generator)) {
    const reason = forbiddenReason(generator);
    if (reason) {
      errors.push(`generator_python uses ${reason}, which is not allowed in generated code.`);
    }
  }

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    value: {
      brute_force_python: brute,
      generator_python: generator,
      reasoning_summary:
        typeof value.reasoning_summary === 'string' ? value.reasoning_summary.slice(0, 2000) : '',
    },
  };
}

export function parseAnalysis(text) {
  try {
    return validateAnalysis(extractJsonObject(text));
  } catch (error) {
    return { ok: false, errors: [error.message] };
  }
}

export const HINT_FIELDS = ['special_input', 'flawed_idea', 'line_to_look_at'];

export function validateHints(value) {
  if (!isPlainObject(value)) {
    return { ok: false, errors: ['Expected a JSON object.'] };
  }

  const errors = [];
  const hints = {};

  for (const field of HINT_FIELDS) {
    const text = value[field];
    if (typeof text !== 'string' || !text.trim()) {
      errors.push(`${field} must be a non-empty string.`);
      continue;
    }
    if (text.length > LIMITS.hint) {
      errors.push(`${field} is longer than ${LIMITS.hint} characters.`);
      continue;
    }
    if (text.includes('```')) {
      errors.push(`${field} must be plain text, not a markdown code block.`);
      continue;
    }
    hints[field] = text.trim();
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: hints };
}

export function parseHints(text) {
  try {
    return validateHints(extractJsonObject(text));
  } catch (error) {
    return { ok: false, errors: [error.message] };
  }
}
