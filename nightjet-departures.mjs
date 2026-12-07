// Public NDOV departures only. Never transfer evidence between train portions.
export function nightjetDepartures(planned,observations,now=Date.now(),feedFresh=true){
 const date=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
 const today=date(now);
 return {generatedAt:new Date(now).toISOString(),feedFresh,groups:[['Wenen / Innsbruck',['40421','421']],['Zürich',['403','60403']]].map(([title,numbers])=>{
  const allowed=r=>numbers.includes(String(r.number))&&r.countryCode==='NL'&&r.eventMode==='departure'&&Number.isFinite(r.plannedTimestamp)&&date(r.plannedTimestamp)>=today&&r.plannedTimestamp<now+36*3600000;
  const entries=new Map(),key=r=>[r.number,r.stationShortCode||r.stationCode,r.plannedTimestamp].join('|');
  for(const r of planned.filter(allowed))entries.set(key(r),{plan:r,report:null});
  for(const r of observations.filter(r=>r.source==='NDOV'&&allowed(r))){const k=key(r),e=entries.get(k)||{plan:r,report:null};if(!e.report||r.messageTimestamp>e.report.messageTimestamp)e.report=r;entries.set(k,e);}
  return {title,numbers,departures:[...entries.values()].map(({plan,report:r})=>{
   const fresh=Boolean(r&&feedFresh&&Number.isFinite(r.messageTimestamp)&&now-r.messageTimestamp>=-60000&&now-r.messageTimestamp<=900000);
   const realtime=Boolean(fresh&&r.hasRealtime&&Number.isFinite(r.expectedTimestamp));
   return {number:String(plan.number),station:plan.observedAt,planned:plan.plannedTimestamp,expected:realtime?r.expectedTimestamp:null,delay:realtime?Math.round((r.expectedTimestamp-plan.plannedTimestamp)/60000):null,track:fresh?(r.currentTrack||r.plannedTrack||null):(plan.plannedTrack||null),trackKind:fresh&&r.currentTrack?'current':'planned',status:!r?'schedule':!fresh?'stale':r.cancelled?'cancelled':r.notBoardable?'not-boardable':r.departed?'departed':realtime?'forecast':'unknown',messageAt:Number.isFinite(r?.messageTimestamp)?new Date(r.messageTimestamp).toISOString():null};
  }).sort((a,b)=>a.planned-b.planned||a.station.localeCompare(b.station)||a.number.localeCompare(b.number))};
 })};
}
