import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { initBoardCache } from './board-cache.mjs';
import { initBoardAdmin, applyBoardSettings, defaultBoardSettings, validateBoardSettings } from './board-admin.mjs';
import { setImmediate as settled } from 'node:timers/promises';
import { createDarwinBoards, darwinStations } from './darwin-board.mjs';

test('shares a departure request and preserves the distinction between live and scheduled', async () => {
  let requests = 0;
  const board = createDarwinBoards({
    clock: () => Date.parse('2026-07-01T22:55:00Z'),
    apiKey: () => 'fixture-key',
    fetchBoard: async (url, options) => {
      requests++;
      assert.match(url, /GetDepBoardWithDetails\/YRK\?numRows=30$/);
      assert.equal(options.headers['x-apikey'], 'fixture-key');
      assert.equal(options.redirect, 'error');
      return {ok: true, json: async () => ({crs: 'YRK', trainServices: [
        {serviceID: '1', std: '23:57', etd: '00:03', destination: [{locationName: 'Teststation'}]},
        {rid: '2', std: '23:59', etd: 'Cancelled'},
        {rid: '3', std: '00:01', etd: '00:01', etdSpecified: false},
        {rid: '4', std: '00:03', etd: 'Delayed'},
        {rid: '5', std: '00:04', etd: 'On time'},
      ]})};
    },
  });
  const [a, b] = await Promise.all([board('york'), board('york')]);
  assert.deepEqual(a, b);
  assert.equal(requests, 1);
  assert.equal(a.status, 'starting');
  await settled();
  const ready = await board('york');
  assert.equal(ready.status, 'ready');
  assert.deepEqual(ready.departures.all.map(r => [r.delay, r.cancelled, r.hasRealtime]),
    [[6, false, true], [null, true, true], [null, false, false], [null, false, true], [0, false, true]]);
  assert.equal(ready.departures.all[3].status, 'Vertraagd');
  assert.equal(JSON.stringify(a).includes('fixture-key'), false);
  assert.equal(await board('unsupported'), null);
});

test('does not continuously retry an unavailable feed', async () => {
  let requests = 0;
  const board = createDarwinBoards({
    apiKey: () => 'fixture-key',
    fetchBoard: async () => { requests++; return {ok: false, status: 403}; },
  });
  assert.equal((await board('inverness')).status, 'starting');
  await settled();
  assert.equal((await board('inverness')).status, 'unavailable');
  assert.equal(requests, 2);
});

test('Darwin filters use the published destination, operator and via label', async () => {
  await initBoardCache({backend:'sqlite',sqlite:new DatabaseSync(':memory:')});
  await initBoardAdmin({config:{},swissStations:{},norwegianStations:{},belgianStations:{},darwinStations});
  const rows = [
    {destinationNames:['London Kings Cross'], operator:'LNER', viaLabels:['via Doncaster']},
    {destinationNames:['London Kings Cross'], operator:'LNER', viaLabels:[]},
    {destinationNames:['Leeds'], operator:'Northern', viaLabels:['via Doncaster']},
  ];
  const settings = defaultBoardSettings('york');
  settings.directions = [
    {id:'all-matching', label:'London via Doncaster', futureStops:['London Kings Cross'], operator:'lner', via:'Doncaster'},
    {id:'destination', label:'London', futureStops:['London Kings Cross']},
  ];
  const payload = applyBoardSettings('york', {layout:'all-departures', departures:{all:rows}},
    validateBoardSettings('york', settings));
  assert.deepEqual(payload.quick.map(group=>group.trains.length), [1,2]);
  assert.equal(payload.departures.all.length, 3);
});


