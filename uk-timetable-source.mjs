import {IsolatedWorker as Worker} from './isolated-worker.mjs';
import {isMainThread,parentPort,workerData} from 'node:worker_threads';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {buildUkDatabase,queryUkDatabase,validUkDate,UK_SCHEMA} from './uk-timetable-db.mjs';

const root='https://github.com/planarnetwork/gb-transit/releases/latest/download/';
export async function boundedUkDownload(url,limit,fetcher=fetch){
 const r=await fetcher(url,{signal:AbortSignal.timeout(60000)});
 if(!r.ok||Number(r.headers.get('content-length'))>limit)throw Error('Britse bron niet beschikbaar of te groot');
 const reader=r.body.getReader(),parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw Error('Britse bron te groot');parts.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return Buffer.concat(parts);
}
async function importUk({directory,now}){
 await mkdir(directory,{recursive:true});
 const metadata=JSON.parse((await boundedUkDownload(root+'feed-meta.json',128*1024)).toString());
 const built=Date.parse(metadata.built);
 if(!Number.isFinite(built)||now-built>3*86400000||built>now+300000)throw Error('Britse bron niet actueel bevestigd');
 const metaPath=join(directory,'meta.json'),filename=join(directory,'timetable.sqlite');
 try{const old=JSON.parse(await readFile(metaPath,'utf8'));if(old.schema===UK_SCHEMA&&old.built===metadata.built){queryUkDatabase(filename,{station:'PAD',date:old.start,limit:1,includeStops:false});return old;}}catch{/* Build a complete new snapshot. */}
 let holidays=[],holidaysAvailable=false;
 try{const h=JSON.parse((await boundedUkDownload('https://www.gov.uk/bank-holidays.json',256*1024)).toString());holidays=[...new Set(['england-and-wales','scotland'].flatMap(region=>h[region]?.events?.map(e=>e.date)||[]))];holidaysAvailable=['england-and-wales','scotland'].every(region=>h[region]?.events?.length)&&holidays.every(validUkDate);}catch{/* No automatic confirmation without a holiday calendar. */}
 const bytes=await boundedUkDownload(root+'gtfs.zip',40*1024*1024),temporary=join(directory,'building.sqlite');
 await rm(temporary,{force:true});
 try{
  const result=buildUkDatabase(temporary,bytes,{built:metadata.built,version:metadata.feed_version,holidays,holidaysAvailable:Boolean(holidaysAvailable)});
  if(result.start.replaceAll('-','')!==metadata.feed_start_date||result.end.replaceAll('-','')!==metadata.feed_end_date)throw Error('Bronvensters komen niet overeen');
  await rename(temporary,filename);
  await writeFile(metaPath+'.tmp',JSON.stringify(result));await rename(metaPath+'.tmp',metaPath);return result;
 }catch(e){await rm(temporary,{force:true});throw e;}
}

function runWorker(data,timeout=240000){return new Promise((resolve,reject)=>{
 const w=new Worker(new URL(import.meta.url),{workerData:{ukTask:true,...data},execArgv:process.execArgv.filter(a=>!a.startsWith('--input-type')),resourceLimits:{maxOldGenerationSizeMb:256}});
 const timer=setTimeout(()=>{void w.terminate();reject(Error('Britse dienstregeling verwerken duurde te lang'));},timeout);
 w.once('message',message=>message.error?reject(Error(message.error)):resolve(message.result));
 w.once('error',()=>reject(Error('Britse dienstregeling verwerken mislukt')));
 w.once('exit',code=>{clearTimeout(timer);if(code)reject(Error('Britse verwerking gestopt'));});
});}
export function createUkTimetableSource({directory=process.env.UK_TIMETABLE_CACHE_DIR||join(tmpdir(),'treinrondreis-uk-timetable'),now=Date.now,worker=runWorker}={}){
 let importing=null,lastAttempt=0,tail=Promise.resolve(),pending=0,timer;
 const refresh=async()=>{
  if(importing)return importing;
  if(lastAttempt&&now()-lastAttempt<3600000)return;
  lastAttempt=now();
  importing=worker({action:'import',directory,now:now()}).finally(()=>{importing=null;});return importing;
 };
 const query=async selection=>{
  if(!validUkDate(selection.date)||typeof selection.station!=='string'||selection.station.length>100||selection.to&&String(selection.to).length>100||selection.offset!==undefined&&(!Number.isInteger(selection.offset)||selection.offset<0||selection.offset>5000)||selection.limit!==undefined&&(!Number.isInteger(selection.limit)||selection.limit<1||selection.limit>100))return {status:400,payload:{error:'Kies een geldige datum en station.'}};
  if(pending>=8)return {status:503,payload:{error:'Dienstregeling is bezig. Probeer het over een ogenblik.'}};
  pending++;
  const work=tail.catch(()=>{}).then(async()=>{
   let meta;try{meta=JSON.parse(await readFile(join(directory,'meta.json'),'utf8'));}catch{}
   if(!meta||meta.schema!==UK_SCHEMA||now()-Date.parse(meta.built)>3*86400000){void refresh().catch(()=>{});return {status:503,payload:{error:'De Britse dienstregeling wordt bijgewerkt of is nog niet beschikbaar.'}};}
   if(now()-lastAttempt>=3600000)void refresh().catch(()=>{});
   try{return await worker({action:'query',filename:join(directory,'timetable.sqlite'),selection},15000);}catch{return {status:503,payload:{error:'Britse dienstregeling tijdelijk niet beschikbaar.'}};}
  }).finally(()=>{pending--;});tail=work;return work;
 };
 return {query,refresh,start(){if(timer)return;timer=setInterval(()=>void refresh().catch(()=>{}),3600000);timer.unref();setTimeout(()=>void refresh().catch(()=>{}),30000).unref();},stop(){clearInterval(timer);timer=null;}};
}
export const ukTimetableSource=createUkTimetableSource();
if(!isMainThread&&workerData?.ukTask){
 try{const result=workerData.action==='import'?await importUk(workerData):queryUkDatabase(workerData.filename,workerData.selection);parentPort.postMessage({result});}
 catch{parentPort.postMessage({error:'Britse bron niet bereikbaar, niet actueel of niet bruikbaar'});}
}
