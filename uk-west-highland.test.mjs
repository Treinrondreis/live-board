import test from 'node:test';import assert from 'node:assert/strict';
import {westHighlandTable,createWestHighlandTimetable,mergeWestHighlandTrips} from './uk-west-highland.mjs';
import {darwinStations} from './darwin-board.mjs';
const time=t=>({date:'2031-06-11',time:t});
const stops=[{code:'GLQ',name:'Glasgow Test',arrival:time('10:00'),departure:time('10:00')},{code:'CNR',name:'Junction Test',arrival:time('11:00'),departure:time('11:10')},{code:'MLG',name:'Mallaig Test',arrival:time('12:00'),departure:time('12:00')}];
test('all sixteen requested UK stations are catalogued with explicit CRS',()=>{
 const ids=['london-kings-cross','london-waterloo','london-paddington','fort-william','edinburgh-haymarket','glasgow-queen-street','glasgow-central','kyle-of-lochalsh','inverness','newcastle','brighton','york','bath-spa','bristol-temple-meads','cardiff-central','penzance'];
 assert.equal(ids.length,16);for(const id of ids)assert.match(darwinStations[id].crs,/^[A-Z]{3}$/);
});
test('each direction has one ordered table with departure at origin and arrival at terminus',()=>{
 for(const direction of ['out','back']){const reversed=direction==='back'?[...stops].reverse():stops;
 const p=westHighlandTable({notice:'Planned',trips:[{departure:time('10:00'),stops:reversed,throughPortion:true}]},direction);
 assert.equal(p.rows[0].code,direction==='back'?'MLG':'GLQ');assert.equal(p.rows[0].event,'departure');assert.equal(p.rows.at(-1).event,'arrival');assert.equal(p.rows.length,10);assert.ok(p.allRows.length>p.rows.length);assert.match(p.notice,/Crianlarich/);}
});
test('local portions are deduplicated against through IDs and retain blanks outside their own route',()=>{
 const through={tripId:'base+portion',tripIds:['base','portion'],serviceDate:'2031-06-11',serviceDates:['2031-06-11','2031-06-11'],stops:[...stops.slice(0,2),{code:'FTW',name:'Fort William Test',arrival:time('11:30'),departure:time('11:35')},stops.at(-1)]};
 const same={...through,tripId:'portion',tripIds:['portion']};const local={tripId:'local',serviceDate:'2031-06-11',stops:[{code:'FTW',name:'Fort William Test',arrival:time('08:15'),departure:time('08:15')},{code:'MLG',name:'Mallaig Test',arrival:time('09:30'),departure:time('09:30')}]};
 const merged=mergeWestHighlandTrips([through],[same,local]);assert.equal(merged.length,2);
 const p=westHighlandTable({trips:merged},'out');assert.equal(p.trips[0].local,true);assert.equal(p.rows.find(r=>r.code==='GLQ').times[0],null);assert.equal(p.rows.find(r=>r.code==='FTW'&&r.event==='arrival').times[0],null);assert.equal(p.rows.find(r=>r.code==='FTW'&&r.event==='departure').times[0].time,'08:15');
 const backLocal={...local,stops:[{...local.stops[1],departure:time('16:00')},{...local.stops[0],arrival:time('17:00')}]};
 const back=westHighlandTable({trips:[backLocal]},'back');assert.equal(back.rows.at(-1).times[0],null);assert.equal(back.rows.find(r=>r.code==='FTW'&&r.event==='departure').times[0],null);
});
test('route bounds, direction and incomplete source responses remain explicit',async()=>{
 const selections=[];const get=createWestHighlandTimetable({query:async q=>{selections.push(q);return {status:200,payload:{trips:[],hasMore:false,notice:''}};}});
 assert.equal((await get({date:'2031-02-31'})).status,400);assert.equal((await get({date:'2031-06-11',direction:'both'})).status,400);
 await get({date:'2031-06-11',direction:'back'});assert.equal(selections[0].station,'MLG');assert.equal(selections[0].to,'GLQ');
 const missing=createWestHighlandTimetable({query:async()=>({status:422,payload:{error:'outside'}})});assert.equal((await missing({date:'2031-06-11'})).status,422);
});
test('sleeper to Fort William has no departure there or invented Mallaig times',()=>{
 const sleeper={tripId:'sleeper-test',operator:'Caledonian Sleeper',stops:[stops[0],stops[1],{code:'FTW',name:'Fort William Test',arrival:time('12:00'),departure:time('12:00')}]};
 const p=westHighlandTable({trips:[sleeper]},'out');assert.equal(p.trips.length,1);assert.equal(p.trips[0].sleeper,true);assert.equal(p.trips[0].partialLabel,'Tot Fort William');
 assert.equal(p.rows.find(r=>r.code==='FTW'&&r.event==='arrival').times[0].time,'12:00');assert.equal(p.rows.find(r=>r.code==='FTW'&&r.event==='departure').times[0],null);assert.equal(p.rows.find(r=>r.code==='MLG').times[0],null);
 const back=westHighlandTable({trips:[{...sleeper,stops:[sleeper.stops[2],stops[1],stops[0]]}]},'back');assert.equal(back.trips[0].partialLabel,'Vanaf Fort William');assert.equal(back.rows[0].times[0],null);
});
