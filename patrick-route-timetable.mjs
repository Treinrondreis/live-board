import {IsolatedWorker as Worker} from './isolated-worker.mjs';
import {isMainThread,parentPort,workerData} from 'node:worker_threads';
import {visitZipCsv} from './gtfs-csv.mjs';
import {gtfsClock} from './reisschema-feeds.mjs';
import {validSwissDay,swissDay} from './swiss-timetable-source.mjs';
import {loadBoardCache,saveBoardCache} from './board-cache.mjs';
import {numberedRows} from './oebb-numbered-timetable.mjs';

const iso=s=>s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8);
const norm=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/\([^)]*\)/g,'').replace(/[^a-z0-9]/g,'');
const weekdays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const clock=t=>Date.parse(t.date+'T'+t.time+':00Z');
const duration=(a,b)=>clock(b)-clock(a);
const served=(c,date)=>date>=c.start_date&&date<=c.end_date&&c[weekdays[new Date(iso(date)).getUTCDay()]]==='1';

// Small, public timetable index only. No account data or credentials are stored.
export function parsePatrickRoute(bytes,at=Date.now()){
 const trips=new Map(),calendars=Object.create(null),exceptions=Object.create(null),stops=new Map();let version;
 visitZipCsv(bytes,'feed_info.txt',r=>{version=r.feed_version;});
 visitZipCsv(bytes,'trips.txt',r=>{const match=r.trip_short_name?.match(/^(RJ|EC|CJ)\s*(17\d|37[01])$/i);if(match)trips.set(r.trip_id,{id:r.trip_id,service:r.service_id,category:match[1].toUpperCase(),number:match[2],stops:[]});});
 if(trips.size>5000)throw Error('Ritselectie te groot');
 const services=new Set([...trips.values()].map(t=>t.service));
 visitZipCsv(bytes,'calendar.txt',r=>{if(services.has(r.service_id))calendars[r.service_id]=r;});
 // This delivery normally includes calendar_dates; optional if calendar exists.
 try{visitZipCsv(bytes,'calendar_dates.txt',r=>{if(services.has(r.service_id))exceptions[r.service_id+'|'+r.date]=r.exception_type;});}catch(e){if(e.message!=='GTFS-bestand ontbreekt')throw e;}
 visitZipCsv(bytes,'stop_times.txt',r=>{const t=trips.get(r.trip_id);if(t){if(t.stops.length>=100)throw Error('Haltevolgorde te groot');t.stops.push({id:r.stop_id,sequence:Number(r.stop_sequence),a:r.arrival_time,d:r.departure_time,pickup:r.pickup_type,dropoff:r.drop_off_type});}});
 const wanted=new Set([...trips.values()].flatMap(t=>t.stops.map(s=>s.id)));
 visitZipCsv(bytes,'stops.txt',r=>{if(wanted.has(r.stop_id))stops.set(r.stop_id,r.stop_name);});
 for(const t of trips.values()){
  t.stops.sort((a,b)=>a.sequence-b.sequence);
  for(const s of t.stops){s.name=stops.get(s.id);s.code=norm(s.name);if(!s.name||!Number.isFinite(s.sequence))throw Error('Halte ontbreekt');}
 }
 const ranges=Object.values(calendars),dates=[...ranges.flatMap(c=>[c.start_date,c.end_date]),...Object.keys(exceptions).map(k=>k.split('|')[1])].sort();
 if(!version||!dates.length||!trips.size)throw Error('Geen bruikbare Patrick-dienstregeling');
 return {schema:1,at,version,min:iso(dates[0]),max:iso(dates.at(-1)),calendars,exceptions,trips:[...trips.values()]};
}
export function buildPatrickRoute(index,date,direction){
 const from=direction==='back'?'praha hln':'hamburg hbf',to=direction==='back'?'hamburg hbf':'praha hln',start=norm(from),end=norm(to);
 const segments=[];
 for(const offset of [-1,0]){
  const serviceDate=new Date(Date.parse(date)+offset*86400000).toISOString().slice(0,10),keyDate=serviceDate.replaceAll('-','');
  for(const t of index.trips){const exception=index.exceptions[t.service+'|'+keyDate],calendar=index.calendars[t.service];if(exception==='2'||exception!=='1'&&(!calendar||!served(calendar,keyDate)))continue;
   const stops=t.stops.map((s,i)=>({...s,arrival:i&&s.a?gtfsClock(serviceDate,s.a):null,departure:i<t.stops.length-1&&s.d?gtfsClock(serviceDate,s.d):null}));
   let prior=-Infinity;for(const s of stops)for(const v of [s.arrival,s.departure].filter(Boolean)){if(clock(v)<prior)throw Error('Tegenstrijdige geplande tijden');prior=clock(v);}
   segments.push({...t,serviceDate,stops});
  }
 }
 const found=new Map();let paths=0;
 for(const root of segments){const first=root.stops.findIndex(s=>s.code===start&&s.pickup!=='1');if(first<0||root.stops[first].departure?.date!==date)continue;
  const walk=(stops,ids)=>{
   if(++paths>2000)throw Error('Te veel mogelijke ritkoppelingen');
   const target=stops.findIndex((s,i)=>i>0&&s.code===end&&s.dropoff!=='1');
   if(target>0){const calls=stops.slice(0,target+1).map(s=>({...s}));calls[0].arrival=null;calls.at(-1).departure=null;const departure=calls[0].departure,arrival=calls.at(-1).arrival;if(!departure||!arrival||duration(departure,arrival)<=0)return;
    // Keep technical boundary calls for proof, but do not offer them as
    // passenger stops when both boarding and alighting are prohibited.
    const trip={id:ids.join('+'),number:root.number,label:root.category+' '+root.number,departure,arrival,stops:calls.filter((s,i)=>i===0||i===calls.length-1||s.pickup!=='1'||s.dropoff!=='1').map(({code,name,arrival,departure})=>({code,name,arrival,departure})),proof:ids};
    found.set(JSON.stringify([trip.label,trip.stops]),trip);return;
   }
   if(ids.length>=4)return;const last=stops.at(-1),arrival=last.arrival||last.departure;if(!arrival)return;
   for(const next of segments){if(ids.includes(next.id)||next.number!==root.number||next.category!==root.category||next.serviceDate!==root.serviceDate)continue;
    const head=next.stops[0],gap=head.departure&&duration(arrival,head.departure);if(head.code!==last.code||gap==null||gap<0||gap>120*60000)continue;
    walk([...stops.slice(0,-1),{...last,departure:head.departure},...next.stops.slice(1)],[...ids,next.id]);
   }
  };walk(root.stops.slice(first),[root.id]);
 }
 const trips=[...found.values()].sort((a,b)=>clock(a.departure)-clock(b.departure));
 return {route:'hamburg-praag',date,direction,trips,tables:trips.map(trip=>({trip,rows:numberedRows([trip])})),min:index.min,max:index.max,meta:{source:'Patrick / GTFS.de',version:index.version,downloadedAt:new Date(index.at).toISOString(),stale:false},note:'Alleen ritten waarvan het volledige traject Hamburg–Praag in deze bron is gekoppeld.'};
}
async function downloadIndex(){
 const user=process.env.REISSCHEMA_PATRICK_USER,password=process.env.REISSCHEMA_PATRICK_PASSWORD;if(!user||!password)throw Error('Patrick-toegang ontbreekt');
 const r=await fetch('https://download.gtfs.de/treinrondreis/latest.zip',{headers:{Authorization:'Basic '+Buffer.from(user+':'+password).toString('base64')},signal:AbortSignal.timeout(30000)});
 if(!r.ok||Number(r.headers.get('content-length'))>24*1024**2)throw Error('Patrick-bron niet beschikbaar');
 const chunks=[];let size=0;for await(const chunk of r.body){size+=chunk.length;if(size>24*1024**2)throw Error('Patrick-bron te groot');chunks.push(chunk);}return parsePatrickRoute(Buffer.concat(chunks,size));
}
const workerIndex=()=>new Promise((resolve,reject)=>{
 const w=new Worker(new URL(import.meta.url),{workerData:{patrickRoute:true},resourceLimits:{maxOldGenerationSizeMb:128},execArgv:process.execArgv.filter(s=>!s.startsWith('--input-type'))});
 const timer=setTimeout(()=>{void w.terminate();reject(Error('Bron duurt te lang'));},60000);
 w.once('message',r=>r.error?reject(Error(r.error)):resolve(r.index));w.once('error',()=>reject(Error('Bronverwerking mislukt')));w.once('exit',code=>{clearTimeout(timer);if(code)reject(Error('Bronverwerking gestopt'));});
});
export function createPatrickRouteTimetable({load=loadBoardCache,save=saveBoardCache,now=Date.now,refresh=workerIndex}={}){
 let index,pending,retryAt=0;const key='GTFSDE:timetable:hamburg-praag:v1';
 return async({date=swissDay(now()),direction='out'}={})=>{
  if(!validSwissDay(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige datum en richting.'}};
  try{
   index??=await load(key);if(index?.schema!==1)index=null;
   if(!index||now()-index.at>86400000){
    if(!pending&&now()>=retryAt)pending=refresh().then(async r=>{index=r;await save(key,r);}).catch(()=>{retryAt=now()+15*60000;}).finally(()=>pending=null);
    if(!index&&pending)await pending;
   }
   if(!index||now()-index.at>7*86400000)throw Error('Bron niet beschikbaar');
   if(date<index.min||date>index.max)return {status:422,payload:{error:'Patrick bevat dienstregeling van '+index.min+' tot en met '+index.max+'.',min:index.min,max:index.max}};
   const payload=buildPatrickRoute(index,date,direction);payload.meta.stale=now()-index.at>86400000;return {status:200,payload};
  }catch{return {status:503,payload:{error:'De Patrick-dienstregeling is tijdelijk niet beschikbaar.'}};}
 };
}
if(!isMainThread&&workerData?.patrickRoute){try{parentPort.postMessage({index:await downloadIndex()});}catch{parentPort.postMessage({error:'Patrick-bron niet bereikbaar of niet bruikbaar'});}}
