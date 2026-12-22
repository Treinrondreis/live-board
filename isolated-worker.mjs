import {fork} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,basename} from 'node:path';

// Node/V8 can abort the entire OS process during asynchronous module teardown
// in a Worker. A thread resource limit does not contain such a native abort.
// Run each existing one-shot worker inside its own disposable process instead.
// The provider, parser, workerData and thread resource limits stay unchanged.
export class IsolatedWorker extends EventEmitter{
 constructor(filename,options={}){
  super();
  const url=filename instanceof URL?filename:pathToFileURL(resolve(filename));
  if(url.protocol!=='file:')throw Error('Alleen lokale verwerkingsmodules zijn toegestaan.');
  const execArgv=(options.execArgv||process.execArgv).filter(v=>!v.startsWith('--input-type')&&!v.startsWith('--inspect')&&!v.startsWith('--test')&&!v.startsWith('--experimental-test'));
  // Command-line memory flags override thread resourceLimits in Node. Apply
  // the existing per-job ceiling to the launcher as well, after inherited flags.
  const old=options.resourceLimits?.maxOldGenerationSizeMb,young=options.resourceLimits?.maxYoungGenerationSizeMb;
  if(Number.isFinite(old)&&old>0)execArgv.push('--max-old-space-size='+Math.ceil(old));
  if(Number.isFinite(young)&&young>0)execArgv.push('--max-semi-space-size='+Math.ceil(young));
  const child=fork(fileURLToPath(new URL('./isolated-worker-runner.mjs',import.meta.url)),[],{execArgv,serialization:'advanced',stdio:['ignore','ignore','ignore','ipc']});
  this.child=child;this.exited=false;this.stopping=false;this.exitCode=null;this.exitPromise=new Promise(r=>this.resolveExit=r);
  child.on('message',message=>{
   if(message?.kind==='message')this.emit('message',message.value);
   else if(message?.kind==='error'){const code=/^ERR_[A-Z_]+$/.test(message.code||'')?message.code:null,error=Error('Verwerking in afzonderlijk proces mislukt.'+(code?' '+code:''));if(code)error.code=code;this.emit('error',error);}
  });
  child.once('error',error=>this.emit('error',error));
  child.once('exit',(code,signal)=>{
   this.exited=true;this.exitCode=code??1;
   if(this.exitCode&&!this.stopping)console.warn('[background-worker]',JSON.stringify({module:basename(fileURLToPath(url)),code,signal,isolated:true}));
   this.resolveExit(this.exitCode);this.emit('exit',this.exitCode);
  });
  // IPC makes a copy rather than detaching the caller's ArrayBuffer. It never
  // writes the input to disk or logs it; buffers and rich types are preserved.
  child.send({filename:url.href,options:{workerData:options.workerData,resourceLimits:options.resourceLimits}},error=>{if(error&&!this.exited)this.emit('error',Error('Verwerking kon niet worden gestart.'));});
 }
 terminate(){this.stopping=true;if(!this.exited)this.child.kill();return this.exitPromise;}
}