test('detailed board keeps generic call times, forecasts, actuals and canceled stops distinct',async()=>{
 const board=createDarwinBoards({clock:()=>Date.parse('2026-07-01T22:55:00Z'),apiKey:()=>'fictional-key',nextApiKey:()=>'',fetchBoard:async()=>({ok:true,json:async()=>({crs:'YRK',trainServices:[{serviceID:'fictional-service',std:'23:57',etd:'On time',destination:[{locationName:'Destination Test'}],subsequentCallingPoints:[{callingPoint:[
  {locationName:'Stop Test',crs:'AAA',st:'00:10',et:'00:15'},
  {locationName:'Actual Test',crs:'BBB',st:'00:20',at:'00:22',et:'00:24'},
  {locationName:'Canceled Test',crs:'CCC',st:'00:30',isCancelled:true},
  {locationName:'Unmeasured Test',crs:'DDD',st:'00:40'}
 ]},{serviceChangeRequired:true,callingPoint:[{locationName:'Change Test',crs:'EEE',st:'01:00'}]}]}]})})});
 const p=await board('york',{waitForData:true}),points=p.departures.all[0].callingPoints;
 assert.deepEqual(points.map(p=>[p.plannedTime,p.time,p.delay,p.realtimeKind]),[['00:10','00:15',5,'expected'],['00:20','00:22',2,'actual'],['00:30',null,null,'unknown'],['00:40',null,null,'unknown'],['01:00',null,null,'unknown']]);
 assert.equal(points[2].cancelled,true);assert.equal(points[4].changeRequired,true);assert.equal(p.departures.all[0].callingPointsAvailable,true);assert.equal(JSON.stringify(p).includes('fictional-key'),false);
});

test('optional next-with-details enriches only matching services without replacing the complete board',async()=>{
 const calls=[];const board=createDarwinBoards({clock:()=>Date.parse('2026-07-01T10:00:00Z'),apiKey:()=>'fictional-board-key',nextApiKey:()=>'fictional-next-key',fetchBoard:async(url,options)=>{
 calls.push(url);if(url.includes('GetDepBoardWithDetails'))return {ok:false,status:500};
 if(url.includes('GetDepartureBoard'))return {ok:true,json:async()=>({crs:'YRK',trainServices:[{serviceID:'one',std:'11:05',destination:[{locationName:'Destination Test',crs:'ZZZ'}]},{serviceID:'two',std:'11:15',destination:[{locationName:'Destination Test',crs:'ZZZ'}]}]})};
 assert.equal(options.headers['x-apikey'],'fictional-next-key');assert.match(url,/GetNextDeparturesWithDetails\/YRK\/ZZZ$/);
 return {ok:true,json:async()=>({crs:'YRK',departures:[{service:{serviceID:'one',std:'11:05',subsequentCallingPoints:[{callingPoint:[{locationName:'Stop Test',crs:'AAA',st:'11:20',et:'On time'}]}]}},{service:{serviceID:'two',std:'12:15',subsequentCallingPoints:[]}}]})};
 }});const p=await board('york',{waitForData:true});assert.equal(calls.length,3);assert.equal(p.departures.all.length,2);assert.equal(p.departures.all[0].callingPoints.length,1);assert.equal(p.departures.all[1].callingPointsAvailable,false);assert.match(p.notice,/Niet alle tussenstops/);await board('york');assert.equal(calls.length,3);
});

test('calling-at filter matches real calls, retains canceled calls and excludes required transfers',async()=>{
 await initBoardCache({backend:'sqlite',sqlite:new DatabaseSync(':memory:')});await initBoardAdmin({config:{},swissStations:{},norwegianStations:{},belgianStations:{},darwinStations});
 const rows=[{source:'DARWIN',id:'one',to:'Destination Test',callingPointsAvailable:true,callingPoints:[{name:'Stop Test',code:'AAA',cancelled:true,changeRequired:false}]},{source:'DARWIN',id:'two',callingPointsAvailable:true,callingPoints:[{name:'Stop Test',code:'AAA',cancelled:false,changeRequired:true}]},{source:'DARWIN',id:'three',callingPointsAvailable:false}];
 const settings=defaultBoardSettings('york');settings.directions=[{id:'via',label:'Stop Test',callingAt:['aaa']}];const p=applyBoardSettings('york',{layout:'all-departures',departures:{all:rows}},validateBoardSettings('york',settings));
 assert.equal(p.quick[0].trains.length,1);assert.equal(p.quick[0].trains[0].partialCancellation,true);assert.equal(p.quick[0].trains[0].cancelled,undefined);assert.equal(rows[0].partialCancellation,undefined);assert.match(p.quick[0].notice,/Niet alle tussenstops/);assert.equal(p.departures.all.length,3);
});


