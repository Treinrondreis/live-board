import {ukTimetableSource} from './uk-timetable-source.mjs';
import {validUkDate} from './uk-timetable-db.mjs';

const line=['GLQ','SPR','DMR','DBC','HLU','GCH','ART','AUI','CNR','UTY','BRO','RAN','CRR','TUL','RYB','SBR','FTW','BNV','CPA','LHE','LCS','GLF','LCL','BSL','ARG','MRR','MLG'];
export function westHighlandTable(payload,direction){
 const codes=direction==='back'?[...line].reverse():line,from=codes[0],to=codes.at(-1);
 const trips=payload.trips.flatMap(t=>{
  const first=t.stops.findIndex(s=>s.code===from),last=t.stops.findIndex((s,i)=>i>first&&s.code===to);
  if(first<0||last<0)return [];
  const stops=t.stops.slice(first,last+1);
  return [{...t,stops}];
 }).sort((a,b)=>a.departure.time.localeCompare(b.departure.time));
 const shown=codes.filter(code=>trips.some(t=>t.stops.some(s=>s.code===code)));
 const rows=shown.flatMap((code,i)=>{
  const name=trips.flatMap(t=>t.stops).find(s=>s.code===code).name;
  return (i===0?['departure']:i===shown.length-1?['arrival']:['arrival','departure']).map(event=>({code,name,event,times:trips.map(t=>t.stops.find(s=>s.code===code)?.[event]||null)}));
 });
 return {...payload,title:direction==='back'?'Mallaig – Glasgow Queen Street':'Glasgow Queen Street – Mallaig',direction,trips,rows,notice:[payload.notice,trips.some(t=>t.throughPortion)?'Doorgaande rijtuigen via Crianlarich zijn gekoppeld volgens de expliciete brongegevens. Kies het juiste rijtuigdeel.':''].filter(Boolean).join(' ')};
}
export function createWestHighlandTimetable(source=ukTimetableSource){return async({date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short'}).format(new Date()),direction='out'}={})=>{
 if(!validUkDate(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige reisdatum en richting.'}};
 const r=await source.query({station:direction==='back'?'MLG':'GLQ',to:direction==='back'?'GLQ':'MLG',date,limit:100});
 if(r.status!==200)return r;
 if(r.payload.hasMore)return {status:503,payload:{error:'De ritselectie is niet volledig. Probeer later opnieuw.'}};
 return {status:200,payload:westHighlandTable(r.payload,direction)};
};}
