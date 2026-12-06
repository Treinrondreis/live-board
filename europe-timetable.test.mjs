import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {zipSync,strToU8} from 'fflate';
import {importEuropeDatabase,queryEuropeDatabase,europeStopKey} from './europe-timetable-db.mjs';
import {createEuropeTimetable} from './europe-timetable.mjs';
import {createEuropeTimetableSource} from './europe-timetable-source.mjs';
const directory=mkdtempSync(join(tmpdir(),'europe-fixture-'));let serial=0;
process.on('exit',()=>rmSync(directory,{recursive:true,force:true}));
const zip=(changes={})=>zipSync(Object.fromEntries(Object.entries({
 'stops.txt':'stop_id,stop_name\na,Bruxelles Midi\nb,Lille Europe\nc,Lyon Part Dieu\nd,Montpellier Saint-Roch\ne,Perpignan\nf,Nîmes Pont du Gard\ng,Nîmes Centre\n',
 'routes.txt':'route_id,route_short_name,route_type\nr,TGV,2\n',
 'trips.txt':'route_id,service_id,trip_id,trip_headsign\nr,s,t,98701\nr,s,back,98702\nr,removed,none,98703\n',
 'calendar.txt':'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\ns,1,1,1,1,1,1,1,20261201,20271231\nremoved,1,1,1,1,1,1,1,20261201,20271231\n',
 'calendar_dates.txt':'service_id,date,exception_type\nremoved,20270105,2\n',
 'feed_info.txt':'feed_start_date,feed_end_date,feed_version\n20261201,20271231,fictitious\n',
 'stop_times.txt':'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\nt,08:00:00,08:00:00,a,1,0,1\nt,09:00:00,09:02:00,b,2,0,0\nt,12:00:00,12:03:00,c,3,0,0\nt,14:00:00,14:02:00,d,4,0,0\nt,16:00:00,16:00:00,e,5,1,0\nback,08:00:00,08:00:00,e,1,0,1\nback,10:00:00,10:02:00,d,2,0,0\nback,12:00:00,12:03:00,c,3,0,0\nback,16:00:00,16:00:00,a,4,1,0\nnone,08:00:00,08:00:00,a,1,0,1\nnone,12:00:00,12:00:00,c,2,1,0\n',
 ...changes}).map(([name,value])=>[name,strToU8(value)])));
