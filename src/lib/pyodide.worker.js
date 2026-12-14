// Pyodide runs inside this module worker. The main thread kills the whole
// worker on timeout, so nothing here needs to interrupt Python itself.
const PYODIDE_VERSION = '0.29.5';
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

const PY_SETUP = `
import io, json, sys, traceback

_ORIG_STDIN = sys.stdin
_ORIG_STDOUT = sys.stdout
_ORIG_STDERR = sys.stderr


def _bmc_run_case(code, input_text):
    """Exec one solution in a fresh __main__ namespace with captured stdio."""
    sys.stdin = io.StringIO(input_text)
    out = io.StringIO()
    err = io.StringIO()
    sys.stdout = out
    sys.stderr = err
    error = None
    try:
        namespace = {"__name__": "__main__"}
        exec(compile(code, "<solution>", "exec"), namespace)
    except BaseException as exc:
        try:
            error = "".join(traceback.format_exception_only(type(exc), exc)).strip()
        except BaseException:
            error = type(exc).__name__
    finally:
        sys.stdin = _ORIG_STDIN
        sys.stdout = _ORIG_STDOUT
        sys.stderr = _ORIG_STDERR
    return json.dumps({
        "stdout": out.getvalue(),
        "stderr": err.getvalue(),
        "error": error,
    })


def _bmc_generate(generator_code, seed, size):
    """Exec generator.py and call gen(seed, size), returning stdin text."""
    namespace = {"__name__": "__bmc_generator__"}
    exec(compile(generator_code, "<generator>", "exec"), namespace)
    gen = namespace.get("gen")
    if not callable(gen):
        raise ValueError("generator.py must define a callable gen(seed, size)")
    value = gen(int(seed), int(size))
    if not isinstance(value, str):
        raise ValueError("gen(seed, size) must return a string, got " + type(value).__name__)
    if len(value) > 100000:
        raise ValueError("gen(seed, size) returned more than 100000 characters")
    return value
`;

let pyodidePromise = null;
let runCase = null;
let generate = null;

async function ensurePyodide() {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      const mod = await import(/* @vite-ignore */ `${PYODIDE_BASE}pyodide.mjs`);
      const pyodide = await mod.loadPyodide({ indexURL: PYODIDE_BASE });
      pyodide.runPython(PY_SETUP);
      runCase = pyodide.globals.get('_bmc_run_case');
      generate = pyodide.globals.get('_bmc_generate');
      return pyodide;
    })();
    pyodidePromise.catch(() => {
      pyodidePromise = null;
    });
  }
  return pyodidePromise;
}

function cleanError(error) {
  const message = error?.message || String(error);
  return message.length > 4000 ? `${message.slice(0, 4000)}...` : message;
}

self.onmessage = async (event) => {
  const { id, type } = event.data || {};
  if (!id) return;

  try {
    await ensurePyodide();

    if (type === 'init') {
      self.postMessage({ id, ok: true, result: null });
      return;
    }

    if (type === 'run') {
      const raw = runCase(String(event.data.code ?? ''), String(event.data.input ?? ''));
      self.postMessage({ id, ok: true, result: JSON.parse(raw) });
      return;
    }

    if (type === 'generate') {
      const input = generate(
        String(event.data.generatorCode ?? ''),
        Number(event.data.seed),
        Number(event.data.size),
      );
      self.postMessage({ id, ok: true, result: { input } });
      return;
    }

    throw new Error(`Unknown worker request type: ${type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: cleanError(error) });
  }
};
