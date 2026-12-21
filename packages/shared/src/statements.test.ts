import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findOrderNumbers, findPayoutRefs, parseStatementAmount } from './statements';

test('statement amounts in the shapes banks write them', () => {
  assert.equal(parseStatementAmount('1,234.500'), 1_234_500);
  assert.equal(parseStatementAmount('-50'), -50_000);
  assert.equal(parseStatementAmount('(12.5)'), -12_500);
  assert.equal(parseStatementAmount('75.25-'), -75_250);
  assert.equal(parseStatementAmount('١٢٣٫٥'), 123_500);
  assert.equal(parseStatementAmount('300 LYD'), 300_000);
  assert.equal(parseStatementAmount(42.1), 42_100);
  assert.equal(parseStatementAmount(''), null);
  assert.equal(parseStatementAmount('n/a'), null);
});

test('references and order codes are found inside the description', () => {
  assert.deepEqual(findPayoutRefs('Bulk WP0A1B2C3D salem / wp0a1b2c3d'), ['WP0A1B2C3D']);
  assert.deepEqual(findOrderNumbers('Transfer for ws-1042 and WS 77, WS1042'), [1042, 77]);
  assert.deepEqual(findOrderNumbers('no code here'), []);
});
