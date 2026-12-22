import {Worker} from 'node:worker_threads';

// This launcher has no application imports. Native worker failure, including
// SIGTRAP/SIGABRT, ends this child process and cannot abort the HTTP server.
let worker;
process.once('message',({filename,options})=>{
 if(typeof filename!=='string'||!filename.startsWith('file:')){process.exitCode=1;process.disconnect();return;}
 let sending=Promise.resolve();
 const send=message=>{sending=sending.then(()=>new Promise(resolve=>{
  if(!process.connected)return resolve();
  process.send(message,()=>resolve());
 }));};
 try{
  worker=new Worker(new URL(filename),options);
  worker.on('message',value=>send({kind:'message',value}));
  worker.once('error',error=>send({kind:'error',code:/^ERR_[A-Z_]+$/.test(error.code||'')?error.code:undefined}));
  worker.once('exit',code=>{void sending.finally(()=>{process.exitCode=code;if(process.connected)process.disconnect();});});
 }catch(error){send({kind:'error',code:/^ERR_[A-Z_]+$/.test(error.code||'')?error.code:undefined});void sending.finally(()=>{process.exitCode=1;if(process.connected)process.disconnect();});}
});
process.once('disconnect',()=>{if(worker)void worker.terminate();});
