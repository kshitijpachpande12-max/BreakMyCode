const WORKER_URL = new URL('./pyodide.worker.js', import.meta.url);

export class RunnerTimeoutError extends Error {
  constructor(timeoutMs) {
    super(
      `Python did not finish within ${(timeoutMs / 1000).toFixed(1)}s. ` +
        'The Python worker was killed and a fresh one was started.',
    );
    this.name = 'RunnerTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/**
 * Serialized wrapper around the Pyodide worker.
 * One request at a time; every request has a hard timeout. On timeout the
 * worker is terminated (the only reliable way to stop Python) and a new one
 * is created for the next request.
 */
export class PyRunner {
  constructor({ timeoutMs = 2000, initTimeoutMs = 90000 } = {}) {
    this.timeoutMs = timeoutMs;
    this.initTimeoutMs = initTimeoutMs;
    this._worker = null;
    this._ready = false;
    this._pending = null;
    this._timer = null;
    this._seq = 0;
    this._tail = Promise.resolve();
    this._disposed = false;
  }

  init() {
    return this._enqueue(() => this._ensure());
  }

  run(code, input) {
    return this._enqueue(async () => {
      await this._ensure();
      return this._send('run', { code, input }, this.timeoutMs);
    });
  }

  generate(generatorCode, seed, size) {
    return this._enqueue(async () => {
      await this._ensure();
      return this._send('generate', { generatorCode, seed, size }, this.timeoutMs);
    });
  }

  dispose() {
    this._disposed = true;
    const worker = this._worker;
    this._dropWorker(worker, new Error('The run was cancelled.'));
  }

  _enqueue(task) {
    const result = this._tail.then(task, task);
    this._tail = result.catch(() => {});
    return result;
  }

  async _ensure() {
    if (this._disposed) throw new Error('The runner was disposed.');
    if (!this._worker) this._spawn();
    if (!this._ready) {
      try {
        await this._send('init', {}, this.initTimeoutMs);
        this._ready = true;
      } catch (error) {
        this._dropWorker(this._worker, error);
        throw error;
      }
    }
  }

  _spawn() {
    const worker = new Worker(WORKER_URL, { type: 'module' });
    this._worker = worker;
    this._ready = false;

    worker.onmessage = (event) => this._handleMessage(worker, event.data);
    worker.onerror = (event) => {
      const message = event?.message || 'The Python worker failed to load.';
      this._dropWorker(worker, new Error(message));
    };
    worker.onmessageerror = () => {
      this._dropWorker(worker, new Error('The Python worker sent an unreadable message.'));
    };
  }

  _send(type, payload, timeoutMs) {
    if (this._disposed) return Promise.reject(new Error('The runner was disposed.'));
    const worker = this._worker;
    if (!worker) return Promise.reject(new Error('The Python worker is not running.'));

    const id = ++this._seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this._pending?.id !== id) return;
        this._pending = null;
        this._timer = null;
        this._dropWorker(worker);
        reject(new RunnerTimeoutError(timeoutMs));
      }, timeoutMs);

      this._timer = timer;
      this._pending = { id, worker, resolve, reject };
      worker.postMessage({ id, type, ...payload });
    });
  }

  _handleMessage(worker, msg) {
    const pending = this._pending;
    if (!pending || worker !== this._worker || msg?.id !== pending.id) return;

    clearTimeout(this._timer);
    this._timer = null;
    this._pending = null;

    if (msg.ok) pending.resolve(msg.result);
    else pending.reject(new Error(msg.error || 'Python execution failed.'));
  }

  _dropWorker(worker, pendingError) {
    if (worker && this._worker === worker) {
      this._worker = null;
      this._ready = false;
    }
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    }

    const pending = this._pending;
    if (pending && (!worker || pending.worker === worker)) {
      clearTimeout(this._timer);
      this._timer = null;
      this._pending = null;
      pending.reject(pendingError || new Error('The Python worker stopped unexpectedly.'));
    }
  }
}
