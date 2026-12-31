import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exists, readPage } from './helpers.mjs';

test('about page', () => {
  assert.match(readPage('about/'), /Hi, I(’|'|&#39;)m Paul\./);
});

test('privacy page', () => {
  assert.match(readPage('privacy/'), /doesn(’|'|&#39;)t collect/);
});

test('Fact Rally pages', () => {
  assert.match(readPage('fact-rally/'), /Fact Rally/);
  assert.match(readPage('fact-rally/'), /support@sillywillyapps\.com/);
  assert.match(readPage('fact-rally/privacy/'), /doesn(’|'|&#39;)t collect any information/);
  assert.match(readPage('privacy/'), /href="\/fact-rally\/privacy\/"/);
  assert.match(readPage('apps/'), /href="\/fact-rally\/"/);
});

test('Wordy Gerdy pages', () => {
  assert.match(readPage('wordy-gerdy/'), /Wordy Gerdy/);
  assert.match(readPage('wordy-gerdy/'), /support@sillywillyapps\.com/);
  assert.match(readPage('wordy-gerdy/privacy/'), /doesn(’|'|&#39;)t collect any information/);
  assert.match(readPage('privacy/'), /href="\/wordy-gerdy\/privacy\/"/);
  assert.match(readPage('apps/'), /href="\/wordy-gerdy\/"/);
});

test('404 page', () => {
  assert.ok(exists('404.html'));
  assert.match(readPage('404.html'), /href="\/"/);
});

test('social preview', () => {
  assert.match(readPage('/'), /<meta property="og:image" content="https:\/\/sillywillyapps\.com\/og\.png"/);
  assert.ok(exists('og.png'));
});

test('no double-escaped text', () => {
  for (const page of ['/', 'about/', 'apps/', 'blog/']) {
    assert.doesNotMatch(readPage(page), /&amp;amp;/, `${page} has double-escaped "&"`);
  }
});

test('Comic Squeezer pages', () => {
  const page = readPage('comic-squeezer/');
  assert.match(page, /support@sillywillyapps\.com/);
  assert.match(readPage('comic-squeezer/privacy/'), /never leave your device/);
  assert.match(readPage('privacy/'), /href="\/comic-squeezer\/privacy\/"/);
  const apps = readPage('apps/');
  assert.match(apps, /href="\/comic-squeezer\/"/);
  assert.match(apps, /works in your browser/);
  for (const f of ['app', 'worker', 'folder-access', 'archive-lib', 'pdf', 'pdf.worker', 'webp-lib']) {
    assert.ok(exists(`comic-squeezer/${f}.js`), `${f}.js missing`);
  }
  // app.js looks these up by id, so the page has to have every one of them.
  const ids = new Set([...readPage('comic-squeezer/app.js').matchAll(/\$\('([a-z]+)'\)/g)].map((m) => m[1]));
  ids.delete('hint'); // optional
  for (const id of ids) assert.match(page, new RegExp(`id="${id}"`), `#${id} missing`);
});
