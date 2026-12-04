import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {parseDutchPlan} from './nl-planning.mjs';
import {iceBerlinTimetable} from './ice-berlin-timetable.mjs';
const now=Date.parse('2026-10-27T12:00:00Z');
function fixture(){
 const records={
 'delivery.dat':'@100,26102026,12122026,0104,Fixture',
 'footnote.dat':'#1\n'+'1'.repeat(80),
 'stations.dat':'1,ASD,0,0,NL,Amsterdam Test\n2,HGL,0,0,NL,Hengelo Test\n3,BER,0,0,D,Berlin Test',
 'timetbls.dat':'#east\n%0,143,0,1,3\n-1,1,3\n&ICE,1,3\n>ASD,1000\n+HGL,1200,1202\n<BER,1600\n#west\n%0,144,0,1,3\n-1,1,3\n&ICE,1,3\n>BER,0700\n+HGL,1100,1102\n<ASD,1300\n#pass\n%0,145,0,1,3\n-1,1,3\n&ICE,1,3\n>ASD,1000\n.HGL,1200\n<BER,1600\n#other\n%0,146,0,1,3\n-1,1,3\n&IC,1,3\n>ASD,1000\n+HGL,1200,1202\n<BER,1600'
 };return zipSync(Object.fromEntries(Object.entries(records).map(([k,v])=>[k,strToU8(v)])));
}
const parsed=parseDutchPlan(fixture(),[{code:'HGL',name:'Hengelo Test'}],now,{firstDate:'2026-10-27',lastDate:'2026-11-20',iceOnly:true});
const plan={journeys:parsed.iceJourneys,loadedAt:now,min:'2026-10-27',max:'2026-11-20'};
test('number selection retains a service that passes Hengelo',()=>{
 const r=iceBerlinTimetable(plan,{date:'2026-10-27',now});assert.equal(r.status,200);
 assert.deepEqual(r.payload.trains.map(t=>t.number),['143','145']);
 assert.deepEqual(r.payload.stations.map(s=>s.code),['ASD','HGL','BER']);
 assert.equal(r.payload.trains[0].stops.at(-1).departure,null);
});
test('legacy combined links show only the default direction',()=>{
 const r=iceBerlinTimetable(plan,{date:'2026-10-27',direction:'all',now});
 assert.equal(r.payload.direction,'berlin');
 assert.deepEqual(r.payload.trains.map(t=>t.direction),['berlin','berlin']);
});
test('shortened services Hengelo–Amsterdam and Amsterdam–Hengelo keep their direction',()=>{
 const west=structuredClone(plan.journeys.find(j=>j.number==='144'&&j.serviceDate==='2026-10-27'));
 west.stops=west.stops.filter(s=>s.country==='NL');
 const east=structuredClone(plan.journeys.find(j=>j.number==='143'&&j.serviceDate==='2026-10-27'));
 east.stops=east.stops.filter(s=>s.country==='NL');
 const shortened={...plan,journeys:[west,east]};
 assert.deepEqual(iceBerlinTimetable(shortened,{date:'2026-10-27',direction:'amsterdam',now}).payload.trains.map(t=>t.number),['144']);
 assert.deepEqual(iceBerlinTimetable(shortened,{date:'2026-10-27',direction:'berlin',now}).payload.trains.map(t=>t.number),['143']);
});
test('direction and future date use active IFF calendar, not just next two days',()=>{
 const r=iceBerlinTimetable(plan,{date:'2026-11-20',direction:'amsterdam',now});
 assert.equal(r.status,200);assert.deepEqual(r.payload.trains.map(t=>t.number),['144']);
 assert.deepEqual(r.payload.stations.map(s=>s.code),['BER','HGL','ASD']);assert.equal(parsed.rows.length,0);
});
test('inactive Hengelo call is omitted without losing the selected train',()=>{
 const copy=structuredClone(plan);for(const j of copy.journeys)for(const s of j.stops)if(s.code==='HGL')s.active=false;
 const trains=iceBerlinTimetable(copy,{date:'2026-10-27',now}).payload.trains;assert.equal(trains.length,2);assert.equal(trains.some(t=>t.stops.some(s=>s.code==='HGL')),false);
});
test('invalid, unavailable and stale schedules return explicit errors',()=>{
 for(const date of ['2026-02-30','garbage','2027-01-01'])assert.equal(iceBerlinTimetable(plan,{date,now}).status,400);
 assert.equal(iceBerlinTimetable(null,{now}).status,503);
 assert.equal(iceBerlinTimetable(plan,{date:'2026-10-27',now:now+9*3600000}).status,503);
 assert.equal(iceBerlinTimetable(plan,{date:'2026-10-27',direction:'bad',now}).status,400);
});
