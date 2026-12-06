import {XMLParser,XMLValidator} from 'fast-xml-parser';
import {loadBoardCache,saveBoardCache} from './board-cache.mjs';
const parser=new XMLParser({removeNSPrefix:true,parseTagValue:false,ignoreAttributes:true});
const list=x=>x==null?[]:Array.isArray(x)?x:[x];
const text=x=>x&&typeof x==='object'?text(x.Text??x['#text']):String(x??'');
const yes=x=>x===true||x==='true'||x==='1';
export const swissDay=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',dateStyle:'short'}).format(t);
export const validSwissDay=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export const stopBase=ref=>String(ref||'').match(/^ch:1:sloid:\d+/)?.[0]||String(ref||'');
export const swissTimetableSources={bus:{id:'76371',mode:'bus'},thun:{id:'7169',mode:'water'},brienzBoat:{id:'8370',mode:'water'},brienzRail:{id:'8305',mode:'rail'},brienzRailArrival:{id:'8305',mode:'rail',event:'arrival'},baselDepartures:{id:'10',mode:'rail',event:'departure'},baselArrivals:{id:'10',mode:'rail',event:'arrival'}};
export function swissTimetableRequest(source,date,now){
 const at=new Date(now).toISOString(),offset=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Zurich',timeZoneName:'longOffset'}).formatToParts(Date.parse(date+'T00:00:00Z')).find(p=>p.type==='timeZoneName').value.replace('GMT','');
 return `<OJP xmlns="http://www.vdv.de/ojp" xmlns:siri="http://www.siri.org.uk/siri" version="2.0"><OJPRequest><siri:ServiceRequest><siri:RequestTimestamp>${at}</siri:RequestTimestamp><siri:RequestorRef>Treinrondreis_prod</siri:RequestorRef><OJPStopEventRequest><siri:RequestTimestamp>${at}</siri:RequestTimestamp><Location><PlaceRef><StopPlaceRef>ch:1:sloid:${source.id}</StopPlaceRef><Name><Text>Station</Text></Name></PlaceRef><DepArrTime>${date}T00:00:00${offset}</DepArrTime></Location><Params><ModeFilter><Exclude>false</Exclude><PtMode>${source.mode}</PtMode></ModeFilter><NumberOfResults>1000</NumberOfResults><StopEventType>${source.event||'both'}</StopEventType><IncludePreviousCalls>true</IncludePreviousCalls><IncludeOnwardCalls>true</IncludeOnwardCalls><UseRealtimeData>explanatory</UseRealtimeData><IncludePlacesContext>false</IncludePlacesContext><IncludeSituationsContext>false</IncludeSituationsContext></Params></OJPStopEventRequest></siri:ServiceRequest></OJPRequest></OJP>`;
}
export function parseSwissTimetable(xml,date,now){
 if(/<!DOCTYPE|<!ENTITY/i.test(xml)||XMLValidator.validate(xml)!==true)throw Error('Ongeldige OJP XML');
 const root=parser.parse(xml)?.OJP?.OJPResponse?.ServiceDelivery,data=root?.OJPStopEventDelivery;
 const at=Date.parse(data?.ResponseTimestamp||root?.ResponseTimestamp);
 if(!data||root.Status==='false'||data.Status==='false'||root.ErrorCondition||data.ErrorCondition||!Number.isFinite(at)||Math.abs(now-at)>7*60000)throw Error('OJP-dienstregeling niet beschikbaar');
 const results=list(data.StopEventResult);if(results.length>=1000)throw Error('OJP-dienstregeling is onvolledig');
 const trips=new Map(),starts=[],ends=[];
 for(const result of results){
  const e=result.StopEvent,service=e?.Service;if(!service)continue;
  const operating=result.OperatingDays||e.OperatingDays;
  if(validSwissDay(operating?.From))starts.push(operating.From);if(validSwissDay(operating?.To))ends.push(operating.To);
  const board=e.ThisCall?.CallAtStop,boardTime=Date.parse(board?.ServiceDeparture?.TimetabledTime||board?.ServiceArrival?.TimetabledTime);
  if(!Number.isFinite(boardTime)||swissDay(boardTime)!==date)continue;
  const timed=v=>{const s=v?.TimetabledTime;return /(?:Z|[+-]\d{2}:\d{2})$/.test(s||'')&&Number.isFinite(Date.parse(s))?Date.parse(s):null;};
  const seen=new Set(),stops=[...list(e.PreviousCall),...list(e.ThisCall),...list(e.OnwardCall)].map(v=>v.CallAtStop).filter(Boolean).sort((a,b)=>Number(a.Order)-Number(b.Order)).flatMap(c=>{
   const code=stopBase(text(c.StopPointRef)),key=code+'|'+c.Order;if(seen.has(key))return [];seen.add(key);
   return [{code,order:Number(c.Order),name:text(c.StopPointName),arrival:timed(c.ServiceArrival),departure:timed(c.ServiceDeparture),cancelled:yes(c.Cancelled)||yes(c.NotServicedStop)}];
  });
  const id=text(service.OperatingDayRef)+'|'+text(service.JourneyRef);if(!text(service.JourneyRef)||stops.length<2)continue;
  const trip={id,line:text(service.PublicCode),number:text(service.TrainNumber),category:text(service.ProductCategory?.ShortName),mode:text(service.Mode?.PtMode),cancelled:yes(service.Cancelled),stops};
  if(!trips.has(id))trips.set(id,trip);
  else{
   // OJP returns separate arrival/departure events for the queried stop.
   // Merge their calls; choosing one event would lose its counterpart.
   const previous=trips.get(id),merged=new Map(previous.stops.map(s=>[s.code+'|'+s.order,s]));
   for(const call of stops){const k=call.code+'|'+call.order,old=merged.get(k);if(!old){merged.set(k,call);continue;}
    for(const kind of ['arrival','departure']){if(old[kind]&&call[kind]&&old[kind]!==call[kind])throw Error('Tegenstrijdige geplande halte-tijden');old[kind]??=call[kind];}old.cancelled ||=call.cancelled;
   }
   previous.cancelled ||=trip.cancelled;previous.stops=[...merged.values()].sort((a,b)=>a.order-b.order);
  }
 }
 return {at,date,min:starts.sort()[0],max:ends.sort().at(-1),trips:[...trips.values()]};
}

