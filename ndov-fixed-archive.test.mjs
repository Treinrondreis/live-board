import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {selectedJourney} from './journeys.mjs';
import {createPunctualityArchive} from './punctuality.mjs';
import {createWatchlist} from './watchlist.mjs';

test('420 is selected independently of category, bookings and board configuration',()=>{
 const config=JSON.parse(readFileSync(new URL('./config.json',import.meta.url),'utf8'));
 assert.equal(selectedJourney('420','IC',[],config.journeyArchive.trainNumbers),true);
 assert.equal(selectedJourney('1420','IC',[],config.journeyArchive.trainNumbers),false);
 assert.equal(createWatchlist().includes({category:'IC',number:'420',station:'Example South'}),true);
});

test('unlinked NDOV 420 retains overnight arrival changes without inventing a booking link',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 const at=Date.parse('2031-06-11T08:30:00Z');
 const archive=createPunctualityArchive({sqlite},{clock:()=>at,getLegs:async()=>({available:false,legs:[]})});
 await archive.init();
 const row={number:'420',category:'IC',observedAt:'Example South',eventMode:'arrival',
  plannedTimestamp:at-60000,expectedTimestamp:at+60000,hasRealtime:true};
 try{
  await archive.record([row],'NDOV_RIT',at);
  await archive.record([row],'NDOV_RIT',at+1000);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM punctuality_events').get().n,1);
  await archive.record([{...row,expectedTimestamp:at+120000}],'NDOV_RIT',at+2000);
  await archive.record([{...row,eventMode:'departure'}],'NDOV',at+3000);
  await archive.record([{...row,number:'1420'}],'NDOV_RIT',at+4000);
  await archive.record([row],'DB',at+5000);
  await archive.record([{...row,hasRealtime:false,expectedTimestamp:null}],'NDOV_RIT',at+6000);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM punctuality_events').get().n,3);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM punctuality_legs').get().n,0);
  const saved=sqlite.prepare('SELECT train_number,payload FROM punctuality_events').all();
  assert.ok(saved.every(r=>r.train_number==='420'));
  assert.deepEqual(new Set(saved.map(r=>JSON.parse(r.payload).source)),new Set(['NDOV','NDOV_RIT']));
 }finally{sqlite.close();}
});
