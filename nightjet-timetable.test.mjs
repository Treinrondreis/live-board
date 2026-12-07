import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createNightjetTimetable,nightjetTrip,nightjetRows,nightjetTrains} from './nightjet-timetable.mjs';
const date='2027-01-05',next='2027-01-06',now=()=>Date.parse(date+'T12:00:00Z');
const iso=(day,time)=>day+'T'+time+':00+01:00';
const leg=(number='40421',day=date,{shortened=false}={})=>{
 const def=nightjetTrains[number],end=new Date(Date.parse(day)+86400000).toISOString().slice(0,10),from=shortened?def.fallback:def.from;
 const stop=(id,name,arrival,departure)=>({stop:{id,name},plannedArrival:arrival,plannedDeparture:departure,arrival:iso(day,'23:59'),departure:iso(day,'23:59')});
 const calls=[stop(from,'Test vertrek',null,iso(day,'20:00')),stop('fictional-middle','Test tussenstop',iso(day,'21:00'),iso(day,'21:02')),stop(def.to,'Test bestemming',iso(end,'06:00'),null)];
 return {tripId:'fictional-'+number+day,origin:calls[0].stop,destination:calls.at(-1).stop,line:{mode:'train',name:'NJ '+number,fahrtNr:number},plannedDeparture:calls[0].plannedDeparture,plannedArrival:calls.at(-1).plannedArrival,stopovers:calls};
};
const defaults={now,load:async()=>null,save:async()=>{},departures:async()=>({departures:[]})};
const reply=(number='40421')=>({journeys:[{legs:[leg(number)]},{legs:[leg(number,next)]}],laterRef:'fictional-later'});