test('valid empty boards differ from an explicit source-unavailable response',async()=>{
 for(const [available,status] of [[true,'ready'],[false,'unavailable']]){const board=createDarwinBoards({apiKey:()=>'fictional-key',nextApiKey:()=>'',reportFailure:()=>{},fetchBoard:async()=>({ok:true,json:async()=>({crs:'YRK',trainServices:[],areServicesAvailable:available})})});const p=await board('york',{waitForData:true});assert.equal(p.status,status);assert.equal(p.departures.all.length,0);}
});

test('timeout on detailed operation falls back to the basic board in the same refresh',async()=>{
 let requests=0;const board=createDarwinBoards({apiKey:()=>'fictional-key',nextApiKey:()=>'',reportFailure:()=>{},fetchBoard:async url=>{
 requests++;if(url.includes('GetDepBoardWithDetails'))throw new DOMException('Test timeout','TimeoutError');
 return {ok:true,json:async()=>({crs:'YRK',trainServices:[{serviceID:'fictional',std:'12:00',etd:'On time'}]})};
 }});const p=await board('york',{waitForData:true});assert.equal(p.status,'ready');assert.equal(p.departures.all.length,1);assert.equal(requests,2);
});

test('transient failures retry after 15, 30 and 60 seconds with single flight and success reset',async()=>{
 let now=Date.parse('2026-07-01T10:00:00Z'),requests=0,fail=true;
 const board=createDarwinBoards({clock:()=>now,apiKey:()=>'fictional-key',nextApiKey:()=>'',reportFailure:()=>{},fetchBoard:async()=>{requests++;return fail?{ok:false,status:503}:{ok:true,json:async()=>({crs:'YRK',trainServices:[]})};}});
 for(const delay of [15000,30000,60000]){
  assert.equal((await board('york',{waitForData:true})).status,'unavailable');const before=requests;
  now+=delay-1;await board('york');assert.equal(requests,before);
  now++;await Promise.all([board('york'),board('york')]);await settled();assert.equal(requests,before+2);
 }
 fail=false;now+=60000;assert.equal((await board('york',{waitForData:true})).status,'ready');
 const before=requests;now+=59999;await board('york');assert.equal(requests,before);
});

test('quota/authentication failures retain their minute cooldown and recent rows survive failure',async()=>{
 for(const status of [401,429]){
  let now=Date.parse('2026-07-01T10:00:00Z'),requests=0;
  const board=createDarwinBoards({clock:()=>now,apiKey:()=>'fictional-key',nextApiKey:()=>'',reportFailure:()=>{},fetchBoard:async()=>{requests++;return requests===1?{ok:true,json:async()=>({crs:'YRK',trainServices:[{serviceID:'fictional',std:'11:05',etd:'On time'}]})}:{ok:false,status};}});
  const ready=await board('york',{waitForData:true});now+=60000;await board('york');await settled();
  const p=await board('york');assert.deepEqual(p.departures,ready.departures);assert.equal(p.lastScanAt,ready.lastScanAt);
  now+=15000;await board('york');assert.equal(requests,2);now+=45000;await board('york');await settled();assert.equal(requests,3);
  now+=180000;const stale=await board('york');assert.equal(stale.status,'unavailable');assert.equal(stale.departures.all.length,0);
 }
});
