import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryLabel, productsIn } from '../src/catalog/categories.ts';
import { findProduct, hasProduct } from '../src/catalog/lookup.ts';
import { allProducts } from '../src/catalog/products.ts';

test('findProduct returns the product for a sku', () => {
  assert.equal(findProduct('MUG-01').name, 'Stoneware mug');
});

test('findProduct throws on an unknown sku', () => {
  assert.throws(() => findProduct('NOPE-00'), /unknown sku/);
  assert.throws(() => findProduct(''), /sku is required/);
});

test('findProduct matches a sku in any case and returns the catalog spelling', () => {
  const mug = findProduct('MUG-01');
  for (const spelling of ['mug-01', 'Mug-01', 'mUg-01', 'MUG-01']) {
    assert.equal(findProduct(spelling), mug);
    assert.equal(findProduct(spelling).sku, 'MUG-01');
  }
  assert.throws(() => findProduct('nope-00'), /unknown sku: nope-00/);
});

test('hasProduct matches a sku in any case', () => {
  assert.equal(hasProduct('tea-eg'), true);
  assert.equal(hasProduct('Tea-Eg'), true);
  assert.equal(hasProduct('tea-xx'), false);
});

test('hasProduct says whether the catalog has a sku', () => {
  assert.equal(hasProduct('TEA-EG'), true);
  assert.equal(hasProduct('TEA-XX'), false);
});

test('every sku is unique', () => {
  const skus = allProducts().map((product) => product.sku);
  assert.equal(new Set(skus).size, skus.length);
});

test('no two skus differ only by case', () => {
  const skus = allProducts().map((product) => product.sku.toUpperCase());
  assert.equal(new Set(skus).size, skus.length);
});

test('productsIn filters by category', () => {
  assert.deepEqual(productsIn('tea').map((product) => product.sku), ['TEA-EG', 'TEA-SN']);
  assert.equal(categoryLabel('gifts'), 'Gifts');
});
