import {XMLParser} from 'fast-xml-parser';

const DAY=86400000,RETENTION_DAYS=90,MAX_VISITS=200;
const parser=new XMLParser({removeNSPrefix:true,parseTagValue:false});
const calendar=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Oslo',dateStyle:'short'});
const list=value=>value==null?[]:Array.isArray(value)?value:[value];
const yes=value=>value===true||['true','yes','1'].includes(String(value).toLowerCase());
const stamp=value=>{const time=Date.parse(value);return Number.isFinite(time)&&time>0?time:null;};
let db,busy=false,timer;
export const narvikHistoryState={source:'Bane NOR',station:'Narvik',status:'starting',intervalSeconds:60,
  retentionDays:RETENTION_DAYS,lastSuccessAt:null,lastMeasurementAt:null,lastActualArrivalAt:null,
  visits:0,measurements:0,error:null};

export function narvikHistoryURL(now=Date.now()){
  const url=new URL('https://siri.banenor.no/jbv/sm/stop-monitoring.xml');
  url.search=new URLSearchParams({MonitoringRef:'NK',StopVisitTypes:'all',ServiceFeatureRef:'passengerTrain',
    StartTime:new Date(now-2*3600000).toISOString(),PreviewInterval:'PT26H',MaximumStopVisits:String(MAX_VISITS)});
  return url;
}

// Store source numbers unchanged. Only the exact Narvik passenger stop supplies
// arrival/departure events; a position or a timetable never confirms arrival.
export function parseNarvikEvents(xml,now=Date.now()){
  if(typeof xml!=='string'||xml.length>2*1024*1024)throw Error('Ongeldige Narvik-feed');
  const root=parser.parse(xml)?.Siri?.ServiceDelivery,deliveries=list(root?.StopMonitoringDelivery);
  if(!root||!yes(root.Status)||yes(root.MoreData)||!deliveries.length||deliveries.some(d=>!yes(d.Status)||yes(d.MoreData)))throw Error('Onvolledige Narvik-feed');
  const visits=deliveries.flatMap(d=>list(d.MonitoredStopVisit));
  if(visits.length>=MAX_VISITS)throw Error('Afgekorte Narvik-feed');
  const rows=new Map();
  for(const visit of visits){
    const journey=visit.MonitoredVehicleJourney,call=journey?.MonitoredCall,at=stamp(visit.RecordedAtTime);
    const number=String(journey?.VehicleRef||'').trim();
    if(String(visit.MonitoringRef)!=='NK'||!call||!at||at>now+60000||
       !list(journey.ServiceFeatureRef).includes('passengerTrain')||journey.VehicleMode!=='rail'||!/^\d{1,6}$/.test(number))continue;
    for(const [mode,label] of [['arrival','Arrival'],['departure','Departure']]){
      const planned=stamp(call['Aimed'+label+'Time']),actual=stamp(call['Actual'+label+'Time']);
      const activity=call[label+'BoardingActivity'],status=String(call[label+'Status']||'');
      if(!planned||planned<now-RETENTION_DAYS*DAY||planned>now+2*DAY||
         ['passthru','noAlighting','noBoarding'].includes(activity)||actual&&actual>now)continue;
      const cancelled=status==='cancelled',prediction=stamp(call['Expected'+label+'Time']);
      const expected=prediction&&(prediction!==planned||['onTime','delayed','arrived','departed'].includes(status)||yes(call.VehicleAtStop))?prediction:null;
      const realtime=cancelled||!!actual||!!expected;
      const event={date:calendar.format(planned),number:String(Number(number)),category:'SJ',source:'Bane NOR',station:'Narvik',mode,
        planned,observedAt:at,actual:cancelled?null:actual,expected:cancelled?null:expected,cancelled,realtime,
        delay:cancelled||!realtime?null:Math.round(((actual||expected)-planned)/60000)};
      const key=[event.number,mode,planned].join('|'),old=rows.get(key);
      if(!old||at>=old.observedAt)rows.set(key,{...event,key});
    }
  }
  return {visits:visits.length,events:[...rows.values()]};
}

export async function initNarvikHistory(database){
  db=database;
  const schema=`CREATE TABLE IF NOT EXISTS narvik_train_measurements (
    event_key TEXT PRIMARY KEY,train_number TEXT NOT NULL,event_mode TEXT NOT NULL,planned_at BIGINT NOT NULL,
    source_recorded_at BIGINT NOT NULL,payload TEXT NOT NULL,measured_at BIGINT,measured_payload TEXT,
    has_actual INTEGER NOT NULL,cancelled INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_narvik_measurements_train_date ON narvik_train_measurements(train_number,planned_at);`;
  if(db.pool)await db.pool.query(schema);else db.sqlite.exec(schema);
}

