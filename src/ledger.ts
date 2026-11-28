import { DatabaseSync } from 'node:sqlite';
import type { Extraction } from './extract.ts';

export type Decision = { outcome:string; reason:string; details?:Record<string,unknown> };
export function openLedger(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS paid_history(
      account TEXT PRIMARY KEY, cents INTEGER NOT NULL CHECK(cents >= 0),
      source TEXT NOT NULL, currency TEXT NOT NULL, interval TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS input(
      fingerprint TEXT PRIMARY KEY, outcome TEXT NOT NULL, reason TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS expected(
      account TEXT NOT NULL, cycle TEXT NOT NULL, due TEXT NOT NULL,
      cents INTEGER NOT NULL CHECK(cents >= 0), fingerprint TEXT NOT NULL REFERENCES input(fingerprint),
      evidence TEXT NOT NULL, PRIMARY KEY(account,cycle));
    CREATE TABLE IF NOT EXISTS review(
      key TEXT PRIMARY KEY, reason TEXT NOT NULL, account TEXT, cycle TEXT, due TEXT,
      old_cents INTEGER, new_cents INTEGER, source TEXT, evidence TEXT, prior_evidence TEXT);
  `);
  return db;
}
export function seed(db: DatabaseSync) {
  db.prepare("INSERT INTO paid_history VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING")
    .run('paperkite-plus',900,'Synthetic paid invoice PK-001: PaperKite Plus USD 9.00 per month.','USD','monthly');
}
export function record(db: DatabaseSync, fingerprint:string, extracted:Extraction, signal:AbortSignal): Decision {
  signal.throwIfAborted();
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare('SELECT 1 FROM input WHERE fingerprint=?').get(fingerprint);
    if (existing) {
      db.exec('COMMIT');
      return {outcome:'duplicate',reason:'same_input_fingerprint'};
    }
    const finish = (outcome:string, reason:string, details?:Record<string,unknown>) => {
      db.prepare('UPDATE input SET outcome=?,reason=? WHERE fingerprint=?').run(outcome,reason,fingerprint);
      signal.throwIfAborted();
      db.exec('COMMIT');
      return {outcome,reason,details};
    };
    db.prepare("INSERT INTO input VALUES(?,'pending','pending')").run(fingerprint);
    if (extracted.kind === 'ignore') return finish('ignored',extracted.reason);
    const addReview = db.prepare('INSERT INTO review VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING');
    if (extracted.kind === 'review') {
      addReview.run('input:'+fingerprint,extracted.reason,null,null,null,null,null,null,null,null);
      return finish('review',extracted.reason);
    }
    if (extracted.kind !== 'renewal') throw new Error('invalid_extraction');
    const n = extracted.notice;
    const prior = db.prepare('SELECT * FROM paid_history WHERE account=?').get(n.account);
    const detail = {account:n.account,cycle:n.cycle,due:n.due,cents:n.cents,classifierConfidence:+n.classifierConfidence.toFixed(3)};
    if (!prior || prior.currency !== 'USD' || prior.interval !== 'monthly') {
      addReview.run('unknown:'+n.account+':'+n.cycle,'no_compatible_paid_history',n.account,n.cycle,n.due,null,n.cents,null,n.evidence,null);
      return finish('review','no_compatible_paid_history',detail);
    }
    const same = db.prepare('SELECT * FROM expected WHERE account=? AND cycle=?').get(n.account,n.cycle);
    if (same && same.due === n.due && same.cents === n.cents)
      return finish('duplicate','equivalent_renewal',detail);
    if (same) {
      addReview.run('conflict:'+n.account+':'+n.cycle+':'+n.due+':'+n.cents,'conflicting_renewal',n.account,n.cycle,n.due,same.cents,n.cents,prior.source,n.evidence,same.evidence);
      return finish('review','conflicting_renewal',{...detail,previousExpectedDue:same.due,previousExpectedCents:same.cents});
    }
    db.prepare('INSERT INTO expected VALUES(?,?,?,?,?,?)').run(n.account,n.cycle,n.due,n.cents,fingerprint,n.evidence);
    const delta = n.cents - Number(prior.cents);
    if (delta > 0) {
      addReview.run('increase:'+n.account+':'+n.cycle,'price_increase',n.account,n.cycle,n.due,prior.cents,n.cents,prior.source,n.evidence,null);
      return finish('review','price_increase',{...detail,priorCents:prior.cents,deltaCents:delta,percent:Number(prior.cents) ? +(100*delta/Number(prior.cents)).toFixed(1) : null});
    }
    return finish('recorded','no_price_increase',{...detail,priorCents:prior.cents,deltaCents:delta});
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
export function snapshot(db: DatabaseSync) {
  return {
    history:db.prepare('SELECT * FROM paid_history ORDER BY account').all(),
    expected:db.prepare('SELECT account,cycle,due,cents,evidence FROM expected ORDER BY account,cycle').all(),
    review:db.prepare('SELECT reason,account,cycle,due,old_cents,new_cents,source,evidence,prior_evidence FROM review ORDER BY rowid').all(),
    input:db.prepare('SELECT * FROM input ORDER BY rowid').all()
  };
}
