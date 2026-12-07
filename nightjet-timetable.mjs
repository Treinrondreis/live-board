import {createClient} from 'hafas-client';
import {profile} from 'hafas-client/p/oebb/index.js';
import {loadBoardCache,saveBoardCache} from './board-cache.mjs';
import {compactStopRows} from './timetable-stop-display.mjs';
import {validSwissDay} from './swiss-timetable-source.mjs';

export const nightjetTrains={
 '40421':{from:'8400058',to:'8103000',fallback:'8400071',title:'Amsterdam – Wien'},
 '40490':{from:'8103000',to:'8400058',fallback:'8000298',title:'Wien – Amsterdam'},
 '421':{from:'8400058',to:'8100108',fallback:'8400071',title:'Amsterdam – Innsbruck'},
 '420':{from:'8100108',to:'8400058',fallback:'8100001',title:'Innsbruck – Amsterdam'},
 '403':{from:'8400058',to:'8503000',fallback:'8400071',title:'Amsterdam – Zürich'},
 '402':{from:'8503000',to:'8400058',fallback:'8500010',title:'Zürich – Amsterdam'}
};
const client=createClient({...profile,transformReq:(ctx,req)=>({...profile.transformReq?.(ctx,req)||req,signal:AbortSignal.timeout(15000)})},'Treinrondreis Nightjet timetable');
const day=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(now);
const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=value=>{
 if(typeof value!=='string'||!/(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(Date.parse(value)))return null;
 const result={date:day(Date.parse(value)),time:local.format(Date.parse(value))};
 // These routes stay in one time zone. Reject impossible spring-DST
 // clocks rather than converting a provider's nonexistent 02:xx into 01:xx.
 return value.endsWith('Z')||value.slice(0,10)===result.date&&value.slice(11,16)===result.time?result:null;
};
const cleanName=s=>String(s||'').replace(/ \(Bahnsteige [^)]+\)$/,'').replace(/ Bahnhof$/,'');
const numbered=(line,n)=>line?.mode==='train'&&String(line.fahrtNr)===n&&String(line.name||'').replace(/\s/g,'')==='NJ'+n;
const midnight=date=>{const offset=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Amsterdam',timeZoneName:'longOffset'}).formatToParts(Date.parse(date+'T12:00:00Z')).find(p=>p.type==='timeZoneName').value.replace('GMT','');return new Date(date+'T00:00:00'+offset);};

// Every returned call belongs to one explicitly numbered provider trip. Static
// GTFS fragments, seat-car IC numbers and realtime clocks are never substituted.
export function nightjetTrip(leg,number,date){
 const def=nightjetTrains[number];if(!def||!numbered(leg?.line,number))return null;
 const departure=stamp(leg.plannedDeparture),arrival=stamp(leg.plannedArrival);
 if(!departure&&String(leg.plannedDeparture||'').startsWith(date))throw Error('Ongeldige vertrekdatum of tijd');
 if(departure?.date!==date)return null;
 if(!arrival||Date.parse(leg.plannedArrival)<=Date.parse(leg.plannedDeparture))throw Error('Ongeldige aankomstdatum of tijd');
 if(!leg.origin?.id||!leg.destination?.id||leg.origin.id!==def.from&&leg.destination.id!==def.to)return null;
 const calls=leg.stopovers;if(!Array.isArray(calls)||calls.length<2||calls.length>100||calls[0].stop?.id!==leg.origin.id||calls.at(-1).stop?.id!==leg.destination.id)throw Error('Onvolledige ritdetails');
 if(calls[0].plannedDeparture!==leg.plannedDeparture||calls.at(-1).plannedArrival!==leg.plannedArrival)throw Error('Riteindpunten verschillen');
 let last=-Infinity;
 const stops=calls.flatMap((s,i)=>{
  if(!s.stop?.id||!s.stop.name)throw Error('Halte ontbreekt');
  const a=i?stamp(s.plannedArrival):null,d=i===calls.length-1?null:stamp(s.plannedDeparture);
  if(s.plannedArrival&&!stamp(s.plannedArrival)||s.plannedDeparture&&!stamp(s.plannedDeparture))throw Error('Ongeldige lokale tijd');
  for(const value of [s.plannedArrival,s.plannedDeparture].filter(Boolean)){const t=Date.parse(value);if(!Number.isFinite(t)||t<last)throw Error('Tegenstrijdige geplande tijden');last=t;}
  if(!a&&!d)return [];if(s.boarding===false&&s.alighting===false&&i&&i<calls.length-1)return [];
  return [{code:s.stop.id,name:cleanName(s.stop.name),arrival:a,departure:d,cancelled:s.cancelled===true}];
 });
 if(!stops[0]?.departure||!stops.at(-1)?.arrival)throw Error('Geplande eindpunttijden ontbreken');
 return {id:leg.tripId||leg.id,number,label:'NJ '+number,departure,arrival,stops,cancelled:leg.cancelled===true,
  shortened:leg.origin.id!==def.from||leg.destination.id!==def.to};
}
export function nightjetRows(trips){
 // One direction per response; an uncommon second provider variant stays a
 // separate table instead of being silently merged into a fictitious trip.
 const order=[];for(const trip of trips)for(const stop of trip.stops)if(!order.some(s=>s.code===stop.code))order.push(stop);
 const rows=order.flatMap(stop=>['arrival','departure'].map(event=>({code:stop.code,name:stop.name,event,times:trips.map(t=>{const s=t.stops.find(s=>s.code===stop.code),time=s?.[event];return time?{...time,cancelled:t.cancelled||s.cancelled}:null;})})).filter(row=>row.times.some(Boolean)));
 return compactStopRows(rows,trips);
}
export function createNightjetTimetable({journeys=(...args)=>client.journeys(...args),departures=(...args)=>client.departures(...args),trip=(...args)=>client.trip(...args),load=loadBoardCache,save=saveBoardCache,now=Date.now,dailyLimit=128}={}){
 const pending=new Map(),failures=new Map();let cache,budget,tail=Promise.resolve();
 return async({train='40421',date=day(now())}={})=>{
  if(!Object.hasOwn(nightjetTrains,train)||!validSwissDay(date))return {status:400,payload:{error:'Kies een geldige trein en reisdatum.'}};
  if(date<day(now()-7*86400000)||date>day(now()+730*86400000))return {status:422,payload:{error:'Kies een datum binnen de beschikbare dienstregelingsperiode.'}};
  const key=train+'|'+date;if(pending.has(key))return pending.get(key);if(pending.size>=8)return {status:503,payload:{error:'Dienstregeling is bezig. Probeer zo opnieuw.'}};
  const payload=(snapshot,stale=false)=>({status:200,payload:{train,title:nightjetTrains[train].title,date,trips:snapshot.trips,rows:snapshot.trips.length===1?nightjetRows(snapshot.trips):[],tables:snapshot.trips.map(t=>({trip:t,rows:nightjetRows([t])})),meta:{source:'oebb',downloadedAt:new Date(snapshot.at).toISOString(),stale}}});
  const task=tail.catch(()=>{}).then(async()=>{
   cache??=new Map(((await load('OEBB:timetable:nightjet'))?.dates||[]).filter(s=>Object.hasOwn(nightjetTrains,s?.train)&&validSwissDay(s.date)&&Array.isArray(s.trips)&&s.trips.length<=4&&Number.isFinite(s.at)).slice(-64).map(s=>[s.train+'|'+s.date,s]));
   const cached=cache.get(key),age=cached?now()-cached.at:Infinity;
   if(cached&&age>=0&&age<(cached.trips.length?6*3600000:3600000))return payload(cached);
   if(now()<(failures.get(key)||0))return age>=0&&age<=86400000?payload(cached,true):{status:503,payload:{error:'Dienstregeling tijdelijk niet beschikbaar.'}};
   const today=day(now());budget??=await load('OEBB:timetable:nightjet:budget');if(budget?.date!==today)budget={date:today,count:0};
   const query=async f=>{if(budget.count>=dailyLimit)throw Error('Daglimiet');budget.count++;await save('OEBB:timetable:nightjet:budget',budget);return f();};
   try{
    const def=nightjetTrains[train],found=new Map(),put=l=>{const t=nightjetTrip(l,train,date);if(t){const signature=JSON.stringify(t.stops);found.set(signature,t);}};
    let laterThan,complete=false;const refs=new Set();
    for(let page=0;page<4;page++){
     const r=await query(()=>journeys(def.from,def.to,{...(laterThan?{laterThan}:{departure:midnight(date)}),transfers:0,results:6,stopovers:true,tickets:false,remarks:false,polylines:false}));
     if(!Array.isArray(r.journeys)||r.journeys.length>50)throw Error('Ongeldige ritselectie');
     for(const j of r.journeys)if(j.legs?.length===1)put(j.legs[0]);
     if(r.journeys.some(j=>stamp(j.legs?.[0]?.plannedDeparture)?.date>date)||r.laterRef===null){complete=true;break;}
     if(!r.laterRef||refs.has(r.laterRef))break;refs.add(r.laterRef);laterThan=r.laterRef;
    }
    if(!complete)throw Error('Niet alle ritten opgehaald');
    // A shortened train is absent from an end-to-end journey search. Read its
    // actual complete trip, as with NJ 402 starting at Basel instead of Zürich.
    if(!found.size)for(const station of [def.from,def.fallback]){
     const board=await query(()=>departures(station,{when:midnight(date),duration:1440,results:1000,remarks:false,products:{nationalExpress:true,national:true,interregional:true,regional:false,suburban:false,bus:false,ferry:false,subway:false,tram:false,onCall:false}}));
     const rows=board.departures||board;if(!Array.isArray(rows)||rows.length>1000)throw Error('Ongeldig vertrekbord');
     const candidates=rows.filter(d=>numbered(d.line,train)&&stamp(d.plannedWhen)?.date===date);if(candidates.length>4)throw Error('Te veel ritvarianten');
     for(const departure of candidates){if(!departure.tripId)throw Error('Ritnummer ontbreekt');const details=await query(()=>trip(departure.tripId,{stopovers:true,remarks:false}));put(details.trip);}
     if(found.size)break;
    }
    if(found.size>4)throw Error('Te veel ritvarianten');
    const snapshot={train,date,at:now(),trips:[...found.values()]};cache.delete(key);cache.set(key,snapshot);while(cache.size>64)cache.delete(cache.keys().next().value);
    await save('OEBB:timetable:nightjet',{dates:[...cache.values()]});failures.delete(key);return payload(snapshot);
   }catch{failures.set(key,now()+5000);while(failures.size>64)failures.delete(failures.keys().next().value);return age>=0&&age<=86400000?payload(cached,true):{status:503,payload:{error:'Dienstregeling tijdelijk niet beschikbaar.'}};}
  }).catch(()=>({status:503,payload:{error:'Dienstregeling tijdelijk niet beschikbaar.'}})).finally(()=>pending.delete(key));
  pending.set(key,task);tail=task;return task;
 };
}
