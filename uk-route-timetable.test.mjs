import test from 'node:test';import assert from 'node:assert/strict';
import {createUkRouteTimetable,connectUkTrips,routeTable} from './uk-route-timetable.mjs';
const date='2031-06-11',time=(clock,day=date)=>({date:day,time:clock});
const trip=(from,to,depart,arrive)=>({operator:'Test Rail',departure:time(depart),arrival:time(arrive),stops:[{code:from,departure:time(depart),boarding:true},{code:to,arrival:time(arrive),alighting:true}]});
test('connections require the minimum margin, keep unmatched journeys and compare calendar dates',()=>{
 const first=[trip('a','b','09:00','10:00'),trip('a','b','17:00','18:00')],second=[trip('c','d','10:04','11:00'),trip('c','d','10:05','11:05')];
 const r=connectUkTrips(first,second,{minutes:5});assert.equal(r[0].connection.minutes,5);assert.equal(r[1].connection,null);assert.equal(r[1].legs.length,1);
 const later={...second[0],departure:time('00:10','2031-06-12')};assert.equal(connectUkTrips([{...first[0],arrival:time('23:55')}],[later],{minutes:15})[0].connection.minutes,15);
});
test('UK daylight-saving changes use elapsed time and ambiguous clocks cannot create a connection',()=>{
 const a={arrival:time('00:50','2027-03-28')},b={departure:time('02:05','2027-03-28')};assert.equal(connectUkTrips([a],[b],{minutes:15})[0].connection.minutes,15);assert.equal(connectUkTrips([a],[b],{minutes:20})[0].connection,null);
 assert.equal(connectUkTrips([{arrival:time('00:50','2027-10-31')}],[{departure:time('01:30','2027-10-31')}],{minutes:5})[0].connection,null);
});
test('direct-only rail selection is bounded to the booked endpoints in both directions',async()=>{
 const requests=[];const get=createUkRouteTimetable({rail:{query:async q=>{requests.push(q);return {status:200,payload:{meta:{start:'2031-01-01',end:'2031-12-31'},trips:[{...trip(q.station,q.to,'10:00','11:00'),stops:[{code:q.station,departure:time('09:00'),boarding:false},...trip(q.station,q.to,'10:00','11:00').stops,{code:'LATER',arrival:time('12:00')}]}]}};}}});
 for(const direction of ['out','back']){const r=await get({route:'inverness-newcastle',date,direction});assert.equal(r.status,200);assert.equal(r.payload.trips[0].legs[0].departure.time,'10:00');assert.equal(r.payload.trips[0].legs[0].arrival.time,'11:00');assert.equal(r.payload.rows[0].event,'departure');assert.equal(r.payload.rows.at(-1).event,'arrival');assert.equal(r.payload.trips[0].legs.length,1);}
 assert.deepEqual(requests.map(q=>[q.station,q.to]),[['INV','NCL'],['NCL','INV']]);
});
test('Kyle railway and bus stops remain separate, with a timed transfer row',()=>{
 const a=trip('INV','KYL','09:00','11:00'),b=trip('kyle-bus','fort-william-bus','11:10','13:00');const p=routeTable({route:'inverness-kyle-fort-william',date,direction:'out',trips:connectUkTrips([a],[b],{minutes:5}),meta:{},firstTo:'KYL',secondFrom:'kyle-bus',transferName:'Kyle'});
 assert.equal(p.rows.find(r=>r.code==='KYL').event,'arrival');assert.equal(p.rows.find(r=>r.code==='kyle-bus').event,'departure');assert.equal(p.rows.find(r=>r.event==='transfer').times[0].minutes,10);
});
test('ferry summer dates are not inferred from a longer unconfirmed GTFS calendar',async()=>{
 const get=createUkRouteTimetable({rail:{query:()=>{throw Error('unexpected');}},scotland:{query:()=>{throw Error('unexpected');}}});assert.equal((await get({route:'portree-armadale-mallaig',date:'2027-07-15'})).status,422);assert.equal((await get({route:'__proto__',date})).status,400);assert.equal((await get({route:'inverness-newcastle',date:'2031-02-31'})).status,400);
});
test('a partial upstream response is never presented as a complete train table',async()=>{
 const get=createUkRouteTimetable({rail:{query:async()=>({status:200,payload:{hasMore:true,trips:[]}})}});assert.equal((await get({route:'edinburgh-newcastle',date})).status,503);
});
test('bus and ferry snapshots from different imports cannot form a connection',async()=>{
 let n=0;const get=createUkRouteTimetable({scotland:{query:async q=>({status:200,payload:{meta:{start:'2026-12-01',end:'2027-03-25',version:String(++n)},trips:[{...trip(q.from,q.to,'10:00','11:00'),stops:trip(q.from,q.to,'10:00','11:00').stops.map(s=>({...s,arrival:s.arrival?{...s.arrival,date:q.date}:null,departure:s.departure?{...s.departure,date:q.date}:null}))}]}})}});
 assert.equal((await get({route:'portree-armadale-mallaig',date:'2027-01-05'})).status,503);
});
