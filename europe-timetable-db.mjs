import {DatabaseSync} from 'node:sqlite';
import {Unzip,UnzipInflate} from 'fflate';
import {csvConsumer} from './scotland-timetable-db.mjs';
import {ukSeconds,ukClock,validUkDate} from './uk-timetable-db.mjs';
import {compactStopRows} from './timetable-stop-display.mjs';

export const EUROPE_SCHEMA=1;
export const europeRoutes=Object.freeze({
 'brussel-lyon':{source:'sncf',title:'Brussel – Lyon',from:'brussels',to:['lyon','lyon-perrache'],points:['brussels','lille-europe','lille-flandres','cdg','marne','lyon','lyon-perrache']},
 'brussel-montpellier':{source:'sncf',title:'Brussel – Montpellier en verder',from:'brussels',to:['montpellier','montpellier-sud'],onward:true,points:['brussels','lille-europe','lille-flandres','cdg','marne','lyon','valence','avignon','nimes','nimes-tgv','montpellier','montpellier-sud','beziers','narbonne','perpignan','barcelona']},
 'basel-milaan':{source:'oebb',title:'Basel – Milaan',from:'basel',to:['milano'],points:['basel','zurich','bern','brig','domodossola','lugano','como','milano']},
 'hamburg-kopenhagen':{source:'dk',title:'Hamburg – Kopenhagen',from:'hamburg',to:['copenhagen'],points:['hamburg','schleswig','padborg','kolding','odense','ringsted','copenhagen']},
});
const labels={brussels:'Brussel-Zuid', 'lille-europe':'Lille Europe','lille-flandres':'Lille Flandres',cdg:'Paris CDG',marne:'Marne-la-Vallée',lyon:'Lyon Part-Dieu','lyon-perrache':'Lyon Perrache',valence:'Valence TGV',avignon:'Avignon TGV',nimes:'Nîmes Centre','nimes-tgv':'Nîmes Pont du Gard',montpellier:'Montpellier Saint-Roch','montpellier-sud':'Montpellier Sud de France',beziers:'Béziers',narbonne:'Narbonne',perpignan:'Perpignan',barcelona:'Barcelona Sants',basel:'Basel SBB',zurich:'Zürich HB',bern:'Bern',brig:'Brig',domodossola:'Domodossola',lugano:'Lugano',como:'Como S. Giovanni',milano:'Milano Centrale',hamburg:'Hamburg Hbf',schleswig:'Schleswig',padborg:'Padborg',kolding:'Kolding',odense:'Odense',ringsted:'Ringsted',copenhagen:'København H'};
const norm=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={brussels:['Bruxelles Midi','Bruxelles-Midi','Brussel-Zuid'],cdg:['Aéroport Charles de Gaulle 2 TGV'],lyon:['Lyon Part Dieu'],valence:['Valence TGV Rhône-Alpes Sud'],nimes:['Nîmes','Nîmes Centre'],bern:['Bern (Haupt-) Bahnhof'],domodossola:['Domodossola (I)'],kolding:['Kolding St.'],odense:['Odense St.'],ringsted:['Ringsted St.'],padborg:['Padborg St.']};
const keys=new Map(Object.entries(labels).flatMap(([key,name])=>[name,...(aliases[key]||[])].map(n=>[norm(n),key])));
export const europeStopKey=name=>keys.get(norm(name))||'extra:'+name;
const requiredStops={
 'brussel-lyon':['brussels','lille-europe','cdg','marne','lyon'],
 'brussel-montpellier':['brussels','lille-europe','cdg','marne','lyon','valence'],
 'basel-milaan':['basel','zurich','lugano','como','milano'],
 'hamburg-kopenhagen':['hamburg','copenhagen'],
};
const iso=s=>/^\d{8}$/.test(s||'')?s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6):null;

