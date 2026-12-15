import { spawn, spawnSync } from 'node:child_process';

/**
 * Node test double for the browser's Pyodide worker. It runs real Python in
 * one isolated CPython process per fixture, with a fresh namespace, captured
 * stdio and a per-request timeout. It implements the same narrow interface
 * used by runAnalysis (run/generate), so the production loop is unchanged.
 */
export const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

const DRIVER = String.raw`
import io, json, random, sys, traceback

_MAX_CAPTURED_OUTPUT = 100 * 1024
_ORIG_STDIN = sys.stdin
_ORIG_STDOUT = sys.__stdout__
_ORIG_STDERR = sys.__stderr__

class _Capture(io.StringIO):
    def __init__(self, budget):
        super().__init__()
        self.budget = budget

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

def _reset():
    random.seed(0)

def _run_case(code, input_text):
    _reset()
    sys.stdin = io.StringIO(input_text)
    budget = {"used": 0, "truncated": False}
    out, err = _Capture(budget), _Capture(budget)
    sys.stdout, sys.stderr = out, err
    error = None
    try:
        exec(compile(code, "<solution>", "exec"), {"__name__": "__main__"})
    except BaseException as exc:
        error = "".join(traceback.format_exception_only(type(exc), exc)).strip()
    finally:
        sys.stdin, sys.stdout, sys.stderr = _ORIG_STDIN, _ORIG_STDOUT, _ORIG_STDERR
    return {
        "stdout": out.getvalue(),
        "stderr": err.getvalue(),
        "error": error,
        "too_much_output": budget["truncated"],
    }

def _generate_case(code, seed, size):
    _reset()
    namespace = {"__name__": "__bmc_generator__"}
    exec(compile(code, "<generator>", "exec"), namespace)
    gen = namespace.get("gen")
    if not callable(gen):
        raise ValueError("generator must define a callable gen(seed, size)")
    value = gen(int(seed), int(size))
    if not isinstance(value, str):
        raise ValueError("gen(seed, size) must return a string")
    return {"input": value}

for line in _ORIG_STDIN:
    try:
        message = json.loads(line)
        kind = message.get("type")
        if kind == "run":
            result = _run_case(message["code"], message.get("input", ""))
        elif kind == "generate":
            result = _generate_case(message["code"], message["seed"], message["size"])
        else:
            raise ValueError("unknown request type: " + str(kind))
        reply = {"ok": True, "result": result}
    except BaseException as exc:
        reply = {"ok": False, "error": str(exc)}
    _ORIG_STDOUT.write(json.dumps(reply) + "\n")
    _ORIG_STDOUT.flush()
`;

export function pythonAvailable() {
  const result = spawnSync(PYTHON, ['--version'], { encoding: 'utf8', timeout: 5000 });
  return !result.error && result.status === 0;
}

export class CPythonRunner {
  constructor({ timeoutMs = 2000 } = {}) {
    this.timeoutMs = timeoutMs;
    this.child = null;
    this.buffer = '';
    this.pending = null;
    this.stderr = '';
    this._tail = Promise.resolve();
  }

  init() {
    return this._enqueue(() => this._spawn());
  }

  run(code, input) {
    return this._enqueue(() => this._send({ type: 'run', code, input }));
  }

  generate(code, seed, size) {
    return this._enqueue(() => this._send({ type: 'generate', code, seed, size }));
  }

  dispose() {
    if (this.child) this.child.kill();
    this.child = null;
    this.pending = null;
  }

  _enqueue(task) {
    const result = this._tail.then(task, task);
    this._tail = result.catch(() => {});
    return result;
  }

  _spawn() {
    if (this.child) return;
    const child = spawn(PYTHON, ['-I', '-u', '-c', DRIVER], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let index = this.buffer.indexOf('\n');
      while (index !== -1) {
        const line = this.buffer.slice(0, index);
        this.buffer = this.buffer.slice(index + 1);
        this._handleLine(line);
        index = this.buffer.indexOf('\n');
      }
    });
    child.stderr.on('data', (chunk) => {
      this.stderr += chunk;
    });
    child.on('exit', () => {
      if (this.child !== child) return;
      this.child = null;
      if (this.pending) {
        const { reject, timer } = this.pending;
        clearTimeout(timer);
        this.pending = null;
        reject(new Error(`Python exited before replying. ${this.stderr.slice(-500)}`));
      }
    });
    this.child = child;
    this.buffer = '';
    this.stderr = '';
  }

  _send(message) {
    const child = this.child;
    if (!child || child.exitCode !== null) {
      throw new Error('The CPython runner is not ready.');
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.timer !== timer) return;
        this.pending = null;
        child.kill();
        this.child = null;
        reject(new Error(`Python did not finish within ${this.timeoutMs}ms.`));
      }, this.timeoutMs);
      this.pending = { resolve, reject, timer };
      try {
        child.stdin.write(`${JSON.stringify(message)}\n`);
      } catch (error) {
        clearTimeout(timer);
        this.pending = null;
        reject(error);
      }
    });
  }

  _handleLine(line) {
    const pending = this.pending;
    if (!pending || !line.trim()) return;
    clearTimeout(pending.timer);
    this.pending = null;
    let reply;
    try {
      reply = JSON.parse(line);
    } catch {
      pending.reject(new Error('The Python runner sent an unreadable result.'));
      return;
    }
    if (reply.ok) pending.resolve(reply.result);
    else pending.reject(new Error(reply.error || 'Python execution failed.'));
  }
}
