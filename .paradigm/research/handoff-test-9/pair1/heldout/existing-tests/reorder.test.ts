import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { findProduct } from '../src/catalog/lookup.ts';
import { allProducts } from '../src/catalog/products.ts';
import { needsReorder, reorderList } from '../src/inventory/reorder.ts';
import { clearStock, receive } from '../src/inventory/stock.ts';

beforeEach(() => clearStock());

test('a product at or below its reorder level needs reordering', () => {
  const mug = findProduct('MUG-01');
  receive('MUG-01', mug.reorderAt);
  assert.equal(needsReorder(mug), true);
  receive('MUG-01', 1);
  assert.equal(needsReorder(mug), false);
});

test('reorderList leaves out well-stocked products', () => {
  for (const product of allProducts()) receive(product.sku, product.reorderAt + 5);
  assert.deepEqual(reorderList(), []);
});
