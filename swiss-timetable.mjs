import {swissDay,validSwissDay} from './swiss-timetable-source.mjs';
const ref=n=>'ch:1:sloid:'+n;
export const swissTimetableRoutes={
 bus230:{title:'Bus 230 Kandersteg – Blausee – Frutigen',sources:['bus'],ends:['76371','76318'],stops:['76371','76370','7507','76318'],labels:['Richting Frutigen','Richting Kandersteg']},
 thunersee:{title:'Boot Interlaken West – Spiez – Thun',sources:['thun'],ends:['7169','7150'],stops:['7169','7154','7150'],labels:['Richting Thun','Richting Interlaken West']},
 brienzersee:{title:'Boot Interlaken Ost – Brienz · trein naar Luzern',sources:['brienzBoat','brienzRail'],ends:['8370','8376'],labels:['Richting Luzern','Richting Interlaken Ost']}
};
function trim(trip,from,to,date){
 const a=trip.stops.findIndex(s=>s.code===ref(from)),b=trip.stops.findIndex(s=>s.code===ref(to));if(a<0||b<=a)return null;
 const stops=trip.stops.slice(a,b+1).map(s=>({...s})),first=stops[0],last=stops.at(-1);
 if(!first.departure||!last.arrival||swissDay(first.departure)!==date)return null;
 first.arrival=null;last.departure=null;return {...trip,stops,cancelled:trip.cancelled||stops.some(s=>s.cancelled)};
}
function eventRows(trips,codes){
 const rows=[];for(const code of codes){const stops=trips.map(t=>t.stops.find(s=>s.code===ref(code))),name=stops.find(Boolean)?.name;if(!name)continue;
  for(const [kind,label] of [['arrival','a.'],['departure','v.']])if(stops.some(s=>s?.[kind]))rows.push({key:code+':'+kind,code:ref(code),name,label,kind});
 }return rows;
}
function values(trip,rows){return rows.map(r=>trip.stops.find(s=>s.code===r.code)?.[r.kind]||null);}
export function compressBusColumns(columns){
 if(columns.length<5)return columns;
 const result=[columns[0]],last=columns.length-1;
 const same=(a,b)=>!a.cancelled&&!b.cancelled&&a.values.every((t,i)=>t==null?b.values[i]==null:b.values[i]!=null&&t-a.at===b.values[i]-b.at);
 for(let i=1;i<last;){let end=i,interval=columns[i+1]?.at-columns[i].at;
  if([5,10,15,20,30,60,120].includes(interval/60000))while(end+1<last&&columns[end+1].at-columns[end].at===interval&&same(columns[i],columns[end+1]))end++;
  if(end-i>=2){result.push({...columns[i],kind:'pattern',intervalMinutes:interval/60000,count:end-i+1,lastValues:columns[end].values,until:columns[end].at});i=end+1;}
  else{result.push(columns[i]);i++;}
 }result.push(columns[last]);return result;
}
export function buildSwissTimetable(route,date,direction,snapshots,margin=10){
 const config=swissTimetableRoutes[route],back=direction==='back',ends=back?[...config.ends].reverse():config.ends;
 let trips=snapshots[0].trips.filter(t=>route==='bus230'?t.mode==='bus'&&t.line==='230':t.mode==='water').map(t=>trim(t,...ends,date)).filter(Boolean).sort((a,b)=>a.stops[0].departure-b.stops[0].departure);
 const common={route,date,direction,title:config.title,labels:config.labels,source:'OJP · dienstregeling',loadedAt:new Date(Math.min(...snapshots.map(s=>s.at))).toISOString()};
 // Operating-day ranges are source-provided, not an assumed future year.
 const mins=snapshots.map(s=>s.min).filter(Boolean),maxes=snapshots.map(s=>s.max).filter(Boolean);if(mins.length)common.min=mins.sort().at(-1);if(maxes.length)common.max=maxes.sort()[0];
 if(route!=='brienzersee'){
  const codes=back?[...config.stops].reverse():config.stops;
  let rows=eventRows(trips,codes);
  if(route==='bus230')rows=rows.filter(r=>r.kind===(r.code===ref(ends[1])?'arrival':'departure'));
  let columns=trips.map((t,i)=>({kind:'trip',id:t.id,label:route==='bus230'?'Bus 230':'Boot '+(t.number||t.line||i+1),at:t.stops[0].departure,cancelled:t.cancelled,values:values(t,rows)}));
  if(route==='bus230'){columns=compressBusColumns(columns);if(columns.length){columns[0].label='Eerste bus';columns.at(-1).label=columns.length===1?'Enige bus':'Laatste bus';}}
  return {...common,rows,columns,tripCount:trips.length};
 }
 const rail=snapshots[1].trips.filter(t=>t.mode==='rail').map(t=>trim(t,...(back?['5000','8305']:['8305','5000']),date)).filter(t=>t&&!t.cancelled);
 const rows=back?[
  {name:'Luzern',label:'v.'},{name:'Brienz, station',label:'a.'},{name:'Overstap in Brienz',label:'min',kind:'wait'},{name:'Brienz (See)',label:'v.'},{name:'Interlaken Ost (See)',label:'a.'}
 ]:[{name:'Interlaken Ost (See)',label:'v.'},{name:'Brienz (See)',label:'a.'},{name:'Overstap in Brienz',label:'min',kind:'wait'},{name:'Brienz, station',label:'v.'},{name:'Luzern',label:'a.'}];
 const columns=trips.map((boat,i)=>{
  const departure=boat.stops[0].departure,arrival=boat.stops.at(-1).arrival;
  const candidates=rail.filter(t=>back?t.stops.at(-1).arrival<=departure-margin*60000:t.stops[0].departure>=arrival+margin*60000).sort((a,b)=>back?b.stops.at(-1).arrival-a.stops.at(-1).arrival:a.stops[0].departure-b.stops[0].departure);
  const train=boat.cancelled?null:candidates[0],wait=train?Math.round((back?departure-train.stops.at(-1).arrival:train.stops[0].departure-arrival)/60000):null;
  return {kind:'trip',id:boat.id,label:'Boot '+(boat.number||boat.line||i+1),train:train?((train.category||train.line||'Trein')+' '+train.number).trim():null,cancelled:boat.cancelled,values:back?[train?.stops[0].departure||null,train?.stops.at(-1).arrival||null,wait,departure,arrival]:[departure,arrival,wait,train?.stops[0].departure||null,train?.stops.at(-1).arrival||null]};
 });
 return {...common,margin,rows,columns,tripCount:trips.length};
}
export function createSwissTimetable(getSource,{now=Date.now}={}){
 return async({route,date=swissDay(now()),direction='out',margin=10})=>{
  margin=Number(margin);if(!swissTimetableRoutes[route]||!validSwissDay(date)||!['out','back'].includes(direction)||![5,10,15].includes(margin))return {status:400,payload:{error:'Kies een geldige route, datum en richting.'}};
  try{const snapshots=await Promise.all(swissTimetableRoutes[route].sources.map(s=>getSource(s==='brienzRail'&&direction==='back'?'brienzRailArrival':s,date)));return {status:200,payload:buildSwissTimetable(route,date,direction,snapshots,margin)};}
  catch{return {status:503,payload:{error:'De Zwitserse dienstregeling is tijdelijk niet beschikbaar. Probeer het later opnieuw.'}};}
 };
}
