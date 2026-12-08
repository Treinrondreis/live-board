import {swissDay,validSwissDay} from './swiss-timetable-source.mjs';
import {numberedRows} from './oebb-numbered-timetable.mjs';
import {createSleeperTimetable} from './sleeper-timetable.mjs';
import {createPatrickRouteTimetable} from './patrick-route-timetable.mjs';

export const scenicRoutes={
 'goldenpass-express':{title:'GoldenPass Express',labels:['Richting Interlaken','Richting Montreux'],source:'swiss'},
 'european-sleeper-praag':{title:'European Sleeper Brussel – Praag',labels:['Richting Praag','Richting Brussel'],trains:['453','452'],source:'oebb'},
 'european-sleeper-milaan':{title:'European Sleeper Brussel – Milaan',labels:['Richting Milaan','Richting Brussel'],trains:['401','400'],source:'oebb'},
 'hamburg-praag':{title:'Railjet Hamburg – Praag',labels:['Richting Praag','Richting Hamburg'],source:'patrick'}
};
const code=n=>'ch:1:sloid:'+n;
const west=new Set(['7492','7493','7483'].map(code));
const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=t=>t==null?null:{date:swissDay(t),time:time.format(t)};

export function goldenpassTrips(snapshot,date,direction){
 const segments=snapshot.trips.filter(t=>t.mode==='rail'&&t.line==='GPX'&&/^\d+$/.test(t.number));
 const roots=segments.filter(t=>direction==='back'?west.has(t.stops[0]?.code):t.stops[0]?.code===code('1300'));
 const found=new Map();
 for(const root of roots){
  if(!root.stops[0].departure||swissDay(root.stops[0].departure)!==date)continue;
  let stops=root.stops.map(s=>({...s})),ids=[root.id],complete=false,cancelled=root.cancelled===true;
  for(let depth=0;depth<3;depth++){
   const last=stops.at(-1);complete=direction==='back'?last.code===code('1300'):west.has(last.code);if(complete)break;
   const candidates=segments.filter(t=>!ids.includes(t.id)&&t.number===root.number&&t.id.split('|')[0]===root.id.split('|')[0]&&t.stops[0]?.code===last.code&&last.arrival!=null&&t.stops[0].departure>=last.arrival&&t.stops[0].departure-last.arrival<=30*60000);
   if(candidates.length!==1)break;const next=candidates[0];ids.push(next.id);cancelled ||=next.cancelled===true;stops=[...stops.slice(0,-1),{...last,departure:next.stops[0].departure,cancelled:last.cancelled||next.stops[0].cancelled},...next.stops.slice(1).map(s=>({...s}))];
  }
  if(!complete)throw Error('GoldenPass-bron bevat geen eenduidig volledig traject');
  let last=-Infinity;for(const s of stops)for(const v of [s.arrival,s.departure].filter(v=>v!=null)){if(!Number.isFinite(v)||v<last)throw Error('Tegenstrijdige GoldenPass-tijden');last=v;}
  stops=stops.map(s=>({...s,arrival:stamp(s.arrival),departure:stamp(s.departure)}));stops[0].arrival=null;stops.at(-1).departure=null;
  const trip={id:ids.join('+'),number:root.number,label:'GPX '+root.number,stops,departure:stops[0].departure,arrival:stops.at(-1).arrival,proof:ids,cancelled};
  found.set(JSON.stringify([trip.number,trip.stops]),trip);
 }
 return [...found.values()].sort((a,b)=>a.departure.time.localeCompare(b.departure.time));
}
export function createScenicTimetable(getSwiss,{sleeper=createSleeperTimetable(),patrick=createPatrickRouteTimetable(),now=Date.now}={}){
 return async({route,date=swissDay(now()),direction='out'}={})=>{
  if(!Object.hasOwn(scenicRoutes,route)||!validSwissDay(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige route, datum en richting.'}};
  if(date<swissDay(now()-7*86400000)||date>swissDay(now()+730*86400000))return {status:422,payload:{error:'Kies een datum binnen de beschikbare dienstregelingsperiode.'}};
  const def=scenicRoutes[route];let result;
  if(def.source==='patrick')result=await patrick({date,direction});
  else if(def.source==='oebb')result=await sleeper({date,train:def.trains[direction==='back'?1:0]});
  else try{
   const snapshot=await getSwiss('goldenpass',date),trips=goldenpassTrips(snapshot,date,direction);
   result={status:200,payload:{trips,tables:trips.map(trip=>({trip,rows:numberedRows([trip])})),meta:{source:'Zwitserse open data · OJP',downloadedAt:new Date(snapshot.at).toISOString(),stale:false}}};
  }catch{return {status:503,payload:{error:'De Zwitserse dienstregeling is tijdelijk niet beschikbaar.'}};}
  return {...result,payload:{...result.payload,route,date,direction,title:def.title,labels:def.labels}};
 };
}
