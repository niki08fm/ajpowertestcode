'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const model = import('../../frontend/src/components/storeRequestModel.js');
const data = {
  rows: [
    { indent_id: 1, branch_id: 1, item_id: 10, item_name: 'Cable', item_code: 'C1', uom: 'm', to_decide_qty: 40 },
    { indent_id: 2, branch_id: 1, item_id: 10, item_name: 'Cable', item_code: 'C1', uom: 'm', to_decide_qty: 30 },
    { indent_id: 2, branch_id: 1, item_id: 11, item_name: 'MCB', item_code: 'M1', uom: 'No', to_decide_qty: 5 },
  ],
  stock: { 1: { items: { 10: { free: 50, shelf: 80, held: 30, refills: [] }, 11: { free: 0, shelf: 0, held: 0, refills: [] } } } },
};

test('selected PRNs share one item stock allowance and allocate earliest-needed demand first', async () => {
  const { groupStoreDemand, planStoreRequest } = await model;
  const groups = groupStoreDemand(data);
  assert.equal(groups[0].need, 70);
  assert.equal(groups[0].stock.free, 50);
  const result = planStoreRequest(groups, { '1:10': '50' });
  assert.equal(result.error, null);
  assert.deepEqual(result.lines, [{ indentId: 1, itemId: 10, qty: 40 }, { indentId: 2, itemId: 10, qty: 10 }]);
});

test('cannot request stock twice across PRNs or use incoming stock before receipt', async () => {
  const { groupStoreDemand, planStoreRequest } = await model;
  const groups = groupStoreDemand(data);
  assert.ok(planStoreRequest(groups, { '1:10': '60' }).error);
  assert.ok(planStoreRequest(groups, { '1:11': '1' }).error);
  assert.deepEqual(planStoreRequest(groups, {}).lines, []);
});

test('invalid quantities block the whole batch without partial requests', async () => {
  const { groupStoreDemand, planStoreRequest } = await model;
  for (const value of ['-1', 'invalid', 'Infinity']) {
    const result = planStoreRequest(groupStoreDemand(data), { '1:10': value });
    assert.ok(result.error);
    assert.deepEqual(result.lines, []);
  }
});

test('quantity allocation preserves fractional balances to three places', async () => {
  const { groupStoreDemand, planStoreRequest } = await model;
  const fractional = { ...data, rows: [{ ...data.rows[0], to_decide_qty: 0.125 }, { ...data.rows[1], to_decide_qty: 0.275 }] };
  const result = planStoreRequest(groupStoreDemand(fractional), { '1:10': '0.3' });
  assert.deepEqual(result.lines.map((l) => l.qty), [0.125, 0.175]);
});