// ZIP64 can advertise unknown (0xffffffff) member sizes. Bound the decoded
// bytes instead; only a requested CSV member is ever inflated.
function visit(bytes,name,consume,filter){
 let found=false,complete=false;
 const zip=new Unzip(file=>{if(file.name!==name)return;if(found)throw Error('Dubbel bronbestand');found=true;
  const sink=csvConsumer(consume,{filter,maxBytes:name==='stop_times.txt'?3*1024**3:192*1024**2});
  file.ondata=(error,data,final)=>{if(error)throw error;sink(data,final);if(final)complete=true;};file.start();
 });zip.register(UnzipInflate);
 for(let offset=0;offset<bytes.length;offset+=65536)zip.push(bytes.subarray(offset,offset+65536),offset+65536>=bytes.length);
 if(found&&!complete)throw Error('Onvolledig bronbestand');return found;
}
export function importEuropeDatabase(bytes,filename,{source,downloadedAt=new Date().toISOString(),version=''}={}){
 if(!['sncf','dk'].includes(source))throw Error('Ongeldige bron');
 const db=new DatabaseSync(filename),stops=new Map(),routes=new Map(),tripIds=new Set();let info;
 db.exec(`PRAGMA journal_mode=OFF;PRAGMA synchronous=OFF;PRAGMA cache_size=-4096;PRAGMA temp_store=FILE;
 CREATE TABLE meta(value TEXT);CREATE TABLE trips(id TEXT PRIMARY KEY,service TEXT,number TEXT,category TEXT);
 CREATE TABLE calendar(id TEXT PRIMARY KEY,start TEXT,end TEXT,days TEXT);
 CREATE TABLE exceptions(service TEXT,date TEXT,type TEXT,PRIMARY KEY(service,date));
 CREATE TABLE calls(trip TEXT,seq INTEGER,code TEXT,name TEXT,arr INTEGER,dep INTEGER,pickup TEXT,dropoff TEXT,PRIMARY KEY(trip,seq));BEGIN;`);
 try{
  if(!visit(bytes,'stops.txt',s=>stops.set(s.stop_id,{code:europeStopKey(s.stop_name),name:s.stop_name})))throw Error('Haltes ontbreken');
  if(!visit(bytes,'routes.txt',r=>{const type=Number(r.route_type);if(type===2||type>=100&&type<200){routes.set(r.route_id,r.route_short_name||'TGV');}}))throw Error('Lijnen ontbreken');
  const tripInsert=db.prepare('INSERT INTO trips VALUES(?,?,?,?)');
  if(!visit(bytes,'trips.txt',t=>{if(routes.has(t.route_id)){tripIds.add(t.trip_id);tripInsert.run(t.trip_id,t.service_id,t.trip_short_name||(source==='sncf'&&/^\d+$/.test(t.trip_headsign)?t.trip_headsign:''),source==='sncf'?'TGV':routes.get(t.route_id));}}))throw Error('Ritten ontbreken');
  const cal=db.prepare('INSERT INTO calendar VALUES(?,?,?,?)'),exc=db.prepare('INSERT INTO exceptions VALUES(?,?,?)');
  const calendar=visit(bytes,'calendar.txt',r=>cal.run(r.service_id,r.start_date,r.end_date,['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].map(d=>r[d]==='1'?'1':'0').join('')));
  const exceptions=visit(bytes,'calendar_dates.txt',r=>exc.run(r.service_id,r.date,r.exception_type));
  if(!calendar&&!exceptions)throw Error('Rijdagen ontbreken');
  visit(bytes,'feed_info.txt',r=>{if(info)throw Error('Meerdere bronvensters');info=r;});
  const insert=db.prepare('INSERT INTO calls VALUES(?,?,?,?,?,?,?,?)');
  if(!visit(bytes,'stop_times.txt',r=>{if(!tripIds.has(r.trip_id))return;const stop=stops.get(r.stop_id);if(!stop)throw Error('Onbekende halte');insert.run(r.trip_id,Number(r.stop_sequence),stop.code,stop.name,ukSeconds(r.arrival_time),ukSeconds(r.departure_time),r.pickup_type||'0',r.drop_off_type||'0');},(record,header)=>header.split(',')[0].replaceAll('"','')!=='trip_id'||tripIds.has(record.slice(0,record.indexOf(',')).replaceAll('"',''))))throw Error('Haltetijden ontbreken');
  db.exec('CREATE INDEX call_code ON calls(code,trip);');
  const anchor={sncf:'brussels',dk:'hamburg'}[source];
  db.prepare('DELETE FROM trips WHERE id NOT IN (SELECT trip FROM calls WHERE code=?)').run(anchor);
  db.exec('DELETE FROM calls WHERE trip NOT IN (SELECT id FROM trips);DELETE FROM calendar WHERE id NOT IN (SELECT service FROM trips);DELETE FROM exceptions WHERE service NOT IN (SELECT service FROM trips);');
  const range=db.prepare('SELECT MIN(start) start,MAX(end) end FROM calendar').get(),erange=db.prepare("SELECT MIN(date) start,MAX(date) end FROM exceptions WHERE type='1'").get();
  const start=iso(info?.feed_start_date)||iso([range.start,erange.start].filter(Boolean).sort()[0]),end=iso(info?.feed_end_date)||iso([range.end,erange.end].filter(Boolean).sort().at(-1));
  const count=db.prepare('SELECT COUNT(*) n FROM trips').get().n;
  if(!validUkDate(start)||!validUkDate(end)||start>end||!count)throw Error('Ongeldig of leeg bronvenster');
  if(db.prepare('SELECT 1 FROM trips t WHERE (SELECT COUNT(*) FROM calls c WHERE c.trip=t.id)<2 LIMIT 1').get())throw Error('Onvolledige rit');
  const meta={schema:EUROPE_SCHEMA,source,version:info?.feed_version||version,start,end,downloadedAt,trips:count};
  db.prepare('INSERT INTO meta VALUES(?)').run(JSON.stringify(meta));db.exec('COMMIT;VACUUM;');return meta;
 }finally{db.close();}
}

export function queryEuropeDatabase(filename,{route,date,direction='out'}={}){
 const def=europeRoutes[route];if(!Object.hasOwn(europeRoutes,route)||!validUkDate(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige route, datum en richting.'}};
 const db=new DatabaseSync(filename,{readOnly:true});
 try{
  db.exec('PRAGMA cache_size=-4096;');const meta=JSON.parse(db.prepare('SELECT value FROM meta').get().value);
  if(meta.source!==def.source)throw Error('Verkeerde bron');
  if(date<meta.start||date>meta.end)return {status:422,payload:{error:'Datum valt buiten de gepubliceerde dienstregeling.',meta}};
  const calendar=db.prepare('SELECT * FROM calendar WHERE id=?'),exception=db.prepare('SELECT type FROM exceptions WHERE service=? AND date=?'),calls=db.prepare('SELECT * FROM calls WHERE trip=? ORDER BY seq'),trips=[];
  for(let offset=0;offset<=1;offset++){
   const day=new Date(Date.parse(date)-offset*86400000).toISOString().slice(0,10),compact=day.replaceAll('-',''),weekday=new Date(day).getUTCDay();
   for(const t of db.prepare('SELECT * FROM trips').all()){
    const c=calendar.get(t.service),e=exception.get(t.service,compact);if(!(e?e.type==='1':c&&compact>=c.start&&compact<=c.end&&c.days[weekday]==='1'))continue;
    const stops=calls.all(t.id).map(s=>({code:s.code,name:labels[s.code]||s.name,arrival:s.dropoff!=='1'?ukClock(day,s.arr):null,departure:s.pickup!=='1'?ukClock(day,s.dep):null}));
    const number=/^\d+$/.test(t.number)?String(Number(t.number)):t.number;
    trips.push({id:t.id,number,label:[t.category,number].filter(Boolean).join(' '),stops});
   }
  }
  return buildEuropeTable(trips,{route,date,direction},meta);
 }finally{db.close();}
}

export function buildEuropeTable(input,{route,date,direction='out'},meta){
 const def=europeRoutes[route];
 const trips=input.flatMap(t=>{
  let stops=t.stops;const from=stops.findIndex(s=>s.code===def.from),to=stops.findIndex(s=>def.to.includes(s.code));
  if(from<0||to<0||(direction==='out'?to<=from:from<=to))return [];
  const start=direction==='out'?from:def.onward?0:to,end=direction==='out'?(def.onward?stops.length-1:to):from;
  stops=stops.slice(start,end+1).map(s=>({...s}));const departure=stops[0].departure,arrival=stops.at(-1).arrival;
  if(departure?.date!==date||!arrival)return [];stops[0].arrival=null;stops.at(-1).departure=null;
  return [{...t,departure,arrival,stops}];
 });
 trips.sort((a,b)=>(a.departure.date+a.departure.time).localeCompare(b.departure.date+b.departure.time));
  if(trips.length>100)throw Error('Te veel ritten');
  // Only actual calls appear; branches get dashes, never invented times.
  let codes=direction==='back'?[...def.points].reverse():[...def.points];
  const extras=[...new Set(trips.flatMap(t=>[t.stops[0].code,t.stops.at(-1).code]).filter(c=>!codes.includes(c)))];
  codes=direction==='back'?[...extras,...codes]:[...codes,...extras];
  const rows=codes.flatMap(code=>{const selected=trips.map(t=>t.stops.find(s=>s.code===code)),name=selected.find(Boolean)?.name,required=requiredStops[route].includes(code);if(!name&&!required)return [];
   return ['arrival','departure'].filter(event=>selected.some(s=>s?.[event])||!name&&required).map(event=>({code,name:labels[code]||name,event,times:selected.map(s=>s?.[event]||null)}));
  });
  return {status:200,payload:{route,date,direction,title:def.title,trips,rows:compactStopRows(rows,trips),meta,planned:true}};
}
