import bindings from 'gtfs-realtime-bindings';
import {unzipSync,strFromU8} from 'fflate';
import {csv,visitZipCsv} from './reisschema-feeds.mjs';
import {IsolatedWorker as Worker} from './isolated-worker.mjs';
import {isMainThread,parentPort,workerData} from 'node:worker_threads';

export function trainIdentity(label){
 const text=String(label||'').toUpperCase().trim();
 const bracket=text.match(/\(([^)]+)\)/)?.[1];
 const numbers=(bracket?bracket.match(/\d{2,6}/g):text.match(/\d{1,6}[A-Z]?\s*$/)?.map(x=>x.trim()))||[];
 const raw=text.replace(/\s+/g,'').replace(/\(?\d.*$/,'');
 const kind=({SPRINTER:'SPR',EUROCITY:'EC',NIGHTJET:'NJ',RAILJET:'RJ',FRECCIAROSSA:'FR'})[raw]||raw;
 return {numbers:[...new Set(numbers.map(n=>n.replace(/^0+(?=\d)/,'')))],kind};
}
export function localStamp(day,time,zone='Europe/Amsterdam'){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day||'')||!/^\d{1,3}:[0-5]\d(?::[0-5]\d)?$/.test(time||''))return null;
 const [h,m,s=0]=time.split(':').map(Number),wanted=Date.parse(day+'T00:00:00Z')+(h*3600+m*60+s)*1000;
 if(!Number.isFinite(wanted))return null;let value=wanted;
 for(let i=0;i<3;i++){const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(value).map(x=>[x.type,x.value]));const rendered=Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);value+=wanted-rendered;}
 return value;
}
export function indexGtfs(bytes,wanted){
 const numbers=new Set(wanted),files=unzipSync(bytes,{filter:f=>['stops.txt','routes.txt','trips.txt'].includes(f.name)&&f.originalSize<64*1024*1024});
 if(!files['stops.txt']||!files['trips.txt']||!files['routes.txt'])throw Error('Incomplete GTFS');
 const stops=new Map([...csv(strFromU8(files['stops.txt']))].map(s=>[s.stop_id,s.stop_name]));
 const routes=new Map([...csv(strFromU8(files['routes.txt']))].map(s=>[s.route_id,s]));
 const trips=new Map();
 for(const t of csv(strFromU8(files['trips.txt']))){const r=routes.get(t.route_id)||{},identity=trainIdentity(t.trip_short_name||r.route_short_name);if(!identity.numbers.some(n=>numbers.has(n)))continue;if(r.route_type&&Number(r.route_type)!==2&&!(Number(r.route_type)>=100&&Number(r.route_type)<200))continue;trips.set(t.trip_id,{number:identity.numbers[0],category:identity.kind||r.route_short_name||'',stops:[]});}
 visitZipCsv(bytes,'stop_times.txt',s=>{const t=trips.get(s.trip_id);if(t&&stops.has(s.stop_id))t.stops.push({id:s.stop_id,station:stops.get(s.stop_id),sequence:Number(s.stop_sequence),arrival:s.arrival_time,departure:s.departure_time});});
 for(const t of trips.values()){t.stops.sort((a,b)=>a.sequence-b.sequence);t.route=t.stops.map(s=>s.station);}
 return Object.fromEntries(trips);
}
export function realtimeEvents(feed,index,now=Date.now()){
 const sourceTime=Number(feed.header?.timestamp)*1000;
 if(!Number.isFinite(sourceTime)||sourceTime>now+60000||now-sourceTime>10*60000)throw Error('Stale GTFS-RT');
 const rows=[];
 for(const entity of feed.entity||[]){if(entity.isDeleted)continue;const update=entity.tripUpdate,trip=update?.trip,t=index[trip?.tripId],d=trip?.startDate;if(!t||!/^\d{8}$/.test(d||''))continue;
  const day=d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8),at=(Number(update.timestamp)||Number(feed.header.timestamp))*1000;
  if(now-at>10*60000||at>now+60000)continue;
  const canceled=trip.scheduleRelationship===3;
  for(const s of t.stops){const st=(update.stopTimeUpdate||[]).find(u=>u.stopId===s.id&&(!Object.hasOwn(u,'stopSequence')||Number(u.stopSequence)===s.sequence));
   for(const mode of ['arrival','departure']){const planned=localStamp(day,s[mode],'Europe/Berlin'),event=st?.[mode];if(!planned)continue;
    const skipped=st?.scheduleRelationship===1,hasTime=event&&Object.hasOwn(event,'time'),hasDelay=event&&Object.hasOwn(event,'delay');
    if(!hasTime&&!hasDelay&&!canceled&&!skipped)continue;
    const expected=hasTime?Number(event.time)*1000:hasDelay?planned+Number(event.delay)*1000:null;
    rows.push({source:'GTFS.de RT',number:t.number,category:t.category,station:s.station,mode,planned,expected,actual:null,realtime:true,cancelled:canceled||skipped,observedAt:at,serviceDate:day,runId:trip.tripId+'|'+day,route:t.route});
   }
  }
 }
 return rows;
}
async function bounded(url,headers,limit,fetcher){const r=await fetcher(url,{headers,signal:AbortSignal.timeout(30000),redirect:'error'});if(!r.ok||Number(r.headers.get('content-length')||0)>limit)throw Error('Feed unavailable');const chunks=[];let size=0;try{for await(const part of r.body){size+=part.length;if(size>limit)throw Error('Feed too large');chunks.push(part);}}catch{throw Error('Feed unavailable');}return Buffer.concat(chunks);}
export function createGtfsRealtime({env=process.env,fetcher=fetch,clock=Date.now}={}){
 let index,signature='',until=0,pending=null;
 return {async read(legs){
  const numbers=[...new Set(legs.flatMap(l=>trainIdentity(l.train_number).numbers))].sort(),key=numbers.join(',');if(!numbers.length)return {rows:[],status:'not_needed'};
  try{
   if(!index||key!==signature||clock()>=until){
    if(!pending)pending=(async()=>{const authenticated=env.REISSCHEMA_PATRICK_USER&&env.REISSCHEMA_PATRICK_PASSWORD;
     if(!authenticated)throw Error('Existing Patrick credentials unavailable');
     const url='https://download.gtfs.de/treinrondreis/latest.zip';
     const headers=authenticated?{Authorization:'Basic '+Buffer.from(env.REISSCHEMA_PATRICK_USER+':'+env.REISSCHEMA_PATRICK_PASSWORD).toString('base64')}:{};
     const bytes=await bounded(url,headers,32*1024*1024,fetcher);
     const result=await new Promise((resolve,reject)=>{const w=new Worker(new URL(import.meta.url),{workerData:{reizigersIndex:true,bytes,numbers},resourceLimits:{maxOldGenerationSizeMb:256}});const timer=setTimeout(()=>{void w.terminate();reject(Error('Index timeout'));},45000);w.once('message',resolve);w.once('error',reject);w.once('exit',c=>{clearTimeout(timer);if(c)reject(Error('Index stopped'));});});
     index=result;signature=key;until=clock()+6*3600000;
    })().finally(()=>pending=null);await pending;
   }
   const headers=env.REISSCHEMA_PATRICK_USER&&env.REISSCHEMA_PATRICK_PASSWORD?{Authorization:'Basic '+Buffer.from(env.REISSCHEMA_PATRICK_USER+':'+env.REISSCHEMA_PATRICK_PASSWORD).toString('base64')}:{};
   const bytes=await bounded('https://realtime.gtfs.de/realtime-treinrondreis.pb',headers,32*1024*1024,fetcher);
   const feed=bindings.transit_realtime.FeedMessage.decode(bytes),rows=realtimeEvents(feed,index,clock());
   return {rows,status:'ready',timestamp:Number(feed.header.timestamp)*1000,matchedTrips:new Set(rows.map(r=>r.runId)).size};
  }catch{return {rows:[],status:'unavailable',error:'GTFS.de realtime of bijbehorende ritindex niet beschikbaar; overige bronnen blijven actief.'};}
 }};
}
if(!isMainThread&&workerData?.reizigersIndex)parentPort.postMessage(indexGtfs(workerData.bytes,workerData.numbers));
