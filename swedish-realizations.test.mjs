import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initSwedishRealizations, normalizeRealizations, saveRealizations,
  collectSwedishRealizations, swedishHistoryState, realizationQuery} from './swedish-realizations.mjs';

const now = Date.parse('2026-06-05T12:00:00Z');
// Fictitious stations and dates; no production payloads or credentials.
const base = {AdvertisedTrainIdent: '93', LocationSignature: 'TEST', ActivityType: 'Ankomst',
  AdvertisedTimeAtLocation: '2026-06-05T10:00:00Z', TimeAtLocation: '2026-06-05T10:05:00Z',
  TimeAtLocationWithSeconds: '2026-06-05T10:05:31Z', DepartureDateOTN: '0001-01-01T00:00:00Z'};
const stations = [{LocationSignature: 'TEST', AdvertisedLocationName: 'Example Central'}];

test('only target trains and realized events; estimates are not facts', () => {
  const rows = normalizeRealizations([base, {...base, AdvertisedTrainIdent: '123'},
    {...base, TimeAtLocation: undefined, TimeAtLocationWithSeconds: undefined, EstimatedTimeAtLocation: base.TimeAtLocation},
    {...base, Deleted: true}, {...base, Advertised: false}], stations, now);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actual_at, Date.parse(base.TimeAtLocationWithSeconds));
  assert.equal(rows[0].service_date, null);
  assert.equal(rows[0].station_name, 'Example Central');
});

test('arrivals and departures are separate; midnight uses planned event date', () => {
  const rows = normalizeRealizations([base, {...base, ActivityType: 'Avgang'}], stations, now);
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].event_id, rows[1].event_id);
  assert.deepEqual(rows.map(x => x.event_mode), ['arrival', 'departure']);
});

test('cancellation retained without inventing an actual time', () => {
  const [row] = normalizeRealizations([{...base, Canceled: true, TimeAtLocation: undefined,
    TimeAtLocationWithSeconds: undefined}], stations, now);
  assert.equal(row.cancelled, 1);
  assert.equal(row.actual_at, null);
});

test('normalization rejects future and expired events', () => {
  assert.equal(normalizeRealizations([{...base, AdvertisedTimeAtLocation: '2026-06-06T10:00:00Z'},
    {...base, AdvertisedTimeAtLocation: '2026-01-01T10:00:00Z'}], stations, now).length, 0);
});

test('persistent idempotent storage, correction and retention independent of provider', async () => {
  const sqlite = new DatabaseSync(':memory:');
  await initSwedishRealizations({sqlite});
  const rows = normalizeRealizations([base], stations, now);
  await saveRealizations(rows, now);
  await saveRealizations(rows, now);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM swedish_train_realizations').get().n, 1);
  const updated = {...rows[0], actual_at: rows[0].actual_at + 60000, source_modified_at: now};
  await saveRealizations([updated], now);
  await saveRealizations([{...rows[0], source_modified_at: now - 1000}], now);
  assert.equal(sqlite.prepare('SELECT actual_at FROM swedish_train_realizations').get().actual_at, updated.actual_at);
  await collectSwedishRealizations(async () => {throw Error('private upstream error');}, now + 91 * 86400000);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM swedish_train_realizations').get().n, 0);
  assert.equal(swedishHistoryState.status, 'error');
  assert.ok(!swedishHistoryState.error.includes('private'));
  sqlite.close();
});

test('collector rejects truncated data and exposes successful persistence', async () => {
  const sqlite = new DatabaseSync(':memory:');
  await initSwedishRealizations({sqlite});
  await collectSwedishRealizations(async () => [{TrainAnnouncement: [base, {...base, AdvertisedTrainIdent: '94'}]}, {TrainStation: stations}], now);
  assert.equal(swedishHistoryState.status, 'ready');
  assert.equal(swedishHistoryState.count, 2);
  assert.deepEqual(swedishHistoryState.lastBatchCounts, {'93': 1, '94': 1, '98': 0, '99': 0, '3992': 0, '3995': 0});
  assert.equal(swedishHistoryState.intervalMinutes, 60);
  assert.equal(swedishHistoryState.retentionDays, 90);
  await collectSwedishRealizations(async () => [{TrainAnnouncement: Array(10000).fill(base)}, {TrainStation: stations}], now);
  assert.equal(swedishHistoryState.status, 'error');
  assert.deepEqual(swedishHistoryState.lastBatchCounts, {'93': 1, '94': 1, '98': 0, '99': 0, '3992': 0, '3995': 0});
  assert.equal(sqlite.prepare('SELECT count(*) n FROM swedish_train_realizations').get().n, 2);
  sqlite.close();
});

test('Postgres uses a bounded bulk upsert with separate 90-day cleanup', async () => {
  const calls = [];
  await initSwedishRealizations({pool: {query: async (...args) => {calls.push(args);}}});
  await saveRealizations(normalizeRealizations([base], stations, now), now);
  assert.match(calls[1][0], /jsonb_to_recordset/);
  assert.match(calls[1][0], /ON CONFLICT/);
  assert.equal(calls[2][1][0], now - 90 * 86400000);
});

test('query selects main and Luleå branch trains and includes real arrival and departure fields', () => {
  const query = realizationQuery(now);
  assert.match(query, /93,94,98,99,3992,3995/);
  assert.match(query, /TimeAtLocationWithSeconds/);
  assert.ok(!query.includes('value="Avgang"'));
});

test('Luleå branch keeps its source numbers, separate events and calendar dates', async () => {
  const sqlite = new DatabaseSync(':memory:');
  await initSwedishRealizations({sqlite});
  try {
    const south = {...base, AdvertisedTrainIdent: '3992', ActivityType: 'Avgang'};
    const north = {...base, AdvertisedTrainIdent: '3995'};
    const previous = {...south, AdvertisedTimeAtLocation: '2026-06-04T10:00:00Z',
      TimeAtLocationWithSeconds: '2026-06-04T10:05:31Z'};
    const rows = normalizeRealizations([south, north, previous,
      {...south, AdvertisedTrainIdent: '13992'}], stations, now);
    await saveRealizations(rows, now);
    assert.equal(rows.length, 3);
    assert.deepEqual(new Set(rows.map(r => r.train_number)), new Set(['3992', '3995']));
    assert.equal(rows.filter(r => r.train_number === '3992').length, 2);
    assert.equal(new Set(rows.map(r => r.event_id)).size, 3);
    assert.deepEqual(new Set(rows.map(r => r.event_mode)), new Set(['arrival', 'departure']));
    assert.equal(sqlite.prepare('SELECT count(*) n FROM swedish_train_realizations').get().n, 3);
  } finally { sqlite.close(); }
});
