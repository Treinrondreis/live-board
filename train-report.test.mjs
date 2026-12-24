import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initAnalytics,recordStopSummaries} from './train-analytics.mjs';
import {reportSelection,readTrainReport,journeyReportRows} from './train-report.mjs';
import {delayClass,reportNumbers,reportGroups} from './public/train-report-config.mjs';
import {initSwedishRealizations,saveRealizations} from './swedish-realizations.mjs';
import {swedishReportRows} from './swedish-train-report.mjs';
import {initNarvikHistory} from './narvik-history.mjs';

const now=Date.parse('2026-11-07T11:00:00Z');
function database(){const sqlite=new DatabaseSync(':memory:');sqlite.exec('CREATE TABLE journey_archive(train_number TEXT,service_date TEXT,state_json TEXT)');const q=async(sql,args=[])=>{const bound=[];return sqlite.prepare(sql.replace(/\$(\d+)/g,(_,n)=>{bound.push(args[+n-1]);return '?';})).all(...bound);};return{sqlite,q};}
const event={date:'2026-11-06',number:'141',category:'ICE',source:'DB',station:'Berlin Hbf',mode:'arrival',planned:Date.parse('2026-11-06T12:00:00Z'),observedAt:Date.parse('2026-11-06T12:20:00Z'),delay:20,realtime:true,cancelled:false};

test('Hannover directions use their own numbers and exact arrival/departure selection',async()=>{
 const {sqlite,q}=database();await initAnalytics({sqlite});
 const e={...event,station:'Hannover Hbf'};
 await recordStopSummaries([{...e,number:'143',delay:12},{...e,number:'143',mode:'departure',delay:99},
   {...e,number:'148',delay:88},{...e,number:'148',mode:'departure',delay:8},
   {...e,number:'142',mode:'departure',delay:90,source:'NDOV'},
   {...e,number:'149',realtime:false,delay:0}]);
 const east=await readTrainReport(q,{group:'hannover-east'},now),west=await readTrainReport(q,{group:'hannover-west'},now);
 assert.deepEqual(east.columns,[['143'],['149']]);assert.equal(east.rows[0].cells[0].delay,12);
 assert.equal(east.rows[0].cells[0].eventMode,'arrival');assert.equal(east.rows[0].cells[1].status,'unknown');
 assert.deepEqual(west.columns,[['148'],['142']]);assert.equal(west.rows[0].cells[0].delay,8);
 assert.equal(west.rows[0].cells[0].eventMode,'departure');assert.equal(west.rows[0].cells[1].status,'unknown');
 assert.equal(reportSelection({group:'hannover-west',station:'Amsterdam Centraal'}).source,'NDOV');
 sqlite.close();
});

test('temporary Hannover numbers are retained, independently measured and aligned across period boundaries',async()=>{
 const {sqlite,q}=database();await initAnalytics({sqlite});
 const date='2027-02-06',planned=Date.parse(date+'T12:00:00Z');
 await recordStopSummaries([{...event,date,planned,observedAt:planned+60000,number:'153',station:'Hannover Hbf',delay:7},
   {...event,date,planned,observedAt:planned+60000,number:'13440',station:'Hannover Hbf',mode:'departure',delay:16}]);
 const instant=Date.parse('2027-02-07T12:00:00Z');
 let r=await readTrainReport(q,{group:'hannover-east'},instant);
 assert.deepEqual(r.columns.map(c=>c[0]),['153','143','155','147','149','241']);
 assert.equal(r.rows[0].cells[0].delay,7);assert.equal(r.rows[0].cells[2].status,'unknown');
 assert.equal(r.rows[1].cells[0].status,'not-applicable');assert.equal(r.rows[1].cells[1].number,'143');
 assert.equal(r.rows[1].cells[1].status,'unknown');
 r=await readTrainReport(q,{group:'hannover-west'},instant);
 assert.equal(r.rows[0].cells[0].number,'13440');assert.equal(r.rows[0].cells[0].delay,16);
 assert.equal(r.rows[0].cells[0].eventMode,'departure');
 for(const [id,base,temporary] of [['hannover-east',['143','149'],['153','143','155','147','149','241']],['hannover-west',['148','142'],['13440','148','156','154','142','13442']]]){
   const g=reportGroups.find(g=>g.id===id);
   for(const date of ['2027-02-06','2027-05-13'])assert.deepEqual(reportNumbers(g,date),temporary);
   for(const date of ['2027-02-05','2027-05-14'])assert.deepEqual(reportNumbers(g,date),base);
 }
 sqlite.close();
});

