import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Load public/theme.js in a tiny fake browser (holiday forced off so it
// draws nothing) and use the date helpers it exposes.
function load() {
  const media = () => ({ matches: false, addEventListener() {} });
  const ctx = {
    window: { matchMedia: media },
    document: {
      documentElement: { setAttribute() {}, getAttribute() {} },
      readyState: 'loading',
      addEventListener() {},
      querySelector() { return null; },
    },
    location: { search: '?holiday=off' },
    localStorage: { getItem() {} },
  };
  vm.runInNewContext(readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8'), ctx);
  return ctx.window.SillyWilly;
}
const S = load();
const at = (s) => new Date(`${s}T12:00:00`);

test('Thanksgiving is the fourth Thursday of November', () => {
  assert.equal(S.thanksgiving(2025).getDate(), 27);
  assert.equal(S.thanksgiving(2026).getDate(), 26);
  assert.equal(S.thanksgiving(2027).getDate(), 25);
  assert.equal(S.thanksgiving(2028).getDate(), 23);
});

test('the holiday theme runs from Thanksgiving through New Year\'s Day', () => {
  for (const d of ['2026-11-26', '2026-12-09', '2026-12-31', '2027-01-01', '2028-11-23']) {
    assert.equal(S.isHolidaySeason(at(d)), true, d);
  }
  for (const d of ['2026-11-25', '2027-01-02', '2027-07-04', '2028-11-22']) {
    assert.equal(S.isHolidaySeason(at(d)), false, d);
  }
});
