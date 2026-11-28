'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { scan } = require('./core/scan.cjs');
let cancelled = false;
parentPort.on('message', message => { if (message === 'cancel') cancelled = true; });
scan(workerData.root, {
  ...workerData.options,
  isCancelled: () => cancelled,
  onProgress: progress => parentPort.postMessage({ type: 'progress', progress })
}).then(result => { parentPort.postMessage({ type: 'result', result }); parentPort.close(); })
  .catch(error => { parentPort.postMessage({ type: 'error', error: error.message }); parentPort.close(); });
