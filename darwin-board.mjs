const endpoint = 'https://api1.raildata.org.uk/1010-live-departure-board-dep1_2/LDBWS/api/20220120/';
export const darwinStations = Object.freeze({
  'london-paddington': { crs: 'PAD', name: 'London Paddington' },
  'london-kings-cross': { crs: 'KGX', name: "London King's Cross" },
  'london-waterloo': { crs: 'WAT', name: 'London Waterloo' },
  'cardiff-central': { crs: 'CDF', name: 'Cardiff Central' },
  york: { crs: 'YRK', name: 'York' },
  inverness: { crs: 'INV', name: 'Inverness' },
  'fort-william': { crs: 'FTW', name: 'Fort William' },
  'newcastle': { crs: 'NCL', name: 'Newcastle' },
  'edinburgh-waverley': { crs: 'EDB', name: 'Edinburgh Waverley' },
  'glasgow-central': { crs: 'GLC', name: 'Glasgow Central' },
  'glasgow-queen-street': { crs: 'GLQ', name: 'Glasgow Queen Street' },
  'mallaig': { crs: 'MLG', name: 'Mallaig' },
  'edinburgh-haymarket': { crs: 'HYM', name: 'Edinburgh Haymarket' },
  'kyle-of-lochalsh': { crs: 'KYL', name: 'Kyle of Lochalsh' },
  'aberdeen': { crs: 'ABD', name: 'Aberdeen' },
  'aviemore': { crs: 'AVM', name: 'Aviemore' },
  'thurso': { crs: 'THS', name: 'Thurso' },
  'brighton': { crs: 'BTN', name: 'Brighton' },
  'oldfield-park': { crs: 'OLF', name: 'Oldfield Park' },
  'bath-spa': { crs: 'BTH', name: 'Bath Spa' },
  'bournemouth': { crs: 'BMH', name: 'Bournemouth' },
  'exeter-st-davids': { crs: 'EXD', name: 'Exeter St Davids' },
  'plymouth': { crs: 'PLY', name: 'Plymouth' },
  'penzance': { crs: 'PNZ', name: 'Penzance' },
  'bristol-temple-meads': { crs: 'BRI', name: 'Bristol Temple Meads' },
  'harwich-town': { crs: 'HWC', name: 'Harwich Town' },
  'birmingham-new-street': { crs: 'BHM', name: 'Birmingham New Street' },
  'manchester-piccadilly': { crs: 'MAN', name: 'Manchester Piccadilly' },
  'carlisle': { crs: 'CAR', name: 'Carlisle' },
});

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function reading(service, key, reference) {
  if (service[key + 'Specified'] === false) return null;
  const value = service[key];
  if (typeof value !== 'string') return null;
  const clock = /^([01]\d|2[0-3]):?([0-5]\d)(?::?[0-5]\d)?$/.exec(value);
  if (clock) {
    const local = timeFormat.format(new Date(reference)).split(':').map(Number);
    const difference = Number(clock[1]) * 60 + Number(clock[2]) - local[0] * 60 - local[1];
    const minutes = ((difference + 2160) % 1440) - 720;
    return { time: clock[1] + ':' + clock[2], timestamp: reference - reference % 60000 + minutes * 60000 };
  }
  const timestamp = Date.parse(value);
  if (!/^\d{4}-\d\d-\d\dT/.test(value) || !Number.isFinite(timestamp) ||
      !/(Z|[+-]\d\d:\d\d)$/i.test(value) || Math.abs(timestamp - reference) > 86400000) return null;
  return { time: timeFormat.format(new Date(timestamp)).slice(0, 5), timestamp };
}

