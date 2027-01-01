'use strict';

const { parentPort } = require('worker_threads');
const { findMatches } = require('./matcher');

parentPort?.on('message', ({ text, item, maxMatches }) => {
  parentPort?.postMessage(findMatches(text, item, maxMatches));
});
