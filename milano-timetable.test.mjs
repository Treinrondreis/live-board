import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMilanoTimetableSource,milanoTrip} from './milano-timetable-source.mjs';
import {buildEuropeTable} from './europe-timetable-db.mjs';
const now=()=>Date.parse('2027-01-05T12:00:00Z'),date='2027-01-05';
const journey=(day=date,{back=false,number='987',partial=false}={})=>{
 const stop=(id,name,a,d)=>({stop:{id,name},plannedArrival:a?day+'T'+a+':00+01:00':null,plannedDeparture:d?day+'T'+d+':00+01:00':null,arrival:day+'T19:00:00+01:00',departure:day+'T19:05:00+01:00'});
 const stops=back?[stop('8300046','Milano Centrale',null,'08:00'),stop('8507000','Bern (Haupt-) Bahnhof','11:00','11:05'),stop('8500010','Basel SBB','12:00',null)]:[stop('8500010','Basel SBB',null,'08:00'),stop('8507000','Bern (Haupt-) Bahnhof','09:00','09:05'),stop('8300046','Milano Centrale','12:00',null)];
 return {legs:[{tripId:'fictional-'+day+number,origin:stops[0].stop,destination:stops.at(-1).stop,line:{mode:'train',name:'EC '+number,fahrtNr:number},plannedDeparture:day+'T08:00:00+01:00',plannedArrival:day+'T12:00:00+01:00',stopovers:partial?stops.slice(0,-1):stops}]};
};
test('verified provider codes, pagination, coalescing and planned times rather than realtime',async()=>{
 let calls=0,options;const memory=new Map();const source=createMilanoTimetableSource({now,load:async k=>memory.get(k),save:async(k,v)=>memory.set(k,v),journeys:async(from,to,opt)=>{calls++;options=opt;assert.equal(from,'8500010');assert.equal(to,'8300046');return calls===1?{journeys:[journey()],laterRef:'fictional-page-two'}:{journeys:[journey('2027-01-06')],laterRef:'next'};}});
 const [a,b]=await Promise.all([source('out',date),source('out',date)]);assert.equal(calls,2);assert.equal(options.laterThan,'fictional-page-two');assert.equal(options.departure,undefined);assert.deepEqual(a,b);assert.equal(a.trips.length,1);assert.equal(a.trips[0].stops[0].departure.time,'08:00');
 const table=buildEuropeTable(a.trips,{route:'basel-milaan',date,direction:'out'},{source:'oebb'}).payload;assert(table.rows.some(r=>r.name==='Bern'));assert.equal(table.rows.find(r=>r.code==='bern'&&r.event==='arrival').times[0].time,'09:00');assert(table.rows.filter(r=>r.code==='lugano').every(r=>r.times[0]===null));await source('out',date);assert.equal(calls,2);
 const restored=createMilanoTimetableSource({now,load:async k=>memory.get(k),save:async()=>{},journeys:async()=>{throw Error('should use persisted cache');}});assert.equal((await restored('out',date)).trips.length,1);
});
test('back direction uses Milano origin; incomplete calls and transfers are rejected',async()=>{
 assert.throws(()=>milanoTrip(journey(date,{partial:true}),'8500010','8300046',date),/Onvolledige/);
 const transfer=journey();transfer.legs.push(transfer.legs[0]);assert.equal(milanoTrip(transfer,'8500010','8300046',date),null);
 const source=createMilanoTimetableSource({now,load:async()=>null,save:async()=>{},journeys:async(from,to)=>{assert.equal(from,'8300046');assert.equal(to,'8500010');return {journeys:[journey(date,{back:true}),journey('2027-01-06',{back:true})],laterRef:'later'};}});assert.equal((await source('back',date)).trips[0].stops[0].code,'milano');
});
test('page boundary, repeated pagination and daily quota never produce a partial success',async()=>{
 let calls=0;const source=createMilanoTimetableSource({now,load:async()=>null,save:async()=>{},journeys:async()=>{calls++;return {journeys:[journey()],laterRef:'same-ref'};}});
 await assert.rejects(source('out',date),/niet volledig/);assert.equal(calls,2);await assert.rejects(source('out',date),/tijdelijk/);assert.equal(calls,2);
 const limited=createMilanoTimetableSource({now,dailyLimit:0,load:async()=>null,save:async()=>{},journeys:async()=>{throw Error('quota must stop the call');}});await assert.rejects(limited('out',date),/Daglimiet/);
});
