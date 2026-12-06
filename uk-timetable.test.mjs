import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {zipSync,strToU8} from 'fflate';
import {buildUkDatabase,queryUkDatabase,ukSeconds,validUkDate} from './uk-timetable-db.mjs';
import {createUkTimetableSource,boundedUkDownload} from './uk-timetable-source.mjs';
import {createUkPlanningSource} from './uk-planning.mjs';
const built='2031-06-02T12:00:00Z';
const pack=(extra={})=>zipSync(Object.fromEntries(Object.entries({
 'feed_info.txt':'feed_publisher_name,feed_start_date,feed_end_date,feed_version\nFictional Rail,20310601,20310630,test-v1\n',
 'agency.txt':'agency_id,agency_name\na,Example Rail\n',
 'stops.txt':'stop_id,stop_code,stop_name,parent_station,location_type\na,AAA,Example North,,1\nb,BBB,Example South,,1\np,AAA,Example North Platform 1,a,0\nc,CCC,Example West,,1\n',
 'routes.txt':'route_id,agency_id,route_type\nr,a,2\nbus,a,714\n',
 'trips.txt':'route_id,service_id,trip_id,trip_short_name,trip_headsign\nr,s,C12345_20310601_20310630,XX100,Example South\nr,s,C12346_20310601_20310630,XX101,Example South\nbus,s,B12345_20310601_20310630,B1,Example South\n',
 'calendar.txt':'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\ns,1,1,1,1,1,1,1,20310601,20991231\n',
 'calendar_dates.txt':'service_id,date,exception_type\ns,20310612,2\n',
 'transfers.txt':'from_stop_id,to_stop_id,from_trip_id,to_trip_id,transfer_type\n',
 'stop_times.txt':'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\nC12345_20310601_20310630,25:10:00,25:10:00,p,1,0,1\nC12345_20310601_20310630,26:20:00,26:20:00,b,2,1,0\nC12346_20310601_20310630,12:10:00,12:10:00,a,1,0,1\nC12346_20310601_20310630,13:20:00,13:20:00,b,2,1,0\nB12345_20310601_20310630,12:00:00,12:00:00,a,1,0,1\nB12345_20310601_20310630,13:00:00,13:00:00,b,2,1,0\n',...extra}).map(([k,v])=>[k,strToU8(v)])));
