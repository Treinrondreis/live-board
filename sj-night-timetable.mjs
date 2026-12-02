import { validDay } from './night-routes.mjs';

const DAY = 86_400_000;
const REFRESH = 120_000;
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'short' });
const clock = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' });
const trains = ['93', '94'];
const fields = [
  'AdvertisedTrainIdent', 'ActivityType', 'AdvertisedTimeAtLocation', 'EstimatedTimeAtLocation',
  'TimeAtLocation', 'DepartureDateOTN', 'LocationSignature', 'Advertised', 'Deleted', 'Canceled', 'ModifiedTime',
];

export function timetableRange(now) {
  const date = calendar.format(now);
  const midnight = Date.parse(date + 'T00:00:00Z');
  const day = offset => new Date(midnight + offset * DAY).toISOString().slice(0, 10);
  return { date, min: day(-1), max: day(30) };
}

export function timetableQuery({ min, max }) {
  // Both services leave in the afternoon or evening and can arrive the next morning.
  const start = new Date(Date.parse(min + 'T00:00:00Z') - DAY).toISOString();
  const end = new Date(Date.parse(max + 'T00:00:00Z') + 2 * DAY).toISOString();
  return `<QUERY objecttype="TrainAnnouncement" schemaversion="1.9" orderby="AdvertisedTimeAtLocation" limit="10000">
    <FILTER><AND><IN name="AdvertisedTrainIdent" value="93,94"/><EQ name="Advertised" value="true"/>
    <GT name="AdvertisedTimeAtLocation" value="${start}"/><LT name="AdvertisedTimeAtLocation" value="${end}"/>
    </AND></FILTER>${fields.map(field => `<INCLUDE>${field}</INCLUDE>`).join('')}</QUERY>
    <QUERY objecttype="TrainStation" schemaversion="1.4"><INCLUDE>LocationSignature</INCLUDE><INCLUDE>AdvertisedLocationName</INCLUDE></QUERY>`;
}

const localDeparture = (row, planned) => {
  const stated = row.DepartureDateOTN?.slice(0, 10);
  if (validDay(stated)) return stated;
  const day = calendar.format(planned);
  if (clock.format(planned) >= '12:00') return day;
  return new Date(Date.parse(day + 'T00:00:00Z') - DAY).toISOString().slice(0, 10);
};

export function collectTimetables(items, stations) {
  const names = new Map(stations.map(station => [station.LocationSignature, station.AdvertisedLocationName]));
  const journeys = new Map();
  for (const row of items) {
    const train = String(row.AdvertisedTrainIdent);
    const mode = { Ankomst: 'arrival', Avgang: 'departure' }[row.ActivityType];
    const planned = Date.parse(row.AdvertisedTimeAtLocation);
    const code = row.LocationSignature;
    if (!trains.includes(train) || !mode || !code || !Number.isFinite(planned) ||
        row.Deleted || row.Advertised === false) continue;

    const key = train + '|' + localDeparture(row, planned);
    if (!journeys.has(key)) journeys.set(key, new Map());
    const stops = journeys.get(key);
    if (!stops.has(code)) stops.set(code, { code, name: names.get(code) || code });
    const stop = stops.get(code);
    const modified = Date.parse(row.ModifiedTime) || 0;
    if (stop[mode] && stop[mode].modified > modified) continue;
    const actual = Date.parse(row.TimeAtLocation);
    const estimate = Date.parse(row.EstimatedTimeAtLocation);
    stop[mode] = {
      date: calendar.format(planned), time: clock.format(planned),
      cancelled: row.Canceled === true,
      actual: Number.isFinite(actual) ? clock.format(actual) : null,
      expected: Number.isFinite(estimate) ? clock.format(estimate) : null,
      planned, modified,
    };
  }
  return new Map([...journeys].flatMap(([key, value]) => {
    const stops = [...value.values()].sort((a, b) =>
      (a.arrival ?? a.departure).planned - (b.arrival ?? b.departure).planned);
    const train = key.split('|')[0];
    const stockholm = train === '93' ? stops.at(-1) : stops[0];
    // Keep only the advertised SJ night corridor, and reject partial query results without Stockholm.
    if (stops.length < 3 || stockholm.code !== 'Cst' ||
        !stops.some(stop => ['Bdn', 'Le', 'Kmb', 'Ak'].includes(stop.code))) return [];
    return [[key, stops.map(({ code, name, arrival, departure }) => ({
      code, name, arrival: forDisplay(arrival), departure: forDisplay(departure),
    }))]];
  }));
}

function forDisplay(event) {
  if (!event) return null;
  const { date, time, cancelled, actual, expected } = event;
  return { date, time, cancelled, actual, expected };
}

export function createSjTimetable(request, now = Date.now) {
  let pending;
  let cache;
  let fetchedAt = 0;

  async function snapshot(range) {
    if (cache && now() - fetchedAt < REFRESH && cache.min === range.min) return cache;
    if (!pending) {
      pending = request(timetableQuery(range)).then(result => {
        const items = result[0]?.TrainAnnouncement;
        const stations = result[1]?.TrainStation;
        if (!Array.isArray(items) || items.length >= 10000 || !Array.isArray(stations)) {
          throw Error('Onvolledige dienstregeling');
        }
        fetchedAt = now();
        return cache = { min: range.min, stops: collectTimetables(items, stations) };
      }).finally(() => { pending = undefined; });
    }
    return pending;
  }

  return async function lookup({ date, train }) {
    const range = timetableRange(now());
    const day = date ?? range.date;
    if (!trains.includes(train) || !validDay(day) || day < range.min || day > range.max) {
      return { status: 400, payload: { ...range, error: 'Kies trein 93 of 94 en een datum binnen de getoonde periode.' } };
    }
    try {
      const { stops } = await snapshot(range);
      return { status: 200, payload: { date: day, min: range.min, max: range.max, train,
        source: 'Trafikverket', updatedAt: new Date(fetchedAt).toISOString(),
        stops: stops.get(train + '|' + day) ?? [] } };
    } catch {
      return { status: 503, payload: { ...range, error: 'De dienstregeling is tijdelijk niet beschikbaar.' } };
    }
  };
}
