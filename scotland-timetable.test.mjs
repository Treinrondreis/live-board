import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {createScotlandImporter,queryScotlandDatabase,csvConsumer} from './scotland-timetable-db.mjs';
import {importScotland,createScotlandTimetableSource} from './scotland-timetable-source.mjs';
import {zipSync,strToU8} from 'fflate';

const files={
 'agency.txt':'agency_id,agency_name\na,Test Stagecoach Bluebird\nf,Test Caledonian MacBrayne\n',
 'stops.txt':'stop_id,stop_name,parent_station,stop_lat,stop_lon\np,Test Portree,670G86397,57,-6\n670000079,Test Hospital,,57,-6\n6700712373,Test Pier,,57,-6\n9300ARM,Test Ferry,,57,-6\n9300MLG,Test Destination,,57,-6\n',
 'routes.txt':'route_id,agency_id,route_short_name\nr,a,52\nf,f,CM18\n',
 'calendar.txt':'service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday\ns,20310101,20311231,1,1,1,1,1,1,1\n',
 'calendar_dates.txt':'service_id,date,exception_type\ns,20310612,2\n',
 'trips.txt':'route_id,service_id,trip_id,trip_headsign\nr,s,one,Test Hospital\nr,s,two,Test Pier\nf,s,boat,Test Destination\n',
 'feed_info.txt':'feed_start_date,feed_end_date,feed_version\n20310101,20311231,fictional\n',
 'stop_times.txt':'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\none,09:00:00,09:00:00,p,0,0,1\none,09:48:00,09:48:00,670000079,1,1,0\ntwo,09:50:00,09:50:00,670000079,0,0,1\ntwo,10:20:00,10:20:00,6700712373,1,1,0\nboat,11:00:00,11:00:00,9300ARM,0,0,1\nboat,11:30:00,11:30:00,9300MLG,1,1,0\n',
};
function temporary(t){const dir=fs.mkdtempSync(join(tmpdir(),'trr-scotland-test-'));t.after(()=>{if(!resolve(dir).startsWith(resolve(tmpdir())+sep))throw Error('Unsafe test path');fs.rmSync(dir,{recursive:true,force:true});});return dir;}
function build(filename,override={}){const importer=createScotlandImporter(filename,{downloadedAt:'2031-06-11T08:00:00Z'});try{for(const [name,text] of Object.entries({...files,...override})){const sink=importer.file(name),data=strToU8(text);for(let i=0;i<data.length;i+=11)sink(data.subarray(i,i+11),i+11>=data.length);}return importer.finish();}finally{importer.close();}}

test('CSV boundaries retain escaped quotes, quoted newlines and UTF-8',()=>{
 const rows=[],sink=csvConsumer(r=>rows.push(r));const bytes=strToU8('id,name\n1,"Één, ""test""\nregel"\n');for(const byte of bytes)sink(Uint8Array.of(byte));sink(new Uint8Array(),true);assert.deepEqual(rows,[{id:'1',name:'Één, "test"\nregel'}]);
});
test('selected import joins only a valid same-stop Broadford connection and respects exceptions',t=>{
 const dir=temporary(t),file=join(dir,'timetable.sqlite');const meta=build(file);assert.equal(meta.trips,3);
 const q={route:'skye-bus',from:'portree',to:'armadale-bus',date:'2031-06-11'},r=queryScotlandDatabase(file,q);assert.equal(r.status,200);assert.equal(r.payload.trips.length,1);
 const trip=r.payload.trips[0];assert.deepEqual(trip.tripIds,['one','two']);assert.equal(trip.changeAt,'broadford');assert.equal(trip.stops[1].arrival.time,'09:48');assert.equal(trip.stops[1].departure.time,'09:50');assert.equal(trip.stops[0].arrival,null);assert.equal(trip.stops.at(-1).departure,null);
 assert.equal(queryScotlandDatabase(file,{...q,date:'2031-06-12'}).payload.trips.length,0);assert.equal(queryScotlandDatabase(file,{...q,date:'2032-01-01'}).status,422);assert.equal(queryScotlandDatabase(file,{...q,route:'__proto__'}).status,400);
});
test('a short connection cannot ignore boarding restrictions or a missed departure',t=>{
 for(const [suffix,body] of [['pickup',files['stop_times.txt'].replace('two,09:50:00,09:50:00,670000079,0,0,1','two,09:50:00,09:50:00,670000079,0,1,1')],['missed',files['stop_times.txt'].replaceAll('09:50:00','09:40:00')]]){
  const file=join(temporary(t),suffix+'.sqlite');build(file,{'stop_times.txt':body});assert.equal(queryScotlandDatabase(file,{route:'skye-bus',from:'portree',to:'armadale-bus',date:'2031-06-11'}).payload.trips.length,0);
 }
});
test('missing files and truncated calls cannot publish an import',t=>{
 const importer=createScotlandImporter(join(temporary(t),'bad.sqlite'));assert.throws(()=>importer.finish(),/Onvolledige/);importer.close();
 const file=join(temporary(t),'missing.sqlite');assert.throws(()=>build(file,{'stop_times.txt':files['stop_times.txt'].split('\n').filter(l=>!l.startsWith('boat,')).join('\n')}),/Onvolledige/);
});
test('one streamed ZIP import is reused for a day; a failed replacement retains the database',async t=>{
 const dir=temporary(t),data=zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)])));let requests=0;
 const fetcher=async()=>{requests++;return new Response(data,{status:200});};const now=Date.parse('2031-06-11T08:00:00Z');
 await importScotland({directory:dir,now,fetcher});await importScotland({directory:dir,now:now+3600000,fetcher});assert.equal(requests,1);
 await assert.rejects(importScotland({directory:dir,now:now+86400000,fetcher:async()=>new Response('fail',{status:503})}));
 assert.equal(queryScotlandDatabase(join(dir,'timetable.sqlite'),{route:'armadale-ferry',date:'2031-06-11',from:'armadale-ferry',to:'mallaig-ferry'}).payload.trips.length,1);
});
test('a cold source shares one import across viewers and backs off after failure',async()=>{
 let imports=0,now=Date.parse('2031-06-11');const source=createScotlandTimetableSource({directory:join(tmpdir(),'nonexistent-fictional-scotland-cache'),now:()=>now,runWorker:async()=>{imports++;throw Error('fixture');}});
 const q={route:'skye-bus',date:'2031-06-11',from:'portree',to:'armadale-bus'};const r=await Promise.all([source.query(q),source.query(q)]);assert.ok(r.every(x=>x.status===503));assert.equal(imports,1);assert.equal((await source.query({...q,from:'x'.repeat(101)})).status,400);now+=15*60000;await source.query(q);assert.equal(imports,2);
});
