import assert from 'node:assert/strict';
import test from 'node:test';
import { collectTimetables, createSjTimetable, timetableRange } from './sj-night-timetable.mjs';

const now = Date.parse('2026-12-20T20:00:00Z');
const station = (LocationSignature, AdvertisedLocationName) => ({ LocationSignature, AdvertisedLocationName });
const stations = [
  station('Cst', 'Stockholm C'), station('Bdn', 'Boden C'),
  station('Le', 'Lule� C'), station('Ak', 'Abisko �stra'), station('Nar', 'Narvik'),
];
function event(train, code, mode, time, options = {}) {
  return {
    AdvertisedTrainIdent: train, LocationSignature: code, ActivityType: mode,
    AdvertisedTimeAtLocation: time, DepartureDateOTN: '2026-12-20', ...options,
  };
}
const events = [
  event('93', 'Nar', 'Avgang', '2026-12-20T14:48:00+01:00'),
  event('93', 'Ak', 'Avgang', '2026-12-20T16:43:00+01:00', { Canceled: true, ModifiedTime: '2026-12-20T12:00:00Z' }),
  event('93', 'Ak', 'Avgang', '2026-12-20T16:43:00+01:00', { ModifiedTime: '2026-12-20T11:00:00Z' }),
  event('93', 'Cst', 'Ankomst', '2026-12-21T10:13:00+01:00', { DepartureDateOTN: null, EstimatedTimeAtLocation: '2026-12-21T10:20:00+01:00' }),
  event('94', 'Cst', 'Avgang', '2026-12-20T18:12:00+01:00'),
  event('94', 'Bdn', 'Ankomst', '2026-12-21T06:08:00+01:00'),
  event('94', 'Bdn', 'Avgang', '2026-12-21T06:11:00+01:00'),
  event('94', 'Le', 'Ankomst', '2026-12-21T06:49:00+01:00'),
  event('94', 'Nar', 'Ankomst', '2026-12-21T12:43:00+01:00', { Deleted: true }),
  event('99', 'Nar', 'Ankomst', '2026-12-21T12:43:00+01:00'),
];

test('uses the service date across midnight and keeps each actual branch', () => {
  const timetable = collectTimetables(events, stations);
  const south = timetable.get('93|2026-12-20');
  const north = timetable.get('94|2026-12-20');
  assert.deepEqual(south.map(stop => stop.name), ['Narvik', 'Abisko �stra', 'Stockholm C']);
  assert.equal(south[1].departure.cancelled, true);
  assert.deepEqual(south[2].arrival, {
    date: '2026-12-21', time: '10:13', cancelled: false, actual: null, expected: '10:20',
  });
  assert.deepEqual(north.map(stop => stop.name), ['Stockholm C', 'Boden C', 'Lule� C']);
  assert.equal(north[1].arrival.time, '06:08');
  assert.equal(north[1].departure.time, '06:11');
  assert.equal(timetable.has('99|2026-12-20'), false);
});

test('validates public inputs, coalesces requests and distinguishes source errors from unavailable dates', async () => {
  let requests = 0;
  const lookup = createSjTimetable(async query => {
    requests++;
    assert.match(query, /AdvertisedTrainIdent" value="93,94"/);
    return [{ TrainAnnouncement: events }, { TrainStation: stations }];
  }, () => now);
  assert.equal((await lookup({ train: '96', date: '2026-12-20' })).status, 400);
  assert.equal((await lookup({ train: '93', date: '2027-02-31' })).status, 400);
  assert.equal((await lookup({ train: '93', date: '2027-04-14' })).status, 400);
  const results = await Promise.all(['93', '94'].map(train => lookup({ train })));
  assert.equal(requests, 1);
  assert.deepEqual(results.map(result => result.payload.stops.length), [3, 3]);
  assert.deepEqual((await lookup({ train: '93', date: '2026-12-25' })).payload.stops, []);
  const broken = createSjTimetable(async () => { throw Error('private upstream error'); }, () => now);
  const unavailable = await broken({ train: '93' });
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(unavailable.payload.error, /private upstream error/);
  assert.equal(timetableRange(Date.parse('2026-12-20T23:30:00Z')).date, '2026-12-21');
});
