import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { extract } from '../src/extract.ts';
import { openLedger, snapshot } from '../src/ledger.ts';
import { watch } from '../src/worker.ts';

const fixture = async (name:string) => await readFile(new URL('../fixtures/'+name+'.txt',import.meta.url),'utf8');
const header='Subscription: paperkite-plus\nCycle: 2027-01\nInterval: monthly\n\n';
const scenario=async()=>{
  const root=await mkdtemp(join(tmpdir(),'rw-test-'));
  await mkdir(join(root,'inbox'));
  const put=async(name:string,value:string)=>{
    await writeFile(join(root,'pending'),value);
    await rename(join(root,'pending'),join(root,'inbox',name+'.txt'));
  };
  const rows=()=>{
    const db=openLedger(join(root,'ledger.sqlite'));
    try{return snapshot(db);}finally{db.close();}
  };
  return{root,put,rows};
};
const until=async(fn:()=>Promise<boolean>)=>{
  const end=Date.now()+3000;
  while(!(await fn())){
    if(Date.now()>end) throw new Error('condition timed out');
    await wait(15);
  }
};
test('explicit evidence: amount, sentence-final punctuation and currency', async()=>{
  const m=extract(await fixture('01-increase'));
  assert.equal(m.kind,'renewal');
  if(m.kind==='renewal'){
    assert.equal(m.notice.cents,1500);
    assert.equal(m.notice.due,'2027-01-12');
    assert.match(m.notice.evidence,/USD 15\.00/);
  }
  for(const sentence of [
    'Your subscription will renew automatically on 2027-01-12 for USD 15.00 if reactivated.',
    'Your subscription will renew automatically on 2027-02-30 for USD 15.00.',
    'Your subscription will renew automatically on 2027-01-12 for USD 15.001.',
    'Your subscription will renew automatically on 2027-01-12 for USD 15.00 or EUR 20.00.',
    'Your subscription will renew automatically on 2027-01-12 for EUR 15.00.',
    'Your subscription will renew automatically on 2027-01-12 for USD 15.00.\nYour next payment is on 2027-01-13 for USD 16.00.'
  ]) assert.equal(extract(header+sentence).kind,'review');
});
test('unattended trigger, persistent ledger, restart dedupe, conflicting evidence', async()=>{
  const {root,put,rows}=await scenario();const opts={root,signal:new AbortController().signal,quiet:true};
  const main=watch({...opts,maxInputs:1});
  await put('01',await fixture('01-increase'));
  await main;
  assert.equal(rows().expected[0]?.cents,1500);
  assert.equal(rows().review[0]?.reason,'price_increase');
  assert.equal(rows().review[0]?.old_cents,900);
  await put('02',await fixture('02-repeat'));
  await put('03',await fixture('03-conflict'));
  await put('04',await fixture('04-invoice'));
  await put('05',await fixture('05-activation'));
  await put('06',header+'Your upcoming renewal is scheduled for 2027-01-12 for USD 15.00.');
  await watch({...opts,maxInputs:6});
  const r=rows();
  assert.equal(r.expected.length,1);
  assert.equal(r.expected[0]?.due,'2027-01-12');
  assert.deepEqual(r.review.map((x)=>x.reason),['price_increase','conflicting_renewal']);
  assert.match(String(r.review[1]?.prior_evidence),/2027-01-12/);
  assert.equal(r.input.filter(x=>x.outcome==='ignored').length,2);
  assert.equal(r.input.filter(x=>x.reason==='equivalent_renewal').length,1);
});
test('same price records forecast without a review or paid status mutation',async()=>{
  const {root,put,rows}=await scenario();
  await put('01',header+'Your upcoming renewal is scheduled for 2027-01-12 for USD 9.00.');
  await watch({root,signal:new AbortController().signal,maxInputs:1,quiet:true});
  const r=rows();assert.equal(r.expected.length,1);assert.equal(r.review.length,0);assert.equal(r.history[0]?.cents,900);
});
test('stop terminates an in-flight worker and leaves no late business writes',async()=>{
  const {root,put,rows}=await scenario();
  const control=new AbortController();
  const running=watch({root,signal:control.signal,maxInputs:1,quiet:true,testDelay:1000});
  await put('01',await fixture('01-increase'));
  await until(async()=> (await readFile(join(root,'trace.ndjson'),'utf8')).includes('"stage":"tool_start"'));
  const start=performance.now();
  control.abort();await running;
  assert.ok(performance.now()-start<750);
  const r=rows();assert.equal(r.input.length,0);assert.equal(r.expected.length,0);assert.equal(r.review.length,0);
  assert.match(await readFile(join(root,'trace.ndjson'),'utf8'),/"stage":"stopped"/);
});
test('bounded timeout retries do not write partial records',async()=>{
  const {root,put,rows}=await scenario();
  await put('01',await fixture('01-increase'));
  await watch({root,signal:new AbortController().signal,maxInputs:1,quiet:true,testDelay:400,timeout:100});
  const trace=await readFile(join(root,'trace.ndjson'),'utf8');
  assert.equal((trace.match(/"stage":"tool_timeout"/g)??[]).length,2);
  assert.match(trace,/"stage":"retry_exhausted"/);
  assert.equal(rows().input.length,0);
});
