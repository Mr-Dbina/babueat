import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colors } from './theme.ts';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
type Name = keyof typeof colors;

test('NFR-5: text is at least 4.5:1 on every surface it is used on', () => {
  const pairs: [Name, Name][] = [
    ['ink', 'bg'], ['ink', 'paper'], ['ink', 'white'],
    ['mute', 'bg'], ['mute', 'paper'], ['mute', 'white'],
    ['deep', 'paper'], ['white', 'deep'], ['white', 'ink'],
    ['danger', 'bg'], ['danger', 'paper'],
  ];
  for (const [text, surface] of pairs) {
    const ratio = contrast(colors[text], colors[surface]);
    assert.ok(ratio >= 4.5, `${text} on ${surface} is ${ratio.toFixed(2)}`);
  }
});

test('NFR-5: control outlines and ticks are at least 3:1', () => {
  const pairs: [Name, Name][] = [['outline', 'white'], ['outline', 'paper'], ['leaf', 'paper'], ['white', 'leaf']];
  for (const [shape, surface] of pairs) {
    const ratio = contrast(colors[shape], colors[surface]);
    assert.ok(ratio >= 3, `${shape} on ${surface} is ${ratio.toFixed(2)}`);
  }
});
