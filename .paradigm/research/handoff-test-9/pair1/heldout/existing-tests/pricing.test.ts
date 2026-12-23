import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findProduct } from '../src/catalog/lookup.ts';
import { discountFor } from '../src/pricing/discounts.ts';
import { BULK_QUANTITY, linePrice } from '../src/pricing/prices.ts';
import { taxOn } from '../src/pricing/tax.ts';

test('linePrice multiplies and applies the bulk price', () => {
  const tea = findProduct('TEA-EG');
  assert.equal(linePrice(tea, 3), 2430);
  assert.equal(linePrice(tea, BULK_QUANTITY), 7290);
});

test('discountFor knows its codes and never exceeds the goods total', () => {
  assert.deepEqual(discountFor('TENOFF', 4090), { code: 'TENOFF', amount: 409 });
  assert.deepEqual(discountFor('WELCOME5', 300), { code: 'WELCOME5', amount: 300 });
  assert.equal(discountFor('BOGUS', 4090), null);
});

test('taxOn rounds to the cent', () => {
  assert.equal(taxOn(4090), 327);
  assert.equal(taxOn(0), 0);
});
