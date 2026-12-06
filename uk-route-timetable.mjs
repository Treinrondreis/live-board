import {ukTimetableSource} from './uk-timetable-source.mjs';
import {scotlandTimetableSource} from './scotland-timetable-source.mjs';
import {validUkDate} from './uk-timetable-db.mjs';

const railStops={INV:'Inverness',DIN:'Dingwall',PLK:'Plockton',KYL:'Kyle station',AVM:'Aviemore',PTH:'Perth',EDB:'Edinburgh Waverley',BWK:'Berwick-upon-Tweed',NCL:'Newcastle'};
export const ukRouteDefinitions=Object.freeze({
 'inverness-kyle-fort-william':{title:'Inverness – Kyle – Fort William',kind:'connected',first:{type:'rail',from:'INV',to:'KYL'},second:{type:'kyle-bus',from:'kyle-bus',to:'fort-william-bus'},points:['INV','DIN','PLK','KYL','kyle-bus','fort-william-bus'],transferName:'Kyle',minutes:5},
 'inverness-newcastle':{title:'Inverness – Newcastle',kind:'rail',first:{type:'rail',from:'INV',to:'NCL'},points:['INV','AVM','PTH','EDB','NCL']},
 'edinburgh-newcastle':{title:'Edinburgh – Newcastle',kind:'rail',first:{type:'rail',from:'EDB',to:'NCL'},points:['EDB','BWK','NCL']},
 // CalMac has only published its winter timetable so far (checked 6 Dec 2026).
 // GTFS's wider calendar alone is not evidence that summer sailings are confirmed.
 'portree-armadale-mallaig':{title:'Portree – Armadale – Mallaig',kind:'connected',first:{type:'skye-bus',from:'portree',to:'armadale-bus'},second:{type:'armadale-ferry',from:'armadale-ferry',to:'mallaig-ferry'},points:['portree','broadford','armadale-bus','armadale-ferry','mallaig-ferry'],transferName:'Armadale',minutes:15,backMinutes:5,publishedEnd:'2027-03-25'},
});
const names={...railStops,'kyle-bus':'Kyle bushalte','fort-william-bus':'Fort William',portree:'Portree',broadford:'Broadford','armadale-bus':'Armadale bushalte','armadale-ferry':'Armadale veerhaven','mallaig-ferry':'Mallaig'};
const ukLocal=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function timestamp(t){
 if(!t)return NaN;const base=Date.parse(t.date+'T'+t.time+':00Z'),target=t.date+'T'+t.time;
 const matches=[base,base-3600000,base+3600000].filter(value=>{if(!Number.isFinite(value))return false;const p=Object.fromEntries(ukLocal.formatToParts(new Date(value)).map(p=>[p.type,p.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`===target;});
 // Ambiguous or nonexistent clocks on a daylight-saving transition are not
 // enough evidence to promise a timed connection.
 return matches.length===1?matches[0]:NaN;
}
const nextDate=date=>new Date(Date.parse(date)+86400000).toISOString().slice(0,10);
const reverse=leg=>({...leg,from:leg.to,to:leg.from});
const boundTrip=(trip,leg)=>{
 const first=trip.stops.findIndex(s=>s.code===leg.from&&s.boarding!==false&&s.departure?.date===trip.departure?.date&&s.departure?.time===trip.departure?.time),last=trip.stops.findIndex((s,i)=>i>first&&s.code===leg.to&&s.alighting!==false&&(!trip.arrival||s.arrival?.date===trip.arrival.date&&s.arrival?.time===trip.arrival.time));
 if(first<0||last<0)return null;
 const stops=trip.stops.slice(first,last+1).map((s,i,a)=>({...s,arrival:i?s.arrival:null,departure:i<a.length-1?s.departure:null}));
 if(!stops[0].departure||!stops.at(-1).arrival)return null;
 return {...trip,stops,departure:stops[0].departure,arrival:stops.at(-1).arrival,mode:leg.type==='rail'?'rail':leg.type==='armadale-ferry'?'ferry':'bus'};
};
export function connectUkTrips(first,second,{minutes,maxMinutes=1440}={}){
 return first.map(t=>{const arrival=timestamp(t.arrival);const next=second.find(s=>timestamp(s.departure)>=arrival+minutes*60000&&timestamp(s.departure)<=arrival+maxMinutes*60000);
  return {legs:next?[t,next]:[t],connection:next?{minutes:Math.round((timestamp(next.departure)-arrival)/60000),minimum:minutes}:null};
 });
}
export function routeTable({route,date,direction,trips,meta,secondFrom,firstTo,transferName}){
 const def=ukRouteDefinitions[route],codes=direction==='back'?[...def.points].reverse():def.points;
 const rows=codes.flatMap((code,i)=>{
  const events=i===0||code===secondFrom?['departure']:i===codes.length-1||code===firstTo?['arrival']:trips.some(t=>t.legs.some(l=>l.changeAt===code))?['arrival','departure']:['departure'];
  return events.map(event=>({code,name:names[code],event,times:trips.map(t=>{const leg=t.legs.find(l=>l.stops.some(s=>s.code===code));return leg?.stops.find(s=>s.code===code)?.[event]||null;})}));
 });
 if(transferName){const index=rows.findIndex(r=>r.code===secondFrom);rows.splice(index,0,{code:'transfer',name:'Overstap '+transferName,event:'transfer',times:trips.map(t=>t.connection?{minutes:t.connection.minutes}:null)});}
 return {route,date,direction,title:direction==='back'?def.title.split(' – ').reverse().join(' – '):def.title,trips,rows,meta,planned:true,holidayUnverified:trips.some(t=>t.legs.some(l=>l.holidayUnverified))};
}
export function createUkRouteTimetable({rail=ukTimetableSource,scotland=scotlandTimetableSource}={}){
 const query=async(leg,date)=>{
  const r=leg.type==='rail'?await rail.query({station:leg.from,to:leg.to,date,limit:100}):await scotland.query({route:leg.type,from:leg.from,to:leg.to,date});
  if(r.status!==200)return r;if(r.payload.hasMore)return {status:503,payload:{error:'De ritselectie is niet volledig.'}};
  return {...r,payload:{...r.payload,trips:r.payload.trips.map(t=>boundTrip(t,leg)).filter(Boolean)}};
 };
 return async({route,date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short'}).format(new Date()),direction='out'}={})=>{
  if(!Object.hasOwn(ukRouteDefinitions,route)||!validUkDate(date)||!['out','back'].includes(direction))return {status:400,payload:{error:'Kies een geldige route, datum en richting.'}};
  const def=ukRouteDefinitions[route];let first=def.first,second=def.second;
  if(def.publishedEnd&&date>def.publishedEnd)return {status:422,payload:{error:'Zomerdienstregeling boot nog niet bevestigd.',meta:{end:def.publishedEnd}}};
  if(direction==='back'){first=reverse(second||first);second=second?reverse(def.first):null;}
  const a=await query(first,date);if(a.status!==200)return a;let trips=a.payload.trips.map(t=>({legs:[t]})),start=a.payload.meta.start,end=a.payload.meta.end;
  if(second){
   const b=await query(second,date);if(b.status!==200)return b;
   if(first.type!=='rail'&&second.type!=='rail'&&(a.payload.meta.version!==b.payload.meta.version||a.payload.meta.downloadedAt!==b.payload.meta.downloadedAt))return {status:503,payload:{error:'Dienstregeling wordt bijgewerkt.'}};
   let onward=b.payload.trips;
   // A late first leg may arrive after midnight. Read the next day only then.
   if(a.payload.trips.some(t=>t.arrival.date!==date)&&nextDate(date)<=b.payload.meta.end){const c=await query(second,nextDate(date));if(c.status!==200)return c;if(c.payload.meta.version!==b.payload.meta.version||(c.payload.meta.built||c.payload.meta.downloadedAt)!==(b.payload.meta.built||b.payload.meta.downloadedAt))return {status:503,payload:{error:'Dienstregeling wordt bijgewerkt.'}};onward=[...onward,...c.payload.trips];}
   trips=connectUkTrips(a.payload.trips,onward,{minutes:direction==='back'?(def.backMinutes||def.minutes):def.minutes});
   start=[start,b.payload.meta.start].sort().at(-1);end=[end,b.payload.meta.end].sort()[0];
  }
  if(def.publishedEnd&&end>def.publishedEnd)end=def.publishedEnd;
  return {status:200,payload:routeTable({route,date,direction,trips,meta:{start,end},firstTo:second?first.to:null,secondFrom:second?.from,transferName:def.transferName})};
 };
}