test('Swedish report reads actual events from its own archive, with separate portions, cancellation and local dates',async()=>{
 const {sqlite,q}=database();await initSwedishRealizations({sqlite});await initNarvikHistory({sqlite});
 const planned=Date.parse('2026-11-05T23:30:00Z'),actual=planned+20*60000;
 const base={event_id:'example-north',train_number:'94',station_code:'EXAMPLE',station_name:'Boden C',event_mode:'arrival',
   planned_at:planned,actual_at:actual,cancelled:0,service_date:'2026-11-05',source_modified_at:actual,collected_at:actual};
 await saveRealizations([base,{...base,event_id:'example-departure',event_mode:'departure',actual_at:planned+99*60000},
   {...base,event_id:'example-portion',train_number:'3995',actual_at:planned+3*60000},
   {...base,event_id:'example-cancelled',train_number:'98',actual_at:null,cancelled:1},
   {...base,event_id:'example-south',train_number:'93',station_name:'Stockholm C',actual_at:planned+6*60000}],now);
 let r=await readTrainReport(q,{group:'sweden-north'},now);
 assert.equal(r.source,'Trafikverket');assert.equal(r.rows[0].date,'2026-11-06');
 assert.equal(r.rows[0].cells[0].delay,20);assert.equal(r.rows[0].cells[0].kind,'actual');
 assert.equal(r.rows[0].cells[1].status,'cancelled');assert.equal(r.rows[0].cells[2].delay,3);
 assert.equal(r.rows[1].cells[0].status,'unknown');
 r=await readTrainReport(q,{group:'sweden-south'},now);assert.equal(r.rows[0].cells[0].delay,6);
 assert.equal(r.rows[0].cells[1].status,'unknown');
 r=await readTrainReport(q,{group:'sweden-north',station:'Narvik'},now);
 assert.ok(r.rows.every(r=>r.cells.every(c=>c.status==='unknown')));
 assert.throws(()=>reportSelection({group:'sweden-north',source:'DB'},now));
 const selection=reportSelection({group:'sweden-north'},now);
 assert.deepEqual(swedishReportRows([{...base,actual_at:null},{...base,actual_at:now+1},{...base,station_name:'Different station'},
   {...base,train_number:'93'},{...base,event_mode:'estimate'}],selection,now),[]);
 sqlite.close();
});

test('historical extra Hannover trains keep missing measurements unknown outside the verified temporary calendar',async()=>{
 const {sqlite,q}=database();await initAnalytics({sqlite});
 await recordStopSummaries([{...event,number:'243',station:'Hannover Hbf',delay:9},
   {...event,number:'241',station:'Hannover Hbf',delay:7}]);
 const r=await readTrainReport(q,{group:'hannover-east'},now);
 for(const number of ['241','243']){
   const i=r.columns.findIndex(c=>c[0]===number);assert.ok(i>=0);
   assert.equal(r.rows[0].cells[i].status,'measured');
   assert.equal(r.rows[1].cells[i].status,'unknown');
 }
 const date='2027-12-10',planned=Date.parse(date+'T12:00:00Z');
 await recordStopSummaries([{...event,date,planned,observedAt:planned+60000,number:'241',station:'Hannover Hbf',delay:3}]);
 const future=await readTrainReport(q,{group:'hannover-east'},Date.parse('2027-12-13T12:00:00Z'));
 const column=future.columns.findIndex(c=>c[0]==='241');
 assert.equal(future.rows.find(r=>r.date==='2027-12-12').cells[column].status,'unknown');
 sqlite.close();
});

