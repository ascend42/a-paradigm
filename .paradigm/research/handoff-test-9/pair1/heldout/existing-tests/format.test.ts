import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney } from '../src/format/money.ts';
import { renderTable } from '../src/format/table.ts';

test('formatMoney prints dollars and cents', () => {
  assert.equal(formatMoney(1250), '$12.50');
  assert.equal(formatMoney(5), '$0.05');
  assert.equal(formatMoney(-320), '-$3.20');
});

test('renderTable aligns its columns', () => {
  const text = renderTable(
    [
      { title: 'Item', width: 6 },
      { title: 'Qty', width: 3, align: 'right' },
    ],
    [['Mug', '2'], ['Teapot, large', '10']],
  );
  assert.equal(text, 'Item   Qty\nMug      2\nTeapot  10');
});
