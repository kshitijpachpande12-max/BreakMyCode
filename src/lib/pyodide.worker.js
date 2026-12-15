// Pyodide runs inside this module worker. The main thread kills the whole
// worker on timeout, so nothing here needs to interrupt Python itself.
import { blockedCodeReason } from '../../shared/schema.js';

const PYODIDE_VERSION = '0.29.5';
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

const PY_SETUP = `
import builtins, io, json, os, random, sys, traceback

_MAX_CAPTURED_OUTPUT = 100 * 1024

class _BmcCapture(io.StringIO):
    """StringIO sharing one 100 KB budget across stdout and stderr."""
    def __init__(self, budget):
        super().__init__()
        self.budget = budget

    @property
    def truncated(self):
        return self.budget["truncated"]

    def write(self, text):
        text = str(text)
        budget = self.budget
        if budget["truncated"]:
            return len(text)
        room = max(_MAX_CAPTURED_OUTPUT - budget["used"], 0)
        if len(text) > room:
            super().write(text[:room])
            budget["used"] += room
            budget["truncated"] = True
        else:
            super().write(text)
            budget["used"] += len(text)
        return len(text)

_ORIG_STDIN = sys.stdin
_ORIG_STDOUT = sys.stdout
_ORIG_STDERR = sys.stderr

_BMC_SANDBOX_DIRS = ("/tmp", "/home/pyodide")

def _bmc_fs_paths():
    paths = set()
    for root in _BMC_SANDBOX_DIRS:
        if not os.path.isdir(root):
            continue
        for dirpath, _dirnames, filenames in os.walk(root):
            paths.add(dirpath)
            for name in filenames:
                paths.add(os.path.join(dirpath, name))
    return paths

_BASE_FS = _bmc_fs_paths()
_BASE_ENV = dict(os.environ)
_BASE_BUILTINS = dict(vars(builtins))
_BASE_SYS = dict(vars(sys))
_BASE_MODULES = dict(sys.modules)


def _bmc_restore_module(module, baseline):
    current = vars(module)
    for name in list(current):
        if name not in baseline:
            del current[name]
    current.update(baseline)


def _bmc_reset_state():
    """Keep separate executions from communicating through process state."""
    # Executions share one interpreter. Drop modules imported by the previous
    # run and undefine any attributes it added to builtins/sys, so a solution
    # cannot smuggle a counter or cached answer into the next test case.
    for name in list(sys.modules):
        if name not in _BASE_MODULES:
            del sys.modules[name]
    for name, module in _BASE_MODULES.items():
        sys.modules[name] = module
    _bmc_restore_module(builtins, _BASE_BUILTINS)
    _bmc_restore_module(sys, _BASE_SYS)

    for root in _BMC_SANDBOX_DIRS:
        if not os.path.isdir(root):
            continue
        for dirpath, dirnames, filenames in os.walk(root, topdown=False):
            for name in filenames:
                path = os.path.join(dirpath, name)
                if path not in _BASE_FS:
                    try:
                        os.remove(path)
                    except OSError:
                        pass
            for name in dirnames:
                path = os.path.join(dirpath, name)
                if path not in _BASE_FS:
                    try:
                        os.rmdir(path)
                    except OSError:
                        pass
    os.environ.clear()
    os.environ.update(_BASE_ENV)
    random.seed(0)


def _bmc_run_case(code, input_text):
    """Exec one solution in a fresh __main__ namespace with captured stdio."""
    _bmc_reset_state()
    sys.stdin = io.StringIO(input_text)
    budget = {"used": 0, "truncated": False}
    out = _BmcCapture(budget)
    err = _BmcCapture(budget)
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
    too_much_output = budget["truncated"]
    if too_much_output:
        error = "too much output" if not error else error + "; too much output"
    return json.dumps({
        "stdout": out.getvalue(),
        "stderr": err.getvalue(),
        "error": error,
        "too_much_output": too_much_output,
    })


def _bmc_generate(generator_code, seed, size):
    """Exec generator.py and call gen(seed, size), returning stdin text."""
    _bmc_reset_state()
    namespace = {"__name__": "__bmc_generator__"}
    exec(compile(generator_code, "<generator>", "exec"), namespace)
    gen = namespace.get("gen")
    if not callable(gen):
        raise ValueError("generator.py must define a callable gen(seed, size)")
    value = gen(int(seed), int(size))
    if not isinstance(value, str):
        raise ValueError("gen(seed, size) must return a string, got " + type(value).__name__)
    if len(value) > 100000:
        raise ValueError("gen(seed, size) produced too much output (over 100000 characters)")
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

/** Check code before Pyodide loads and before anything is executed. */
export function blockedCodeInMessage(data) {
  const type = data?.type;
  if (type !== 'run' && type !== 'generate') return '';
  const code = type === 'run' ? data.code : data.generatorCode;
  return blockedCodeReason(typeof code === 'string' ? code : '');
}

if (typeof self !== 'undefined') {
  self.onmessage = async (event) => {
    const { id, type } = event.data || {};
    if (!id) return;

    const blocked = blockedCodeInMessage(event.data);
    if (blocked) {
      self.postMessage({ id, ok: false, error: blocked });
      return;
    }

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
}
