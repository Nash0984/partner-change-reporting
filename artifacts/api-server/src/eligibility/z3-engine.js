// Bounded worker-thread runner for the live Z3 SMT solver.
// Ported from jawn_the_younger's src/rules/z3Engine.js, supporting both source execution
// (tsx / node) and bundled dist/index.mjs execution.
import { Worker } from 'node:worker_threads';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

let active = 0;
const queue = [];
const MAX_QUEUE = 32;
const SOLVER_TIMEOUT_MS = 15000;

function resolveWorkerUrl() {
  const candidates = [
    new URL('./z3-worker.js', import.meta.url),
    new URL('./z3-worker.mjs', import.meta.url),
    new URL('./eligibility/z3-worker.js', import.meta.url),
  ];
  for (const url of candidates) {
    try {
      if (fs.existsSync(fileURLToPath(url))) return url;
    } catch {
      // Try next candidate
    }
  }
  return candidates[0];
}

function pump() {
  while (active < 2 && queue.length) {
    const { job, resolve, reject } = queue.shift();
    active++;
    const worker = new Worker(resolveWorkerUrl(), {
      workerData: job,
      execArgv: [],
    });
    let finished = false;
    let result;
    const finish = (error, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      worker.terminate().finally(() => {
        active--;
        pump();
      });
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(
      () => finish(Object.assign(new Error('The Z3 rules solver timed out.'), { code: 'solver_timeout' })),
      SOLVER_TIMEOUT_MS,
    );
    worker.once('message', (value) => {
      result = value;
    });
    worker.once('error', (err) =>
      finish(Object.assign(new Error(err?.message || 'The Z3 rules solver is unavailable.'), { code: 'solver_unavailable' })),
    );
    worker.once('exit', () => {
      if (!finished) {
        finish(
          result ? null : Object.assign(new Error('The Z3 rules solver exited without a result.'), { code: 'solver_unavailable' }),
          result,
        );
      }
    });
  }
}

export function runZ3(job) {
  if (queue.length >= MAX_QUEUE) {
    return Promise.reject(Object.assign(new Error('The Z3 rules solver is busy.'), { code: 'solver_busy' }));
  }
  return new Promise((resolve, reject) => {
    queue.push({ job, resolve, reject });
    pump();
  });
}
