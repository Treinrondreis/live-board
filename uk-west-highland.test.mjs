import test from 'node:test';import assert from 'node:assert/strict';
import {westHighlandTable,createWestHighlandTimetable} from './uk-west-highland.mjs';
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
 assert.equal(p.rows[0].code,direction==='back'?'MLG':'GLQ');assert.equal(p.rows[0].event,'departure');assert.equal(p.rows.at(-1).event,'arrival');assert.equal(p.rows.length,4);assert.match(p.notice,/expliciete bron/);}
});
test('route bounds, direction and incomplete source responses remain explicit',async()=>{
 const selections=[];const get=createWestHighlandTimetable({query:async q=>{selections.push(q);return {status:200,payload:{trips:[],hasMore:false,notice:''}};}});
 assert.equal((await get({date:'2031-02-31'})).status,400);assert.equal((await get({date:'2031-06-11',direction:'both'})).status,400);
 await get({date:'2031-06-11',direction:'back'});assert.equal(selections[0].station,'MLG');assert.equal(selections[0].to,'GLQ');
 const missing=createWestHighlandTimetable({query:async()=>({status:422,payload:{error:'outside'}})});assert.equal((await missing({date:'2031-06-11'})).status,422);
});