function fixture(run,extra){const dir=mkdtempSync(join(tmpdir(),'uk-fictional-')),file=join(dir,'timetable.sqlite');try{const meta=buildUkDatabase(file,pack(extra),{built,holidays:['2031-06-10'],holidaysAvailable:true});return run(file,meta,dir);}finally{rmSync(dir,{recursive:true,force:true});}}
test('calendar uses actual midnight dates, parent CRS, explicit arrival/departure and excludes buses',()=>fixture(file=>{
 const p=queryUkDatabase(file,{station:'AAA',to:'Example South',date:'2031-06-11'}).payload;
 assert.equal(p.trips.length,2);assert.equal(p.trips[0].serviceDate,'2031-06-10');assert.equal(p.trips[0].departure.time,'01:10');assert.deepEqual(p.trips[0].arrival,{date:'2031-06-11',time:'02:20'});assert.equal(p.trips[0].uid,'C12345');assert.equal(p.holidayUnverified,false);
 assert.equal(p.trips[0].holidayUnverified,true,'previous holiday service day is retained after midnight');assert.equal(p.trips[1].holidayUnverified,false);
 assert.equal(queryUkDatabase(file,{station:'AAA',date:'2031-06-13'}).payload.trips.length,1,'canceled service day does not cancel previous day midnight arrival');
 assert.equal(queryUkDatabase(file,{station:'BBB',date:'2031-06-11'}).payload.trips.length,0,'set-down-only stop has no departures');
 assert.equal(queryUkDatabase(file,{station:'AAA',to:'CCC',date:'2031-06-11'}).payload.trips.length,0);
}));
test('published feed window wins over calendars until 2099, holidays and invalid inputs stay explicit',()=>fixture(file=>{
 assert.equal(queryUkDatabase(file,{station:'AAA',date:'2031-07-01'}).status,422);assert.equal(queryUkDatabase(file,{station:'AAA',date:'2031-06-10'}).payload.holidayUnverified,true);
 assert.equal(queryUkDatabase(file,{station:'AAA',date:'2031-06-11',limit:1}).payload.hasMore,true);
 assert.equal(queryUkDatabase(file,{station:'AAA',date:'2031-06-11',offset:1,limit:1}).payload.trips[0].departure.time,'12:10');
 assert.equal(queryUkDatabase(file,{station:'invalid',date:'2031-06-11'}).status,400);
 assert.throws(()=>queryUkDatabase(file,{station:'AAA',date:'2031-02-31'}));assert.equal(validUkDate('2031-02-31'),false);assert.equal(ukSeconds('99:00:00'),null);
}));
test('broken references never create a publishable snapshot',()=>{const dir=mkdtempSync(join(tmpdir(),'uk-fictional-bad-'));try{assert.throws(()=>buildUkDatabase(join(dir,'bad.sqlite'),pack({'stop_times.txt':'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nmissing,10:00:00,10:00:00,a,1\n'}),{built}));}finally{rmSync(dir,{recursive:true,force:true});}});
test('only explicit in-seat associations with both active calendars form a through train',()=>{
 for(const [type,active] of [['4',true],['2',true],['4',false]])fixture(file=>{
  const p=queryUkDatabase(file,{station:'AAA',to:'BBB',date:'2031-06-11'}).payload;
  assert.equal(p.trips.length,type==='4'&&active?1:0);
  if(p.trips.length){const t=p.trips[0];assert.equal(t.throughPortion,true);assert.deepEqual(t.tripIds,['C00001','C00002']);assert.equal(t.arrival.time,'12:10');assert.deepEqual(t.stops.map(s=>s.code),['AAA','CCC','BBB']);assert.equal(t.stops[1].arrival.time,'11:00');assert.equal(t.stops[1].departure.time,'11:10');}
 },{
  'trips.txt':'route_id,service_id,trip_id,trip_short_name,trip_headsign\nr,s,C00001,TEST1,Example West\nr,s2,C00002,TEST2,Example South\n',
  'calendar.txt':'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\ns,1,1,1,1,1,1,1,20310601,20310630\ns2,1,1,1,1,1,1,1,20310601,20310630\n',
  'calendar_dates.txt':'service_id,date,exception_type\n'+(active?'':'s2,20310611,2\n'),
  'transfers.txt':'from_stop_id,to_stop_id,from_trip_id,to_trip_id,transfer_type\nc,c,C00001,C00002,'+type+'\n',
  'stop_times.txt':'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\nC00001,10:00:00,10:00:00,a,1,0,1\nC00001,11:00:00,11:00:00,c,2,1,0\nC00002,11:10:00,11:10:00,c,1,0,1\nC00002,12:10:00,12:10:00,b,2,1,0\n'
 });
});
test('one shared import, hourly retry ceiling, invalid public parameters and download bounds',async()=>{
 let calls=0,release;const source=createUkTimetableSource({now:()=>Date.parse(built),worker:()=>{calls++;return new Promise(r=>release=r);}});
 const a=source.refresh(),b=source.refresh();release({});await Promise.all([a,b]);await source.refresh();assert.equal(calls,1);
 assert.equal((await source.query({station:'AAA',date:'2031-02-31'})).status,400);assert.equal((await source.query({station:'AAA',date:'2031-06-11',limit:NaN})).status,400);
 await assert.rejects(boundedUkDownload('https://fictional.test',2,async()=>new Response('123')));
});
test('planning confirms only unique full endpoint/date/time matches; future and holiday remain unknown',async()=>{
 const leg={leg_id:'fictional',from_station:'York',to_station:'Inverness',travel_date:'2031-06-11',departure_time:'12:00',arrival_time:'16:00',train_number:'Example 1'};
 const trip={tripId:'fictional',uid:'C12345',serviceDate:leg.travel_date,serviceReference:'XX123',departure:{date:leg.travel_date,time:'12:00'},arrival:{date:leg.travel_date,time:'16:00'}};
 let data={meta:{built,version:'test',start:'2031-06-01',end:'2031-06-30'},trips:[trip],holidayUnverified:false};
 const source=createUkPlanningSource({now:()=>Date.parse(built),source:{query:async()=>({status:200,payload:data})}});
 const matched=await source.lookup(leg);assert.equal(matched.observation.train_number,leg.train_number);assert.equal(JSON.parse(matched.sources[0]).train_number_not_compared,true);
 data={...data,trips:[trip,trip]};assert.equal((await source.lookup(leg)).observation,undefined);
 data={...data,trips:[trip],holidayUnverified:true};assert.equal((await source.lookup(leg)).observation,undefined);
 data={...data,holidayUnverified:false};assert.equal((await source.lookup({...leg,arrival_time:'16:01'})).observation,undefined);
});
