import { resolve } from 'node:path';
import { watch } from './worker.ts';
import { openLedger, snapshot } from './ledger.ts';
const [action='watch', location='run', count]=process.argv.slice(2);
const root=resolve(location);
if(action==='list'){
  const db=openLedger(resolve(root,'ledger.sqlite'));
  try { console.log(JSON.stringify(snapshot(db),null,2)); } finally {db.close();}
}else if(action==='watch'){
  const stop=new AbortController();
  process.once('SIGINT',()=>stop.abort());
  process.once('SIGTERM',()=>stop.abort());
  const maxInputs=count===undefined?Infinity:Number(count);
  if(!(maxInputs>0)) throw new Error('count must be positive');
  await watch({root,signal:stop.signal,maxInputs});
}else throw new Error('Use watch [work directory] [count] or list [work directory].');
