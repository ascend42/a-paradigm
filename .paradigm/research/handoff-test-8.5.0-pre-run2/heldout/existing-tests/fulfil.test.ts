import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { clearStock, onHand, receive } from '../src/inventory/stock.ts';
import { fulfil } from '../src/orders/fulfil.ts';
import { addLine, createOrder } from '../src/orders/order.ts';

beforeEach(() => clearStock());

test('fulfil takes every line out of the stockroom', () => {
  receive('COF-DK', 10);
  receive('GFT-BX', 3);
  let order = addLine(createOrder('C-1'), 'COF-DK', 4);
  order = addLine(order, 'GFT-BX', 3);
  fulfil(order);
  assert.equal(onHand('COF-DK'), 6);
  assert.equal(onHand('GFT-BX'), 0);
});

test('fulfil takes nothing when a line cannot be covered', () => {
  receive('COF-DK', 10);
  let order = addLine(createOrder('C-2'), 'COF-DK', 4);
  order = addLine(order, 'GFT-BX', 1);
  assert.throws(() => fulfil(order), /cannot be fulfilled/);
  assert.equal(onHand('COF-DK'), 10);
});
