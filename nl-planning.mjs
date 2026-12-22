import {buildNightjetCalendar,nightjetNumbers} from './nightjet-calendar.mjs';
import {trackModule} from './memory-stats.mjs';
import {IsolatedWorker as Worker} from './isolated-worker.mjs';
import {isMainThread,parentPort,workerData} from 'node:worker_threads';
import {unzipSync} from 'fflate';
import {saveBoardCache,loadBoardCache} from './board-cache.mjs';
import {buildDutchIceCalendar,createDutchIceDateCache} from './nl-ice-calendar.mjs';
import {iceTimetableNumbers} from './ice-timetable-config.mjs';
const dayKey=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
const clock=t=>new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'}).format(t);
const wallFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function localTime(date,minutes){
 const wall=Date.parse(date)+(minutes*60000);let result=wall;
 for(let i=0;i<3;i++){const p=Object.fromEntries(wallFormat.formatToParts(result).map(x=>[x.type,x.value]));result+=wall-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);}
 return result;
}
export function parseDutchPlan(bytes,stations,now=Date.now(),options={}){
 const files=unzipSync(bytes,{filter:f=>['delivery.dat','footnote.dat','stations.dat','timetbls.dat'].includes(f.name)&&f.originalSize<100*1024*1024});
 const read=f=>{if(!files[f])throw Error('IFF ontbreekt: '+f);return new TextDecoder(options.encoding||'windows-1252').decode(files[f]);};
 const fields=read('delivery.dat').trim().split(','),date=s=>s.slice(4,8)+'-'+s.slice(2,4)+'-'+s.slice(0,2),start=date(fields[1]),end=date(fields[2]);
 const notes=new Map(read('footnote.dat').split('#').slice(1).map(b=>{const l=b.split(/[\r\n]+/).filter(Boolean);return [l[0].trim(),l.slice(1).join('').trim()];}));
 const names=new Map(read('stations.dat').split(/[\r\n]+/).filter(l=>l&&!l.startsWith('@')).map(l=>{const f=l.split(',');return [f[1].trim().toUpperCase(),f.at(-1).trim()];}));
 const countries=new Map(read('stations.dat').split(/[\r\n]+/).filter(l=>l&&!l.startsWith('@')).map(l=>{const f=l.split(',');return [f[1].trim().toUpperCase(),f[4].trim()];}));
 const selected=new Map(stations.map(s=>[s.code.toUpperCase(),s.name])),rows=[],iceJourneys=[];
 const selectedNumbers=new Set(options.trainNumbers||[]);
 const firstDate=options.firstDate||dayKey(now-86400000),lastDate=options.lastDate||dayKey(now+2*86400000);
 for(const block of read('timetbls.dat').split('#').slice(1)){
  const lines=block.split(/[\r\n]+/).filter(Boolean),records=prefix=>lines.filter(l=>l[0]===prefix).map(l=>l.slice(1).split(',').map(s=>s.trim()));
  if(!lines.some(l=>['>','+','.','<'].includes(l[0])&&selected.has(l.slice(1).split(',')[0].trim().toUpperCase()))&&!records('%').some(s=>selectedNumbers.has(String(Number(s[1])))))continue;
  const services=records('%'),running=records('-'),categories=records('&');
  if(options.iceOnly&&!categories.some(c=>c[0]==='ICE'))continue;
  for(let day=Date.parse(firstDate);day<=Date.parse(lastDate);day+=86400000){
   const serviceDate=new Date(day).toISOString().slice(0,10);if(serviceDate<start||serviceDate>end)continue;
   const index=Math.round((day-Date.parse(start))/86400000),active=n=>notes.get(n)?.[index]==='1';
   if(!running.some(r=>active(r[0])))continue;
   const stops=[];let current=null,last=-1,offset=0;
   const time=s=>{let m=Number(s.slice(0,2))*60+Number(s.slice(2));if(m<last)offset+=1440;last=m;return localTime(serviceDate,m+offset);};
   for(const line of lines){
    if(['>','+','.','<'].includes(line[0])){
     const [code,...times]=line.slice(1).split(',').map(s=>s.trim());
     const arrival=line[0]==='>'?null:time(times[0]),departure=line[0]==='<'?null:line[0]==='.'?arrival:time(times.at(-1));
     current={code:code.toUpperCase(),arrival,departure,track:'',callType:line[0]};stops.push(current);
    }else if(line[0]==='?'&&current){const [,track,note]=line.slice(1).split(',').map(s=>s.trim());if(active(note))current.track=track;}
   }
   for(const service of services){
    const first=Number(service[3])-1,last=Number(service[4])-1;
    if(!categories.some(c=>c[0]==='ICE'&&Number(c[1])<=last+1&&Number(c[2])>=first+1))continue;
    const journeyStops=stops.slice(first,last+1).map((s,i)=>({...s,name:names.get(s.code)||s.code,country:countries.get(s.code)||'',ordinal:first+i+1,active:running.some(r=>active(r[0])&&first+i+1>=+r[1]&&first+i+1<=+r[2]),category:categories.find(c=>first+i+1>=+c[1]&&first+i+1<=+c[2])?.[0]||''}));
    if((!options.includeForeign&&!journeyStops.some(s=>s.country==='NL'))||!running.some(r=>active(r[0])&&Number(r[1])<=last+1&&Number(r[2])>=first+1))continue;
    iceJourneys.push({id:`${serviceDate}|${Number(service[1])}`,number:String(Number(service[1])),serviceDate,from:journeyStops[0]?.name,to:journeyStops.at(-1)?.name,stops:journeyStops});
   }
   for(let i=0;!options.iceOnly&&i<stops.length;i++){
    const stop=stops[i],ordinal=i+1;
    if(!selected.has(stop.code)||!stop.departure||!running.some(r=>active(r[0])&&ordinal>=+r[1]&&ordinal<=+r[2]))continue;
    const service=services.find(s=>ordinal>=+s[3]&&ordinal<+s[4]);if(!service)continue;
    const number=String(Number(service[1])),category=categories.find(c=>ordinal>=+c[1]&&ordinal<+c[2])?.[0]||'';
    if(/^(DZ|FLX|WB|WEST)$/.test(category))continue;
    const id=['IFF',serviceDate,lines[0],ordinal].join('|'),futureRoute=stops.slice(i+1).map(s=>names.get(s.code)||s.code),planned=stop.departure;
    rows.push({id,source:'NDOV_IFF',sourceTripId:lines[0],serviceDate,number,category,train:category+' '+number,trainKey:serviceDate+'|'+number,observedAt:selected.get(stop.code),stationCode:stop.code,countryCode:'NL',eventMode:'departure',plannedTimestamp:planned,expectedTimestamp:planned,plannedTime:clock(planned),time:clock(planned),currentTime:clock(planned),plannedTrack:stop.track,currentTrack:'',track:stop.track||'—',delay:0,hasRealtime:false,cancelled:false,status:'',from:names.get(stops[0].code)||stops[0].code,to:futureRoute.at(-1)||'',route:futureRoute,futureRoute,messageTimestamp:now});
   }
  }
 }
 return {rows,iceJourneys,validThrough:lastDate,loadedAt:now,feedStart:start,feedEnd:end};
}
let plan=null,busy=false;
export const nlPlanningState={status:'starting',count:0,lastSuccessAt:null,error:null};
export async function restoreDutchPlan(){plan=await loadBoardCache('NDOV:plan');if(plan)Object.assign(nlPlanningState,{status:'cached',count:plan.rows.length,lastSuccessAt:new Date(plan.loadedAt).toISOString()});}
export async function refreshDutchPlan(stations){
 if(busy)return;busy=true;
 try{const response=await fetch('https://data.ndovloket.nl/ns/ns-latest.zip',{signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('IFF HTTP '+response.status);
 const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>30*1024*1024)throw Error('IFF te groot');
 const next=await new Promise((resolve,reject)=>{const worker=new Worker(new URL(import.meta.url),{workerData:{bytes,stations,now:Date.now()},transferList:[bytes.buffer]});worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>{if(code)reject(Error('IFF verwerking mislukt'));});});
 if(!next.rows.length)throw Error('IFF bevat geen vertrekken');await saveBoardCache('NDOV:plan',next);plan=next;Object.assign(nlPlanningState,{status:'ready',count:next.rows.length,lastSuccessAt:new Date(next.loadedAt).toISOString(),error:null});
 }catch(e){nlPlanningState.status='error';nlPlanningState.error=e.message;}finally{busy=false;}
}
export function startDutchPlan(stations){void refreshDutchPlan(stations);setInterval(()=>void refreshDutchPlan(stations),6*3600000).unref();}
export function dutchPlannedRows(station,now=Date.now()){return (plan?.rows||[]).filter(r=>r.observedAt===station&&r.plannedTimestamp>=now-600000&&r.plannedTimestamp<now+86400000);}
const nightjetDate=createDutchIceDateCache((calendar,date)=>new Promise((resolve,reject)=>{
 const worker=new Worker(new URL(import.meta.url),{workerData:{nightjetCalendar:calendar,date}});
 const timeout=setTimeout(()=>{void worker.terminate();reject(Error('IFF-datumverwerking timeout'));},10000);
 worker.once('message',result=>{clearTimeout(timeout);resolve(result);});
 worker.once('error',error=>{clearTimeout(timeout);reject(error);});
 worker.once('exit',code=>{clearTimeout(timeout);if(code)reject(Error('IFF-datumverwerking mislukt'));});
}));
export async function dutchNightjetPlan(date){
 const calendar=plan?.nightjetTimetable;
 if(!calendar)return null;
 const result=await nightjetDate(calendar,date);
 return {...result,rows:result.journeys};
}
export function dutchIceJourneys(){return plan?.iceJourneys||[];}
const berlinDate=createDutchIceDateCache((calendar,date)=>new Promise((resolve,reject)=>{
 const worker=new Worker(new URL(import.meta.url),{workerData:{berlinCalendar:calendar,date}});
 const timeout=setTimeout(()=>{void worker.terminate();reject(Error('IFF-datumverwerking timeout'));},10000);
 worker.once('message',result=>{clearTimeout(timeout);resolve(result);});
 worker.once('error',error=>{clearTimeout(timeout);reject(error);});
 worker.once('exit',code=>{clearTimeout(timeout);if(code)reject(Error('IFF-datumverwerking mislukt'));});
}));
export function dutchIceTimetablePlan(date,corridor='berlin'){
 const calendar=plan?.berlinTimetable;
 if(calendar?.format!==3)return Promise.resolve(null);
 return berlinDate(calendar,date||dayKey(Date.now()));
}
export function combineDutchRows(planned,realtime,now=Date.now()){
 const same=(a,b)=>String(a.number)===String(b.number)&&a.serviceDate===b.serviceDate&&Math.abs(a.plannedTimestamp-b.plannedTimestamp)<3*3600000;
 return [...planned.filter(p=>!realtime.some(r=>same(p,r))),...realtime.filter(r=>!r.departed&&!r.notBoardable&&(r.cancelled?r.plannedTimestamp:r.expectedTimestamp)>=now-600000).map(r=>{const base=planned.find(p=>same(p,r));return base?{...base,...r,futureRoute:r.futureRoute?.length?r.futureRoute:base.futureRoute}:r;})];
}
if(!isMainThread&&workerData?.nightjetCalendar){
 const calendar=workerData.nightjetCalendar;
 const result=parseDutchPlan(new Uint8Array(Buffer.from(calendar.archive,'base64')),calendar.stations,calendar.loadedAt,{firstDate:workerData.date,lastDate:workerData.date,encoding:calendar.encoding,trainNumbers:nightjetNumbers});
 parentPort.postMessage(result.rows.filter(r=>nightjetNumbers.includes(r.number)));
}else if(!isMainThread&&workerData?.berlinCalendar){
 const calendar=workerData.berlinCalendar;
 const result=parseDutchPlan(new Uint8Array(Buffer.from(calendar.archive,'base64')),calendar.stations||[{code:'HGL',name:'Hengelo'}],calendar.loadedAt,{firstDate:workerData.date,lastDate:workerData.date,iceOnly:true,encoding:calendar.encoding,trainNumbers:iceTimetableNumbers,includeForeign:true});
 parentPort.postMessage(result.iceJourneys);
}else if(!isMainThread&&workerData?.stations){
 const result=parseDutchPlan(workerData.bytes,workerData.stations,workerData.now);
 result.berlinTimetable=buildDutchIceCalendar(workerData.bytes,workerData.now);
 result.nightjetTimetable=buildNightjetCalendar(workerData.bytes,workerData.now);
 parentPort.postMessage(result);
}
trackModule('nl-planning',()=>({plan:plan||[]}));
