import {europeRoutes,europeStopKey,buildEuropeTable} from './europe-timetable-db.mjs';
import {europeanDay,europeTimetableSource} from './europe-timetable-source.mjs';
import {validSwissDay,swissDay} from './swiss-timetable-source.mjs';
const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function createEuropeTimetable({gtfs=europeTimetableSource,swiss,now=Date.now}={}){
 return async({route,date=europeanDay(now()),direction='out'}={})=>{
  if(!Object.hasOwn(europeRoutes,route)||!validSwissDay(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige route, datum en richting.'}};
  if(date<europeanDay(now()-7*86400000)||date>europeanDay(now()+730*86400000))return {status:422,payload:{error:'Kies een datum binnen de beschikbare dienstregelingsperiode.'}};
  if(route!=='basel-milaan')return gtfs.query({route,date,direction});
  try{
   // One Basel board per direction, shared with the existing persistent OJP
   // cache and daily quota. Arrival events supply the previous Italian calls.
   const snapshot=await swiss(direction==='out'?'baselDepartures':'baselArrivals',date);
   const clock=timestamp=>timestamp==null?null:{date:swissDay(timestamp),time:local.format(timestamp)};
   const input=snapshot.trips.filter(t=>/^EC\d*$/.test(t.category)||/^EC\d*$/.test(t.line)).map(t=>({id:t.id,number:t.number,label:['EC',t.number].filter(Boolean).join(' '),stops:t.stops.map(s=>({code:europeStopKey(s.name),name:s.name,arrival:clock(s.arrival),departure:clock(s.departure)}))}));
   const result=buildEuropeTable(input,{route,date,direction},{source:'ojp',start:snapshot.min,end:snapshot.max,downloadedAt:new Date(snapshot.at).toISOString()});
   // An empty border-truncated source must not look like proof that there are
   // no trains to Italy. Keep that distinction explicit on the page.
   if(!result.payload.trips.length&&input.length)return {status:503,payload:{error:'De bron levert nog geen volledige ritten tot Milaan voor deze datum.'}};
   return result;
  }catch{return {status:503,payload:{error:'De dienstregeling Basel–Milaan is tijdelijk niet beschikbaar.'}};}
 };
}
