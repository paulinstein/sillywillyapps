import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { readPage } from './helpers.mjs';

test('apps page lists dog stories', () => {
  const apps = readPage('apps/');
  assert.match(apps, /Dog Stories/);
  assert.match(apps, /href="https:\/\/dogstories\.sillywillyapps\.com"/);
});

test('Dog Stories links to the App Store and says Google Play is coming', () => {
  const apps = readPage('apps/');
  assert.match(apps, /href="https:\/\/apps\.apple\.com\/app\/id6831840230"/);
  assert.match(apps, /Coming soon to Google Play/);
  assert.doesNotMatch(apps, /play\.google\.com/);
});

test('Wordy Gerdy and Fact Rally link to the App Store everywhere', () => {
  const wg = 'href="https://apps.apple.com/app/wordy-gerdy/id6839054200"';
  const fr = 'href="https://apps.apple.com/app/fact-rally/id6839054383"';
  const apps = readPage('apps/');
  assert.ok(apps.includes(wg) && apps.includes(fr), 'apps page cards');
  assert.ok(readPage('wordy-gerdy/').includes(wg), 'Wordy Gerdy page');
  assert.ok(readPage('fact-rally/').includes(fr), 'Fact Rally page');
  for (const p of ['wordy-gerdy/', 'fact-rally/']) {
    const html = readPage(p);
    assert.match(html, /Coming soon to Google Play/, p);
    assert.doesNotMatch(html, /Coming soon to the App Store/, p);
  }
});

test('home has promise and tagline', () => {
  const home = readPage('/');
  assert.match(home, /No ads\. Just fun things I like making\./);
  assert.match(home, /Apps &amp; games, the way they used to be — fun\./);
  assert.match(home, /Dog Stories/);
});

test('home lists only existing posts', () => {
  const home = readPage('/');
  const section = home.match(/<section[^>]*id="latest"[^>]*>([\s\S]*?)<\/section>/);
  assert.ok(section, 'home has a latest-posts section');
  const items = section[1].match(/<li[\s>]/g) ?? [];
  const published = readdirSync(new URL('../src/content/blog/', import.meta.url))
    .filter((f) => f.endsWith('.md'))
    .filter((f) => !/^draft:\s*true\s*$/m.test(readFileSync(new URL(`../src/content/blog/${f}`, import.meta.url), 'utf8')));
  assert.equal(items.length, Math.min(published.length, 3), 'one item per published post');
  assert.doesNotMatch(section[1], /draft-check/i);
});
