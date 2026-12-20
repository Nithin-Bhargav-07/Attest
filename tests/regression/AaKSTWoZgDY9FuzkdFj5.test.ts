import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuickLine } from '../../app/src/invoice.ts';

test('parseQuickLine parses valid quick entry lines correctly', () => {
  const line = parseQuickLine('2 x Widget @ 1,299.50', 'USD');
  assert.equal(line.quantity, 2);
  assert.equal(line.description, 'Widget');
  assert.equal(line.unitPrice, 129950);
});

test('parseQuickLine throws on invalid lines', () => {
  assert.throws(() => {
    parseQuickLine('invalid line', 'USD');
  });
});
