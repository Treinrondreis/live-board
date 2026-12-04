import test from 'node:test';
import assert from 'node:assert/strict';
import {iceTimetable} from './ice-timetable.mjs';
const now=Date.now(),date='2027-05-15',base=Date.parse(date+'T06:00:00Z');
const stop=(code,name,country,hour)=>({code,name,country,category:'ICE',active:true,callType:'+',arrival:base+hour*3600000,departure:base+hour*3600000+120000});
const south=[stop('ASD','Amsterdam Test','NL',0),stop('UT','Utrecht Test','NL',1),stop('AH','Arnhem Test','NL',2),stop('DUI','Duisburg Hbf','D',3),stop('DUS','Düsseldorf Hbf','D',4),stop('KOE','Köln Messe/Deutz','D',5),stop('FRA','Frankfurt Flughafen Fernb','D',6),stop('FFM','Frankfurt (M) Hbf','D',7),stop('MANN','Mannheim Hbf','D',8),stop('STUT','Stuttgart Hbf','D',9),stop('MUC','München Hbf','D',10),stop('OTHER','Ander eindstation Test','D',11)];
const journey=(number,stops)=>({number,serviceDate:date,stops});
const plan={loadedAt:now,min:'2026-11-30',max:'2027-12-11',journeys:[journey('121',south),journey('120',[...south].reverse()),journey('143',[stop('ASD','Amsterdam Test','NL',0),stop('HGL','Hengelo Test','NL',2),stop('BER','Berlin Test','D',6)])]};
test('Frankfurt corridor keeps both directions separate, all Dutch calls, Cologne and alternate endpoint',()=>{
 for(const [direction,number] of [['frankfurt','121'],['amsterdam','120']]){
  const result=iceTimetable(plan,{corridor:'frankfurt',date,direction,now});assert.equal(result.status,200);
  assert.deepEqual(result.payload.trains.map(t=>t.number),[number]);
  assert.equal(result.payload.stations.length,south.length);assert.equal(result.payload.stations.every(s=>s.primary),true);
 }
 assert.deepEqual(iceTimetable(plan,{date,now}).payload.trains.map(t=>t.number),['143']);
});
test('shortened southern services remain selectable; unselected intermediate stops stay available',()=>{
 const other=stop('INTER','Tussenhalte Test','D',4);
 const shortened={...plan,journeys:[journey('123',[south[0],south[1],south[2]]),journey('122',[south[2],south[1],south[0]])]};
 const out=iceTimetable(shortened,{corridor:'frankfurt',date,now}).payload;
 assert.deepEqual(out.trains.map(t=>t.number),['123']);
 const full=iceTimetable({...plan,journeys:[journey('121',[...south.slice(0,4),other,...south.slice(4)])]},{corridor:'frankfurt',date,now}).payload;
 assert.equal(full.stations.find(s=>s.code==='INTER').primary,false);
 assert.deepEqual(iceTimetable(shortened,{corridor:'frankfurt',direction:'amsterdam',date,now}).payload.trains.map(t=>t.number),['122']);
});
test('train number keeps a diversion without Hengelo and a foreign-only shortened service',()=>{
 const diverted=journey('143',[south[0],south[1],south[2],stop('BER','Berlin Test','D',7)]);
 const foreign=journey('145',[stop('HANN','Hannover Test','D',1),stop('BER','Berlin Test','D',4)]);
 const unrelated=journey('99999',south);
 const result=iceTimetable({...plan,journeys:[diverted,foreign,unrelated]},{date,now}).payload;
 assert.deepEqual(result.trains.map(t=>t.number),['143','145']);
 assert.equal(result.trains.some(t=>t.stops.some(s=>s.code==='HGL')),false);
 for(const train of result.trains){assert.equal(train.stops[0].arrival,null);assert.equal(train.stops.at(-1).departure,null);}
 assert.equal(iceTimetable({...plan,journeys:[unrelated]},{corridor:'frankfurt',date,now}).payload.trains.length,0);
});
