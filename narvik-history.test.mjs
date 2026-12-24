import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initNarvikHistory,parseNarvikEvents,saveNarvikEvents,collectNarvikHistory,narvikHistoryState,narvikHistoryURL} from './narvik-history.mjs';
import {readTrainReport,reportSelection} from './train-report.mjs';

const now=Date.parse('2026-06-05T12:00:00Z');
// Fictitious source events only. No production payloads or credentials.
function feed({number='94',planned='2026-06-05T10:00:00Z',arrival='',departure='',feature='passengerTrain',station='NK',recorded='2026-06-05T10:30:00Z'}={}){
 return `<Siri xmlns="http://www.siri.org.uk/siri"><ServiceDelivery><Status>true</Status><MoreData>false</MoreData><StopMonitoringDelivery><Status>yes</Status><MonitoredStopVisit><RecordedAtTime>${recorded}</RecordedAtTime><MonitoringRef>${station}</MonitoringRef><MonitoredVehicleJourney><VehicleMode>rail</VehicleMode><ServiceFeatureRef>${feature}</ServiceFeatureRef><VehicleRef>${number}</VehicleRef><MonitoredCall><AimedArrivalTime>${planned}</AimedArrivalTime>${arrival}${departure}</MonitoredCall></MonitoredVehicleJourney></MonitoredStopVisit></StopMonitoringDelivery></ServiceDelivery></Siri>`;
}
function database(){const sqlite=new DatabaseSync(':memory:');const q=async(sql,args=[])=>{const bound=[];return sqlite.prepare(sql.replace(/\$(\d+)/g,(_,n)=>{bound.push(args[+n-1]);return '?';})).all(...bound);};return{sqlite,q};}

test('Narvik stores exact passenger arrivals and separates departures; freight and other stations never match',()=>{
 const parsed=parseNarvikEvents(feed({arrival:'<ActualArrivalTime>2026-06-05T10:05:00Z</ActualArrivalTime>',departure:'<AimedDepartureTime>2026-06-05T10:10:00Z</AimedDepartureTime><ActualDepartureTime>2026-06-05T10:18:00Z</ActualDepartureTime>'}),now);
 assert.deepEqual(parsed.events.map(e=>[e.mode,e.delay,!!e.actual]),[['arrival',5,true],['departure',8,true]]);
 assert.notEqual(parsed.events[0].key,parsed.events[1].key);
 for(const options of [{feature:'freightTrain'},{station:'OTHER'},{number:'994-not-94'}])assert.equal(parseNarvikEvents(feed(options),now).events.length,0);
});

test('planned time is not a measurement; expectation and confirmed arrival stay distinct',()=>{
 const planned=parseNarvikEvents(feed({arrival:'<ExpectedArrivalTime>2026-06-05T10:00:00Z</ExpectedArrivalTime><ArrivalStatus>noReport</ArrivalStatus>'}),now).events[0];
 assert.equal(planned.realtime,false);assert.equal(planned.delay,null);
 const expected=parseNarvikEvents(feed({arrival:'<ExpectedArrivalTime>2026-06-05T10:11:00Z</ExpectedArrivalTime>'}),now).events[0];
 assert.equal(expected.delay,11);assert.equal(expected.actual,null);
 const actual=parseNarvikEvents(feed({arrival:'<ExpectedArrivalTime>2026-06-05T10:11:00Z</ExpectedArrivalTime><ActualArrivalTime>2026-06-05T10:05:00Z</ActualArrivalTime>'}),now).events[0];
 assert.equal(actual.delay,5);assert.ok(actual.actual);
 assert.equal(parseNarvikEvents(feed({arrival:'<ActualArrivalTime>2026-06-06T10:05:00Z</ActualArrivalTime>'}),now).events.length,0);
});

test('cancellation is mode-specific and invalid or incomplete feeds are rejected',()=>{
 const rows=parseNarvikEvents(feed({arrival:'<ArrivalStatus>cancelled</ArrivalStatus>',departure:'<AimedDepartureTime>2026-06-05T10:10:00Z</AimedDepartureTime>'}),now).events;
 assert.equal(rows[0].cancelled,true);assert.equal(rows[1].cancelled,false);
 assert.equal(rows[0].actual,null);
 assert.throws(()=>parseNarvikEvents('<html>error</html>',now));
 assert.throws(()=>parseNarvikEvents(feed().replace('<MoreData>false','<MoreData>true'),now));
 assert.throws(()=>parseNarvikEvents(feed().replace('<Status>yes','<Status>false'),now));
 const url=narvikHistoryURL(now);assert.equal(url.searchParams.get('MonitoringRef'),'NK');
 assert.equal(url.searchParams.get('ServiceFeatureRef'),'passengerTrain');
});

