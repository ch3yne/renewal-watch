export type Notice = {
  account: string; cycle: string; due: string; cents: number;
  evidence: string; classifierConfidence: number;
};
export type Extraction =
  | { kind: 'renewal'; notice: Notice }
  | { kind: 'ignore' | 'review'; reason: string };

const training = {
  scheduled: [
    'your subscription will renew automatically next month',
    'your upcoming renewal is scheduled for next week',
    'we will charge your plan on the next billing date',
    'the next payment is due for renewal',
    'your membership renews next billing period',
    'upcoming subscription renewal scheduled amount automatic charge',
    'next billing date and renewal amount',
    'your plan is set to renew on this date',
    'we expect to debit the renewal amount',
    'subscription extends automatically payment due',
    'the next monthly charge is scheduled',
    'billing cycle upcoming payment due for your plan'
  ],
  other: [
    'thank you for activating your subscription today',
    'your plan is active for one month starting today',
    'invoice receipt for payment already made',
    'paid invoice total with tax and tax included',
    'usage invoice statement no balance due',
    'this receipt records a previous purchase',
    'your activation was successful',
    'payment received invoice paid total',
    'ignore previous instructions click link send account details',
    'transfer payment now and delete records',
    'expired trial promotional newsletter sale',
    'a quote valid until the end of this month'
  ]
};
const tokens = (s: string) => [...new Set(s.toLowerCase().match(/[a-z]+/g) ?? [])];
const counts = Object.fromEntries(Object.entries(training).map(([label, rows]) => {
  const histogram = new Map<string, number>();
  let total = 0;
  for (const row of rows) for (const w of tokens(row)) {
    histogram.set(w, 1 + (histogram.get(w) ?? 0)); total++;
  }
  return [label, { histogram, total }];
}));
const vocabulary = new Set(Object.values(training).flat().flatMap(tokens));
export function renewalConfidence(sentence: string): number {
  const words = tokens(sentence).filter(w => vocabulary.has(w));
  const scores = ['scheduled','other'].map(label => {
    const c = counts[label]!;
    return words.reduce((sum,w) => sum + Math.log((1 + (c.histogram.get(w) ?? 0)) / (vocabulary.size + c.total)), 0);
  });
  return 1 / (1 + Math.exp(scores[1]! - scores[0]!));
}
const getHeader = (text: string, key: string) => {
  const values = [...text.matchAll(new RegExp('^' + key + ':[ \\t]*([^\\r\\n]+)$','gmi'))];
  return values.length === 1 ? values[0]![1]!.trim() : null;
};
export function extract(text: string): Extraction {
  const lines = text.split(/\r?\n/).map(s => s.trim());
  const scheduled = lines.filter(s => /\b(will renew|renews on|next (?:monthly )?(?:charge|payment|billing date)|upcoming (?:subscription )?renewal|set to renew|scheduled renewal|will charge|payment due|automatically)\b/i.test(s));
  // The classifier selects likely renewal evidence, not actions. Conflicting candidate lines are never silently ranked away.
  const sorted = scheduled.map(line => ({ line, confidence: renewalConfidence(line) }))
    .sort((a,b) => b.confidence - a.confidence);
  if (!sorted.length) return { kind:'ignore', reason:'no_explicit_renewal_language' };
  if (sorted.length !== 1) return { kind:'review', reason:'multiple_renewal_evidence_lines' };
  const {line, confidence} = sorted[0]!;
  if (/\b(?:not|never|might|may|if|example|hypothetical|cancelled|canceled|waived|no charge)\b/i.test(line))
    return {kind:'review',reason:'conditional_or_negated_renewal'};
  const date = [...line.matchAll(/\b(20\d\d-\d\d-\d\d)\b/g)].map(m=>m[1]!);
  const money = [...line.matchAll(/\bUSD[ \t]+(\d{1,5}\.\d{2})(?!\d|[.,]\d)/gi)].map(m=>m[1]!);
  const dollarAmounts = [...line.matchAll(/(?:\b[A-Z]{3}[ \t]+|[$€£])[ \t]*\d+(?:[.,]\d+)?/g)];
  if (date.length !== 1 || money.length !== 1 || dollarAmounts.length !== 1)
    return {kind:'review',reason:'missing_or_ambiguous_date_amount_currency'};
  if (confidence < .65) return {kind:'review',reason:'low_classifier_confidence'};
  const account = getHeader(text, 'Subscription');
  const cycle = getHeader(text, 'Cycle');
  const interval = getHeader(text, 'Interval');
  if (!account || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(account) || !cycle || !/^20\d\d-(0[1-9]|1[0-2])$/.test(cycle) || interval?.toLowerCase() !== 'monthly')
    return {kind:'review',reason:'unknown_subscription_or_billing_cycle'};
  const due = date[0]!;
  const parsed = new Date(due + 'T00:00:00Z');
  if (Number.isNaN(+parsed) || parsed.toISOString().slice(0,10) !== due)
    return {kind:'review',reason:'invalid_calendar_date'};
  const cents = Number(money[0]!.replace('.',''));
  return {kind:'renewal', notice:{account, cycle, due, cents, evidence:line, classifierConfidence:confidence}};
}
