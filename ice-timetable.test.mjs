import test from 'node:test';
import assert from 'node:assert/strict';
import {iceTimetable} from './ice-timetable.mjs';
const now=Date.now(),date='2027-05-15',base=Date.parse(date+'T06:00:00Z');
const stop=(code,name,country,hour)=>({code,name,country,category:'ICE',active:true,callType:'+',arrival:base+hour*3600000,departure:base+hour*3600000+120000});
const south=[stop('ASD','Amsterdam Test','NL',0),stop('UT','Utrecht Test','NL',1),stop('AH','Arnhem Test','NL',2),stop('DUI','Duisburg Hbf','D',3),stop('DUS','Düsseldorf Hbf','D',4),stop('KOE','Köln Messe/Deutz','D',5),stop('FRA','Frankfurt Flughafen Fernb','D',6),stop('FFM','Frankfurt (M) Hbf','D',7),stop('MANN','Mannheim Hbf','D',8),stop('STUT','Stuttgart Hbf','D',9),stop('MUC','München Hbf','D',10),stop('OTHER','Ander eindstation Test','D',11)];
const journey=(number,stops)=>({number,serviceDate:date,stops});
const plan={loadedAt:now,min:'2026-11-30',max:'2027-12-11',journeys:[journey('99901',south),journey('99902',[...south].reverse()),journey('99903',[stop('ASD','Amsterdam Test','NL',0),stop('HGL','Hengelo Test','NL',2),stop('BER','Berlin Test','D',6)])]};
test('Frankfurt corridor keeps both directions separate, all Dutch calls, Cologne and alternate endpoint',()=>{
 for(const [direction,number] of [['frankfurt','99901'],['amsterdam','99902']]){
  const result=iceTimetable(plan,{corridor:'frankfurt',date,direction,now});assert.equal(result.status,200);
  assert.deepEqual(result.payload.trains.map(t=>t.number),[number]);
  assert.equal(result.payload.stations.length,south.length);assert.equal(result.payload.stations.every(s=>s.primary),true);
 }
 assert.deepEqual(iceTimetable(plan,{date,now}).payload.trains.map(t=>t.number),['99903']);
});
test('shortened southern services remain selectable; unselected intermediate stops stay available',()=>{
 const other=stop('INTER','Tussenhalte Test','D',4);
 const shortened={...plan,journeys:[journey('99905',[south[0],south[1],south[2]]),journey('99906',[south[2],south[1],south[0]])]};
 const out=iceTimetable(shortened,{corridor:'frankfurt',date,now}).payload;
 assert.deepEqual(out.trains.map(t=>t.number),['99905']);
 const full=iceTimetable({...plan,journeys:[journey('99901',[...south.slice(0,4),other,...south.slice(4)])]},{corridor:'frankfurt',date,now}).payload;
 assert.equal(full.stations.find(s=>s.code==='INTER').primary,false);
 assert.deepEqual(iceTimetable(shortened,{corridor:'frankfurt',direction:'amsterdam',date,now}).payload.trains.map(t=>t.number),['99906']);
});