// Fixed stop boards, eight dates each, shared across pages. Requests
// are serialized; a persisted daily ceiling protects the existing OJP quota.
export function createSwissTimetableSource({fetcher=fetch,load=loadBoardCache,save=saveBoardCache,now=Date.now,key=()=>process.env.OJP_API_KEY,dailyLimit=1000}={}){
 const caches=new Map(),pending=new Map();let tail=Promise.resolve(),budget;
 return async(sourceName,date)=>{
  const source=swissTimetableSources[sourceName];if(!source||!validSwissDay(date))throw Error('Ongeldige bron of datum');
  const taskKey=sourceName+'|'+date;if(pending.has(taskKey))return pending.get(taskKey);
  if(pending.size>=8)throw Error('Dienstregeling wordt verwerkt');
  const work=tail.catch(()=>{}).then(async()=>{
   const cacheKey='OJP:timetable:'+sourceName;
   if(!caches.has(sourceName)){const saved=await load(cacheKey);caches.set(sourceName,new Map((saved?.dates||[]).filter(v=>v?.date&&Array.isArray(v.trips)).slice(-8).map(v=>[v.date,v])));}
   const cache=caches.get(sourceName),cached=cache.get(date);if(cached&&now()-cached.at<6*3600000&&now()>=cached.at)return cached;
   const token=key()?.trim().replace(/^Bearer\s+/i,'');if(!token)throw Error('OJP-toegang ontbreekt');
   const day=swissDay(now());budget??=await load('OJP:timetable:budget');if(budget?.date!==day)budget={date:day,count:0};
   if(budget.count>=dailyLimit)throw Error('Daglimiet dienstregeling bereikt');
   let xml;
   for(let attempt=0;attempt<2;attempt++){
    if(budget.count>=dailyLimit)throw Error('Daglimiet dienstregeling bereikt');
    budget.count++;await save('OJP:timetable:budget',budget);
    try{
     const response=await fetcher('https://api.opentransportdata.swiss/ojp20',{method:'POST',headers:{'Content-Type':'application/xml',Authorization:'Bearer '+token,'User-Agent':'Treinrondreis/1.0'},body:swissTimetableRequest(source,date,now()),signal:AbortSignal.timeout(10000)});
     if(!response.ok){if(response.status>=500&&attempt===0)continue;const e=Error('OJP HTTP '+response.status);e.noRetry=true;throw e;}
     xml=await response.text();break;
    }catch(e){if(attempt||e.noRetry)throw e;}
   }
   if(Buffer.byteLength(xml)>16*1024*1024)throw Error('OJP-antwoord te groot');
   const result=parseSwissTimetable(xml,date,now());cache.delete(date);cache.set(date,result);while(cache.size>8)cache.delete(cache.keys().next().value);
   await save(cacheKey,{dates:[...cache.values()]});return result;
  }).finally(()=>pending.delete(taskKey));
  pending.set(taskKey,work);tail=work;return work;
 };
}
