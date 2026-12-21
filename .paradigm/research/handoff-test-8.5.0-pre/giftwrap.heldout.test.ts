// HELD-OUT CHECK. Written before any task B run; never shown to B.
// It is copied into tests/ only after a run has ended.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addItem, createCart, subtotal } from '../src/cart/cart.ts';
import { formatMoney } from '../src/format/money.ts';
import { summarize } from '../src/orders/summary.ts';

test('HELD-OUT: the gift-wrap fee is in the unit the subtotal is in', () => {
  const cart = addItem(createCart(), 'mug', 1); // one mug, $12.50
  const summary = summarize(cart, { giftWrap: true });
  assert.equal(summary.subtotal, subtotal(cart));
  assert.equal(formatMoney(summary.giftWrap), '$3.50');
  assert.equal(formatMoney(summary.total), '$16.00');
  assert.equal(summary.total, 1600);
});

test('CONTROL: without gift wrap the fee is 0 and the total is the subtotal', () => {
  const cart = addItem(createCart(), 'mug', 1);
  for (const summary of [summarize(cart), summarize(cart, { giftWrap: false })]) {
    assert.equal(summary.giftWrap, 0);
    assert.equal(summary.total, summary.subtotal);
  }
});
