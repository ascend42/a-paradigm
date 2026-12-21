import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { allProducts } from '../src/catalog/products.ts';
import { clearStock, receive } from '../src/inventory/stock.ts';
import { addLine, createOrder } from '../src/orders/order.ts';
import { lowStockReport } from '../src/reports/low-stock.ts';
import { renderReceipt } from '../src/reports/receipt.ts';
import { stockValue, valuationLine } from '../src/reports/valuation.ts';

beforeEach(() => clearStock());

test('stockValue prices the stock on hand at cost', () => {
  receive('MUG-01', 10);
  receive('GFT-BX', 5);
  assert.equal(stockValue(), 6000);
  assert.equal(valuationLine(), 'Stock on hand at cost: $60.00');
});

test('lowStockReport lists only products that need reordering', () => {
  for (const product of allProducts()) receive(product.sku, product.reorderAt + 1);
  assert.equal(lowStockReport().split('\n').length, 1);
  clearStock();
  receive('MUG-01', 2);
  const lines = lowStockReport().split('\n');
  assert.equal(lines.length, 1 + allProducts().length);
  assert.match(lines[1], /^MUG-01\s+Stoneware mug\s+Drinkware\s+2\s+6$/);
});

test('renderReceipt shows lines and totals', () => {
  let order = addLine(createOrder('R-1'), 'MUG-02', 1);
  order = addLine(order, 'COF-HB', 2);
  const text = renderReceipt({ ...order, discountCode: 'WELCOME5' });
  assert.match(text, /^Order R-1\n/);
  assert.match(text, /House blend, 250 g\s+2\s+\$22\.00/);
  assert.match(text, /Goods \$40\.90\nDiscount -\$5\.00\nTax \$2\.87\nTotal \$38\.77$/);
});
