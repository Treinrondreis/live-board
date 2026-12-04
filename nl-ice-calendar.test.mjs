import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync} from 'fflate';
import {Worker} from 'node:worker_threads';
import {buildDutchIceCalendar,createDutchIceDateCache} from './nl-ice-calendar.mjs';
import {iceBerlinTimetable} from './ice-berlin-timetable.mjs';
const now=Date.now();
function fixture(){
 const records={
  'delivery.dat':'@100,01122027,09122028,0104,Fixture',
  'footnote.dat':'#1\n'+'1'.repeat(380),
  'stations.dat':'1,ASD,0,0,NL,Amsterdam Test\n2,HGL,0,0,NL,Hengelo Test\n3,BER,0,0,D,Berlin Süd Test\n4,UT,0,0,NL,Utrecht Test\n5,FRA,0,0,D,Frankfurt Test\n6,HANN,0,0,D,Hannover Test',
  'timetbls.dat':'#fixture\n%0,99901,0,1,3\n-1,1,3\n&ICE  ,1,3\n>ASD,1000\n+ hgl   ,1200,1202\n<BER,1600\n#south\n%0,99801,0,1,3\n-1,1,3\n&ICE,1,3\n>ASD,0900\n+UT,0930,0932\n<FRA,1300\n#foreign\n%0,143,0,1,2\n-1,1,2\n&ICE,1,2\n>HANN,1400\n<BER,1600'
 };return zipSync(Object.fromEntries(Object.entries(records).map(([k,v])=>[k,new Uint8Array(Buffer.from(v,'latin1'))])));
}
const calendar=buildDutchIceCalendar(fixture(),now);
test('full source period including a new timetable year; isolated worker parses chosen date',async()=>{
 assert.equal(calendar.min,'2027-12-01');assert.equal(calendar.max,'2028-12-09');assert.equal(calendar.journeys,undefined);
 const journeys=await new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./nl-planning.mjs',import.meta.url),{workerData:{berlinCalendar:calendar,date:'2028-11-30'}});
  worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>{if(code)reject(Error('worker failed'));});
 });
 assert.equal(journeys.length,3);assert.equal(journeys[0].serviceDate,'2028-11-30');
 assert.equal(journeys.some(j=>j.number==='143'&&j.stops.every(s=>s.country!=='NL')),true);
 assert.equal(journeys.some(j=>j.number==='99801'&&!j.stops.some(s=>s.code==='HGL')),true);
 assert.equal(journeys[0].to,'Berlin Süd Test');
 const result=iceBerlinTimetable({...calendar,journeys},{date:'2028-11-30',now});
 assert.equal(result.status,200);assert.equal(result.payload.trains.length,1);assert.equal(result.payload.max,'2028-12-09');
 assert.equal('archive' in result.payload,false);
});
test('single-flight date reuse, bounded cache and source invalidation',async()=>{
 let calls=0;const get=createDutchIceDateCache(async()=>{calls++;return [];},{maxDates:2});
 const first=await Promise.all([get(calendar,'2028-01-01'),get(calendar,'2028-01-01')]);
 assert.equal(calls,1);assert.equal(first[0],first[1]);
 await get(calendar,'2028-01-02');await get(calendar,'2028-01-03');await get(calendar,'2028-01-01');assert.equal(calls,4);
 await get({...calendar,loadedAt:now+1},'2028-01-01');assert.equal(calls,5);
 for(const date of ['2028-02-30','2029-01-01','bad'])await get(calendar,date);
 assert.equal(calls,5);
});
test('bounded queue, serial parsing and recovery after parse error',async()=>{
 let release,active=0,peak=0,calls=0;
 const gate=new Promise(resolve=>{release=resolve;});
 const get=createDutchIceDateCache(async()=>{calls++;active++;peak=Math.max(peak,active);await gate;active--;return [];},{maxPending:2});
 const first=get(calendar,'2028-01-01'),second=get(calendar,'2028-01-02');
 await assert.rejects(get(calendar,'2028-01-03'),/verwerkt/);release();await Promise.all([first,second]);assert.equal(peak,1);assert.equal(calls,2);
 let fail=true;const retry=createDutchIceDateCache(async()=>{if(fail){fail=false;throw Error('fixture');}return [];});
 await assert.rejects(retry(calendar,'2028-01-01'));assert.equal((await retry(calendar,'2028-01-01')).journeys.length,0);
});
