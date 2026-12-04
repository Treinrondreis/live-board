export const isFrankfurtStation=name=>/^(?:Duisburg Hbf|Düsseldorf Hbf|Köln(?:[ -].*)?|Frankfurt(?:\s*\(.*?\))? (?:Flughafen.*|Hbf)|Mannheim Hbf|Stuttgart Hbf|München Hbf)$/.test(name||'');
const day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(t);
const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function iceTimetable(plan,{corridor='berlin',date=day(Date.now()),direction=corridor,now=Date.now()}={}){
 // Old shared links must also show exactly one direction.
 if(direction==='all')direction=corridor;
 if(!valid(date)||!['berlin','frankfurt'].includes(corridor)||!([corridor,'amsterdam'].includes(direction)))return {status:400,payload:{error:'Kies een geldige datum en richting.'}};
 if(!plan||!Number.isFinite(plan.loadedAt)||now-plan.loadedAt>8*3600000)return {status:503,payload:{error:'De NDOV-dienstregeling wordt bijgewerkt. Probeer het over een ogenblik opnieuw.'}};
 const bounds={min:plan.min,max:plan.max};
 if(date<plan.min||date>plan.max)return {status:400,payload:{...bounds,error:'Deze datum valt buiten de beschikbare NDOV-dienstregeling.'}};
 const trains=[],seen=new Set();
 for(const j of plan.journeys){
  if(j.serviceDate!==date)continue;
  const stops=j.stops.filter(s=>s.active!==false&&s.callType!=='.'&&(s.arrival||s.departure));
  let heading,sortTime;
  if(corridor==='berlin'){
  const h=stops.find(s=>s.code==='HGL');
  if(!h||h.category!=='ICE')continue;
  // A shortened westbound service can start at Hengelo, also in NL. Determine
  // which side of Hengelo contains the Dutch west corridor, not the origin country.
  const hIndex=stops.indexOf(h),westIndex=stops.findIndex(s=>['ASD','HVS','AMF','APD','DV'].includes(s.code));
  heading=westIndex>=0?(westIndex<hIndex?'berlin':'amsterdam'):
   stops.slice(0,hIndex).some(s=>s.country&&s.country!=='NL')?'amsterdam':
   stops.slice(hIndex+1).some(s=>s.country&&s.country!=='NL')?'berlin':
   hIndex===0&&stops.length>1?'amsterdam':'berlin';
   sortTime=h.departure||h.arrival;
  }else{
   const nl=stops.findIndex(s=>s.country==='NL'),foreign=stops.findIndex(s=>s.country&&s.country!=='NL');
   if(nl<0||!stops.some(s=>s.category==='ICE'&&s.country==='NL'))continue;
   if(!stops.some(s=>isFrankfurtStation(s.name))&&!stops.some(s=>['AH','UT','VL'].includes(s.code)))continue;
   // Dutch endpoint order also identifies a shortened domestic part correctly.
   const dutch=stops.filter(s=>s.country==='NL'),ranks={ASD:0,UT:1,AH:2,VL:2},anchors=dutch.filter(s=>s.code in ranks);
   heading=foreign>=0?(nl<foreign?'frankfurt':'amsterdam'):
    anchors.length>1&&ranks[anchors[0].code]<ranks[anchors.at(-1).code]?'frankfurt':'amsterdam';
   const nlTime=heading==='frankfurt'?dutch[0]:dutch.at(-1);
   sortTime=nlTime.departure||nlTime.arrival;
  }
  if(direction!==heading)continue;
  const id=[j.number,sortTime].join('|');if(seen.has(id))continue;seen.add(id);
  trains.push({number:j.number,direction:heading,from:stops[0].name,to:stops.at(-1).name,sortTime,stops});
 }
 trains.sort((a,b)=>a.sortTime-b.sortTime||a.number.localeCompare(b.number,undefined,{numeric:true}));
 // Merge differing routes without dropping diversion stops.
 const names=new Map(),edges=new Map(),degree=new Map();
 for(const t of trains){const s=t.stops;
  for(const x of s){names.set(x.code,x.name);if(!degree.has(x.code))degree.set(x.code,0);}
  for(let i=1;i<s.length;i++){const a=s[i-1].code,b=s[i].code;if(a===b)continue;const e=edges.get(a)||new Set();if(!e.has(b)){e.add(b);degree.set(b,degree.get(b)+1);}edges.set(a,e);}
 }
 const queue=[...degree].filter(([,n])=>!n).map(([id])=>id),ordered=[];
 while(queue.length){const id=queue.shift();ordered.push(id);for(const next of edges.get(id)||[]){degree.set(next,degree.get(next)-1);if(!degree.get(next))queue.push(next);}}
 // A circular diversion must not hide stations or break the table.
 for(const id of names.keys())if(!ordered.includes(id))ordered.push(id);
 return {status:200,payload:{...bounds,date,direction,source:'NDOV IFF',loadedAt:new Date(plan.loadedAt).toISOString(),trains,stations:ordered.map(code=>({code,name:names.get(code),...(corridor==='frankfurt'?{primary:isFrankfurtStation(names.get(code))||trains.some(t=>t.stops.some(s=>s.code===code&&s.country==='NL')||t.stops[0].code===code||t.stops.at(-1).code===code)}:{})}))}};
}
