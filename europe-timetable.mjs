import {europeRoutes,buildEuropeTable} from './europe-timetable-db.mjs';
import {europeanDay,europeTimetableSource} from './europe-timetable-source.mjs';
import {validSwissDay} from './swiss-timetable-source.mjs';
import {milanoTimetableSource} from './milano-timetable-source.mjs';
export function createEuropeTimetable({gtfs=europeTimetableSource,milano=milanoTimetableSource,now=Date.now}={}){
 return async({route,date=europeanDay(now()),direction='out'}={})=>{
  if(!Object.hasOwn(europeRoutes,route)||!validSwissDay(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige route, datum en richting.'}};
  if(date<europeanDay(now()-7*86400000)||date>europeanDay(now()+730*86400000))return {status:422,payload:{error:'Kies een datum binnen de beschikbare dienstregelingsperiode.'}};
  if(route!=='basel-milaan')return gtfs.query({route,date,direction});
  try{
   const snapshot=await milano(direction,date);
   return buildEuropeTable(snapshot.trips,{route,date,direction},{source:'oebb',downloadedAt:new Date(snapshot.at).toISOString()});
  }catch{return {status:503,payload:{error:'De dienstregeling Basel–Milaan is tijdelijk niet beschikbaar.'}};}
 };
}
