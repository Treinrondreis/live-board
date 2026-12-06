import {createClient} from 'hafas-client';
import {profile} from 'hafas-client/p/oebb/index.js';
import {loadBoardCache,saveBoardCache} from './board-cache.mjs';
import {europeStopKey} from './europe-timetable-db.mjs';
import {swissDay,validSwissDay} from './swiss-timetable-source.mjs';
const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const client=createClient({...profile,transformReq:(ctx,req)=>({...profile.transformReq?.(ctx,req)||req,signal:AbortSignal.timeout(15000)})},'Treinrondreis timetable embeds');
// These are verified HAFAS codes. Italian HAFAS and Swiss DiDok identifiers
// differ: Milano Centrale is 8300046 here, not the Swiss feed's 8301700.
const stations={basel:'8500010',milano:'8300046'};
const clock=value=>value&&/(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value))?{date:swissDay(Date.parse(value)),time:local.format(Date.parse(value))}:null;
export function milanoTrip(journey,from,to,date){
 if(journey.legs?.length!==1)return null;const leg=journey.legs[0];
 if(leg.origin?.id!==from||leg.destination?.id!==to||leg.line?.mode!=='train'||!/^EC\s*\d+$/.test(leg.line.name||''))return null;
 const departure=clock(leg.plannedDeparture),arrival=clock(leg.plannedArrival);if(departure?.date!==date||!arrival)return null;
 if(!leg.tripId||!Array.isArray(leg.stopovers)||leg.stopovers.length<2||leg.stopovers[0].stop?.id!==from||leg.stopovers.at(-1).stop?.id!==to)throw Error('Onvolledige ritdetails');
 const stops=leg.stopovers.map(s=>({code:europeStopKey(s.stop.name),name:s.stop.name,arrival:s.alighting===false?null:clock(s.plannedArrival),departure:s.boarding===false?null:clock(s.plannedDeparture)}));
 if(!stops[0].departure||!stops.at(-1).arrival)throw Error('Geplande eindpunttijden ontbreken');
 return {id:leg.tripId,number:String(leg.line.fahrtNr||leg.line.name.match(/\d+$/)[0]),label:leg.line.name,stops};
}
export function createMilanoTimetableSource({journeys=(...args)=>client.journeys(...args),load=loadBoardCache,save=saveBoardCache,now=Date.now,dailyLimit=128}={}){
 const pending=new Map(),failures=new Map();let cache,budget,tail=Promise.resolve();
 return async(direction,date)=>{
  if(!['out','back'].includes(direction)||!validSwissDay(date))throw Error('Ongeldige selectie');
  const key=direction+'|'+date;if(pending.has(key))return pending.get(key);if(pending.size>=8)throw Error('Dienstregeling is bezig');
  const task=tail.catch(()=>{}).then(async()=>{
   cache??=new Map((await load('OEBB:timetable:milano'))?.dates?.filter(s=>s?.date&&s?.direction&&Array.isArray(s.trips)).slice(-16).map(s=>[s.direction+'|'+s.date,s])||[]);
   const cached=cache.get(key);if(cached&&now()>=cached.at&&now()-cached.at<6*3600000)return cached;
   if(now()<(failures.get(key)||0))throw Error('Bron tijdelijk niet beschikbaar');
   const day=swissDay(now());budget??=await load('OEBB:timetable:milano:budget');if(budget?.date!==day)budget={date:day,count:0};
   const from=stations[direction==='out'?'basel':'milano'],to=stations[direction==='out'?'milano':'basel'],trips=new Map(),refs=new Set();let laterThan,complete=false;
   for(let page=0;page<4;page++){
    if(budget.count>=dailyLimit)throw Error('Daglimiet dienstregeling bereikt');budget.count++;await save('OEBB:timetable:milano:budget',budget);
    // Let Intl choose the Swiss UTC offset; the departure is local midnight.
    const offset=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Zurich',timeZoneName:'longOffset'}).formatToParts(Date.parse(date+'T00:00:00Z')).find(p=>p.type==='timeZoneName').value.replace('GMT','');
    const result=await journeys(from,to,{...(laterThan?{laterThan}:{departure:new Date(date+'T00:00:00'+offset)}),transfers:0,results:20,stopovers:true,tickets:false,remarks:false,polylines:false});
    if(!Array.isArray(result.journeys)||result.journeys.length>100)throw Error('Ongeldige ritselectie');
    for(const journey of result.journeys){const trip=milanoTrip(journey,from,to,date);if(trip)trips.set(trip.id,trip);}
    const dates=result.journeys.map(j=>clock(j.legs?.[0]?.plannedDeparture)?.date).filter(Boolean);
    if(dates.some(d=>d>date)||result.laterRef===null){complete=true;break;}
    if(!result.laterRef||refs.has(result.laterRef))break;refs.add(result.laterRef);laterThan=result.laterRef;
   }
   if(!complete)throw Error('Dienstregeling is niet volledig');
   const snapshot={date,direction,at:now(),trips:[...trips.values()]};cache.delete(key);cache.set(key,snapshot);while(cache.size>16)cache.delete(cache.keys().next().value);
   await save('OEBB:timetable:milano',{dates:[...cache.values()]});failures.delete(key);return snapshot;
  }).catch(error=>{failures.set(key,now()+15*60000);while(failures.size>32)failures.delete(failures.keys().next().value);throw error;}).finally(()=>pending.delete(key));
  pending.set(key,task);tail=task;return task;
 };
}
export const milanoTimetableSource=createMilanoTimetableSource();
