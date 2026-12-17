import test from 'node:test';
import assert from 'node:assert/strict';
import { getMetrics, resetMetrics, trackAPICall, trackToolUsage, addHistory } from '../src/shared/utils/metrics.ts';

test('dashboard counters and history withstand storage errors', () => {
  let saved = null;
  globalThis.window = {};
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => saved,
    setItem: (_, value) => { saved = value; },
    removeItem: () => { saved = null; },
  } });
  trackAPICall('Gemini');
  trackToolUsage('maps');
  addHistory('maps', 'scan', 'example');
  assert.equal(getMetrics().api_calls.Gemini, 1);
  assert.equal(getMetrics().history.length, 1);
  resetMetrics();
  assert.equal(getMetrics().api_calls.Gemini, 0);
  assert.equal(getMetrics().tool_usage.maps, 0);
  assert.deepEqual(getMetrics().history, []);
  saved = '{"history":[null,{}],"api_calls":{"Gemini":4,"Custom":-1},"files_exported":"2"}';
  assert.deepEqual(getMetrics().history, []);
  assert.equal(getMetrics().api_calls.Gemini, 4);
  assert.equal(getMetrics().api_calls.Custom, 0);
  assert.equal(getMetrics().files_exported, 0);
  saved = '{';
  assert.equal(getMetrics().api_calls.Gemini, 0);
  Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('blocked'); } });
  assert.doesNotThrow(() => trackToolUsage('maps'));
});
