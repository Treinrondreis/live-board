import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {goldenpassTrips,createScenicTimetable} from './scenic-route-timetable.mjs';
import {numberedTrip} from './oebb-numbered-timetable.mjs';
import {sleeperTrains,createSleeperTimetable} from './sleeper-timetable.mjs';
import {parsePatrickRoute,buildPatrickRoute,createPatrickRouteTimetable} from './patrick-route-timetable.mjs';

const date='2027-01-19',now=()=>Date.parse('2026-12-08T10:00:00Z'),at=t=>Date.parse(date+'T'+t+':00+01:00'),code=n=>'ch:1:sloid:'+n;
const stop=(n,a,d)=>({code:code(n),name:'Test station '+n,arrival:a?at(a):null,departure:d?at(d):null});
const gpx=(number,stops,id)=>({id:date+'|'+id,number,line:'GPX',mode:'rail',stops});
const swiss=()=>({at:now(),trips:[gpx('900',[stop('1300',null,'08:00'),stop('7290','10:00',null)],'fictional-one'),gpx('900',[stop('7290',null,'10:08'),stop('7492','11:15',null)],'fictional-two')]});
test('GoldenPass joins only explicit same-number, same-day GPX sections at one boundary',()=>{
 const t=goldenpassTrips(swiss(),date,'out')[0];assert.equal(t.stops.length,3);assert.equal(t.departure.time,'08:00');assert.equal(t.arrival.time,'11:15');assert.equal(t.stops[1].departure.time,'10:08');assert.deepEqual(t.proof,[date+'|fictional-one',date+'|fictional-two']);assert.deepEqual(goldenpassTrips(swiss(),date,'back'),[]);
 for(const change of [s=>s.trips[1].number='901',s=>s.trips[1].line='R',s=>s.trips[1].id='2027-01-20|other',s=>s.trips[1].stops[0].departure=at('09:58')]){const s=swiss();change(s);assert.throws(()=>goldenpassTrips(s,date,'out'),/volledig traject/);}
 const ambiguous=swiss();ambiguous.trips.push({...ambiguous.trips[1],id:date+'|ambiguous'});assert.throws(()=>goldenpassTrips(ambiguous,date,'out'),/eenduidig/);
});
test('source routing never substitutes an unapproved provider; dates and routes are validated before access',async()=>{
 const calls=[],get=createScenicTimetable(async(name,d)=>{calls.push(['swiss',name,d]);return swiss();},{now,sleeper:async q=>{calls.push(['oebb',q]);return {status:200,payload:{trips:[],tables:[]}};},patrick:async q=>{calls.push(['patrick',q]);return {status:503,payload:{error:'fictional missing'}};}});
 assert.equal((await get({route:'goldenpass-express',date})).payload.trips.length,1);
 await get({route:'european-sleeper-praag',date});await get({route:'european-sleeper-milaan',date,direction:'back'});
 assert.equal((await get({route:'hamburg-praag',date})).status,503);assert.deepEqual(calls.map(c=>c[0]),['swiss','oebb','oebb','patrick']);assert.equal(calls[2][1].train,'400');
 for(const q of [{route:'constructor',date},{route:'goldenpass-express',date:'2027-02-31'},{route:'hamburg-praag',date,direction:'bad'}])assert.equal((await get(q)).status,400);
 assert.equal(calls.length,4);
});
function leg(number='401'){
 const def=sleeperTrains[number],a=date+'T18:00:00+01:00',b='2027-01-20T11:00:00+01:00';
 return {tripId:'fictional-es',line:{mode:'train',name:'ES '+number,fahrtNr:number},origin:{id:def.from},destination:{id:def.to},plannedDeparture:a,plannedArrival:b,stopovers:[{stop:{id:def.from,name:'Test begin'},plannedDeparture:a},{stop:{id:def.to,name:'Test einde'},plannedArrival:b}]};
}
test('European Sleeper requires explicit ES identity, complete calls and an approved endpoint',async()=>{
 const l=leg();assert.equal(numberedTrip(l,'401',date,sleeperTrains,'ES').stops.length,2);
 const wrong=leg();wrong.line.name='NJ 401';assert.equal(numberedTrip(wrong,'401',date,sleeperTrains,'ES'),null);
 const partial=leg();partial.destination.id=partial.stopovers[1].stop.id='fictional-other';assert.equal(numberedTrip(partial,'401',date,sleeperTrains,'ES'),null);
 let calls=0;const get=createSleeperTimetable({now,load:async()=>null,save:async()=>{},journeys:async()=>{calls++;return {journeys:[{legs:[leg()]}],laterRef:null};}});
 const r=await get({train:'401',date});assert.equal(r.status,200);assert.equal(r.payload.meta.source,'oebb');assert.equal(r.payload.trips.length,1);await get({train:'401',date});assert.equal(calls,1);
});
function feed({number='171',secondDay='20270119',gap='10:05:00'}={}){
 const files={
  'feed_info.txt':'feed_version,feed_lang\nfictional-v1,nl\n',
  'trips.txt':'trip_id,service_id,trip_short_name\na,one,RJ 171\nb,two,RJ '+number+'\n',
  'calendar.txt':'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\none,1,1,1,1,1,1,1,20270119,20270119\ntwo,1,1,1,1,1,1,1,'+secondDay+','+secondDay+'\n',
  'calendar_dates.txt':'service_id,date,exception_type\n',
  'stops.txt':'stop_id,stop_name\na,Hamburg Hbf\nb,Děčín hl.n.\nc,Decin hl.n.\nd,Praha hl.n.\n',
  'stop_times.txt':'trip_id,stop_id,stop_sequence,arrival_time,departure_time,pickup_type,drop_off_type\na,a,1,08:00:00,08:00:00,0,0\na,b,2,10:00:00,10:00:00,0,0\nb,c,1,'+gap+','+gap+',0,0\nb,d,2,11:00:00,11:00:00,0,0\n'
 };return zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)])));
}
test('Patrick through-train proof requires exact category/number, active calendar, shared station and chronological calls',()=>{
 const index=parsePatrickRoute(feed(),now()),r=buildPatrickRoute(index,date,'out');assert.equal(r.trips.length,1);assert.deepEqual(r.trips[0].proof,['a','b']);assert.equal(r.trips[0].stops.length,3);assert.equal(r.trips[0].arrival.time,'11:00');assert.equal(r.meta.source,'Patrick / GTFS.de');
 for(const options of [{number:'173'},{secondDay:'20270120'},{gap:'09:55:00'}])assert.equal(buildPatrickRoute(parsePatrickRoute(feed(options),now()),date,'out').trips.length,0);
 const excluded=parsePatrickRoute(feed(),now());excluded.exceptions['two|20270119']='2';assert.equal(buildPatrickRoute(excluded,date,'out').trips.length,0);
 const technical=parsePatrickRoute(feed(),now());technical.trips[0].stops[1].pickup=technical.trips[0].stops[1].dropoff=technical.trips[1].stops[0].pickup=technical.trips[1].stops[0].dropoff='1';
 const linked=buildPatrickRoute(technical,date,'out').trips[0];assert.deepEqual(linked.proof,['a','b']);assert.equal(linked.stops.length,2);
});
test('Patrick refresh is coalesced, failures do not become empty success, and feed coverage is enforced',async()=>{
 let calls=0;const index=parsePatrickRoute(feed(),now()),get=createPatrickRouteTimetable({now,load:async()=>null,save:async()=>{},refresh:async()=>{calls++;return index;}});
 const results=await Promise.all([get({date}),get({date})]);assert(results.every(r=>r.status===200));assert.equal(calls,1);assert.equal((await get({date:'2027-05-01'})).status,422);
 const broken=createPatrickRouteTimetable({now,load:async()=>null,refresh:async()=>{throw Error('fictional outage');}});assert.equal((await broken({date})).status,503);
});
