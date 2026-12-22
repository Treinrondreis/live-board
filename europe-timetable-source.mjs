import {IsolatedWorker as Worker} from './isolated-worker.mjs';
import {isMainThread,parentPort,workerData} from 'node:worker_threads';
import {mkdir,readFile,writeFile,rename,rm,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {EUROPE_SCHEMA,europeRoutes,importEuropeDatabase,queryEuropeDatabase} from './europe-timetable-db.mjs';
import {validUkDate} from './uk-timetable-db.mjs';
const day=86400000;
export const europeanDay=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(now);
async function boundedResponse(response,max){
 if(!response.ok||Number(response.headers.get('content-length'))>max)throw Error('Bron niet beschikbaar of te groot');
 const chunks=[];let size=0;const reader=response.body.getReader();
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('Bron te groot');chunks.push(value);}return Buffer.concat(chunks,size);}finally{await reader.cancel().catch(()=>{});}
}
export async function importEuropeSource({directory,source,now=Date.now(),fetcher=fetch}){
 await mkdir(directory,{recursive:true});let url={sncf:'https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip',dk:'https://www.rejseplanen.info/labs/GTFS.zip'}[source];
 if(!url)throw Error('Onbekende bron');
 const response=await fetcher(url,{headers:{'User-Agent':'Treinrondreis timetable/1.0'},signal:AbortSignal.timeout(240000)}),bytes=await boundedResponse(response,96*1024**2);
 const name=source+'-'+now+'.sqlite',file=join(directory,name);
 try{
  const meta=importEuropeDatabase(bytes,file,{source,downloadedAt:new Date(now).toISOString(),version:createHash('sha256').update(bytes).digest('hex').slice(0,16)});
  const key=source,pointer=join(directory,key+'.json');
  await writeFile(pointer+'.tmp',JSON.stringify({name,...meta}));await rename(pointer+'.tmp',pointer);
  // Queries use immutable snapshots. Keep the previous snapshot until it is
  // at least an hour old so an already queued read cannot lose its file.
  for(const old of await readdir(directory))if(old!==name&&old.startsWith(key+'-')&&/^.+-(\d{13})\.sqlite$/.test(old)&&now-Number(old.match(/-(\d{13})\.sqlite$/)[1])>3600000)await rm(join(directory,old),{force:true}).catch(()=>{});
  return meta;
 }catch(error){await rm(file,{force:true});throw error;}
}
function worker(data,timeout=300000){return new Promise((resolve,reject)=>{
 const w=new Worker(new URL(import.meta.url),{workerData:{europeTask:true,...data},resourceLimits:{maxOldGenerationSizeMb:data.action==='query'?64:256},execArgv:process.execArgv.filter(x=>!x.startsWith('--input-type'))});
 const timer=setTimeout(()=>{void w.terminate();reject(Error('Dienstregeling duurt te lang'));},timeout);
 w.once('message',m=>m.error?reject(Error(m.error)):resolve(m.result));w.once('error',()=>reject(Error('Verwerking mislukt')));w.once('exit',code=>{clearTimeout(timer);if(code)reject(Error('Verwerking gestopt'));});
});}
export function createEuropeTimetableSource({directory=process.env.EUROPE_TIMETABLE_CACHE_DIR||join(tmpdir(),'treinrondreis-europe-timetable'),now=Date.now,runWorker=worker}={}){
 const importing=new Map(),retry=new Map(),cache=new Map(),pending=new Map();let importTail=Promise.resolve(),queryTail=Promise.resolve();
 const refresh=(source)=>{
  const key=source;if(importing.has(key)||now()<(retry.get(key)||0))return;
  const task=importTail.catch(()=>{}).then(()=>runWorker({action:'import',directory,source,now:now()})).then(()=>retry.set(key,now()+day),()=>retry.set(key,now()+15*60000)).finally(()=>importing.delete(key));
  importing.set(key,task);importTail=task;
 };
 return {async query({route,date=europeanDay(now()),direction='out'}={}){
  const def=europeRoutes[route];if(!Object.hasOwn(europeRoutes,route)||!validUkDate(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige route, datum en richting.'}};
  if(date<europeanDay(now()-7*day)||date>europeanDay(now()+730*day))return {status:422,payload:{error:'Kies een datum binnen de beschikbare dienstregelingsperiode.'}};
  if(def.source==='oebb')return {status:400,payload:{error:'Kies de Zwitserse bron.'}};
  const key=def.source;let meta;
  try{meta=JSON.parse(await readFile(join(directory,key+'.json'),'utf8'));}catch{}
  const age=now()-Date.parse(meta?.downloadedAt),valid=meta?.schema===EUROPE_SCHEMA&&Number.isFinite(age)&&age>=-300000&&age<=7*day&&/^[a-z0-9-]+\.sqlite$/.test(meta.name);
  if(!valid){refresh(def.source);return {status:503,payload:{error:'Dienstregeling wordt geladen. Even geduld.'}};}
  if(age>day)refresh(def.source);
  const requestKey=[meta.name,route,date,direction].join('|');if(cache.has(requestKey))return cache.get(requestKey);if(pending.has(requestKey))return pending.get(requestKey);
  if(pending.size>=8)return {status:503,payload:{error:'Dienstregeling is bezig. Probeer zo opnieuw.'}};
  const task=queryTail.catch(()=>{}).then(async()=>{try{const result=await runWorker({action:'query',filename:join(directory,meta.name),selection:{route,date,direction}},15000);if(result.status===200){cache.set(requestKey,result);while(cache.size>64)cache.delete(cache.keys().next().value);}return result;}catch{return {status:503,payload:{error:'Dienstregeling tijdelijk niet beschikbaar.'}};}}).finally(()=>pending.delete(requestKey));
  pending.set(requestKey,task);queryTail=task;return task;
 }};
}
export const europeTimetableSource=createEuropeTimetableSource();
if(!isMainThread&&workerData?.europeTask){try{parentPort.postMessage({result:workerData.action==='import'?await importEuropeSource(workerData):queryEuropeDatabase(workerData.filename,workerData.selection)});}catch{parentPort.postMessage({error:'Dienstregelingsbron niet bereikbaar of niet bruikbaar'});}}
