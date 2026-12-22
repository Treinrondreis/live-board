import {workerData,parentPort} from 'node:worker_threads';
import v8 from 'node:v8';
if(workerData.action==='crash')process.kill(process.pid,'SIGKILL');
else if(workerData.action==='throw')throw Error('Fictional worker failure');
else if(workerData.action==='wait'){parentPort.postMessage({ready:true});setInterval(()=>{},1000);}
else if(workerData.action==='after-await'){
 await new Promise(resolve=>setTimeout(resolve,5));
 parentPort.postMessage({done:true});
}else parentPort.postMessage({bytes:workerData.bytes,date:workerData.date,map:workerData.map,heapLimit:v8.getHeapStatistics().heap_size_limit});