// Public calling-point times are generic call times, not separately identified
// arrivals/departures. Keep that distinction in the API and presentation.
function callingPoints(service, reference) {
  const available=Array.isArray(service.subsequentCallingPoints);
  const points=[];
  for(const [branch,group] of (available?service.subsequentCallingPoints:[]).entries()){
    let previous=reference;
    for(const point of Array.isArray(group?.callingPoint)?group.callingPoint:[]){
      if(!point||point.isPass||!point.locationName||!point.crs)continue;
      const planned=reading(point,'st',previous);
      if(planned)previous=planned.timestamp;
      const actual=planned?reading(point,'at',planned.timestamp):null;
      const expected=planned?(String(point.et||'').trim().toLowerCase()==='on time'&&point.etSpecified!==false?planned:reading(point,'et',planned.timestamp)):null;
      const cancelled=group.assocIsCancelled===true||point.isCancelled===true;
      points.push({name:String(point.locationName),code:String(point.crs),plannedTime:planned?.time||null,
        time:cancelled?null:actual?.time||expected?.time||null,realtimeKind:actual?'actual':expected?'expected':'unknown',
        delay:planned&&(actual||expected)?Math.round(((actual||expected).timestamp-planned.timestamp)/60000):null,
        cancelled,changeRequired:group.serviceChangeRequired===true,branch});
      if(points.length>=100)break;
    }
    if(points.length>=100)break;
  }
  return {callingPoints:points,callingPointsAvailable:available};
}

function normalizeDeparture(service, now) {
  if (!service || service.serviceIsSupressed || service.serviceIsSuppressed || service.isPass) return null;
  const planned = reading(service, 'std', now);
  if (!planned) return null;
  const departureStatus = typeof service.etd === 'string' ? service.etd.trim().toLowerCase() : '';
  const cancelled = service.isCancelled === true || departureStatus === 'cancelled';
  const actual = service.departureTypeSpecified !== false && service.departureType === 'Actual'
    ? reading(service, 'atd', planned.timestamp) : null;
  if (actual && !cancelled) return null;
  const expected = departureStatus === 'on time' ? planned : reading(service, 'etd', planned.timestamp);
  const delayed = departureStatus === 'delayed' || service.departureType === 'Delayed';
  const destinations = service.currentDestinations?.length ? service.currentDestinations : service.destination;
  const destinationNames = Array.isArray(destinations) ? destinations.map(stop => stop?.locationName).filter(Boolean) : [];
  const viaLabels = Array.isArray(destinations) ? [...new Set(destinations.map(stop => stop?.via?.trim()).filter(Boolean))] : [];
  const to = destinationNames.join(' / ');
  const calls = callingPoints(service, planned.timestamp);
  const delay = expected ? Math.round((expected.timestamp - planned.timestamp) / 60000) : null;
  return {
    id: String(service.serviceID || service.rid || [service.uid, planned.timestamp, to].join('|')),
    source: 'DARWIN', ...calls, destinationNames, viaLabels, operator: service.operator, train: service.operator || 'Trein', number: '', category: '',
    plannedTime: planned.time, time: cancelled ? planned.time : expected?.time || planned.time,
    to: to || 'Onbekend', track: service.platformIsHidden ? '—' : service.platform || '—',
    cancelled, delay, hasRealtime: Boolean(expected || cancelled || delayed),
    status: cancelled ? 'Geannuleerd' : delay > 0 ? '+' + delay
      : delayed && !expected ? 'Vertraagd' : expected ? 'Op tijd' : '',
    type: cancelled ? 'cancel' : delay > 0 ? 'delay' : 'normal',
    plannedTimestamp: planned.timestamp,
  };
}