test('all four numbered trains retain planned overnight calls, compact rows and endpoint events',()=>{
 for(const n of Object.keys(nightjetTrains)){
  const parsed=nightjetTrip(leg(n),n,date);assert.equal(parsed.departure.time,'20:00');assert.equal(parsed.arrival.date,next);assert.equal(parsed.shortened,false);
  const rows=nightjetRows([parsed]);assert.equal(rows[0].event,'departure');assert.equal(rows.at(-1).event,'arrival');assert.equal(rows.filter(r=>r.code==='fictional-middle').length,1);assert.equal(rows.find(r=>r.code==='fictional-middle').times[0].time,'21:02');
 }
});
test('wrong number, IC seat cars, transfers, partial calls and impossible DST times cannot approve a Nightjet',()=>{
 assert.equal(nightjetTrip(leg('402'),'40421',date),null);
 const seat=leg('403');seat.line={mode:'train',name:'IC 60403',fahrtNr:'60403'};assert.equal(nightjetTrip(seat,'403',date),null);
 const mismatch=leg();mismatch.line.name='NJ 403';assert.equal(nightjetTrip(mismatch,'40421',date),null);
 const invalidEnd=leg();invalidEnd.plannedArrival='invalid';assert.throws(()=>nightjetTrip(invalidEnd,'40421',date),/aankomstdatum/);
 const cut=leg();cut.stopovers.pop();assert.throws(()=>nightjetTrip(cut,'40421',date),/Onvolledige/);
 const dst=leg('403','2027-03-27');dst.plannedArrival=dst.stopovers.at(-1).plannedArrival='2027-03-28T06:00:00+02:00';dst.stopovers[1].plannedArrival='2027-03-28T02:01:00+02:00';dst.stopovers[1].plannedDeparture='2027-03-28T02:03:00+02:00';assert.throws(()=>nightjetTrip(dst,'403','2027-03-27'),/lokale tijd/);
});
test('concurrent identical requests coalesce and persist; no provider call on restart for a fresh cache',async()=>{
 let calls=0,options;const memory=new Map(),source=createNightjetTimetable({...defaults,load:async k=>memory.get(k),save:async(k,v)=>memory.set(k,v),journeys:async(from,to,opt)=>{calls++;options=opt;assert.equal(from,'8400058');assert.equal(to,'8103000');return reply();}});
 const [a,b]=await Promise.all([source({date}),source({date})]);assert.deepEqual(a,b);assert.equal(a.status,200);assert.equal(calls,1);assert.equal(options.transfers,0);assert.equal(a.payload.tables.length,1);
 const restarted=createNightjetTimetable({...defaults,load:async k=>memory.get(k),journeys:async()=>{throw Error('fresh cache expected');}});assert.equal((await restarted({date})).status,200);
});
test('shortened explicit NJ 402 is retrieved as one complete provider trip, with the actual origin',async()=>{
 const seen=[],source=createNightjetTimetable({...defaults,journeys:async()=>({journeys:[{legs:[leg('402',next)]}],laterRef:null}),departures:async station=>{seen.push(station);return {departures:station==='8500010'?[{tripId:'fictional-shortened',line:leg('402').line,plannedWhen:iso(date,'20:00')}]:[]};},trip:async id=>{assert.equal(id,'fictional-shortened');return {trip:leg('402',date,{shortened:true})};}});
 const r=await source({train:'402',date});assert.equal(r.status,200);assert.equal(r.payload.trips[0].shortened,true);assert.equal(r.payload.trips[0].stops[0].code,'8500010');assert.deepEqual(seen,['8503000','8500010']);
});
test('pagination does not mistake an early daytime train page for an empty Nightjet schedule',async()=>{
 let calls=0;const source=createNightjetTimetable({...defaults,journeys:async(from,to,opt)=>{calls++;if(calls===1)return {journeys:[],laterRef:'fictional-next'};assert.equal(opt.laterThan,'fictional-next');assert.equal(opt.departure,undefined);return reply();}});
 assert.equal((await source({date})).payload.trips.length,1);assert.equal(calls,2);
 const incomplete=createNightjetTimetable({...defaults,journeys:async()=>({journeys:[],laterRef:'repeated'})});assert.equal((await incomplete({date})).status,503);
});
test('provider failures cannot become an empty successful timetable; stale snapshots are explicitly labelled',async()=>{
 let at=now(),fail=false;const source=createNightjetTimetable({...defaults,now:()=>at,journeys:async()=>{if(fail)throw Error('fictional source failure');return reply();}});
 assert.equal((await source({date})).status,200);at+=7*3600000;fail=true;const stale=await source({date});assert.equal(stale.status,200);assert.equal(stale.payload.meta.stale,true);assert.equal(stale.payload.trips.length,1);
 const broken=createNightjetTimetable({...defaults,journeys:async()=>{throw Error('fictional source failure');}});assert.equal((await broken({date})).status,503);
});
test('only allowlisted numbers and real calendar dates reach the provider; daily quota bounds fallback calls',async()=>{
 let calls=0;const source=createNightjetTimetable({...defaults,dailyLimit:0,journeys:async()=>{calls++;return reply();}});
 for(const selection of [{train:'toString',date},{train:'https://example.test',date},{date:'2027-02-31'},{date:'bad-date'}])assert.equal((await source(selection)).status,400);
 assert.equal((await source({date:'2030-01-01'})).status,422);assert.equal((await source({date})).status,503);assert.equal(calls,0);
});
test('separate dated variants never produce a fabricated union of alternative routes',async()=>{
 const a=leg(),b=leg();b.tripId='fictional-alternative';b.stopovers[1].stop={id:'fictional-other',name:'Test alternatief'};
 const source=createNightjetTimetable({...defaults,journeys:async()=>({journeys:[{legs:[a]},{legs:[b]}],laterRef:null})});
 const r=await source({date});assert.equal(r.payload.tables.length,2);assert(r.payload.tables[0].rows.every(row=>row.code!=='fictional-other'));assert(r.payload.tables[1].rows.every(row=>row.code!=='fictional-middle'));
});
