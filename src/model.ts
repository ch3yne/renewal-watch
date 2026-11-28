import { Worker } from 'node:worker_threads';
import type { Extraction } from './extract.ts';
export async function classify(text:string, signal:AbortSignal, testDelay=0){
  signal.throwIfAborted();
  const worker=new Worker(new URL('./model-worker.ts',import.meta.url),{workerData:{text,testDelay}});
  try{
    return await new Promise<Extraction>((resolve,reject)=>{
      const onAbort=()=>reject(signal.reason);
      const clear=()=>signal.removeEventListener('abort',onAbort);
      worker.once('message',(value:Extraction)=>{clear();resolve(value);});
      worker.once('error',error=>{clear();reject(error);});
      worker.once('exit',()=>{clear();reject(new Error('classifier_exited_without_result'));});
      signal.addEventListener('abort',onAbort,{once:true});
      if(signal.aborted) onAbort();
    });
  }finally{await worker.terminate();}
}
