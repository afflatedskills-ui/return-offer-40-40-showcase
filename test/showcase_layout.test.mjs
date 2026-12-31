import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const LAYOUT_CSS_PATH = path.join(DOCS_DIR, 'showcase-layout.css');

const PAGES = [
  {
    name: 'docs/index.html',
    file: path.join(DOCS_DIR, 'index.html'),
    layoutCssHref: './showcase-layout.css',
  },
  {
    name: 'docs/archive/v1-404201.html',
    file: path.join(DOCS_DIR, 'archive', 'v1-404201.html'),
    layoutCssHref: '../showcase-layout.css',
  },
  {
    name: 'docs/archive/v5-402702.html',
    file: path.join(DOCS_DIR, 'archive', 'v5-402702.html'),
    layoutCssHref: '../showcase-layout.css',
  },
];

test('docs/showcase-layout.css defines fluid grid tokens, WCAG C32 grid templates, wrapping, and search rules', () => {
  assert.equal(fs.existsSync(LAYOUT_CSS_PATH), true, 'docs/showcase-layout.css must exist');
  const css = fs.readFileSync(LAYOUT_CSS_PATH, 'utf8');

  // Shared minimum grid track custom properties
  for (const token of [
    '--grid-min-kpi',
    '--grid-min-cmd',
    '--grid-min-card',
    '--grid-min-prog',
    '--grid-min-cols',
    '--grid-min-links',
  ]) {
    assert.match(css, new RegExp(`${token}\\s*:\\s*\\d+px`), `Missing custom property ${token}`);
  }

  // Fluid CSS Grid templates using minmax(min(100%, var(--grid-min-*)), 1fr)
  assert.match(css, /\.kpi-grid\s*\{[^}]*minmax\(min\(100%,\s*var\(--grid-min-kpi\)\),\s*1fr\)/s);
  assert.match(css, /\.cmd-grid\s*\{[^}]*minmax\(min\(100%,\s*var\(--grid-min-cmd\)\),\s*1fr\)/s);
  assert.match(css, /\.grid\s*\{[^}]*minmax\(min\(100%,\s*var\(--grid-min-card\)\),\s*1fr\)/s);
  assert.match(css, /\.prog-row\s*\{[^}]*minmax\(min\(100%,\s*var\(--grid-min-prog\)\),\s*1fr\)/s);
  assert.match(css, /\.cols\s*\{[^}]*minmax\(min\(100%,\s*var\(--grid-min-cols\)\),\s*1fr\)/s);
  assert.match(css, /\.links-grid\s*\{[^}]*minmax\(min\(100%,\s*var\(--grid-min-links\)\),\s*1fr\)/s);

  // min-width: 0 on grid/flex containers and items
  for (const selector of [
    '.card',
    '.card-top > div',
    '.cmd-box',
    '.cmd-box code',
    '.modal-head > div',
    '.prog-step',
    '.subcard',
    '.link-card',
  ]) {
    assert.ok(css.includes(selector), `Expected selector ${selector} in showcase-layout.css`);
  }
  assert.match(css, /min-width:\s*0/);

  // Text wrapping without clipping (no overflow: hidden on text elements)
  for (const selector of ['.m-title', '.num', '#m-title', '.link-card', 'code']) {
    assert.ok(css.includes(selector), `Expected wrapping selector ${selector} in showcase-layout.css`);
  }
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /word-break:\s*break-word/);
  assert.doesNotMatch(css, /overflow:\s*hidden/);

  // Non-shrinking badges and modal buttons
  assert.match(css, /\.tag[\s\S]*?flex-shrink:\s*0/);
  assert.match(css, /\.modal-head \.btn[\s\S]*?flex-shrink:\s*0/);

  // Responsive search input sizing
  assert.match(
    css,
    /input\[type="search"\]\s*\{[^}]*width:\s*100%[^}]*max-width:\s*320px[^}]*min-width:\s*0[^}]*flex:\s*1 1 200px/s
  );
});

for (const page of PAGES) {
  test(`${page.name} imports ${page.layoutCssHref} and omits duplicated fixed grid/search rules`, () => {
    const html = fs.readFileSync(page.file, 'utf8');
    assert.ok(
      html.includes(`<link rel="stylesheet" href="${page.layoutCssHref}" />`),
      `${page.name} must link ${page.layoutCssHref}`
    );

    const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch, `${page.name} must contain a <style> block`);
    const inlineCss = styleMatch[1];

    // No fixed pixel minmax() grid tracks left inline
    assert.doesNotMatch(
      inlineCss,
      /grid-template-columns\s*:/,
      `${page.name} must not duplicate grid-template-columns inline`
    );

    // No fixed min-width on search input
    assert.doesNotMatch(
      inlineCss,
      /input\[type="search"\]\s*\{[^}]*min-width:\s*(240|250)px/s,
      `${page.name} must not declare fixed min-width on input[type="search"]`
    );
  });
}
