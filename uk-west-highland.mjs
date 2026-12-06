import {ukTimetableSource} from './uk-timetable-source.mjs';
import {validUkDate} from './uk-timetable-db.mjs';

const line=['GLQ','SPR','DMR','DBC','HLU','GCH','ART','AUI','CNR','UTY','BRO','RAN','CRR','TUL','RYB','SBR','FTW','BNV','CPA','LHE','LCS','GLF','LCL','BSL','ARG','MRR','MLG'];
const mainStops={GLQ:'Glasgow Queen Street',CNR:'Crianlarich',RAN:'Rannoch',CRR:'Corrour',FTW:'Fort William',GLF:'Glenfinnan',ARG:'Arisaig',MLG:'Mallaig'};
const identities=t=>(t.tripIds||[t.tripId]).flatMap((id,i)=>id?[id+'|'+(t.serviceDates?.[i]||t.serviceDate)]:[]);
export function mergeWestHighlandTrips(through,local){
 const trips=[...through];
 for(const candidate of local){const keys=identities(candidate);if(!trips.some(t=>identities(t).some(key=>keys.includes(key))))trips.push(candidate);}
 return trips;
}
export function westHighlandTable(payload,direction){
 const codes=direction==='back'?[...line].reverse():line,from=codes[0],to=codes.at(-1);
 const trips=payload.trips.flatMap(t=>{
  const first=t.stops.findIndex(s=>s.code===from||s.code==='FTW'&&!t.stops.some(p=>p.code===from)),last=t.stops.findIndex((s,i)=>i>first&&(s.code===to||s.code==='FTW'&&!t.stops.some(p=>p.code===to)));
  if(first<0||last<0)return [];
  const stops=t.stops.slice(first,last+1).map((s,i,a)=>({...s,...(i===0?{arrival:null}:{}),...(i===a.length-1?{departure:null}:{})}));
  const local=stops[0].code!==from||stops.at(-1).code!==to;
  return [{...t,stops,local,partialLabel:local?(stops[0].code!==from?'Vanaf Fort William':'Tot Fort William'):'',sleeper:/caledonian sleeper/i.test(t.operator||'')}];
 }).sort((a,b)=>{const event=direction==='back'?'departure':'arrival',key=t=>{const time=t.stops.find(s=>s.code==='MLG')?.[event]||t.stops[0].departure;return (time?.date||'')+'T'+(time?.time||'');};return key(a).localeCompare(key(b));});
 const shown=codes.filter(code=>Object.hasOwn(mainStops,code)||trips.some(t=>t.stops.some(s=>s.code===code)));
 const makeRows=all=>shown.filter(code=>all||Object.hasOwn(mainStops,code)).flatMap(code=>{
  const name=trips.flatMap(t=>t.stops).find(s=>s.code===code)?.name||mainStops[code];
  const events=code===from?['departure']:code===to?['arrival']:all||['CNR','FTW'].includes(code)?['arrival','departure']:['departure'];
  return events.map(event=>({code,name,event,times:trips.map(t=>t.stops.find(s=>s.code===code)?.[event]||null)}));
 });
 return {...payload,title:direction==='back'?'Mallaig – Glasgow Queen Street':'Glasgow Queen Street – Mallaig',direction,trips,rows:makeRows(false),allRows:makeRows(true),notice:[payload.notice,trips.some(t=>t.local)?'Ook treinen die slechts een deel van het traject rijden; buiten dat traject staan streepjes.':'',trips.some(t=>t.sleeper)?'De Caledonian Sleeper rijdt niet naar Mallaig.':'',trips.some(t=>t.throughPortion)?'Kies richting Mallaig het juiste rijtuigdeel bij de splitsing in Crianlarich.':''].filter(Boolean).join(' ')};
}
export function createWestHighlandTimetable(source=ukTimetableSource){return async({date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short'}).format(new Date()),direction='out'}={})=>{
 if(!validUkDate(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige reisdatum en richting.'}};
 const r=await source.query({station:direction==='back'?'MLG':'GLQ',to:direction==='back'?'GLQ':'MLG',date,limit:100});
 if(r.status!==200)return r;
 const local=await source.query({station:direction==='back'?'MLG':'FTW',to:direction==='back'?'FTW':'MLG',date,limit:100});
 if(local.status!==200)return local;
 const glasgow=await source.query({station:direction==='back'?'FTW':'GLQ',to:direction==='back'?'GLQ':'FTW',date,limit:100});
 if(glasgow.status!==200)return glasgow;
 const snapshots=[r.payload,local.payload,glasgow.payload];
 if(snapshots.some(p=>p.hasMore||p.meta?.built!==r.payload.meta?.built))return {status:503,payload:{error:'De ritselectie is niet volledig of wordt bijgewerkt. Probeer later opnieuw.'}};
 return {status:200,payload:westHighlandTable({...r.payload,trips:mergeWestHighlandTrips(mergeWestHighlandTrips(r.payload.trips,local.payload.trips),glasgow.payload.trips),notice:[...new Set(snapshots.map(p=>p.notice))].filter(Boolean).join(' ')},direction)};
};}
