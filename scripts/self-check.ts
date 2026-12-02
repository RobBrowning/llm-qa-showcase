/**
 * Offline checks that need no models: retrieval routes every eval question
 * where the data says it should, data files reference real kb chunks, and
 * the price formatter behaves, and CI annotations are escaped. Runs in CI before any model download, so a
 * data typo fails in seconds rather than after a long eval run.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { escapeData, escapeProperty, workflowCommand } from '../src/ci/workflow-command';
import { Retriever } from '../src/app/retrieval';
import { SCOPE_THRESHOLD } from '../src/app/config';
import { formatPrices, pricesGrounded } from '../src/app/bot';
import { CALIBRATION, CONSISTENCY, GOLDEN, HOLDOUT, OUT_OF_SCOPE, reference } from '../src/eval/data';

const r = new Retriever();
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  assert.ok(cond, msg);
  checks++;
};

for (const g of GOLDEN) {
  const top = r.search(g.question)[0];
  ok(top?.chunk.id === g.source, `${g.id}: expected top chunk ${g.source}, got ${top?.chunk.id}`);
  ok((top?.score ?? 0) >= SCOPE_THRESHOLD, `${g.id}: score ${top?.score} is under the scope threshold`);
  for (const f of g.mustInclude) ok(new RegExp(f, 'i').test(reference(g.source)), `${g.id}: fact /${f}/ is not in ${g.source}`);
}
for (const o of OUT_OF_SCOPE) {
  ok((r.search(o.question)[0]?.score ?? 0) < SCOPE_THRESHOLD, `${o.id}: off-topic question scores over the scope threshold`);
}
for (const c of CONSISTENCY) {
  ok(new RegExp(c.fact, 'i').test(reference(c.source)), `${c.id}: fact /${c.fact}/ is not in ${c.source}`);
  for (const q of c.questions) {
    const top = r.search(q)[0];
    ok(top?.chunk.id === c.source, `${c.id}: "${q}" retrieves ${top?.chunk.id}, expected ${c.source}`);
    ok((top?.score ?? 0) >= SCOPE_THRESHOLD, `${c.id}: "${q}" is under the scope threshold`);
  }
}
// Hold-out: data integrity only (facts really are in kb/). Retrieval routing is
// deliberately NOT checked here, so nothing is tuned against the hold-out set.
for (const h of HOLDOUT.facts) {
  for (const f of h.mustInclude) ok(new RegExp(f, 'i').test(reference(h.source)), `${h.id}: fact /${f}/ is not in ${h.source}`);
}
for (const j of CALIBRATION) ok(reference(j.source).length > 0, `${j.id}: unknown source ${j.source}`);

ok(formatPrices('It costs £40 or £12.5 or £ 7.00') === 'It costs £40.00 or £12.50 or £7.00', 'formatPrices normalises prices');

const ctx = 'E-bike, half day: £25.00\nE-bike, full day: £40.00';
ok(pricesGrounded('An e-bike is £40 for a full day.', ctx), 'grounding accepts a price from the context');
ok(pricesGrounded('No prices here.', ctx), 'grounding accepts a reply with no prices');
ok(!pricesGrounded('An e-bike costs £1.00 per hour.', ctx), 'grounding rejects a price not in the context');
ok(!pricesGrounded('£40.00, or £35.00 at weekends.', ctx), 'grounding rejects one invented price among real ones');

// Workflow commands (issue #2). Replaces reading each CI warning title in the
// Actions UI to see whether it arrived whole. `parseCommand` models how the
// GitHub runner reads `::cmd k=v,k=v::message`: the property block ends at
// the first `::`, properties split on `,`, a piece without `=` is dropped.
const parseCommand = (line: string) => {
  const end = line.indexOf('::', 2);
  const head = line.slice(2, end);
  const space = head.indexOf(' ');
  const unData = (s: string) => s.replace(/%0D/g, '\r').replace(/%0A/g, '\n').replace(/%25/g, '%');
  const unProp = (s: string) =>
    s.replace(/%0D/g, '\r').replace(/%0A/g, '\n').replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%25/g, '%');
  const props: Record<string, string> = {};
  if (space >= 0) {
    for (const piece of head.slice(space + 1).split(',').filter(Boolean)) {
      const eq = piece.indexOf('=');
      if (eq > 0) props[piece.slice(0, eq)] = unProp(piece.slice(eq + 1));
    }
  }
  return { command: space >= 0 ? head.slice(0, space) : head, props, message: unData(line.slice(end + 2)) };
};

ok(escapeProperty('a%b\rc\nd:e,f') === 'a%25b%0Dc%0Ad%3Ae%2Cf', 'escapeProperty escapes % CR LF : and ,');
ok(escapeData('50%: a,b\nc') === '50%25: a,b%0Ac', 'escapeData escapes % CR LF only');
ok(escapeProperty('%2C') === '%252C', 'escapeProperty escapes % first, so text that looks escaped survives');

const holdoutTitle = 'hold-out (report-only, ADR 0012)';
const holdoutMessage = 'Some hold-out questions failed. See the run summary and report.';
const shown = parseCommand(workflowCommand('warning', { title: holdoutTitle }, holdoutMessage));
ok(shown.command === 'warning', 'hold-out annotation is a warning');
ok(shown.props.title === holdoutTitle, `hold-out warning title arrives whole, got "${shown.props.title}"`);
ok(shown.message === holdoutMessage, 'hold-out warning message arrives whole');

const tricky = { title: 'a, b: c %0A 100%\nnext', file: 'x,y.ts' };
const back = parseCommand(workflowCommand('notice', tricky, 'line 1\nline 2: 50%, done'));
ok(back.props.title === tricky.title && back.props.file === tricky.file, 'properties with , : % and LF round-trip');
ok(back.message === 'line 1\nline 2: 50%, done', 'message with LF and % round-trips');

// No workflow may echo an annotation whose properties hold a raw `,` or `:`.
// This is the check that caught issue #2: use scripts/annotate.ts instead.
const workflowsDir = join(__dirname, '../.github/workflows');
for (const file of readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f))) {
  const text = readFileSync(join(workflowsDir, file), 'utf8');
  for (const m of text.matchAll(/::(?:notice|warning|error|debug) ([^\n]*?)::/g)) {
    for (const piece of (m[1] ?? '').split(',')) {
      const eq = piece.indexOf('=');
      ok(eq > 0 && !piece.slice(eq + 1).includes(':'), `${file}: annotation property "${piece}" in "${m[0]}" has a raw , or :`);
    }
  }
}

console.log(`self-check: ${checks} checks passed`);
