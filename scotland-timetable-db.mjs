import {DatabaseSync} from 'node:sqlite';
import {csv} from './gtfs-csv.mjs';
import {ukSeconds,ukClock,validUkDate} from './uk-timetable-db.mjs';

export const SCOTLAND_SCHEMA=1;
export const SCOTLAND_GROUPS=Object.freeze(['kyle-bus','skye-bus','armadale-ferry','inverness-bus']);
const points={
 '670085952':['kyle-bus','Kyle bushalte'],
 '6700712373':['armadale-bus','Armadale bushalte'],
 '9300ARM':['armadale-ferry','Armadale veerhaven'],
 '9300MLG':['mallaig-ferry','Mallaig'],
 '670084946':['broadford','Broadford'],
 '670084946A':['broadford','Broadford'],
 '670000079':['broadford','Broadford'],
};
function point(s){return points[s.id]||({'670G85645':['fort-william-bus','Fort William'],'670G86397':['portree','Portree'],'670G85865':['inverness-bus','Inverness']}[s.parent])||[s.id,s.name];}
function group(a,r){
 if(/scottish citylink/i.test(a)&&r.route_short_name==='915')return 'kyle-bus';
 if(/scottish citylink/i.test(a)&&r.route_short_name==='919')return 'inverness-bus';
 if(/stagecoach bluebird/i.test(a)&&['52','55','56','57A','57C'].includes(r.route_short_name))return 'skye-bus';
 if(/caledonian macbrayne/i.test(a)&&r.route_short_name==='CM18')return 'armadale-ferry';
 return null;
}

// Incremental records, including quoted commas/newlines, with bounded buffering.
export function csvConsumer(consume,{filter=()=>true,maxBytes=2*1024**3}={}){
 const decoder=new TextDecoder();let pending='',quoted=false,pendingQuote=false,header=null,size=0;
 return (bytes,final=false)=>{
  size+=bytes.length;if(size>maxBytes)throw Error('GTFS-bestand te groot');
  const text=decoder.decode(bytes,{stream:!final});let start=0;
  const emit=record=>{record=record.replace(/\r$/,'');if(!record)return;if(header===null){header=record.replace(/^\uFEFF/,'');return;}if(!filter(record,header))return;const rows=[...csv(header+'\n'+record+'\n')];if(rows.length!==1)throw Error('Ongeldige CSV');consume(rows[0]);};
  for(let i=0;i<text.length;i++){
   const ch=text[i];
   if(pendingQuote){pendingQuote=false;if(ch==='"')continue;quoted=false;}
   if(ch==='"'){if(quoted)pendingQuote=true;else quoted=true;}
   if(ch==='\n'&&!quoted){emit(pending+text.slice(start,i));pending='';start=i+1;}
   if(pending.length+i-start>65536)throw Error('CSV-regel te groot');
  }
  pending+=text.slice(start);if(pending.length>65536)throw Error('CSV-regel te groot');
  if(final){if(quoted&&!pendingQuote)throw Error('Onvolledige CSV');emit(pending);pending='';}
 };
}

