import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatPeso, parsePeso, stripLeadingZeros } from './money.ts';

test('formatPeso', () => {
  assert.equal(formatPeso(123450), '₱1,234.50');
  assert.equal(formatPeso(0), '₱0.00');
  assert.equal(formatPeso(5), '₱0.05');
  assert.equal(formatPeso(99999), '₱999.99');
  assert.equal(formatPeso(123456789), '₱1,234,567.89');
  assert.throws(() => formatPeso(1.5));
  assert.throws(() => formatPeso(-1));
});

test('parsePeso reads typed amounts and rejects the rest', () => {
  assert.equal(parsePeso('1,234.5'), 123450);
  assert.equal(parsePeso('₱500'), 50000);
  assert.equal(parsePeso('12.'), 1200);
  assert.equal(parsePeso('0.29'), 29);
  for (const bad of ['', '0', '0.00', '-5', '1.234', 'abc', '1.2.3', '99999999']) assert.equal(parsePeso(bad), null, bad);
  assert.equal(parsePeso(formatPeso(123450)), 123450);
});

test('stripLeadingZeros cleans a typed budget and keeps a zero before the decimal point', () => {
  const cases = [
    ['0' + '15', '15'], ['0' + '1', '1'], ['00', '0'], ['0', '0'], ['', ''], ['000', '0'], ['₱015', '₱15'],
    ['0.50', '0.50'], ['0.', '0.'], ['00.5', '0.5'], ['100.5', '100.5'], ['100', '100'], ['1,000', '1,000'],
  ];
  for (const [typed, shown] of cases) assert.equal(stripLeadingZeros(typed), shown, typed);
});
