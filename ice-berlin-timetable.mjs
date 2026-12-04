const day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(t);
const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function iceBerlinTimetable(plan,{date=day(Date.now()),direction='all',now=Date.now()}={}){
 if(!valid(date)||!['berlin','amsterdam','all'].includes(direction))return {status:400,payload:{error:'Kies een geldige datum en richting.'}};
 if(!plan||!Number.isFinite(plan.loadedAt)||now-plan.loadedAt>8*3600000)return {status:503,payload:{error:'De NDOV-dienstregeling wordt bijgewerkt. Probeer het over een ogenblik opnieuw.'}};
 const bounds={min:plan.min,max:plan.max};
 if(date<plan.min||date>plan.max)return {status:400,payload:{...bounds,error:'Deze datum valt buiten de beschikbare NDOV-dienstregeling.'}};
 const trains=[],seen=new Set();
 for(const j of plan.journeys){
  if(j.serviceDate!==date)continue;
  const stops=j.stops.filter(s=>s.active!==false&&s.callType!=='.'&&(s.arrival||s.departure));
  const h=stops.find(s=>s.code==='HGL');
  if(!h||h.category!=='ICE')continue;
  const heading=stops[0]?.country==='NL'?'berlin':'amsterdam';
  if(direction!=='all'&&direction!==heading)continue;
  const id=[j.number,h.departure||h.arrival].join('|');if(seen.has(id))continue;seen.add(id);
  trains.push({number:j.number,direction:heading,from:stops[0].name,to:stops.at(-1).name,sortTime:h.departure||h.arrival,stops});
 }
 trains.sort((a,b)=>a.sortTime-b.sortTime||a.number.localeCompare(b.number,undefined,{numeric:true}));
 // Merge differing routes without dropping diversion stops. Reverse westbound
 // services for a shared west-to-east axis when both directions are selected.
 const names=new Map(),edges=new Map(),degree=new Map();
 for(const t of trains){const s=direction==='all'&&t.direction==='amsterdam'?[...t.stops].reverse():t.stops;
  for(const x of s){names.set(x.code,x.name);if(!degree.has(x.code))degree.set(x.code,0);}
  for(let i=1;i<s.length;i++){const a=s[i-1].code,b=s[i].code;if(a===b)continue;const e=edges.get(a)||new Set();if(!e.has(b)){e.add(b);degree.set(b,degree.get(b)+1);}edges.set(a,e);}
 }
 const queue=[...degree].filter(([,n])=>!n).map(([id])=>id),ordered=[];
 while(queue.length){const id=queue.shift();ordered.push(id);for(const next of edges.get(id)||[]){degree.set(next,degree.get(next)-1);if(!degree.get(next))queue.push(next);}}
 // A circular diversion must not hide stations or break the table.
 for(const id of names.keys())if(!ordered.includes(id))ordered.push(id);
 return {status:200,payload:{...bounds,date,direction,source:'NDOV IFF',loadedAt:new Date(plan.loadedAt).toISOString(),trains,stations:ordered.map(code=>({code,name:names.get(code)}))}};
}
