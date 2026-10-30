'use strict';
process.env.DB_NAME = 'ajp_erp_sourcing_test';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { projectStock } = require('../src/lib/sourcing');
const { pool } = require('../src/config/db');
const { canWrite, ROLES } = require('../src/lib/access');
after(() => pool.end());

test('only Procurement decides the source; Store cannot initiate an alternate-source request', () => {
  assert.equal(canWrite(ROLES.PROCUREMENT, '/procurement/instructions'), true);
  assert.equal(canWrite(ROLES.STORE, '/procurement/instructions'), false);
  assert.equal(canWrite(ROLES.STORE, '/procurement/reviews'), false);
  assert.equal(canWrite(ROLES.STORE, '/transfers'), false);
  assert.equal(canWrite(ROLES.PROCUREMENT, '/transfers'), true);
  assert.equal(canWrite(ROLES.SITE, '/transfers/42/decide'), true);
});

test('refill projections exclude approval-pending stock and incoming allocated to PRNs', () => {
  const result = projectStock({ shelf: 100, held: 70, free: 30 }, [
    { status: 'APPROVED', outstanding_qty: 80, allocated_qty: 60 },
    { status: 'SUBMITTED', outstanding_qty: 200, allocated_qty: 0 },
  ]);
  assert.equal(result.incoming, 80);
  assert.equal(result.incomingCommitted, 60);
  assert.equal(result.afterReceipt, 180);
  assert.equal(result.freeAfterReceipt, 50);
  assert.equal(result.free, 30, 'incoming never becomes currently available');
});

test('fully received POs add nothing and fractional stock retains three decimal places', () => {
  const result = projectStock({ shelf: 1.125, held: 0.025, free: 1.1 }, [
    { status: 'APPROVED', outstanding_qty: 0, allocated_qty: 0 },
    { status: 'APPROVED', outstanding_qty: 0.275, allocated_qty: 0.175 },
  ]);
  assert.equal(result.afterReceipt, 1.4);
  assert.equal(result.freeAfterReceipt, 1.2);
});

test('overcommitted historical stock never projects a negative available balance', () => {
  assert.equal(projectStock({ shelf: 2, held: 5, free: 0 }, []).freeAfterReceipt, 0);
});