export function createScotlandImporter(filename,{downloadedAt=new Date().toISOString()}={}){
 const db=new DatabaseSync(filename),agencyNames=new Map(),routeIds=new Set(),tripIds=new Set(),completed=new Set();let feed;
 db.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-4096; PRAGMA temp_store=FILE;
 CREATE TABLE meta(value TEXT);CREATE TABLE agencies(id TEXT PRIMARY KEY,name TEXT);
 CREATE TABLE stops(id TEXT PRIMARY KEY,name TEXT,parent TEXT,lat REAL,lon REAL);
 CREATE TABLE routes(id TEXT PRIMARY KEY,agency TEXT,line TEXT,kind TEXT);
 CREATE TABLE trips(id TEXT PRIMARY KEY,service TEXT,route TEXT,headsign TEXT);
 CREATE TABLE calendar(id TEXT PRIMARY KEY,start TEXT,end TEXT,days TEXT);
 CREATE TABLE exceptions(service TEXT,date TEXT,type TEXT,PRIMARY KEY(service,date));
 CREATE TABLE calls(trip TEXT,seq INTEGER,stop TEXT,arr INTEGER,dep INTEGER,pickup TEXT,dropoff TEXT,PRIMARY KEY(trip,seq));BEGIN;`);
 const insert=Object.fromEntries(['agencies','stops','routes','trips','calendar','exceptions','calls'].map(t=>[t,db.prepare(`INSERT INTO ${t} VALUES(${Array({agencies:2,stops:5,routes:4,trips:4,calendar:4,exceptions:3,calls:7}[t]).fill('?').join(',')})`)]));
 const handlers={
  'agency.txt':r=>{agencyNames.set(r.agency_id,r.agency_name);insert.agencies.run(r.agency_id,r.agency_name);},
  'stops.txt':r=>insert.stops.run(r.stop_id,r.stop_name,r.parent_station||'',Number(r.stop_lat),Number(r.stop_lon)),
  'routes.txt':r=>{if(!completed.has('agency.txt'))throw Error('Bronvolgorde gewijzigd');const kind=group(agencyNames.get(r.agency_id)||'',r);if(kind){routeIds.add(r.route_id);insert.routes.run(r.route_id,r.agency_id,r.route_short_name,kind);}},
  'trips.txt':r=>{if(!completed.has('routes.txt'))throw Error('Bronvolgorde gewijzigd');if(routeIds.has(r.route_id)){tripIds.add(r.trip_id);insert.trips.run(r.trip_id,r.service_id,r.route_id,r.trip_headsign||'');}},
  'calendar.txt':r=>insert.calendar.run(r.service_id,r.start_date,r.end_date,['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].map(d=>r[d]==='1'?'1':'0').join('')),
  'calendar_dates.txt':r=>insert.exceptions.run(r.service_id,r.date,r.exception_type),
  'feed_info.txt':r=>{if(feed)throw Error('Meerdere feedvensters');feed=r;},
  'stop_times.txt':r=>{if(tripIds.has(r.trip_id))insert.calls.run(r.trip_id,Number(r.stop_sequence),r.stop_id,ukSeconds(r.arrival_time),ukSeconds(r.departure_time),r.pickup_type||'0',r.drop_off_type||'0');},
 };
 return {
  file(name){if(!Object.hasOwn(handlers,name))return null;if(completed.has(name))throw Error('Dubbel bronbestand');if(name==='stop_times.txt'&&!completed.has('trips.txt'))throw Error('Bronvolgorde gewijzigd');
   // The upstream first column is trip_id. Otherwise parse normally, never silently skip.
   const sink=csvConsumer(handlers[name],{filter:name==='stop_times.txt'?(record,header)=>header.split(',')[0]!=='trip_id'||tripIds.has(record.slice(0,record.indexOf(',')).replaceAll('"','')):undefined,maxBytes:name==='stop_times.txt'?2*1024**3:192*1024**2});
   return (data,final)=>{sink(data,final);if(final)completed.add(name);};
  },
  finish(){
   if(Object.keys(handlers).some(name=>!completed.has(name)))throw Error('Onvolledige Schotse bron');
   const iso=s=>/^\d{8}$/.test(s||'')?s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6):null;
   const start=iso(feed?.feed_start_date),end=iso(feed?.feed_end_date);
   if(!validUkDate(start)||!validUkDate(end)||start>end||!feed.feed_version||!tripIds.size)throw Error('Ongeldig bronvenster');
   const broken=db.prepare('SELECT 1 FROM calls c LEFT JOIN stops s ON s.id=c.stop WHERE s.id IS NULL LIMIT 1').get();
   const missing=db.prepare('SELECT 1 FROM trips t WHERE (SELECT COUNT(*) FROM calls c WHERE c.trip=t.id)<2 LIMIT 1').get();
   if(broken||missing)throw Error('Onvolledige haltegegevens');
   db.exec('COMMIT;CREATE INDEX trip_routes ON trips(route);');
   const meta={schema:SCOTLAND_SCHEMA,version:feed.feed_version,start,end,downloadedAt,source:'BODS / Traveline',sourceUrl:'https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/scotland/',trips:tripIds.size,calls:db.prepare('SELECT COUNT(*) n FROM calls').get().n};
   db.prepare('INSERT INTO meta VALUES(?)').run(JSON.stringify(meta));return meta;
  },close(){db.close();},
 };
}

export function queryScotlandDatabase(filename,{route,date,from,to}={}){
 if(!SCOTLAND_GROUPS.includes(route)||!validUkDate(date)||typeof from!=='string'||typeof to!=='string')return {status:400,payload:{error:'Kies een geldige route en datum.'}};
 const db=new DatabaseSync(filename,{readOnly:true});
 try{
  db.exec('PRAGMA cache_size=-4096;');const meta=JSON.parse(db.prepare('SELECT value FROM meta').get().value);
  if(date<meta.start||date>meta.end)return {status:422,payload:{error:'Datum valt buiten de gepubliceerde dienstregeling.',meta}};
  const rows=db.prepare('SELECT t.*,r.line,a.name operator FROM trips t JOIN routes r ON r.id=t.route JOIN agencies a ON a.id=r.agency WHERE r.kind=?').all(route);
  const calendar=db.prepare('SELECT * FROM calendar WHERE id=?'),exception=db.prepare('SELECT type FROM exceptions WHERE service=? AND date=?');
  const select=db.prepare('SELECT c.*,s.id,s.name,s.parent,s.lat,s.lon FROM calls c JOIN stops s ON s.id=c.stop WHERE c.trip=? ORDER BY seq');const trips=[];
  for(let back=0;back<=1;back++){
   const day=new Date(Date.parse(date)-back*86400000).toISOString().slice(0,10),compact=day.replaceAll('-',''),weekday=new Date(day).getUTCDay();
   const active=rows.filter(t=>{const e=exception.get(t.service,compact),c=calendar.get(t.service);return e?e.type==='1':c&&compact>=c.start&&compact<=c.end&&c.days[weekday]==='1';}).map(t=>({...t,calls:select.all(t.id).map(s=>{const [code,name]=point(s);return {...s,code,name,arrival:ukClock(day,s.arr),departure:ukClock(day,s.dep),boarding:s.pickup!=='1',alighting:s.dropoff!=='1'};})}));
   for(const t of active){
    const calls=t.calls;
    const first=calls.findIndex(s=>s.code===from&&s.boarding&&s.departure?.date===date),last=calls.findIndex((s,i)=>i>first&&s.code===to&&s.alighting);
    if(first<0)continue;
    const paths=last>=0?[{stops:calls.slice(first,last+1),ids:[t.id]}]:[];
    // The published 52 can be split at Broadford hospital. Expose a planned
    // connection, never claim that two timed records prove the same vehicle.
    if(!paths.length&&route==='skye-bus'&&t.line==='52'){
     const join=calls.at(-1);
     if(join.code==='broadford'&&join.alighting)for(const next of active){
      const onward=next.calls[0],end=next.calls.findIndex(s=>s.code===to&&s.alighting);
      if(next.id===t.id||next.operator!==t.operator||next.line!==t.line||onward?.id!==join.id||!onward.boarding||end<1)continue;
      const gap=onward.dep-join.arr;if(gap<0||gap>600)continue;
      paths.push({stops:[...calls.slice(first,-1),{...join,dep:onward.dep,departure:onward.departure},...next.calls.slice(1,end+1)],ids:[t.id,next.id],changeAt:'broadford',joinId:join.id});
     }
    }
    for(const path of paths){const stops=path.stops.map((s,i,a)=>({code:path.changeAt&&s.code===path.changeAt&&s.id!==path.joinId?s.id:s.code,name:s.name,arrival:i?s.arrival:null,departure:i<a.length-1?s.departure:null,boarding:s.boarding,alighting:s.alighting}));
     trips.push({tripId:path.ids.join('+'),tripIds:path.ids,changeAt:path.changeAt||null,serviceDate:day,operator:t.operator,line:t.line,mode:route==='armadale-ferry'?'ferry':'bus',departure:stops[0].departure,arrival:stops.at(-1).arrival,stops});
    }
   }
  }
  trips.sort((a,b)=>(a.departure.date+'T'+a.departure.time).localeCompare(b.departure.date+'T'+b.departure.time));
  if(trips.length>300)return {status:503,payload:{error:'Te veel ritten in de bronselectie.'}};
  return {status:200,payload:{date,meta,trips,planned:true}};
 }finally{db.close();}
}
