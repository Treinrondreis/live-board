import {createHash} from 'node:crypto';
import {floraRegister} from './flora-register.mjs';
import {sanityConfig} from './flora-sanity.mjs';
import {trainIdentity,localStamp,createGtfsRealtime} from './reizigers-gtfsrt.mjs';

const localDay=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(t);
const text=v=>String(v||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={amsterdamc:'amsterdamcentraal',utrechtc:'utrechtcentraal',arnhemc:'arnhemcentraal',rotterdamc:'rotterdamcentraal',bruxellesnord:'brusselnoord',bruxellesmidi:'brusselzuid',antwerpencentral:'antwerpencentraal',antwerpcentral:'antwerpencentraal',baselbadbf:'baselbad',zurichhb:'zurichhb',sgravenhagecs:'denhaagcentraal',denbosch:'shertogenbosch'};
export const stationKey=v=>aliases[text(v)]||text(v);
const zoneFor=(leg,mode)=>leg[mode==='arrival'?'to_country':'from_country']==='GB'||/London|Newcastle|Edinburgh|Swansea|Shrewsbury|Cardiff|Bristol|Chester|Llandudno|Glasgow|Oxted|Fort William|Inverness/i.test(leg[mode==='arrival'?'to_station':'from_station']||'')?'Europe/London':'Europe/Amsterdam';
const dateFor=(t,zone)=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(t);
const stamp=(leg,mode)=>localStamp(mode==='arrival'?leg.arrival_date||leg.travel_date:leg.travel_date,leg[mode+'_time'],zoneFor(leg,mode));
const currentKind=k=>({S:'SPR',SPRINTER:'SPR',ECD:'EC',ECC:'EC',EC:'EC',EUROCITY:'EC'})[k]||k;

// Only operational measurements enter the matcher. An expected time copied from
// a planning row must never turn a missing measurement into "on time".
export function normalizeMeasurement(r){
 const actual=Number(r.actual??r.actualTimestamp??r.actual_at)||null;
 const planned=Number(r.planned??r.plannedTimestamp??r.planned_at)||null;
 const expected=Number(r.expected??r.expectedTimestamp??r.expected_at)||null;
 const observedAt=Number(r.seenAt??r.last_seen_at??r.source_timestamp??r.observedTime??r.observedAt)||null;
 const realtime=r.realtime===true||r.hasRealtime===true||actual!==null;
 if(!planned||!observedAt||!['arrival','departure'].includes(r.mode||r.eventMode||r.event_mode)||(!realtime&&!r.cancelled))return null;
 if(!actual&&!expected&&!r.cancelled)return null;
 return {source:String(r.source||''),number:String(r.number||r.train_number||''),category:String(r.category||''),station:String(r.station||''),mode:r.mode||r.eventMode||r.event_mode,planned,expected,actual,observedAt,realtime,cancelled:r.cancelled===true,route:Array.isArray(r.route)?r.route:[],runId:r.runId||null,serviceDate:r.serviceDate||null,platform:String(r.currentTrack||r.currentPlatform||r.platform||'')};
}
function runMatch(leg,e){
 const identity=trainIdentity(leg.train_number),id=trainIdentity(e.category+' '+e.number);
 const sameNumber=identity.numbers.some(n=>trainIdentity(e.number).numbers.includes(n));
 const sameKind=!identity.kind||!id.kind||currentKind(identity.kind)===currentKind(id.kind);
 const coupled=identity.kind==='NJ'&&identity.numbers.includes('40490')&&e.number==='420'&&e.source==='NDOV'&&/Amsterdam|Utrecht|Arnhem/i.test(e.station);
 return sameNumber&&sameKind||coupled;
}
function routeCovers(leg,e){
 const route=e.route.map(stationKey),from=route.indexOf(stationKey(leg.from_station)),to=route.indexOf(stationKey(leg.to_station));
 return from>=0&&to>from;
}
function endpointMatches(leg,e,mode){
 const station=mode==='arrival'?leg.to_station:leg.from_station,day=mode==='arrival'?leg.arrival_date||leg.travel_date:leg.travel_date;
 if(e.mode!==mode||stationKey(e.station)!==stationKey(station)||dateFor(e.planned,zoneFor(leg,mode))!==day)return false;
 const baseline=stamp(leg,mode);return baseline!==null&&Math.abs(e.planned-baseline)<=(routeCovers(leg,e)?180:30)*60000;
}
const fresh=(e,now)=>e.actual!==null&&e.actual<=now+60000||e.observedAt<=now+60000&&now-e.observedAt<=(e.source==='GTFS.de RT'?10:15)*60000&&(!e.expected||e.expected>=now-30*60000);
const sourcePriority={NDOV:100,'GTFS.de RT':95,DB:90,OJP:95,NMBS:95,SNCB:95,OEBB:95};
const best=(events,now)=>[...events].sort((a,b)=>Number(fresh(b,now))-Number(fresh(a,now))||Number(b.actual!==null)-Number(a.actual!==null)||b.observedAt-a.observedAt||(sourcePriority[b.source]||50)-(sourcePriority[a.source]||50))[0]||null;
function publicMeasurement(e,now,scope){
 if(!e)return null;const at=e.actual??e.expected;
 return {source:e.source,station:e.station,mode:e.mode,plannedAt:e.planned,expectedAt:e.expected,actualAt:e.actual,measuredAt:e.observedAt,delay:at?Math.round((at-e.planned)/60000):null,cancelled:e.cancelled,stale:!fresh(e,now),scope,sourceTrain:e.number,platform:e.platform||null};
}
export function matchLeg(leg,input,now=Date.now()){
 const events=input.filter(e=>runMatch(leg,e)&&e.observedAt<=now+60000&&(!e.actual||e.actual<=now+60000));
 const departure=best(events.filter(e=>endpointMatches(leg,e,'departure')),now),arrival=best(events.filter(e=>endpointMatches(leg,e,'arrival')),now);
 const begin=stamp(leg,'departure'),end=stamp(leg,'arrival');
 // A nearby stop is allowed only on an ordered route that includes both
// customer endpoints, within this exact leg's dated time window. No nearest
// station by geography, cross-country number collision or adjacent day's run.
 const oppositeEndpoint=e=>{const mode=e.mode==='arrival'?'departure':'arrival';return endpointMatches(leg,{...e,mode},mode);};
 const nearby=events.filter(e=>begin!==null&&end!==null&&(routeCovers(leg,e)||oppositeEndpoint(e))&&fresh(e,now)&&e.planned>=begin-30*60000&&e.planned<=end+30*60000&&e.planned<=now+15*60000).sort((a,b)=>Math.abs((a.actual||a.expected||a.planned)-now)-Math.abs((b.actual||b.expected||b.planned)-now)||b.observedAt-a.observedAt)[0]||null;
 const future=begin>now;
 const preferred=future?[departure,arrival]:[arrival,departure];
 const direct=preferred.find(e=>e&&fresh(e,now)&&(e.mode!=='departure'||future||begin>=now-15*60000));
 const selected=direct||nearby||preferred.find(Boolean)||null;
 const scope=selected===nearby&&!direct?'nearby':'endpoint';
 const measurement=publicMeasurement(selected,now,scope);
 if(measurement&&selected?.mode==='departure'&&!future&&begin<now-15*60000&&scope==='endpoint')measurement.stale=true;
 return {id:createHash('sha256').update(leg.leg_id+'|'+leg.version_id).digest('hex').slice(0,24),bookingNumbers:[leg.dossier],train:leg.train_number,transport:leg.transport_type||'train',role:leg.role||'primary',from:leg.from_station,to:leg.to_station,departureDate:leg.travel_date,arrivalDate:leg.arrival_date||leg.travel_date,departureTime:leg.departure_time||null,arrivalTime:leg.arrival_time||null,departure:publicMeasurement(departure,now,'endpoint'),arrival:publicMeasurement(arrival,now,'endpoint'),measurement,state:!measurement?'unknown':measurement.stale?'stale':measurement.cancelled?'cancelled':measurement.delay===null?'unknown':measurement.delay===0?'on-time':'delay'};
}
export async function fetchBookingIndex({fetcher=fetch,config=sanityConfig()}={}){
 if(!config.token||!/^[a-z0-9]+$/.test(config.project)||!/^[-a-z0-9]+$/.test(config.dataset))throw Error('Booking source unavailable');
 const all=[];let after='';
 for(let page=0;page<1000;page++){
  const url=new URL(`https://${config.project}.api.sanity.io/v2026-10-03/data/query/${config.dataset}`);
  url.searchParams.set('query','*[_type in ["tourBooking","interrailBooking","ticketBooking"] && _id > $after] | order(_id asc)[0...500]{_id,index,status,dateDeparture,dateReturn}');url.searchParams.set('$after',JSON.stringify(after));url.searchParams.set('perspective','raw');
  const r=await fetcher(url,{method:'GET',headers:{Authorization:'Bearer '+config.token},signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Booking source unavailable');
  const {result}=await r.json();if(!Array.isArray(result)||result.length>500)throw Error('Booking source invalid');all.push(...result);
  if(result.length<500){const map=new Map();for(const b of all){const id=String(b._id).replace(/^drafts\./,'');if(!map.has(id)||b._id.startsWith('drafts.'))map.set(id,b);}return [...map.values()].filter(b=>/^\d{1,8}$/.test(String(b.index)));}
  const next=result.at(-1)._id;if(next<=after)throw Error('Incomplete booking pagination');after=next;
 }throw Error('Incomplete booking pagination');
}
export function selectTravellers(legs,bookings,today){
 const bmap=new Map(bookings.map(b=>[String(b.index)+'A',b]));
 const allowed=b=>b&&!/geannuleerd|cancel|wacht klant/i.test(b.status||'');
 const current=legs.filter(l=>l.status==='active'&&allowed(bmap.get(l.dossier)));
 const selected=current.filter(l=>l.travel_date<=today&&(l.arrival_date||l.travel_date)>=today);
 const coverage=bookings.filter(b=>allowed(b)&&b.dateDeparture<=today&&(b.dateReturn||b.dateDeparture)>=today).map(b=>{const d=String(b.index)+'A',rows=current.filter(l=>l.dossier===d),days=new Set(rows.map(l=>l.travel_date)),dayTrip=b.dateReturn===b.dateDeparture;return {bookingNumber:d,registeredLegs:rows.length,registeredDays:days.size,coverage:days.size>=2||dayTrip&&days.size>=1?'expected-complete':rows.length?'partial':'missing'};});
 return {selected,coverage};
}
export function createTravellersService({register=floraRegister,bookings=fetchBookingIndex,measurements=async()=>[],gtfs=createGtfsRealtime(),liveRows=()=>[],clock=Date.now}={}){
 let cache,expires=0,pending,bookingCache,bookingUntil=0;
 async function build(){const now=clock(),today=localDay(now),state=await register.summary();if(!state.available)throw Error('Ritregister niet bereikbaar; er worden geen oude ritten getoond.');
  if(!bookingCache||now>=bookingUntil){bookingCache=await bookings();bookingUntil=now+60000;}
  const {selected,coverage}=selectTravellers(state.legs,bookingCache,today);
  if(selected.length>2000)throw Error('Ritselectie te groot; geen gedeeltelijk bord getoond.');
  const [stored,rt]=await Promise.allSettled([measurements(selected,now),gtfs.read(selected)]);
  const current=liveRows(now),evidence=[...current,...(stored.status==='fulfilled'?stored.value:[]),...(rt.status==='fulfilled'?rt.value.rows:[])].map(normalizeMeasurement).filter(Boolean);
  const groups=new Map();for(const l of selected){if(!groups.has(l.dossier))groups.set(l.dossier,[...new Set(selected.filter(x=>x.dossier===l.dossier).map(x=>x.booking_key).filter(Boolean))].sort());}
  // Booking keys can contain personal free text. Keep distinct routes without
  // publishing those keys, names or the original internal identifiers.
  const rows=selected.map(l=>({...matchLeg(l,evidence,now),routeLabel:l.booking_key?'Route '+(groups.get(l.dossier).indexOf(l.booking_key)+1):''}));
  return {date:today,updatedAt:new Date(now).toISOString(),rows,coverage,completeBookingSelection:true,registerAvailable:true,sources:{stored:stored.status==='fulfilled'?'ready':'unavailable',gtfs:rt.status==='fulfilled'?rt.value.status:'unavailable',gtfsTimestamp:rt.status==='fulfilled'?rt.value.timestamp||null:null,live:[...new Set(current.map(r=>r.source))]},missingCoverage:coverage.filter(c=>c.coverage!=='expected-complete')};
 }
 return {async read(){if(cache&&clock()<expires)return cache;if(!pending)pending=build().then(value=>{cache=value;expires=clock()+30000;return value;}).finally(()=>pending=null);return pending;}};
}
export function createTravellersHandler(service){return async(req,res,url)=>{if(url.pathname!=='/api/reizigers')return false;const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));return true;};if(req.method!=='GET')return reply(405,{error:'Alleen lezen toegestaan.'});try{return reply(200,await service.read());}catch{return reply(503,{error:'Boekingsselectie of ritregister niet beschikbaar. Volledigheid kan niet worden vastgesteld.'});}};}
