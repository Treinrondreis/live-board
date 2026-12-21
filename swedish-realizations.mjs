// Compact final-event history, independent of the short-lived departure boards.
// Keep the Luleå branch's source numbers separately; they are not aliases for 93/94.
export const SWEDISH_HISTORY_TRAINS = Object.freeze(['93', '94', '98', '99', '3992', '3995']);
const DAY = 86400000;
export const SWEDISH_HISTORY_DAYS = 90;
export const swedishHistoryState = {status: 'starting', lastSuccessAt: null, count: 0, error: null,
  trains: SWEDISH_HISTORY_TRAINS, intervalMinutes: 60, retentionDays: SWEDISH_HISTORY_DAYS,
  lastBatchCounts: null};
let db, busy = false;

export async function initSwedishRealizations(database) {
  db = database;
  const sql = `CREATE TABLE IF NOT EXISTS swedish_train_realizations (
    event_id TEXT PRIMARY KEY, train_number TEXT NOT NULL, station_code TEXT NOT NULL,
    station_name TEXT NOT NULL, event_mode TEXT NOT NULL, planned_at BIGINT NOT NULL,
    actual_at BIGINT, cancelled INTEGER NOT NULL, service_date TEXT,
    source_modified_at BIGINT, collected_at BIGINT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_swedish_realizations_planned ON swedish_train_realizations(planned_at);
    CREATE INDEX IF NOT EXISTS idx_swedish_realizations_train ON swedish_train_realizations(train_number, planned_at);`;
  if (db.pool) await db.pool.query(sql); else db.sqlite.exec(sql);
}

export function realizationQuery(now = Date.now()) {
  // Re-read the available week for corrections and recovery after downtime.
  // Absolute timestamps avoid server timezone assumptions and dateadd parsing.
  const start = new Date(now - 7 * DAY).toISOString(), end = new Date(now).toISOString();
  return `<QUERY objecttype="TrainAnnouncement" schemaversion="1.9" orderby="AdvertisedTimeAtLocation" limit="10000"><FILTER><AND><IN name="AdvertisedTrainIdent" value="${SWEDISH_HISTORY_TRAINS.join(',')}"/><EQ name="Advertised" value="true"/><GT name="AdvertisedTimeAtLocation" value="${start}"/><LT name="AdvertisedTimeAtLocation" value="${end}"/></AND></FILTER><INCLUDE>ActivityId</INCLUDE><INCLUDE>AdvertisedTrainIdent</INCLUDE><INCLUDE>LocationSignature</INCLUDE><INCLUDE>ActivityType</INCLUDE><INCLUDE>AdvertisedTimeAtLocation</INCLUDE><INCLUDE>TimeAtLocation</INCLUDE><INCLUDE>TimeAtLocationWithSeconds</INCLUDE><INCLUDE>Canceled</INCLUDE><INCLUDE>Deleted</INCLUDE><INCLUDE>Advertised</INCLUDE><INCLUDE>DepartureDateOTN</INCLUDE><INCLUDE>ModifiedTime</INCLUDE></QUERY><QUERY objecttype="TrainStation" schemaversion="1.4"><INCLUDE>LocationSignature</INCLUDE><INCLUDE>AdvertisedLocationName</INCLUDE></QUERY>`;
}

export function normalizeRealizations(items, stations, now = Date.now()) {
  const names = new Map(stations.map(s => [s.LocationSignature, s.AdvertisedLocationName]));
  const events = new Map();
  for (const r of items) {
    const train = String(r.AdvertisedTrainIdent || '');
    const mode = {Ankomst: 'arrival', Avgang: 'departure'}[r.ActivityType];
    const planned = Date.parse(r.AdvertisedTimeAtLocation);
    const actual = Date.parse(r.TimeAtLocationWithSeconds || r.TimeAtLocation);
    const modified = Date.parse(r.ModifiedTime);
    const cancelled = r.Canceled === true;
    if (!SWEDISH_HISTORY_TRAINS.includes(train) || !mode || !r.LocationSignature ||
        r.Deleted || r.Advertised === false || !Number.isFinite(planned) ||
        planned > now || planned < now - SWEDISH_HISTORY_DAYS * DAY) continue;
    // An estimate (or the absence of one) is never treated as realization.
    if (!cancelled && (!Number.isFinite(actual) || actual > now)) continue;
    const serviceDate = /^20\d\d-\d\d-\d\d/.test(r.DepartureDateOTN || '') ? r.DepartureDateOTN.slice(0, 10) : null;
    const id = r.ActivityId || [train, r.LocationSignature, mode, planned].join('|');
    const row = {event_id: id, train_number: train, station_code: r.LocationSignature,
      station_name: names.get(r.LocationSignature) || r.LocationSignature, event_mode: mode,
      planned_at: planned, actual_at: cancelled ? null : actual, cancelled: Number(cancelled),
      service_date: serviceDate, source_modified_at: Number.isFinite(modified) ? modified : null,
      collected_at: now};
    const prior = events.get(id);
    if (!prior || (row.source_modified_at || 0) >= (prior.source_modified_at || 0)) events.set(id, row);
  }
  return [...events.values()];
}

