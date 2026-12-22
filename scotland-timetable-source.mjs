import {IsolatedWorker as Worker} from './isolated-worker.mjs';
import {isMainThread,parentPort,workerData} from 'node:worker_threads';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Unzip,UnzipInflate} from 'fflate';
import {SCOTLAND_SCHEMA,SCOTLAND_GROUPS,createScotlandImporter,queryScotlandDatabase} from './scotland-timetable-db.mjs';
import {validUkDate} from './uk-timetable-db.mjs';
const endpoint='https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/scotland/';
const day=86400000;

export async function importScotland({directory,now=Date.now(),fetcher=fetch}){
 await mkdir(directory,{recursive:true});const metaFile=join(directory,'meta.json'),filename=join(directory,'timetable.sqlite');
 try{const m=JSON.parse(await readFile(metaFile,'utf8')),age=now-Date.parse(m.downloadedAt);if(m.schema===SCOTLAND_SCHEMA&&Number.isFinite(age)&&age>=-300000&&age<day){queryScotlandDatabase(filename,{route:'skye-bus',from:'portree',to:'armadale-bus',date:m.start});return m;}}catch{/* Build an independent snapshot. */}
 const temporary=join(directory,'building.sqlite');await rm(temporary,{force:true});const importer=createScotlandImporter(temporary,{downloadedAt:new Date(now).toISOString()});
 let reader;
 try{
  const zip=new Unzip(file=>{const sink=importer.file(file.name);if(!sink)return;file.ondata=(error,data,final)=>{if(error)throw error;sink(data,final);};file.start();});zip.register(UnzipInflate);
  const r=await fetcher(endpoint,{signal:AbortSignal.timeout(300000),redirect:'error'});if(!r.ok||Number(r.headers.get('content-length'))>768*1024**2)throw Error('Schotse bron niet beschikbaar of te groot');
  reader=r.body.getReader();let size=0;
  for(;;){const {value,done}=await reader.read();if(done){zip.push(new Uint8Array(),true);break;}size+=value.length;if(size>768*1024**2)throw Error('Schotse bron te groot');zip.push(value,false);}
  const meta=importer.finish();importer.close();await rename(temporary,filename);
  await writeFile(metaFile+'.tmp',JSON.stringify(meta));await rename(metaFile+'.tmp',metaFile);return meta;
 }catch(error){try{importer.close();}catch{}await rm(temporary,{force:true});throw error;}
 finally{await reader?.cancel().catch(()=>{});}
}
function worker(data,timeout=360000){return new Promise((resolve,reject)=>{
 const w=new Worker(new URL(import.meta.url),{workerData:{scotlandTask:true,...data},resourceLimits:{maxOldGenerationSizeMb:128},execArgv:process.execArgv.filter(x=>!x.startsWith('--input-type'))});
 const timer=setTimeout(()=>{void w.terminate();reject(Error('Schotse verwerking duurde te lang'));},timeout);
 w.once('message',m=>m.error?reject(Error(m.error)):resolve(m.result));w.once('error',()=>reject(Error('Schotse verwerking mislukt')));w.once('exit',code=>{clearTimeout(timer);if(code)reject(Error('Schotse verwerking gestopt'));});
});}
export function createScotlandTimetableSource({directory=process.env.SCOTLAND_TIMETABLE_CACHE_DIR||join(tmpdir(),'treinrondreis-scotland-timetable'),now=Date.now,runWorker=worker}={}){
 let importing,nextAttempt=0,tail=Promise.resolve(),pending=0,timer,warmup;
 const refresh=async()=>{
  if(importing)return importing;if(now()<nextAttempt)return;
  importing=runWorker({action:'import',directory,now:now()}).then(meta=>{nextAttempt=Date.parse(meta.downloadedAt)+day;return meta;},error=>{nextAttempt=now()+15*60000;throw error;}).finally(()=>{importing=null;});return importing;
 };
 return {refresh,
  async query(selection){
   if(!SCOTLAND_GROUPS.includes(selection.route)||!validUkDate(selection.date)||![selection.from,selection.to].every(s=>typeof s==='string'&&s.length>0&&s.length<100))return {status:400,payload:{error:'Kies een geldige route en datum.'}};
   if(pending>=8)return {status:503,payload:{error:'Dienstregeling is bezig. Probeer zo opnieuw.'}};
   pending++;const work=tail.catch(()=>{}).then(async()=>{
    let m;try{m=JSON.parse(await readFile(join(directory,'meta.json'),'utf8'));}catch{}
    if(!m||m.schema!==SCOTLAND_SCHEMA||!Number.isFinite(Date.parse(m.downloadedAt))||Date.parse(m.downloadedAt)>now()+300000||now()-Date.parse(m.downloadedAt)>7*day){void refresh().catch(()=>{});return {status:503,payload:{error:'De bus- en bootdienstregeling wordt geladen.'}};}
    if(now()>=nextAttempt)void refresh().catch(()=>{});
    try{return await runWorker({action:'query',filename:join(directory,'timetable.sqlite'),selection},15000);}catch{return {status:503,payload:{error:'Bus- en bootdienstregeling tijdelijk niet beschikbaar.'}};}
   }).finally(()=>{pending--;});tail=work;return work;
  },
  start(){if(timer)return;timer=setInterval(()=>void refresh().catch(()=>{}),15*60000);timer.unref();warmup=setTimeout(()=>void refresh().catch(()=>{}),120000);warmup.unref();},stop(){clearInterval(timer);clearTimeout(warmup);timer=null;},
 };
}
export const scotlandTimetableSource=createScotlandTimetableSource();
if(!isMainThread&&workerData?.scotlandTask){try{parentPort.postMessage({result:workerData.action==='import'?await importScotland(workerData):queryScotlandDatabase(workerData.filename,workerData.selection)});}catch{parentPort.postMessage({error:'Schotse bron niet bereikbaar of niet bruikbaar'});}}