test('report uses full 30/60/90 completed local calendar days and rejects invalid filters',()=>{
  const s=reportSelection({group:'swiss',days:'90'},now);assert.equal(s.dates.length,90);assert.equal(s.to,'2026-11-06');assert.equal(s.from,'2026-08-09');
  assert.equal(reportSelection({group:'swiss'},Date.parse('2026-11-06T23:30:00Z')).to,'2026-11-06');
  for(const filters of [{group:'unknown'},{group:'swiss',source:'DB_PLAN'},{group:'swiss',station:"x' OR 1=1"},{group:'swiss',days:'100'}])assert.throws(()=>reportSelection(filters,now));
});
test('exact colour boundaries and inclusive replacement dates',()=>{
  assert.deepEqual([0,15,16,30,31,59,60,85].map(delayClass),['good','good','warn','warn','bad','bad','severe','severe']);
  const g=reportGroups.find(g=>g.id==='swiss');
  for(const d of ['2027-05-15','2027-07-09'])assert.deepEqual(reportNumbers(g,d),['1074','1072']);
  for(const d of ['2027-05-14','2027-07-10'])assert.deepEqual(reportNumbers(g,d),['108','106']);
});
test('latest arrival rather than peak or departure; exact sources and missingness',async()=>{
  const {sqlite,q}=database();await initAnalytics({sqlite});
  await recordStopSummaries([{...event,delay:70},{...event,delay:15,observedAt:event.observedAt+60000},{...event,mode:'departure',delay:99},{...event,source:'DB_PLAN',delay:0},{...event,source:'NDOV',delay:8},{...event,source:'NDOV_RIT',delay:9,observedAt:event.observedAt+60000}]);
  let r=await readTrainReport(q,{group:'berlin-east',source:'DB'},now);assert.equal(r.rows.length,30);assert.equal(r.rows[0].cells[0].delay,15);assert.equal(r.rows[0].cells[1].status,'unknown');assert.equal(r.rows[1].cells[0].status,'unknown');
  r=await readTrainReport(q,{group:'berlin-east',source:'NDOV'},now);assert.equal(r.rows[0].cells[0].delay,9);assert.equal(r.rows[0].cells[0].source,'NDOV_RIT');sqlite.close();
});
test('cancellation applies to selected stop; historical cancellation can be withdrawn',async()=>{
  const {sqlite,q}=database();await initAnalytics({sqlite});await recordStopSummaries([{...event,cancelled:true},{...event,station:'Berlin Gesundbrunnen',delay:3}]);
  let r=await readTrainReport(q,{group:'berlin-east',source:'DB'},now);assert.equal(r.rows[0].cells[0].status,'cancelled');
  await recordStopSummaries([{...event,observedAt:event.observedAt+60000,delay:4}]);r=await readTrainReport(q,{group:'berlin-east',source:'DB'},now);assert.equal(r.rows[0].cells[0].status,'measured');assert.equal(r.rows[0].cells[0].delay,4);sqlite.close();
});
test('Berlin fallback uses only matching arrival and does not replace usable Hbf data',async()=>{
  const {sqlite,q}=database();await initAnalytics({sqlite});await recordStopSummaries([{...event,realtime:false,delay:0},{...event,station:'Berlin Gesundbrunnen',delay:12}]);
  let r=await readTrainReport(q,{group:'berlin-east',source:'DB'},now);assert.equal(r.rows[0].cells[0].station,'Berlin Gesundbrunnen');assert.equal(r.rows[0].cells[0].delay,12);
  await recordStopSummaries([{...event,observedAt:event.observedAt+60000,delay:5}]);r=await readTrainReport(q,{group:'berlin-east',source:'DB'},now);assert.equal(r.rows[0].cells[0].station,'Berlin Hbf');sqlite.close();
});
test('batch query includes all days beyond old 100-row pagination and station aliases',async()=>{
  const {sqlite,q}=database();await initAnalytics({sqlite});const selection=reportSelection({group:'frankfurt-east',days:90,source:'DB'},now);
  for(const date of selection.dates)for(const number of selection.group.trains)await recordStopSummaries([{...event,date,number,station:'Frankfurt(M) Flughafen Fernbf',planned:Date.parse(date+'T12:00:00Z')}]);
  const r=await readTrainReport(q,{group:'frankfurt-east',days:90,source:'DB'},now);assert.equal(r.rows.flatMap(r=>r.cells).filter(c=>c.status==='measured').length,630);sqlite.close();
});
test('Nightjet combined numbers retain source identity and cancelled measurements cannot turn green',async()=>{
  const {sqlite,q}=database();await initAnalytics({sqlite});
  await recordStopSummaries([{...event,category:'NJ',number:'421',station:'Wien Hbf',source:'NDOV_RIT',delay:85}]);
  let r=await readTrainReport(q,{group:'nightjet-east',source:'NDOV'},now);assert.equal(r.rows[0].cells[0].number,'40421');assert.equal(r.rows[0].cells[0].delay,85);
  await recordStopSummaries([{...event,cancelled:true},{...event,realtime:false,observedAt:event.observedAt+60000}]);
  r=await readTrainReport(q,{group:'berlin-east',source:'DB'},now);assert.equal(r.rows[0].cells[0].status,'unknown');sqlite.close();
});