function build(changes){const file=join(directory,++serial+'.sqlite');const meta=importEuropeDatabase(zip(changes),file,{source:'sncf'});return {file,meta};}
test('active direct trains, calendar removals, onward endpoints and return direction',()=>{
 const {file}=build();const query=(route,direction='out')=>queryEuropeDatabase(file,{route,date:'2027-01-05',direction});
 const lyon=query('brussel-lyon').payload;assert.equal(lyon.trips.length,1);assert.equal(lyon.trips[0].arrival.time,'12:00');assert.equal(lyon.rows[0].event,'departure');assert.equal(lyon.rows.at(-1).event,'arrival');
 const onward=query('brussel-montpellier').payload;assert.equal(onward.trips[0].stops.at(-1).code,'perpignan');assert.equal(onward.trips[0].arrival.time,'16:00');
 assert.equal(query('brussel-montpellier','back').payload.trips[0].stops[0].code,'perpignan');
 assert.equal(queryEuropeDatabase(file,{route:'brussel-lyon',date:'2028-01-05'}).status,422);
 assert.equal(queryEuropeDatabase(file,{route:'constructor',date:'2027-01-05'}).status,400);
});
test('calendar exception-only source and boarding restrictions are respected',()=>{
 const {file}=build({'calendar.txt':'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n','calendar_dates.txt':'service_id,date,exception_type\ns,20270105,1\n','stop_times.txt':'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\nt,08:00:00,08:00:00,a,1,1,0\nt,12:00:00,12:00:00,c,2,0,0\nback,08:00:00,08:00:00,c,1,0,0\nback,12:00:00,12:00:00,a,2,0,0\nnone,08:00:00,08:00:00,a,1,0,0\nnone,12:00:00,12:00:00,c,2,0,0\n'});
 assert.equal(queryEuropeDatabase(file,{route:'brussel-lyon',date:'2027-01-05'}).payload.trips.length,0);
});
test('different physical stations remain distinct; aliases only join the same station',()=>{
 assert.notEqual(europeStopKey('Nîmes Pont du Gard'),europeStopKey('Nîmes Centre'));
 assert.equal(europeStopKey('Lyon Part Dieu'),europeStopKey('Lyon Part-Dieu'));
});
const now=()=>Date.parse('2027-01-05T12:00:00Z');
test('Swiss full calls include Italy, branch dashes, arrival versus departure and endpoints',async()=>{
 const ts=(time)=>Date.parse('2027-01-05T'+time+':00+01:00'),calls=[['Basel SBB','08:00','08:00'],['Bern','09:00','09:05'],['Brig','10:00','10:05'],['Domodossola (I)','10:30','10:35'],['Milano Centrale','12:00','12:00']].map(([name,a,d])=>({name,arrival:ts(a),departure:ts(d)}));let source;
 const query=createEuropeTimetable({now,swiss:async s=>{source=s;return {at:now(),trips:[{id:'fictional-ec',number:'987',category:'EC',stops:s==='baselArrivals'?[...calls].reverse():calls}]};}});
 const result=await query({route:'basel-milaan',date:'2027-01-05'});assert.equal(source,'baselDepartures');assert.equal(result.payload.trips.length,1);assert.equal(result.payload.rows[0].event,'departure');assert.equal(result.payload.rows.at(-1).event,'arrival');assert.equal(result.payload.rows.find(r=>r.code==='domodossola'&&r.event==='arrival').times[0].time,'10:30');
 await query({route:'basel-milaan',date:'2027-01-05',direction:'back'});assert.equal(source,'baselArrivals');
});
test('Swiss border-only coverage and upstream failures never masquerade as an empty timetable',async()=>{
 const query=createEuropeTimetable({now,swiss:async()=>({at:now(),trips:[{id:'fixture',category:'EC',number:'987',stops:[{name:'Basel SBB'},{name:'Domodossola (I)'}]}]})});
 const r=await query({route:'basel-milaan',date:'2027-01-05'});assert.equal(r.status,503);assert.match(r.payload.error,/geen volledige ritten/);
 assert.equal((await query({route:'constructor',date:'2027-01-05'})).status,400);assert.equal((await query({route:'basel-milaan',date:'2027-02-30'})).status,400);
});
test('cold starts coalesce imports, failed refresh backs off, valid persisted snapshots are reused',async()=>{
 let imports=0;const cold=createEuropeTimetableSource({directory,now,runWorker:async task=>{if(task.action==='import'){imports++;throw Error('offline');}throw Error('unexpected');}});
 const selection={route:'hamburg-kopenhagen',date:'2027-01-05'};const results=await Promise.all(Array.from({length:8},()=>cold.query(selection)));assert(results.every(r=>r.status===503));await new Promise(r=>setImmediate(r));assert.equal(imports,1);await cold.query(selection);await new Promise(r=>setImmediate(r));assert.equal(imports,1);
 const {meta}=build();writeFileSync(join(directory,'sncf.json'),JSON.stringify({...meta,source:'sncf',downloadedAt:new Date(now()).toISOString(),name:'sncf-1234567890123.sqlite'}));let reads=0;
 const warm=createEuropeTimetableSource({directory,now,runWorker:async()=>{reads++;return {status:200,payload:{trips:[]}};}});
 await Promise.all([warm.query({route:'brussel-lyon',date:'2027-01-05'}),warm.query({route:'brussel-lyon',date:'2027-01-05'})]);assert.equal(reads,1);
});
