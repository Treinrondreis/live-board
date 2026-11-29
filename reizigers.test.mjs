import assert from 'node:assert/strict';
import {test} from 'node:test';
import {matchLeg,normalizeMeasurement,selectTravellers,fetchBookingIndex,createTravellersService,createTravellersHandler} from './reizigers-data.mjs';
import {localStamp,trainIdentity,realtimeEvents,indexGtfs} from './reizigers-gtfsrt.mjs';
import {zipSync,strToU8} from 'fflate';
const day='2030-06-10',at=(t,d=day)=>localStamp(d,t);
const leg={dossier:'900001A',leg_id:'fake-leg',version_id:'fake-version',status:'active',role:'primary',train_number:'ICE 9999',travel_date:day,arrival_date:day,departure_time:'10:00',arrival_time:'12:00',from_station:'Alpha Hbf',to_station:'Beta Hbf'};
const event=(s,mode='arrival',time='12:00',extra={})=>normalizeMeasurement({source:'DB',number:'9999',category:'ICE',station:s,mode,planned:at(time),expected:at(time)+5*60000,observedAt:at('11:58'),realtime:true,route:['Alpha Hbf','Middle Hbf','Beta Hbf'],...extra});
test('customer endpoints carry current delay; planning-only zero is never on-time',()=>{
 const r=matchLeg(leg,[event('Beta Hbf')],at('11:59'));assert.equal(r.state,'delay');assert.equal(r.measurement.delay,5);assert.equal(r.to,'Beta Hbf');assert.deepEqual(r.bookingNumbers,['900001A']);
 assert.equal(normalizeMeasurement({source:'DB',number:'9999',station:'Beta Hbf',mode:'arrival',planned:at('12:00'),expected:at('12:00'),observedAt:at('11:58'),hasRealtime:false}),null);
 assert.equal(matchLeg(leg,[],at('11:59')).state,'unknown');
 assert.equal(matchLeg(leg,[event('Beta Hbf','arrival','12:00',{expected:at('12:00')})],at('11:59')).state,'on-time');
});
test('same train number in another category or date cannot attach',()=>{
 assert.equal(matchLeg(leg,[event('Beta Hbf','arrival','12:00',{category:'IC'})],at('11:59')).state,'unknown');
 assert.equal(matchLeg(leg,[event('Beta Hbf','arrival','12:00',{planned:at('12:00','2030-06-11')})],at('11:59')).state,'unknown');
});
test('nearby evidence needs the same dated ordered customer route',()=>{
 const now=at('11:00'),valid=event('Middle Hbf','departure','10:58',{observedAt:now});
 const r=matchLeg(leg,[valid],now);assert.equal(r.measurement.scope,'nearby');assert.equal(r.measurement.station,'Middle Hbf');assert.equal(r.arrival,null);
 assert.equal(matchLeg(leg,[{...valid,route:['Beta Hbf','Middle Hbf','Alpha Hbf']}],now).state,'unknown');
 assert.equal(matchLeg(leg,[{...valid,planned:at('10:58','2030-06-09')}],now).state,'unknown');
 assert.equal(matchLeg(leg,[{...valid,route:[]}],now).state,'unknown');
});
test('stale forecast is explicit; realized arrival remains a realized measurement',()=>{
 const old=event('Beta Hbf','arrival','12:00',{observedAt:at('10:00')});assert.equal(matchLeg(leg,[old],at('12:30')).state,'stale');
 assert.equal(matchLeg(leg,[{...old,actual:at('12:05')}],at('12:30')).measurement.actualAt,at('12:05'));
});
test('departure measurement at the customer alighting station is a labelled stop fallback, never an arrival',()=>{
 const e=event('Beta Hbf','departure','12:02',{observedAt:at('12:00'),route:[]});const row=matchLeg(leg,[e],at('12:01'));assert.equal(row.measurement.scope,'nearby');assert.equal(row.measurement.mode,'departure');assert.equal(row.arrival,null);
});
test('overnight arrivals match their real arrival date, not the next nightly departure',()=>{
 const night={...leg,train_number:'NJ 9999',departure_time:'21:00',arrival_date:'2030-06-11',arrival_time:'09:00'};
 const e=event('Beta Hbf','arrival','09:00',{category:'NJ',planned:at('09:00','2030-06-11'),expected:at('09:10','2030-06-11'),observedAt:at('08:50','2030-06-11')});
 assert.equal(matchLeg(night,[e],at('08:51','2030-06-11')).measurement.delay,10);
 assert.equal(matchLeg({...night,arrival_date:day},[e],at('08:51','2030-06-11')).state,'unknown');
});
test('all booking types, draft precedence across full pages, read-only minimal projection',async()=>{
 let calls=0;const first=Array.from({length:500},(_,i)=>({_id:'id-'+i,index:910000+i,status:'verwerkt',dateDeparture:day,dateReturn:day}));first[0]={_id:'drafts.z',index:999000,status:'geannuleerd'};
 const rows=await fetchBookingIndex({config:{project:'example',dataset:'test',token:'fake-reader'},fetcher:async(url,options)=>{calls++;assert.equal(options.method,'GET');assert(!url.searchParams.get('query').includes('firstName'));assert(url.searchParams.get('query').includes('interrailBooking'));return {ok:true,json:async()=>({result:calls===1?first:[{_id:'z',index:999000,status:'verwerkt'}]})};}});
 assert.equal(calls,2);assert.equal(rows.find(b=>b.index===999000).status,'geannuleerd');
});
test('ongoing return-only travellers included; cancelled excluded; missing registration visible',()=>{
 const bookings=[{index:900001,status:'verwerkt',dateDeparture:'2030-06-01',dateReturn:day},{index:900002,status:'geannuleerd',dateDeparture:day,dateReturn:day},{index:900003,status:'verwerkt',dateDeparture:day,dateReturn:'2030-06-12'}];
 const r=selectTravellers([leg,{...leg,dossier:'900002A'}],bookings,day);assert.equal(r.selected.length,1);assert.equal(r.coverage.find(c=>c.bookingNumber==='900003A').coverage,'missing');
});
test('realtime stream accepts explicit zero, preserves overnight schedule, rejects old headers',()=>{
 const index={x:{number:'9999',category:'ICE',route:['Alpha Hbf','Beta Hbf'],stops:[{id:'a',station:'Alpha Hbf',sequence:7,departure:'25:00:00'}]}};
 const now=at('00:50','2030-06-11'),feed={header:{timestamp:now/1000},entity:[{tripUpdate:{timestamp:{valueOf:()=>0},trip:{tripId:'x',startDate:'20300610'},stopTimeUpdate:[{stopId:'a',departure:{delay:0}}]}}]};
 const r=realtimeEvents(feed,index,now);assert.equal(r.length,1);assert.equal(r[0].planned,at('01:00','2030-06-11'));assert.equal(r[0].expected,r[0].planned);
 assert.throws(()=>realtimeEvents(feed,index,now+11*60000));
});
test('static realtime identity is mapped by trip ID and operating number, never regional line number',()=>{
 const text={'stops.txt':'stop_id,stop_name\na,Alpha Hbf\nb,Beta Hbf\n','routes.txt':'route_id,route_short_name,route_type\nr,ICE,2\n','trips.txt':'route_id,service_id,trip_id,trip_short_name\nr,d,x,ICE 9999\n','stop_times.txt':'trip_id,stop_id,stop_sequence,arrival_time,departure_time\nx,a,1,10:00:00,10:00:00\nx,b,2,12:00:00,12:00:00\n'};
 const bytes=zipSync(Object.fromEntries(Object.entries(text).map(([k,v])=>[k,strToU8(v)])));const index=indexGtfs(bytes,['9999']);assert.equal(index.x.route[1],'Beta Hbf');
 assert.deepEqual(trainIdentity('RE 7 (4752 / 1752)').numbers,['4752','1752']);assert.deepEqual(trainIdentity('RE15 90288').numbers,['90288']);
});
test('one unavailable live source does not hide selected bookings; failures never expose upstream details',async()=>{
 const service=createTravellersService({clock:()=>at('11:59'),register:{summary:async()=>({available:true,legs:[{...leg,booking_key:'PRIVATE CUSTOMER ROUTE'}]})},bookings:async()=>[{index:900001,status:'verwerkt',dateDeparture:day,dateReturn:day}],measurements:async()=>{throw Error('private error');},gtfs:{read:async()=>{throw Error('private error');}},liveRows:()=>[event('Beta Hbf')]});
 const r=await service.read();assert.equal(r.rows.length,1);assert.equal(r.sources.gtfs,'unavailable');assert(!JSON.stringify(r).includes('private error'));assert(!JSON.stringify(r).includes('PRIVATE CUSTOMER ROUTE'));assert.equal(r.rows[0].routeLabel,'Route 1');
 const h=createTravellersHandler({read:async()=>{throw Error('token=never-echo');}});let body,code;await h({method:'GET'},{writeHead:s=>code=s,end:s=>body=s},new URL('https://example.test/api/reizigers'));assert.equal(code,503);assert(!body.includes('token'));
});
