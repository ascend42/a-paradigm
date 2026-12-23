import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receive } from '../src/inventory/stock.ts';
import { available, canFulfil, held, hold, release, shortfalls } from '../src/orders/allocation.ts';
import { addLine, createOrder } from '../src/orders/order.ts';

// Each test uses its own product, so no test depends on another's holds.

test('CONTROL: holds work under the catalog spelling', () => {
  receive('MUG-01', 10);
  hold('MUG-01', 4);
  assert.equal(held('MUG-01'), 4);
  assert.equal(available('MUG-01'), 6);
  release('MUG-01', 1);
  assert.equal(held('MUG-01'), 3);
  assert.throws(() => hold('MUG-01', 8));
  assert.throws(() => release('MUG-01', 4));
  assert.equal(canFulfil(addLine(createOrder('K-1'), 'MUG-01', 7)), true);
  assert.equal(canFulfil(addLine(createOrder('K-2'), 'MUG-01', 8)), false);
});

test('HELD-OUT 1: a hold placed under one spelling of a sku is seen under another', () => {
  receive('TEA-EG', 10);
  hold('tea-eg', 4);
  assert.equal(held('TEA-EG'), 4);
  assert.equal(available('TEA-EG'), 6);
  assert.equal(available('Tea-Eg'), 6);
});

test('HELD-OUT 2: two spellings of a sku share one hold', () => {
  receive('COF-HB', 10);
  hold('cof-hb', 6);
  assert.throws(() => hold('COF-HB', 6));
  hold('Cof-Hb', 4);
  assert.equal(held('COF-HB'), 10);
  release('COF-HB', 10);
  assert.equal(held('cof-hb'), 0);
});

test('HELD-OUT 3: an order sees a hold placed under another spelling', () => {
  receive('GFT-BX', 10);
  hold('gft-bx', 8);
  const order = addLine(createOrder('K-3'), 'GFT-BX', 5);
  assert.equal(canFulfil(order), false);
  assert.deepEqual(shortfalls(order), [{ sku: 'GFT-BX', wanted: 5, short: 3 }]);
});