test('full journey arrivals are read without promoting timetable-only fields to measurements',async()=>{
 const {sqlite,q}=database();await initAnalytics({sqlite});
 const planned=Date.parse('2026-11-06T17:00:00Z'),at=planned+9*60000;
 const state={trainNumber:'146',category:'ICE',stops:[{station:'Amsterdam Centraal',arrival:{planning:{time:planned,source:'NDOV_IFF'},realtime:{source:'NDOV_RIT',recordedAt:at,sourceTimestamp:at,expectedTime:planned+8*60000,cancelled:false}}}]};
 sqlite.prepare('INSERT INTO journey_archive VALUES(?,?,?)').run('146','2026-11-06',JSON.stringify(state));
 const report=await readTrainReport(q,{group:'berlin-west',source:'NDOV'},now);assert.equal(report.rows[0].cells[1].delay,8);assert.equal(report.rows[0].cells[1].source,'NDOV_RIT');
 const selection=reportSelection({group:'berlin-west',source:'NDOV'},now);
 delete state.stops[0].arrival.realtime;assert.deepEqual(journeyReportRows([{state_json:JSON.stringify(state)}],selection),[]);
 state.stops[0].arrival.realtime={source:'NDOV_RIT',recordedAt:at,expectedTime:null,cancelled:true};
 assert.equal(journeyReportRows([{state_json:JSON.stringify(state)}],selection)[0].measured_at,at);
 assert.deepEqual(journeyReportRows([{state_json:JSON.stringify(state)}],reportSelection({group:'berlin-west',source:'DB'},now)),[]);
 sqlite.close();
});
test('225 uses an explicitly labelled departure when no usable arrival exists',async()=>{
 const {sqlite,q}=database();await initAnalytics({sqlite});
 const e={...event,number:'225',station:'Frankfurt(M) Flughafen Fernbf',mode:'departure',delay:26};
 await recordStopSummaries([e]);
 let r=await readTrainReport(q,{group:'frankfurt-east',source:'DB'},now);let cell=r.rows[0].cells[1];
 assert.equal(cell.status,'measured');assert.equal(cell.delay,26);assert.equal(cell.eventMode,'departure');
 await recordStopSummaries([{...e,mode:'arrival',realtime:false,delay:0}]);
 r=await readTrainReport(q,{group:'frankfurt-east',source:'DB'},now);assert.equal(r.rows[0].cells[1].eventMode,'departure');
 await recordStopSummaries([{...e,mode:'arrival',delay:23,observedAt:e.observedAt-1000}]);
 r=await readTrainReport(q,{group:'frankfurt-east',source:'DB'},now);cell=r.rows[0].cells[1];assert.equal(cell.eventMode,'arrival');assert.equal(cell.delay,23);
 await recordStopSummaries([{...e,cancelled:true,number:'123'}]);
 r=await readTrainReport(q,{group:'frankfurt-east',source:'DB'},now);assert.equal(r.rows[0].cells[2].status,'cancelled');assert.equal(r.rows[0].cells[2].eventMode,'departure');
 sqlite.close();
});


test('Railjet departures stay separate from arrivals and Prague stations never substitute silently',async()=>{
 const {sqlite,q}=database();await initAnalytics({sqlite});
 const e={...event,category:'RJ',number:'177',station:'Dresden Hbf'};
 await recordStopSummaries([{...e,delay:2},{...e,mode:'departure',delay:37},{...e,number:'385',category:'ICE',mode:'departure',delay:98}]);
 let r=await readTrainReport(q,{group:'prague-east'},now);
 assert.equal(r.station,'Dresden Hbf');assert.equal(r.source,'DB');assert.equal(r.rows[0].cells[0].delay,37);assert.equal(r.rows[0].cells[0].eventMode,'departure');assert.equal(r.rows[0].cells[1].status,'unknown');
 await recordStopSummaries([{...e,station:'Praha-Holesovice',delay:52},{...e,station:'Praha hl.n.',mode:'departure',delay:8}]);
 r=await readTrainReport(q,{group:'prague-east',station:'Praha hl.n.'},now);assert.equal(r.rows[0].cells[0].status,'unknown');
 r=await readTrainReport(q,{group:'prague-east',station:'Praha-Holešovice'},now);assert.equal(r.rows[0].cells[0].delay,52);assert.equal(r.rows[0].cells[0].eventMode,'arrival');
 await recordStopSummaries([{...e,number:'384',station:'Berlin Hbf',mode:'departure',cancelled:true},{...e,number:'384',station:'Berlin Hbf',mode:'arrival',delay:0}]);
 r=await readTrainReport(q,{group:'prague-west'},now);assert.equal(r.rows[0].cells[0].status,'cancelled');assert.equal(r.rows[0].cells[0].eventMode,'departure');
 sqlite.close();
});

test('Railjet journey archive observes required event mode and ignores planning-only departures',()=>{
 const selection=reportSelection({group:'prague-west'},now),planned=event.planned;
 const state={trainNumber:'384',category:'RJ',stops:[{station:'Berlin Hbf',arrival:{planning:{time:planned},realtime:{source:'DB',recordedAt:planned+60000,expectedTime:planned}},departure:{planning:{time:planned},realtime:{source:'DB',recordedAt:planned+60000,expectedTime:planned+180000}}}]};
 const rows=journeyReportRows([{state_json:JSON.stringify(state)}],selection);assert.equal(rows.length,1);assert.equal(rows[0].event_mode,'departure');assert.equal(JSON.parse(rows[0].payload).delay,3);
 delete state.stops[0].departure.realtime;assert.deepEqual(journeyReportRows([{state_json:JSON.stringify(state)}],selection),[]);
});
