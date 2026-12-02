import test from 'node:test';
import assert from 'node:assert/strict';
import {countItems,trackModule,memorySnapshot} from './memory-stats.mjs';

test('countItems telt rijen in caches per station', () => {
  assert.equal(countItems(new Map([['a', {rows: [1, 2, 3]}], ['b', {rows: [4]}]])), 4);
  assert.equal(countItems([1, 2, 3]), 3);
  assert.equal(countItems({x: [1, 2], y: [3]}), 3);
  assert.equal(countItems(new Map([['a', 1], ['b', 2]])), 2);
  assert.equal(countItems(7), 7);
  assert.equal(countItems(null), 0);
});

test('memorySnapshot toont aangemelde lijsten en geheugen in MB', () => {
  trackModule('proef', () => ({lijst: new Map([['a', [1, 2]]]), getal: 5}));
  trackModule('kapot', () => { throw Error('x'); });
  const s = memorySnapshot();
  assert.equal(s.items['proef.lijst'], 2);
  assert.equal(s.items['proef.getal'], 5);
  assert.equal(s.items.kapot, null);
  assert.ok(s.mb.rss > 0 && s.mb.heapLimit > 0);
});
