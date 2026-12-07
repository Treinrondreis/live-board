import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compactStopRows} from './timetable-stop-display.mjs';
const clock=(time,date='2027-01-05')=>({date,time});
const trip={departure:clock('08:00'),arrival:clock('18:00')};
const pair=(arrivals,departures)=>[{code:'fixture',name:'Example stop',event:'arrival',times:arrivals},{code:'fixture',name:'Example stop',event:'departure',times:departures}];
test('short stops show departure near origin and arrival near destination; source is immutable',()=>{
 const rows=pair([clock('09:00')],[clock('09:02')]),copy=structuredClone(rows);const a=compactStopRows(rows,[trip]);assert.equal(a.length,1);assert.equal(a[0].event,'departure');assert.equal(a[0].times[0].time,'09:02');assert.deepEqual(rows,copy);
 const b=compactStopRows(pair([clock('17:00')],[clock('17:02')]),[trip]);assert.equal(b[0].event,'arrival');assert.equal(b[0].times[0].time,'17:00');
});
test('five-minute or longer stops keep both; short columns in those rows keep one event',()=>{
 const a=compactStopRows(pair([clock('09:00'),clock('09:00')],[clock('09:05'),clock('09:02')]),[trip,trip]);assert.equal(a.length,2);assert.equal(a[0].times[0].time,'09:00');assert.equal(a[0].times[1],null);assert.equal(a[1].times[1].time,'09:02');
 assert.equal(compactStopRows(pair([clock('09:00')],[clock('09:04')]),[trip]).length,1);
 assert.equal(compactStopRows(pair([clock('09:00')],[clock('09:06')]),[trip]).length,2);
});
test('mixed short events fit one row with an explicit event per column',()=>{
 const rows=compactStopRows(pair([clock('09:00'),clock('17:00'),null],[clock('09:02'),clock('17:02'),null]),[trip,trip,trip]);assert.equal(rows.length,1);assert.equal(rows[0].event,'mixed');assert.deepEqual(rows[0].times.map(t=>t?.event||null),['departure','arrival',null]);
});
test('midnight and reverse-direction journeys use full dated planned times',()=>{
 const overnight={departure:clock('20:00'),arrival:clock('08:00','2027-01-06')};const a=compactStopRows(pair([clock('00:10','2027-01-06')],[clock('00:12','2027-01-06')]),[overnight]);assert.equal(a[0].event,'departure');
 const b=compactStopRows(pair([clock('06:00','2027-01-06')],[clock('06:02','2027-01-06')]),[overnight]);assert.equal(b[0].event,'arrival');
 const reversed={departure:clock('16:00'),arrival:clock('22:00')};assert.equal(compactStopRows(pair([clock('17:00')],[clock('17:02')]),[reversed])[0].event,'departure');
});
test('missing or contradictory clocks are preserved; endpoints keep their original event',()=>{
 assert.equal(compactStopRows(pair([clock('09:03')],[clock('09:00')]),[trip]).length,2);
 assert.equal(compactStopRows(pair([clock('09:00')],[clock('09:02')]),[{}]).length,2);
 const endpoints=[{code:'a',event:'departure',times:[clock('08:00')]},{code:'b',event:'arrival',times:[clock('18:00')]}];assert.deepEqual(compactStopRows(endpoints,[trip]),endpoints);
 assert.equal(compactStopRows(pair([null],[null]),[trip])[0].event,'none');
});
