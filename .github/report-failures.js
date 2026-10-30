// Turn failing tests in a TAP log into workflow annotations, so the
// failures can be read from the check run without opening the raw log.
'use strict';
const fs = require('fs');
const log = fs.existsSync(process.argv[2]) ? fs.readFileSync(process.argv[2], 'utf8') : '';
const lines = log.split('\n');
const esc = (s) => s.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');
const out = [];
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(/^\s*not ok \d+ - (.*)$/);
  if (!m) continue;
  const body = [];
  for (let j = i + 1; j < Math.min(lines.length, i + 40); j++) {
    if (/^\s*(ok|not ok) \d+ /.test(lines[j])) break;
    if (/^\s*\.\.\.\s*$/.test(lines[j])) break;
    body.push(lines[j].trim());
  }
  out.push({ title: m[1].slice(0, 200), body: body.join('\n').slice(0, 3000) });
}
// keep the deepest (most specific) failures first; parents repeat them
const leaf = out.filter((f) => !/subtestsFailed|failureType: 'subtestsFailed'/.test(f.body));
// the first failure in each file is usually the cause; the rest follow from it
const fileOf = (f) => { const m = f.body.match(/location: '.*\/(tests\/[^':]+)/); return m ? m[1] : '?'; };
const firsts = []; const seenF = new Set();
for (const f of (leaf.length ? leaf : out)) { const k = fileOf(f); if (!seenF.has(k)) { seenF.add(k); firsts.push(f); } }
const pick = firsts.concat((leaf.length ? leaf : out).filter((f) => !firsts.includes(f))).slice(0, 8);
for (const f of pick) console.log(`::error title=${esc(f.title)}::${esc(f.body || f.title)}`);
// one compact list of every failing test and where it lives
const where = out.map((f) => { const m = f.body.match(/location: '.*\/(tests\/[^']+)'/); return (m ? m[1] : '?') + '  ' + f.title; });
console.log(`::error title=All failing tests::${esc(where.join('\n').slice(0, 20000))}`);
const tail = lines.filter((l) => /^# (tests|pass|fail|skipped)/.test(l)).join(' | ');
const err = !out.length ? lines.filter((l) => /Error|error|Cannot|ECONN|ER_/.test(l)).slice(0, 25).join('\n') : '';
console.log(`::error title=Summary::${esc((tail || 'no TAP summary') + (err ? '\n' + err : '') + `\n${out.length} failing`)}`);
