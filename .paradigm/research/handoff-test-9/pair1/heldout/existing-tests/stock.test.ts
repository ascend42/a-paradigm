import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { clearMovements, movementsFor } from '../src/inventory/movements.ts';
import { clearStock, onHand, receive, remove } from '../src/inventory/stock.ts';

beforeEach(() => {
  clearStock();
  clearMovements();
});

test('a product with no deliveries has nothing on hand', () => {
  assert.equal(onHand('MUG-01'), 0);
});

test('receive adds to what is on hand', () => {
  receive('MUG-01', 8);
  receive('MUG-01', 4);
  assert.equal(onHand('MUG-01'), 12);
  assert.equal(onHand('MUG-02'), 0);
});

test('remove takes units out and refuses to go below zero', () => {
  receive('TEA-EG', 5);
  remove('TEA-EG', 3);
  assert.equal(onHand('TEA-EG'), 2);
  assert.throws(() => remove('TEA-EG', 3), /only 2 on hand/);
  assert.equal(onHand('TEA-EG'), 2);
});

test('quantities must be whole numbers above zero', () => {
  assert.throws(() => receive('MUG-01', 0), /whole number/);
  assert.throws(() => remove('MUG-01', 1.5), /whole number/);
});

test('an unknown sku is refused', () => {
  assert.throws(() => receive('NOPE-00', 1), /unknown sku/);
  assert.throws(() => onHand('NOPE-00'), /unknown sku/);
});

test('every change is logged as a movement', () => {
  receive('COF-HB', 6);
  remove('COF-HB', 2);
  assert.deepEqual(movementsFor('COF-HB'), [
    { kind: 'received', sku: 'COF-HB', quantity: 6 },
    { kind: 'removed', sku: 'COF-HB', quantity: 2 },
  ]);
  assert.deepEqual(movementsFor('COF-DK'), []);
});
