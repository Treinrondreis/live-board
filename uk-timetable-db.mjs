import {DatabaseSync} from 'node:sqlite';
import {visitZipCsv} from './gtfs-csv.mjs';

export const ukNorm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const validUkDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const iso=s=>/^\d{8}$/.test(s||'')?s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6):null;
export function ukSeconds(s){if(!/^\d{1,2}:[0-5]\d:[0-5]\d$/.test(s||''))return null;const [h,m,v]=s.split(':').map(Number);return h<72?h*3600+m*60+v:null;}
const shift=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
export const ukClock=(day,seconds)=>seconds==null?null:{date:shift(day,Math.floor(seconds/86400)),time:String(Math.floor(seconds%86400/3600)).padStart(2,'0')+':'+String(Math.floor(seconds%3600/60)).padStart(2,'0')};
export const UK_ATTRIBUTION='Dienstregeling: Rail Delivery Group via Planar Network / GB Transit; stations: Department for Transport / NaPTAN en National Rail Enquiries.';
export const UK_SCHEMA=2;

// Built in a worker. SQLite holds the national index; stop_times is never inflated
// to one string or retained as millions of JS objects. Only fixed GTFS files are read.
export function buildUkDatabase(filename,bytes,{built,version,holidays=[],holidaysAvailable=false}={}){
 const db=new DatabaseSync(filename);
 try{
  db.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA temp_store=FILE; PRAGMA cache_size=-8192;
   CREATE TABLE meta (value TEXT NOT NULL);
   CREATE TABLE stops(id TEXT PRIMARY KEY,code TEXT,name TEXT,norm TEXT,parent TEXT,location TEXT);
   CREATE TABLE routes(id TEXT PRIMARY KEY,agency TEXT,type TEXT);
   CREATE TABLE agencies(id TEXT PRIMARY KEY,name TEXT);
   CREATE TABLE trips(id TEXT PRIMARY KEY,service TEXT,route TEXT,reference TEXT,destination TEXT);
   CREATE TABLE calendar(id TEXT PRIMARY KEY,start TEXT,end TEXT,days TEXT);
   CREATE TABLE exceptions(service TEXT,date TEXT,type TEXT,PRIMARY KEY(service,date));
   CREATE TABLE associations(from_trip TEXT,to_trip TEXT,from_stop TEXT,to_stop TEXT,PRIMARY KEY(from_trip,to_trip,from_stop,to_stop));
   CREATE TABLE calls(trip TEXT,seq INTEGER,stop TEXT,arr INTEGER,dep INTEGER,pickup TEXT,dropoff TEXT,PRIMARY KEY(trip,seq)); BEGIN;`);
  let info,counts={stops:0,trips:0,calls:0};
  visitZipCsv(bytes,'feed_info.txt',r=>{if(info)throw Error('Meerdere feedvensters');info=r;},{limit:65536});
  const start=iso(info?.feed_start_date),end=iso(info?.feed_end_date);
  if(!validUkDate(start)||!validUkDate(end)||start>end||!Number.isFinite(Date.parse(built)))throw Error('Ongeldig feedvenster');
  const stop=db.prepare('INSERT INTO stops VALUES(?,?,?,?,?,?)');
  visitZipCsv(bytes,'stops.txt',r=>{if(++counts.stops>100000)throw Error('Te veel stations');stop.run(r.stop_id,r.stop_code||'',r.stop_name,ukNorm(r.stop_name),r.parent_station||'',r.location_type||'0');},{limit:32*1024*1024});
  const agency=db.prepare('INSERT INTO agencies VALUES(?,?)');visitZipCsv(bytes,'agency.txt',r=>agency.run(r.agency_id||'',r.agency_name));
  const route=db.prepare('INSERT INTO routes VALUES(?,?,?)');visitZipCsv(bytes,'routes.txt',r=>route.run(r.route_id,r.agency_id||'',r.route_type||''));
  const trip=db.prepare('INSERT INTO trips VALUES(?,?,?,?,?)');visitZipCsv(bytes,'trips.txt',r=>{if(++counts.trips>1000000)throw Error('Te veel ritten');trip.run(r.trip_id,r.service_id,r.route_id,r.trip_short_name||'',r.trip_headsign||'');},{limit:128*1024*1024});
  const cal=db.prepare('INSERT INTO calendar VALUES(?,?,?,?)');visitZipCsv(bytes,'calendar.txt',r=>cal.run(r.service_id,iso(r.start_date),iso(r.end_date),['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].map(d=>r[d]==='1'?'1':'0').join('')),{limit:64*1024*1024});
  const exception=db.prepare('INSERT INTO exceptions VALUES(?,?,?)');visitZipCsv(bytes,'calendar_dates.txt',r=>exception.run(r.service_id,iso(r.date),r.exception_type));
  const call=db.prepare('INSERT INTO calls VALUES(?,?,?,?,?,?,?)');visitZipCsv(bytes,'stop_times.txt',r=>{if(++counts.calls>15000000)throw Error('Te veel haltes');call.run(r.trip_id,Number(r.stop_sequence),r.stop_id,ukSeconds(r.arrival_time),ukSeconds(r.departure_time),r.pickup_type||'0',r.drop_off_type||'0');});
  const association=db.prepare('INSERT OR IGNORE INTO associations VALUES(?,?,?,?)');
  visitZipCsv(bytes,'transfers.txt',r=>{if(r.transfer_type==='4'&&r.from_trip_id&&r.to_trip_id&&r.from_stop_id&&r.to_stop_id)association.run(r.from_trip_id,r.to_trip_id,r.from_stop_id,r.to_stop_id);});
  if(!counts.calls||!counts.trips||!counts.stops)throw Error('Lege dienstregeling');
  db.exec('COMMIT; CREATE INDEX stop_calls ON calls(stop,dep); CREATE INDEX stop_codes ON stops(code); CREATE INDEX stop_names ON stops(norm);');
  const orphan=db.prepare('SELECT 1 FROM calls c LEFT JOIN stops s ON s.id=c.stop LEFT JOIN trips t ON t.id=c.trip WHERE s.id IS NULL OR t.id IS NULL LIMIT 1').get();
  if(orphan)throw Error('Onvolledige verwijzingen');
  const meta={schema:UK_SCHEMA,built,version:info.feed_version||version,start,end,holidays,holidaysAvailable,counts,attribution:UK_ATTRIBUTION,source:'GB Transit / RDG',sourceUrl:'https://planarnetwork.github.io/gb-transit/'};
  db.prepare('INSERT INTO meta VALUES(?)').run(JSON.stringify(meta));return meta;
 }finally{db.close();}
}

function resolveStation(db,value){
 const key=String(value||'').trim();
 const alias={edinburgh:'EDB',edinburghwaverley:'EDB',edinburghhaymarket:'HYM',haymarket:'HYM',londonkingscross:'KGX',glasgowcentraal:'GLC',kyle:'KYL'};
 const rows=db.prepare('SELECT * FROM stops WHERE code=? OR norm=?').all(alias[ukNorm(key)]||key.toUpperCase(),ukNorm(key));
 const codes=[...new Set(rows.map(s=>s.code).filter(c=>/^[A-Z]{3}$/.test(c)))];
 if(codes.length!==1)return null;
 const station=db.prepare("SELECT * FROM stops WHERE code=? ORDER BY CASE WHEN location='1' THEN 0 ELSE 1 END,id LIMIT 1").get(codes[0]);
 return {code:codes[0],name:station.name};
}
export function queryUkDatabase(filename,{station,date,to,offset=0,limit=100,includeStops=true}={}){
 if(!validUkDate(date)||!Number.isInteger(offset)||offset<0||offset>5000||!Number.isInteger(limit)||limit<1||limit>100)throw Error('Ongeldige selectie');
 const db=new DatabaseSync(filename,{readOnly:true});
 try{
  db.exec('PRAGMA cache_size=-4096;');const meta=JSON.parse(db.prepare('SELECT value FROM meta').get().value);
  const from=resolveStation(db,station),end=to?resolveStation(db,to):null;
  if(!from||to&&!end)return {status:400,payload:{error:'Station niet eenduidig gevonden. Gebruik de CRS-code.'}};
  if(date<meta.start||date>meta.end)return {status:422,payload:{error:'Datum valt buiten de gepubliceerde dienstregeling.',meta}};
  const found=[];
  const active=`(e.type='1' OR (e.type IS NULL AND cal.start<=? AND cal.end>=? AND substr(cal.days,?,1)='1'))`;
  const select=db.prepare(`SELECT t.*,c.seq,c.dep,c.arr,a.name operator FROM calls c JOIN stops s ON s.id=c.stop JOIN trips t ON t.id=c.trip JOIN routes r ON r.id=t.route LEFT JOIN agencies a ON a.id=r.agency LEFT JOIN calendar cal ON cal.id=t.service LEFT JOIN exceptions e ON e.service=t.service AND e.date=? WHERE s.code=? AND c.pickup!='1' AND c.dep>=? AND c.dep<? AND (r.type='2' OR CAST(r.type AS INTEGER) BETWEEN 100 AND 199) AND ${active} ORDER BY c.dep,t.id LIMIT 5101`);
  const calls=db.prepare('SELECT c.*,s.code,coalesce(p.name,s.name) name FROM calls c JOIN stops s ON s.id=c.stop LEFT JOIN stops p ON p.id=s.parent WHERE c.trip=? ORDER BY c.seq');
  const associations=db.prepare('SELECT * FROM associations WHERE from_trip=?');
  const activeTrip=db.prepare(`SELECT t.*,a.name operator FROM trips t JOIN routes r ON r.id=t.route LEFT JOIN agencies a ON a.id=r.agency LEFT JOIN calendar cal ON cal.id=t.service LEFT JOIN exceptions e ON e.service=t.service AND e.date=? WHERE t.id=? AND (r.type='2' OR CAST(r.type AS INTEGER) BETWEEN 100 AND 199) AND ${active}`);
  for(let back=0;back<=2;back++){
   const day=shift(date,-back),weekday=new Date(day).getUTCDay()+1;
   const candidates=select.all(day,from.code,back*86400,(back+1)*86400,day,day,weekday);
   if(candidates.length>=5101)throw Error('Zoekgrens bereikt');
   for(const row of candidates){
    const stops=calls.all(row.id),direct=end?stops.find(s=>s.code===end.code&&s.seq>row.seq&&s.dropoff!=='1'):null;
    const paths=(!end||direct)?[{stops,destination:direct,tripIds:[row.id],days:[day],reference:row.reference,headsign:row.destination}]:[];
    // Only explicit GTFS in-seat associations (type 4), never a timed guessed
    // connection. Both calendars, the exact coupling stops and chronology apply.
    if(end&&!direct)for(const link of associations.all(row.id).slice(0,20)){
     const joins=stops.filter(s=>s.stop===link.from_stop&&s.seq>row.seq);if(joins.length!==1)continue;
     const join=joins[0];
     for(const delta of [-1,0,1]){
      const nextDay=shift(day,delta),next=activeTrip.get(nextDay,link.to_trip,nextDay,nextDay,new Date(nextDay).getUTCDay()+1);if(!next)continue;
      const nextStops=calls.all(next.id),nextJoins=nextStops.filter(s=>s.stop===link.to_stop);if(nextJoins.length!==1)continue;
      const onward=nextJoins[0],destination=nextStops.find(s=>s.code===end.code&&s.seq>onward.seq&&s.dropoff!=='1');
      const gap=delta*86400+(onward.dep??-Infinity)-(join.arr??Infinity);
      if(!destination||join.code!==onward.code||gap<0||gap>7200)continue;
      const merged=[...stops.filter(s=>s.seq<join.seq).map(s=>({...s,day})),{...join,day,dep:onward.dep+delta*86400,pickup:onward.pickup},...nextStops.filter(s=>s.seq>onward.seq).map(s=>({...s,day:nextDay}))];
      paths.push({stops:merged,destination:{...destination,day:nextDay},tripIds:[row.id,next.id],days:[day,nextDay],reference:next.reference,headsign:next.destination});
     }
    }
    for(const p of paths)found.push({tripId:p.tripIds.join('+'),tripIds:p.tripIds,uid:row.id.match(/^([A-Z]\d{5})_/)?.[1]||null,serviceDate:day,serviceDates:p.days,serviceReference:p.reference,operator:row.operator||'',destination:p.headsign,departure:ukClock(day,row.dep),arrival:p.destination?ukClock(p.destination.day||day,p.destination.arr):null,throughPortion:p.tripIds.length>1,
     ...(includeStops?{stops:p.stops.map(s=>({code:s.code,name:s.name,arrival:ukClock(s.day||day,s.arr),departure:ukClock(s.day||day,s.dep),boarding:s.pickup!=='1',alighting:s.dropoff!=='1'}))}:{})});
   }
  }
  found.sort((a,b)=>a.departure.time.localeCompare(b.departure.time)||a.tripId.localeCompare(b.tripId));
  const unique=[...new Map(found.map(r=>[r.tripId+'|'+r.serviceDate,r])).values()];
  const holiday=meta.holidays.includes(date),holidayCoverage=meta.holidaysAvailable&&meta.holidays.some(d=>d.slice(0,4)===date.slice(0,4));
  for(const t of unique)t.holidayUnverified=[...t.serviceDates,t.departure.date,t.arrival?.date].filter(Boolean).some(d=>meta.holidays.includes(d)||!meta.holidaysAvailable||!meta.holidays.some(h=>h.slice(0,4)===d.slice(0,4)));
  return {status:200,payload:{station:from,to:end,date,meta,planned:true,holidayUnverified:holiday||!holidayCoverage,notice:holiday?'Feestdag: de bron verwerkt feestdagafwijkingen niet volledig. Controleer bij de vervoerder.':!holidayCoverage?'Feestdagenkalender niet beschikbaar; feestdagafwijkingen zijn niet bevestigd.':unique.some(t=>t.holidayUnverified)?'Een rit raakt een feestdag; feestdagafwijkingen zijn niet volledig bevestigd.':'Geplande tijden; actuele vertraging en uitval staan op het vertrekbord.',total:unique.length,offset,hasMore:offset+limit<unique.length,trips:unique.slice(offset,offset+limit)}};
 }finally{db.close();}
}
