import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIST, allFiles } from './helpers.mjs';

const pages = allFiles().filter((f) => f.endsWith('.html'));
const css = allFiles()
  .filter((f) => f.endsWith('.css'))
  .map((f) => readFileSync(join(DIST, f), 'utf8'))
  .join('\n');

test('every page has the light/dark toggle in its header', () => {
  assert.ok(pages.length > 5, 'expected the built pages');
  for (const f of pages) {
    const html = readFileSync(join(DIST, f), 'utf8');
    assert.match(html, /<header[^>]*>[\s\S]*class="theme-toggle"[\s\S]*<\/header>/, `${f} has no toggle in its header`);
  }
});

test('the Wordy Gerdy and Fact Rally pages have the toggle', () => {
  for (const f of ['wordy-gerdy/index.html', 'wordy-gerdy/privacy/index.html', 'fact-rally/index.html', 'fact-rally/privacy/index.html']) {
    assert.match(readFileSync(join(DIST, f), 'utf8'), /class="theme-toggle"/, f);
  }
});

test('a saved theme is applied in the head, before the page draws', () => {
  for (const f of pages) {
    const html = readFileSync(join(DIST, f), 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    assert.match(head, /<script src="\/theme\.js"><\/script>/, `${f} does not load the shared theme script in its head`);
  }
  assert.match(readFileSync(join(DIST, 'theme.js'), 'utf8'), /localStorage\.getItem\('theme'\)/);
});

test('the theme code lives in one shared file, not copied into each page', () => {
  for (const f of pages) {
    const html = readFileSync(join(DIST, f), 'utf8');
    assert.doesNotMatch(html, /localStorage/, `${f} still has its own copy of the theme code`);
  }
});

test('dark colors follow the system unless a theme is picked', () => {
  assert.match(css, /prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme=(["']?)light\1\]\)/);
  assert.match(css, /:root\[data-theme=(["']?)dark\1\]/);
  // The logo swap must obey the toggle too, not just the system setting.
  assert.match(css, /\[data-theme=(["']?)dark\1\][^{]*\.logo-light/);
});

test('the theme pick sticks without cookies (the privacy page promises none)', () => {
  for (const f of allFiles().filter((p) => /\.(html|js)$/.test(p))) {
    assert.doesNotMatch(readFileSync(join(DIST, f), 'utf8'), /document\.cookie/, `${f} uses a cookie`);
  }
  const js = readFileSync(join(DIST, 'theme.js'), 'utf8');
  assert.match(js, /localStorage\.setItem\('theme'/, 'the toggle does not remember the pick');
});

test('the footer logo loads eagerly, so Chrome has no lazy-image warning', () => {
  for (const f of pages) {
    const html = readFileSync(join(DIST, f), 'utf8');
    const footer = html.slice(html.lastIndexOf('<footer'));
    for (const [img] of footer.matchAll(/<img\b[^>]*>/g)) {
      assert.doesNotMatch(img, /loading="lazy"/, `${f}: footer image is lazy-loaded`);
      assert.match(img, /width="\d+"/, `${f}: footer image has no width`);
      assert.match(img, /height="\d+"/, `${f}: footer image has no height`);
    }
  }
});
