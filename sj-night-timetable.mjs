import { validDay } from './night-routes.mjs';
import publishedPlan from './sj-night-plan.json' with { type: 'json' };

const DAY = 86_400_000;
const REFRESH = 120_000;
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'short' });
const clock = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' });
const trains = ['93', '94'];
const branches = ['narvik', 'lulea'];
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

function planEvent(day, time) {
  if (!time) return null;
  const [offset, hhmm] = time;
  const on = new Date(Date.parse(day + 'T00:00:00Z') + offset * DAY).toISOString().slice(0, 10);
  return { date: on, time: hhmm, cancelled: false, actual: null, expected: null };
}

function northernStop(train, stops) {
  return train === '93' ? stops[0] : stops.at(-1);
}

function routeBranch(name) {
  if (/^(Narvik\b|Riksgränsen)/i.test(name ?? '')) return 'narvik';
  if (/^Luleå/i.test(name ?? '')) return 'lulea';
  return null;
}

export function getPublishedStops(plan, train, day, branch) {
  const pattern = plan?.trains?.[train]?.find(variant => variant.dates.includes(day) &&
    (!branch || routeBranch(northernStop(train, variant.stops)[1]) === branch));
  return pattern?.stops.map(([code, name, arrival, departure]) => ({
    code, name, arrival: planEvent(day, arrival), departure: planEvent(day, departure),
  })) ?? [];
}

function isBorder(stop) {
  return stop && (stop.code.toUpperCase() === 'RGN' || /^Riksgränsen/i.test(stop.name));
}

export function extendAtBorder(live, planned, train) {
  if (!live.length || !planned.length) return live;
  const towardStockholm = train === '93';
  const outerLive = towardStockholm ? live[0] : live.at(-1);
  const outerPlan = towardStockholm ? planned[0] : planned.at(-1);
  if (!isBorder(outerLive) || !/^Narvik\b/i.test(outerPlan.name)) return live;
  const border = planned.findIndex(isBorder);
  if (border < 0) return live;
  return towardStockholm ? [...planned.slice(0, border), ...live] : [...live, ...planned.slice(border + 1)];
}

export function createSjTimetable(request, now = Date.now, plan = publishedPlan) {
  let pending;
  let cache;
  let fetchedAt = 0;
  let retryAt = 0;
  const planEnd = Object.values(plan?.trains ?? {}).flatMap(patterns =>
    patterns.map(pattern => pattern.dates.at(-1))).sort().at(-1);

  async function snapshot(range) {
    if (cache && now() - fetchedAt < REFRESH && cache.min === range.min) return cache;
    if (now() < retryAt) throw Error('Tijdelijk geen Trafikverket-gegevens');
    if (!pending) {
      pending = request(timetableQuery(range)).then(result => {
        const items = result[0]?.TrainAnnouncement;
        const stations = result[1]?.TrainStation;
        if (!Array.isArray(items) || items.length >= 10000 || !Array.isArray(stations)) {
          throw Error('Onvolledige dienstregeling');
        }
        fetchedAt = now();
        return cache = { min: range.min, stops: collectTimetables(items, stations) };
      }).catch(error => {
        retryAt = now() + 30_000;
        throw error;
      }).finally(() => { pending = undefined; });
    }
    return pending;
  }

  return async function lookup({ date, train, branch }) {
    const range = timetableRange(now());
    const max = planEnd && planEnd > range.max ? planEnd : range.max;
    const day = date ?? range.date;
    if (!trains.includes(train) || branch != null && !branches.includes(branch) ||
        !validDay(day) || day < range.min || day > max) {
      return { status: 400, payload: { ...range, max, error: 'Kies trein 93 of 94 en een datum binnen de getoonde periode.' } };
    }
    const plannedRoutes = new Map(branches.map(key => [key, getPublishedStops(plan, train, day, key)])
      .filter(([, stops]) => stops.length));
    let live;
    if (day <= range.max) {
      try {
        const { stops } = await snapshot(range);
        live = stops.get(train + '|' + day);
      } catch {
        if (!plannedRoutes.size) return { status: 503, payload: { ...range, max, error: 'De dienstregeling is tijdelijk niet beschikbaar.' } };
      }
    }
    const liveBranch = routeBranch(northernStop(train, live ?? [])?.name);
    const options = branches.filter(key => key === liveBranch || plannedRoutes.has(key));
    const selected = options.includes(branch) ? branch : (liveBranch ?? options[0] ?? null);
    const planned = plannedRoutes.get(selected) ?? [];
    const showLive = live && (!selected || selected === liveBranch);
    const stops = showLive ? extendAtBorder(live, planned, train) : planned;
    const usesPlan = (!showLive || stops !== live) && stops.length > 0;
    return { status: 200, payload: {
      date: day, min: range.min, max, train, stops, branch: selected, branches: options,
      source: showLive ? 'Trafikverket' : (usesPlan ? 'Samtrafiken' : 'Trafikverket'),
      updatedAt: showLive ? new Date(fetchedAt).toISOString() : null,
      planPublished: usesPlan ? plan.published : null,
    } };
  };
}