const columns=['event_key','train_number','event_mode','planned_at','source_recorded_at','payload','measured_at','measured_payload','has_actual','cancelled'];
const keepActual='narvik_train_measurements.has_actual=1 AND narvik_train_measurements.cancelled=0 AND excluded.has_actual=0 AND excluded.cancelled=0';
const updates=`source_recorded_at=excluded.source_recorded_at,payload=excluded.payload,cancelled=excluded.cancelled,
  measured_at=CASE WHEN ${keepActual} THEN narvik_train_measurements.measured_at ELSE COALESCE(excluded.measured_at,narvik_train_measurements.measured_at) END,
  measured_payload=CASE WHEN ${keepActual} THEN narvik_train_measurements.measured_payload ELSE COALESCE(excluded.measured_payload,narvik_train_measurements.measured_payload) END,
  has_actual=CASE WHEN ${keepActual} THEN 1 ELSE excluded.has_actual END
  WHERE excluded.source_recorded_at>=narvik_train_measurements.source_recorded_at`;

export async function saveNarvikEvents(events,now=Date.now()){
  if(!db)throw Error('Narvik-opslag niet gestart');
  const values=events.map(e=>{const payload=JSON.stringify(e);return [e.key,e.number,e.mode,e.planned,e.observedAt,payload,e.realtime?e.observedAt:null,e.realtime?payload:null,e.actual?1:0,e.cancelled?1:0];});
  if(db.pool){
    if(values.length){const records=values.map(row=>Object.fromEntries(columns.map((c,i)=>[c,row[i]])));
      await db.pool.query(`INSERT INTO narvik_train_measurements (${columns.join(',')}) SELECT ${columns.join(',')} FROM jsonb_to_recordset($1::jsonb) AS x(
        event_key text,train_number text,event_mode text,planned_at bigint,source_recorded_at bigint,payload text,
        measured_at bigint,measured_payload text,has_actual integer,cancelled integer)
        ON CONFLICT(event_key) DO UPDATE SET ${updates}`,[JSON.stringify(records)]);}
    await db.pool.query('DELETE FROM narvik_train_measurements WHERE planned_at<$1',[now-RETENTION_DAYS*DAY]);
  }else{
    const insert=db.sqlite.prepare(`INSERT INTO narvik_train_measurements (${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')}) ON CONFLICT(event_key) DO UPDATE SET ${updates}`);
    db.sqlite.exec('BEGIN');try{for(const row of values)insert.run(...row);
      db.sqlite.prepare('DELETE FROM narvik_train_measurements WHERE planned_at<?').run(now-RETENTION_DAYS*DAY);db.sqlite.exec('COMMIT');
    }catch(error){db.sqlite.exec('ROLLBACK');throw error;}
  }
}

async function requestNarvik(now){
  const response=await fetch(narvikHistoryURL(now),{signal:AbortSignal.timeout(20000),headers:{Accept:'application/xml'}});
  if(!response.ok)throw Error('Narvik-bron onbereikbaar');
  // Bound memory independently of the provider's content-length header.
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
    if(size>2*1024*1024)throw Error('Narvik-feed te groot');chunks.push(value);}}
  catch(error){await reader.cancel();throw error;}
  return Buffer.concat(chunks).toString('utf8');
}

export async function collectNarvikHistory(request=requestNarvik,now=Date.now()){
  if(busy)return;busy=true;
  try{
    const result=parseNarvikEvents(await request(now),now);
    await saveNarvikEvents(result.events,now);
    const measurement=result.events.filter(e=>e.realtime&&e.planned<=now),arrivals=measurement.filter(e=>e.mode==='arrival'&&e.actual);
    const maxima={lastMeasurementAt:Math.max(...measurement.map(e=>e.observedAt),0),lastActualArrivalAt:Math.max(...arrivals.map(e=>e.actual),0)};
    for(const [key,value]of Object.entries(maxima))if(value>(Date.parse(narvikHistoryState[key]||'')||0))narvikHistoryState[key]=new Date(value).toISOString();
    Object.assign(narvikHistoryState,{status:result.events.length?'ready':'waiting',lastSuccessAt:new Date(now).toISOString(),
      visits:result.visits,measurements:measurement.length,error:null});
  }catch{
    // Retention also runs when the provider fails, without a second cleanup on
    // each successful one-minute poll.
    try{await saveNarvikEvents([],now);}catch{/* Keep the same sanitized error. */}
    Object.assign(narvikHistoryState,{status:'error',error:'Ophalen of opslaan Narvik-metingen mislukt'});
  }
  finally{busy=false;}
}

export function startNarvikHistory(){
  if(timer)return timer;
  void collectNarvikHistory();timer=setInterval(()=>void collectNarvikHistory(),60000).unref();return timer;
}

export async function readNarvikReportRows(q,selection){
  if(selection.station!=='Narvik')return [];
  const args=[Date.parse(selection.from)-3*3600000,Date.parse(selection.to)+27*3600000,...selection.group.trains];
  const rows=await q(`SELECT train_number,event_mode,planned_at,source_recorded_at,payload,measured_at,measured_payload
    FROM narvik_train_measurements WHERE planned_at>=$1 AND planned_at<=$2
    AND train_number IN (${selection.group.trains.map((_,i)=>'$'+(i+3)).join(',')})`,args);
  return rows.map(row=>({...row,event_date:calendar.format(Number(row.planned_at)),category:'SJ',source:'Bane NOR',station:'narvik',last_seen:Number(row.source_recorded_at)}));
}