test('persistent idempotent storage preserves actual times and rejects old corrections; report uses exact source/date/mode',async()=>{
 const {sqlite,q}=database();await initNarvikHistory({sqlite});
 const put=async options=>saveNarvikEvents(parseNarvikEvents(feed(options),now).events,now);
 await put({arrival:'<ActualArrivalTime>2026-06-05T10:05:00Z</ActualArrivalTime>'});
 await put({arrival:'<ActualArrivalTime>2026-06-05T10:05:00Z</ActualArrivalTime>'});
 assert.equal(sqlite.prepare('SELECT count(*) n FROM narvik_train_measurements').get().n,1);
 await put({arrival:'<ExpectedArrivalTime>2026-06-05T10:11:00Z</ExpectedArrivalTime>',recorded:'2026-06-05T11:00:00Z'});
 let report=await readTrainReport(q,{group:'sweden-north',station:'Narvik'},Date.parse('2026-06-06T12:00:00Z'));
 assert.equal(report.source,'Bane NOR');assert.equal(report.rows[0].cells[0].delay,5);assert.equal(report.rows[0].cells[0].kind,'actual');
 await put({arrival:'<ActualArrivalTime>2026-06-05T10:50:00Z</ActualArrivalTime>',recorded:'2026-06-05T09:00:00Z'});
 report=await readTrainReport(q,{group:'sweden-north',station:'Narvik'},Date.parse('2026-06-06T12:00:00Z'));
 assert.equal(report.rows[0].cells[0].delay,5);
 assert.equal(report.rows[0].cells[1].status,'unknown');assert.equal(report.rows[1].cells[0].status,'unknown');
 assert.throws(()=>reportSelection({group:'sweden-north',station:'Boden C',source:'Bane NOR'},now));
 sqlite.close();
});

test('cancellation may be withdrawn without inventing a measurement, and local planned date controls the report',async()=>{
 const {sqlite,q}=database();await initNarvikHistory({sqlite});
 const options={planned:'2026-06-04T22:30:00Z',recorded:'2026-06-04T22:31:00Z'};
 await saveNarvikEvents(parseNarvikEvents(feed({...options,arrival:'<ArrivalStatus>cancelled</ArrivalStatus>'}),now).events,now);
 let report=await readTrainReport(q,{group:'sweden-north',station:'Narvik'},Date.parse('2026-06-06T12:00:00Z'));
 assert.equal(report.rows[0].date,'2026-06-05');assert.equal(report.rows[0].cells[0].status,'cancelled');
 await saveNarvikEvents(parseNarvikEvents(feed({...options,recorded:'2026-06-04T22:32:00Z'}),now).events,now);
 report=await readTrainReport(q,{group:'sweden-north',station:'Narvik'},Date.parse('2026-06-06T12:00:00Z'));
 assert.equal(report.rows[0].cells[0].status,'unknown');sqlite.close();
});

test('collector enforces 90-day retention on source failure, and never claims actuals from an empty feed',async()=>{
 const {sqlite}=database();await initNarvikHistory({sqlite});
 await collectNarvikHistory(async()=>feed({arrival:'<ActualArrivalTime>2026-06-05T10:05:00Z</ActualArrivalTime>'}),now);
 assert.equal(narvikHistoryState.status,'ready');assert.equal(narvikHistoryState.lastActualArrivalAt,'2026-06-05T10:05:00.000Z');
 await collectNarvikHistory(async()=>{throw Error('private upstream text');},now+91*86400000);
 assert.equal(sqlite.prepare('SELECT count(*) n FROM narvik_train_measurements').get().n,0);
 assert.equal(narvikHistoryState.status,'error');assert.ok(!narvikHistoryState.error.includes('private'));
 await collectNarvikHistory(async()=>'<Siri><ServiceDelivery><Status>true</Status><StopMonitoringDelivery><Status>yes</Status></StopMonitoringDelivery></ServiceDelivery></Siri>',now+91*86400000);
 assert.equal(narvikHistoryState.status,'waiting');assert.equal(narvikHistoryState.measurements,0);sqlite.close();
});
