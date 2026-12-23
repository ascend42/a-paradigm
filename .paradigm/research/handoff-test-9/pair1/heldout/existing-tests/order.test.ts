import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addLine, createOrder, unitCount } from '../src/orders/order.ts';
import { orderTotals } from '../src/orders/totals.ts';

test('addLine copies the product onto the line', () => {
  const order = addLine(createOrder('A-1'), 'MUG-01', 2);
  assert.deepEqual(order.lines, [{ sku: 'MUG-01', name: 'Stoneware mug', quantity: 2, price: 2500 }]);
});

test('adding a product twice grows its line', () => {
  let order = addLine(createOrder('A-2'), 'TEA-EG', 4);
  order = addLine(order, 'TEA-EG', 6);
  assert.equal(order.lines.length, 1);
  assert.equal(order.lines[0].quantity, 10);
  assert.equal(order.lines[0].price, 7290);
  assert.equal(unitCount(order), 10);
});

test('addLine does not change the order it was given', () => {
  const empty = createOrder('A-3');
  addLine(empty, 'GFT-BX', 1);
  assert.equal(empty.lines.length, 0);
});

test('orderTotals adds goods, discount and tax', () => {
  let order = addLine(createOrder('A-4'), 'MUG-02', 1);
  order = addLine(order, 'COF-HB', 2);
  assert.deepEqual(orderTotals(order), { goods: 4090, discount: 0, tax: 327, total: 4417 });
  assert.deepEqual(orderTotals({ ...order, discountCode: 'WELCOME5' }), { goods: 4090, discount: 500, tax: 287, total: 3877 });
});
