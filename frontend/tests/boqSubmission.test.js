import test from 'node:test';
import assert from 'node:assert/strict';
import { lineNeedsSaving, linePayload } from '../src/pages/planning/boqSubmission.js';
const line = { est_qty: 2, items: [{ item_id: 7, make_id: null, makes: [], item_qty: 3, est_manual: 0, est_qty: 6 }] };
const edit = () => ({ estQty: '2', items: [{ item: { id: 7 }, makes: [], itemQty: '3', estManual: false, est: '6' }] });
test('113 unchanged lines need no additional saves', () => {
  assert.equal(Array.from({ length: 113 }, () => lineNeedsSaving(line, edit())).filter(Boolean).length, 0);
});
test('changed quantities, items, makes and overrides must be saved', () => {
  const changes = [e => e.estQty = '4', e => e.items[0].itemQty = '4',
    e => e.items[0].item.id = 8, e => { e.items[0].makes = [3]; },
    e => e.items[0].estManual = true, e => e.items.push({}), e => e.items[0].item = null];
  for (const change of changes) { const e = edit(); change(e); assert.equal(lineNeedsSaving(line, e), true); }
});
test('manual estimates are compared and RA zero estimates stay unchanged', () => {
  const e = edit(); e.items[0].estManual = true;
  const manual = { ...line, items: [{ ...line.items[0], est_manual: 1 }] };
  assert.equal(lineNeedsSaving(manual, e), false);
  e.items[0].est = '9'; assert.equal(lineNeedsSaving(manual, e), true);
  const ra = edit(); ra.estQty = ''; assert.equal(lineNeedsSaving({ ...line, est_qty: 0 }, ra), false);
});
test('a line is sent without its blank rows, and not at all until it has an item and an estimate', () => {
  const w = { sno: 3, qty: 10 };
  const e = edit(); e.items.push({ item: null, itemQty: '1' });
  assert.deepEqual(linePayload(w, e).body.items, [{ itemId: 7, makeIds: [], itemQty: 3 }]);
  assert.match(linePayload(w, { estQty: '2', items: [{ item: null, itemQty: '1' }] }).missing, /needs an item/);
  assert.match(linePayload(w, { ...edit(), estQty: '' }).missing, /estimated quantity/);
  assert.ok(linePayload({ sno: 4, qty: 0 }, { ...edit(), estQty: '' }).body, 'an RA line needs no estimate');
});
