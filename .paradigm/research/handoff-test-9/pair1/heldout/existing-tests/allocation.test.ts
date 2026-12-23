import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { clearStock, receive } from '../src/inventory/stock.ts';
import { canFulfil, shortfalls } from '../src/orders/allocation.ts';
import { addLine, createOrder } from '../src/orders/order.ts';

beforeEach(() => clearStock());

test('an order the stockroom covers has no shortfalls', () => {
  receive('MUG-01', 5);
  receive('TEA-SN', 5);
  let order = addLine(createOrder('B-1'), 'MUG-01', 5);
  order = addLine(order, 'TEA-SN', 1);
  assert.deepEqual(shortfalls(order), []);
  assert.equal(canFulfil(order), true);
});

test('a line bigger than the stock on hand is a shortfall', () => {
  receive('MUG-01', 2);
  let order = addLine(createOrder('B-2'), 'MUG-01', 5);
  order = addLine(order, 'GFT-BX', 1);
  assert.deepEqual(shortfalls(order), [
    { sku: 'MUG-01', wanted: 5, short: 3 },
    { sku: 'GFT-BX', wanted: 1, short: 1 },
  ]);
  assert.equal(canFulfil(order), false);
});

test('an empty order can always be fulfilled', () => {
  assert.equal(canFulfil(createOrder('B-3')), true);
});
