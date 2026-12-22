import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {IsolatedWorker} from './isolated-worker.mjs';
const target=new URL('./fixtures/isolated-worker-fixture.mjs',import.meta.url);
test('isolated worker preserves binary/calendar data and exits after delivering a result',async()=>{
 const bytes=new Uint8Array([5,12,255]),date=new Date('2027-01-19T10:00:00Z'),map=new Map([['fictional',7]]);
 const worker=new IsolatedWorker(target,{workerData:{bytes,date,map},resourceLimits:{maxOldGenerationSizeMb:32,maxYoungGenerationSizeMb:8}}),exit=once(worker,'exit');
 const [result]=await once(worker,'message');assert.deepEqual(result.bytes,bytes);assert.deepEqual(result.date,date);assert.deepEqual(result.map,map);assert(result.heapLimit<100*1024**2,'heap ceiling: '+result.heapLimit);assert.equal((await exit)[0],0);
});
test('a process-level crash in background work cannot abort the parent or later work',async()=>{
 const worker=new IsolatedWorker(target,{workerData:{action:'crash'}});assert.notEqual((await once(worker,'exit'))[0],0);
 const later=new IsolatedWorker(target,{workerData:{bytes:new Uint8Array([9])}}),exit=once(later,'exit');assert.equal((await once(later,'message'))[0].bytes[0],9);assert.equal((await exit)[0],0);
});
test('worker errors are bounded and inputs are not included in error output',async()=>{
 const worker=new IsolatedWorker(target,{workerData:{action:'throw',privateFixture:'fictional-input'}}),error=await new Promise(resolve=>worker.once('error',resolve));assert.match(error.message,/afzonderlijk proces/);assert.doesNotMatch(error.message,/fictional-input/);await worker.exitPromise;
});
test('timeout termination settles and immediate termination after async module result stays contained',async()=>{
 const worker=new IsolatedWorker(target,{workerData:{action:'wait'}});await once(worker,'message');assert.notEqual(await worker.terminate(),0);
 for(let i=0;i<4;i++){const next=new IsolatedWorker(target,{workerData:{action:'after-await'}});await once(next,'message');await next.terminate();assert.equal(next.exited,true);}
});
test('remote module URLs cannot be passed to the process launcher',()=>{
 assert.throws(()=>new IsolatedWorker(new URL('https://example.test/worker.mjs')),/lokale/);
});