export function createDarwinBoards({
  fetchBoard = globalThis.fetch,
  clock = Date.now,
  apiKey = () => process.env.RDM_LDB_API_KEY,
  nextApiKey = () => process.env.RDM_LDB_NEXT_API_KEY,
  reportFailure = (crs, reason) => console.warn('[Darwin LDB] '+crs+' '+reason),
} = {}) {
  const cache = new Map();
  async function refresh(station, entry) {
    let succeeded = false, transient = true;
    try {
      const key = apiKey()?.trim();
      if (!key) { transient = false; return reportFailure(station.crs, 'missing-key'); }
      const now = clock();
      const options={headers:{'x-apikey':key,Accept:'application/json'},redirect:'error'};
      let data;
      // One detailed board request supplies all upcoming calls. Fall back only
      // when that operation is unavailable; never make a request per train.
      for(const operation of ['GetDepBoardWithDetails','GetDepartureBoard']){
        let response;
        try {
          response=await fetchBoard(endpoint+operation+'/'+station.crs+'?numRows=30',{...options,signal:AbortSignal.timeout(8000)});
        } catch(error) {
          // A slow details operation must not prevent the basic board loading.
          if(operation==='GetDepBoardWithDetails')continue;
          throw error;
        }
        if(!response.ok){
          if(operation==='GetDepBoardWithDetails'&&[400,403,404,405,500,502,503,504].includes(response.status))continue;
          transient = response.status >= 500;
          return reportFailure(station.crs,'HTTP '+response.status);
        }
        data=await response.json();
        if(data?.crs!==station.crs||(data.trainServices!=null&&!Array.isArray(data.trainServices))||(!Object.hasOwn(data,'trainServices')&&!data.generatedAt))return reportFailure(station.crs,'invalid-board');
        if(data.areServicesAvailable===false||data.servicesAreUnavailable===true)return reportFailure(station.crs,'services-unavailable');
        break;
      }
      if(!data)return reportFailure(station.crs,'request-failed');
      const services=data.trainServices||[];
      const details=new Map();
      const nextKey=nextApiKey()?.trim();
      const targets=[...new Set(services.filter(t=>!Array.isArray(t.subsequentCallingPoints)).flatMap(t=>(t.destination||[]).map(d=>d.crs)).filter(code=>/^[A-Z]{3}$/.test(code)))].slice(0,15);
      if(nextKey&&targets.length){
        try{
          const response=await fetchBoard('https://api1.raildata.org.uk/1010-live-next-departure-board1_1/LDBWS/api/20220120/GetNextDeparturesWithDetails/'+station.crs+'/'+targets.join(','),{headers:{'x-apikey':nextKey,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
          if(response.ok){const next=await response.json();if(next?.crs===station.crs&&Array.isArray(next.departures))for(const d of next.departures){const t=d?.service;if(t?.serviceID&&Array.isArray(t.subsequentCallingPoints))details.set(String(t.serviceID),t);}}
        }catch{/* Keep the complete basic board when optional details fail. */}
      }
      entry.rows = services.map(service => {const row=normalizeDeparture(service,now),detail=details.get(String(service.serviceID));if(row&&detail&&detail.std===service.std&&!row.callingPointsAvailable)Object.assign(row,callingPoints(detail,row.plannedTimestamp));return row;}).filter(Boolean)
        .sort((a, b) => a.plannedTimestamp - b.plannedTimestamp);
      entry.updated = now;
      succeeded = true;
    } catch (error) {
      const reason = error?.name === 'TimeoutError' ? 'timeout' : error?.name === 'SyntaxError' ? 'invalid-json' : 'request-failed';
      reportFailure(station.crs, reason);
      // A failed refresh leaves the last successful result in place.
    } finally {
      entry.failures = succeeded ? 0 : (entry.failures || 0) + 1;
      // Retry transient failures sooner, backing off to the normal minute.
      // Authentication/quota errors keep the minute cooldown. Single flight
      // still shares one refresh across every viewer of this station.
      entry.retryAt = clock() + (succeeded || !transient ? 60000 : Math.min(60000,15000 * 2 ** Math.min(entry.failures-1,2)));
      entry.pending = null;
    }
  }
  return async (page, {waitForData=false}={}) => {
    if (!Object.hasOwn(darwinStations, page)) return null;
    const station = darwinStations[page];
    if (!cache.has(page)) cache.set(page, { rows: [], updated: null, retryAt: 0, pending: null });
    const entry = cache.get(page);
    if (!entry.pending && clock() >= entry.retryAt) {
      entry.pending = Promise.resolve().then(() => refresh(station, entry));
    }
    if (waitForData && entry.updated === null) await entry.pending;
    const starting = entry.updated === null && entry.pending !== null;
    const age = entry.updated === null ? Infinity : clock() - entry.updated;
    const rows = age < 300000 ? entry.rows : [];
    return {
      source: 'National Rail Darwin', page, station: station.name, title: station.name, country: 'GB', layout: 'all-departures',
      lastScanAt: entry.updated === null ? null : new Date(entry.updated).toISOString(),
      status: starting ? 'starting' : age < 120000 ? 'ready' : 'unavailable',
      notice: !starting && age >= 120000 ? 'Live vertrekgegevens tijdelijk niet beschikbaar.' : rows.some(r=>!r.callingPointsAvailable)?'Niet alle tussenstops zijn beschikbaar.':'' ,
      departures: { all: rows, fernverkehr: [], regional: [] },
    };
  };
}

export const darwinBoard = createDarwinBoards();
