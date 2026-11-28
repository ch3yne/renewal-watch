import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, constants, mkdirSync } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { classify } from './model.ts';
import { openLedger, record, seed } from './ledger.ts';

type Options={root:string;signal:AbortSignal;maxInputs?:number;testDelay?:number;timeout?:number;quiet?:boolean};
export async function watch({root,signal,maxInputs=Infinity,testDelay=0,timeout=1500,quiet=false}:Options){
  mkdirSync(join(root,'inbox'),{recursive:true});
  const db=openLedger(join(root,'ledger.sqlite'));
  const trace=join(root,'trace.ndjson'), runId=randomUUID();
  const log=(stage:string,fields:Record<string,unknown>={})=>{
    const line=JSON.stringify({at:new Date().toISOString(),runId,stage,model:'local-naive-bayes-v1',estimatedCostUsd:0,...fields});
    appendFileSync(trace,line+'\n',{mode:0o600});
    if(!quiet) process.stdout.write(line+'\n');
  };
  const seen=new Set<string>();
  let handled=0, requests=0;
  try {
    seed(db);
    log('ready',{monitor:'inbox',modelUsage:{requests:0}});
    while(!signal.aborted && handled<maxInputs){
      const entries=(await readdir(join(root,'inbox'),{withFileTypes:true}))
        .filter(e=>e.isFile()&&/^[\w.-]{1,100}\.txt$/.test(e.name)&&!seen.has(e.name))
        .sort((a,b)=>a.name.localeCompare(b.name));
      for(const file of entries){
        signal.throwIfAborted();
        if(handled>=maxInputs) break;
        let handle;
        try{
          handle=await open(join(root,'inbox',file.name),constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
          if(!(await handle.stat()).isFile()) throw new Error('not_regular');
          const bytes=Buffer.alloc(16_385);
          let count=0;
          while(count<bytes.length){
            const {bytesRead}=await handle.read(bytes,count,bytes.length-count,count);
            if(!bytesRead) break;
            count+=bytesRead;
          }
          if(count>16_384 || !count) throw new Error('invalid_size');
          signal.throwIfAborted();
          const fingerprint=createHash('sha256').update(bytes.subarray(0,count)).digest('hex');
          let candidate;
          for(let attempt=1;attempt<=2;attempt++){
            const budget=AbortSignal.any([signal,AbortSignal.timeout(timeout)]);
            log('tool_start',{tool:'local_classifier',input:fingerprint,attempt,modelUsage:{requests:++requests}});
            try{
              budget.throwIfAborted();
              candidate=await classify(bytes.toString('utf8',0,count),budget,testDelay);break;
            }catch(err){
              if(signal.aborted) throw err;
              if(!budget.aborted) throw err;
              log('tool_timeout',{tool:'local_classifier',input:fingerprint,attempt});
            }
          }
          if(candidate){
            signal.throwIfAborted();
            const result=record(db,fingerprint,candidate,signal);
            log('decision',{tool:'sqlite_ledger',input:fingerprint,...result});
          }else log('retry_exhausted',{input:fingerprint,noDatabaseWrite:true});
        }catch(err){
          if(signal.aborted) throw err;
          log('input_error',{error:err instanceof Error ? err.name : 'unknown'});
        } finally{
          await handle?.close();
        }
        seen.add(file.name); handled++;
      }
      if(handled<maxInputs) await wait(80,undefined,{signal});
    }
  }catch(err){
    if(!signal.aborted) throw err;
  }finally{
    try{log(signal.aborted?'stopped':'finished',{handled});}finally{db.close();}
  }
}