const columns = ['event_id', 'train_number', 'station_code', 'station_name', 'event_mode',
  'planned_at', 'actual_at', 'cancelled', 'service_date', 'source_modified_at', 'collected_at'];
const updates = columns.slice(1).map(c => `${c}=excluded.${c}`).join(',');
const newer = `WHERE COALESCE(excluded.source_modified_at,excluded.collected_at) >= COALESCE(swedish_train_realizations.source_modified_at,swedish_train_realizations.collected_at)`;

export async function saveRealizations(rows, now = Date.now()) {
  if (!db) throw Error('Swedish realization storage is not initialized');
  const cutoff = now - SWEDISH_HISTORY_DAYS * DAY;
  if (db.pool) {
    // One bounded batch, no connection or insert per event.
    if (rows.length) await db.pool.query(`INSERT INTO swedish_train_realizations (${columns.join(',')})
      SELECT ${columns.join(',')} FROM jsonb_to_recordset($1::jsonb) AS x(
        event_id text, train_number text, station_code text, station_name text, event_mode text,
        planned_at bigint, actual_at bigint, cancelled integer, service_date text,
        source_modified_at bigint, collected_at bigint)
      ON CONFLICT(event_id) DO UPDATE SET ${updates} ${newer}`, [JSON.stringify(rows)]);
    await db.pool.query('DELETE FROM swedish_train_realizations WHERE planned_at < $1', [cutoff]);
  } else {
    const stmt = db.sqlite.prepare(`INSERT INTO swedish_train_realizations (${columns.join(',')})
      VALUES(${columns.map(() => '?').join(',')}) ON CONFLICT(event_id) DO UPDATE SET ${updates} ${newer}`);
    db.sqlite.exec('BEGIN');
    try {
      for (const row of rows) stmt.run(...columns.map(c => row[c]));
      db.sqlite.prepare('DELETE FROM swedish_train_realizations WHERE planned_at < ?').run(cutoff);
      db.sqlite.exec('COMMIT');
    } catch (e) { db.sqlite.exec('ROLLBACK'); throw e; }
  }
}

export async function collectSwedishRealizations(request, now = Date.now()) {
  if (busy) return;
  busy = true;
  try {
    // Enforce retention even when the external service is unavailable.
    await saveRealizations([], now);
    const result = await request(realizationQuery(now));
    const items = result[0]?.TrainAnnouncement, stations = result[1]?.TrainStation;
    if (!Array.isArray(items) || items.length >= 10000 || !Array.isArray(stations))
      throw Error('Onvolledige Zweedse realisatiegegevens');
    const rows = normalizeRealizations(items, stations, now);
    await saveRealizations(rows, now);
    const lastBatchCounts = Object.fromEntries(SWEDISH_HISTORY_TRAINS.map(train => [train, 0]));
    for (const row of rows) lastBatchCounts[row.train_number]++;
    Object.assign(swedishHistoryState, {status: 'ready', lastSuccessAt: new Date(now).toISOString(), count: rows.length, lastBatchCounts, error: null});
  } catch {
    // Never log provider responses, URLs containing credentials or database errors.
    swedishHistoryState.status = 'error';
    swedishHistoryState.error = 'Ophalen of opslaan Zweedse realisaties mislukt';
  } finally { busy = false; }
}

export function startSwedishRealizations(request) {
  void collectSwedishRealizations(request);
  return setInterval(() => void collectSwedishRealizations(request), 3600000).unref();
}
