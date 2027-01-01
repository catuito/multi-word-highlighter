'use strict';

const path = require('path');
const { Worker } = require('worker_threads');

/** @typedef {import('./models').HighlightItem} HighlightItem */
/** @typedef {import('./models').MatchResult} MatchResult */

const DEFAULT_TIMEOUT_MS = 1000;

/**
 * Runs regular expressions in a worker thread. JavaScript cannot interrupt a
 * running RegExp, so terminating the thread is the only way to stop a pattern
 * with catastrophic backtracking without freezing the extension host.
 */
class RegexRunner {
  /**
   * @param {number} [timeoutMs=DEFAULT_TIMEOUT_MS]
   */
  constructor(timeoutMs = DEFAULT_TIMEOUT_MS) {
    this.timeoutMs = timeoutMs;
    /** @type {Worker | undefined} */
    this.worker = undefined;
    /** @type {Promise<unknown>} */
    this.ready = Promise.resolve();
    this.disposed = false;
  }

  /**
   * Callers must wait for the previous call to settle before calling again.
   *
   * @param {string} text
   * @param {Pick<HighlightItem, 'pattern' | 'caseSensitive' | 'isRegex'>} item
   * @param {number} maxMatches
   * @returns {Promise<MatchResult & { timedOut?: boolean }>}
   */
  run(text, item, maxMatches) {
    if (this.disposed) {
      return Promise.resolve({ matches: [], truncated: false, error: 'disposed' });
    }

    const worker = this.worker ?? this.startWorker();

    return new Promise((resolve) => {
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      let settled = false;

      /** @param {MatchResult & { timedOut?: boolean }} result */
      const finish = (result) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        worker.off('message', finish);
        worker.off('error', onError);
        worker.off('exit', onExit);
        resolve(result);
      };
      /** @param {string} error */
      const fail = (error, timedOut = false) => {
        this.stopWorker(worker);
        finish({ matches: [], truncated: false, error, timedOut });
      };
      /** @param {Error} err */
      const onError = (err) => fail(err.message);
      const onExit = () => fail('検索処理が終了しました。');

      worker.on('message', finish);
      worker.on('error', onError);
      worker.on('exit', onExit);
      worker.postMessage({
        text,
        item: {
          pattern: item.pattern,
          caseSensitive: item.caseSensitive,
          isRegex: item.isRegex,
        },
        maxMatches,
      });

      // Worker startup time must not count against the pattern.
      this.ready.then(() => {
        if (!settled) {
          timer = setTimeout(
            () => fail('検索に時間がかかりすぎるため中断しました（OFF→ONで再試行）', true),
            this.timeoutMs
          );
        }
      });
    });
  }

  /**
   * @returns {Worker}
   */
  startWorker() {
    const worker = new Worker(path.join(__dirname, 'matchWorker.js'));
    // Keeps an error raised while idle from becoming an uncaught exception.
    worker.on('error', () => this.stopWorker(worker));
    this.ready = new Promise((resolve) => worker.once('online', resolve));
    this.worker = worker;
    return worker;
  }

  /**
   * @param {Worker} worker
   */
  stopWorker(worker) {
    if (this.worker === worker) {
      this.worker = undefined;
    }
    void worker.terminate();
  }

  dispose() {
    this.disposed = true;
    if (this.worker) {
      this.stopWorker(this.worker);
    }
  }
}

module.exports = {
  RegexRunner,
};
