import { cp, mkdtemp, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { watch } from './worker.ts';
import { openLedger, snapshot } from './ledger.ts';

const mode=process.argv[2]??'run';
if(mode!=='run'&&mode!=='stop') throw new Error('Use demo -- run or demo -- stop.');
const root=await mkdtemp(join(tmpdir(),'renewal-watch-'));
console.log('Sandbox:',root);
const controller=new AbortController();
const worker=watch({root,signal:controller.signal,maxInputs:mode==='stop'?1:5,testDelay:mode==='stop'?1000:0});
const names=mode==='stop'?['01-increase.txt']:['01-increase.txt','02-repeat.txt','03-conflict.txt','04-invoice.txt','05-activation.txt'];
const deliver=async()=>{
  for(const name of names){
    const src=new URL('../fixtures/'+name,import.meta.url);
    await cp(src,join(root,'pending'));
    await rename(join(root,'pending'),join(root,'inbox',name));
  }
};
try{
  await deliver();
  if(mode==='stop'){
    const {readFile}=await import('node:fs/promises');
    const timeout=Date.now()+1800;
    while(!(await readFile(join(root,'trace.ndjson'),'utf8')).includes('"stage":"tool_start"')){
      if(Date.now()>timeout) throw new Error('expected in-flight test call');
      await wait(10);
    }
    console.log('Demo harness issues one stop while the delayed tool is in flight.');
    controller.abort();
  }
  await worker;
}finally{
  controller.abort();
  await worker;
}
const db=openLedger(join(root,'ledger.sqlite'));
try{
  const rows=snapshot(db);
  console.log(JSON.stringify({expected:rows.expected,review:rows.review},null,2));
  if(mode==='stop'&&(rows.expected.length||rows.review.length||rows.input.length)) throw new Error('late write detected');
  if(mode==='run'&&(rows.expected.length!==1||rows.review.length!==2)) throw new Error('unexpected demo result');
}finally{db.close();}
