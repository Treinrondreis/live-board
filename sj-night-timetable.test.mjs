import assert from 'node:assert/strict';
import test from 'node:test';
import { collectTimetables, createSjTimetable, getPublishedStops, timetableRange } from './sj-night-timetable.mjs';
import publishedPlan from './sj-night-plan.json' with { type: 'json' };

const now = Date.parse('2026-12-20T20:00:00Z');
const station = (LocationSignature, AdvertisedLocationName) => ({ LocationSignature, AdvertisedLocationName });
const stations = [
  station('Cst', 'Stockholm C'), station('Bdn', 'Boden C'),
  station('Le', 'Luleå C'), station('Ak', 'Abisko Östra'), station('Nar', 'Narvik'),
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
  assert.deepEqual(south.map(stop => stop.name), ['Narvik', 'Abisko Östra', 'Stockholm C']);
  assert.equal(south[1].departure.cancelled, true);
  assert.deepEqual(south[2].arrival, {
    date: '2026-12-21', time: '10:13', cancelled: false, actual: null, expected: '10:20',
  });
  assert.deepEqual(north.map(stop => stop.name), ['Stockholm C', 'Boden C', 'Luleå C']);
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
  }, () => now, null);
  assert.equal((await lookup({ train: '96', date: '2026-12-20' })).status, 400);
  assert.equal((await lookup({ train: '93', date: '2027-02-31' })).status, 400);
  assert.equal((await lookup({ train: '93', date: '2027-04-14' })).status, 400);
  const results = await Promise.all(['93', '94'].map(train => lookup({ train })));
  assert.equal(requests, 1);
  assert.deepEqual(results.map(result => result.payload.stops.length), [3, 3]);
  assert.deepEqual((await lookup({ train: '93', date: '2026-12-25' })).payload.stops, []);
  const broken = createSjTimetable(async () => { throw Error('private upstream error'); }, () => now, null);
  const unavailable = await broken({ train: '93' });
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(unavailable.payload.error, /private upstream error/);
  assert.equal(timetableRange(Date.parse('2026-12-20T23:30:00Z')).date, '2026-12-21');
});

test('uses the published journey on the requested date and preserves next-day arrivals', () => {
  const north = getPublishedStops(publishedPlan, '94', '2026-12-20');
  const south = getPublishedStops(publishedPlan, '93', '2026-12-20');
  assert.equal(north[0].departure.time, '18:12');
  assert.match(north.at(-1).name, /^Narvik/);
  assert.equal(north.at(-1).arrival.time, '12:43');
  assert.equal(north.at(-1).arrival.date, '2026-12-21');
  assert.match(south[0].name, /^Narvik/);
  assert.equal(south[0].departure.time, '14:48');
  assert.equal(south.at(-1).arrival.time, '10:13');
  assert.equal(getPublishedStops(publishedPlan, '94', '2026-12-02').at(-1).name, 'Lule\u00e5 Centralstation');
  for (const variants of Object.values(publishedPlan.trains)) {
    for (const variant of variants) {
      for (const [, name] of variant.stops) assert.doesNotMatch(name, /\uFFFD/);
    }
  }
});

test('extends only the confirmed cross-border route and uses Samtrafiken during upstream outages', async () => {
  const borderStations = [...stations, station('Rgn', 'Riksgränsen')];
  const north = events.filter(row => row.AdvertisedTrainIdent === '94' && !['Le','Nar'].includes(row.LocationSignature));
  north.push(event('94', 'Rgn', 'Avgang', '2026-12-21T11:42:00+01:00'));
  const lookup = createSjTimetable(async () => [{TrainAnnouncement: north}, {TrainStation: borderStations}], () => now);
  const mixed = await lookup({ train:'94' });
  assert.equal(mixed.payload.source, 'Trafikverket');
  assert.equal(mixed.payload.planPublished, '2026-12-01');
  assert.match(mixed.payload.stops.at(-1).name, /^Narvik/);
  assert.equal(mixed.payload.stops.find(x => x.code === 'Bdn').departure.time, '06:11');
  const broken = createSjTimetable(async () => { throw Error('offline'); }, () => now);
  const fallback = await broken({ train:'93' });
  assert.equal(fallback.payload.source, 'Samtrafiken');
  assert.equal(fallback.payload.updatedAt, null);
  assert.equal(fallback.payload.stops[0].departure.time, '14:48');
  const future = await broken({ train:'94', date:'2027-03-01' });
  assert.equal(future.status, 200);
  assert.equal(future.payload.source, 'Samtrafiken');
});

test('offers both northbound portions when Narvik and Luleå run on the same day', async () => {
  const lookup = createSjTimetable(async () => [{TrainAnnouncement: []}, {TrainStation: stations}], () => now);
  const main = await lookup({ train:'94' });
  assert.deepEqual(main.payload.branches, ['narvik', 'lulea']);
  const lulea = await lookup({ train:'94', branch:'lulea' });
  assert.equal(lulea.payload.branch, 'lulea');
  assert.match(lulea.payload.stops.at(-1).name, /^Luleå/);
  const onlyNarvik = await lookup({ train:'93', date:'2026-12-19', branch:'lulea' });
  assert.equal(onlyNarvik.payload.branch, 'narvik');
  assert.deepEqual(onlyNarvik.payload.branches, ['narvik']);
  assert.equal((await lookup({ train:'94', branch:'bergen' })).status, 400);
});
