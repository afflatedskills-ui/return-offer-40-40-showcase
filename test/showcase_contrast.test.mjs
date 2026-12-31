import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const CONTRAST_CSS_PATH = path.join(DOCS_DIR, 'styles', 'contrast-tokens.css');
const A11Y_CSS_PATH = path.join(DOCS_DIR, 'shared', 'showcase-a11y.css');

const PAGES = [
  {
    name: 'docs/index.html',
    file: path.join(DOCS_DIR, 'index.html'),
    contrastCssHref: './styles/contrast-tokens.css',
    primarySelector: /\.btn\.primary\s*\{[^}]*\}/,
    primaryHoverSelector: /\.btn\.primary:hover\s*\{[^}]*\}/,
    interactiveSelectors: ['.nav a', '.btn', '.copy-btn', 'input[type="search"]', '.card', '.link-card'],
    dividerSelectors: ['.topbar', '.kpi', '.panel'],
  },
  {
    name: 'docs/archive/v5-402702.html',
    file: path.join(DOCS_DIR, 'archive', 'v5-402702.html'),
    contrastCssHref: '../styles/contrast-tokens.css',
    primarySelector: /\.nav a\.proof\s*\{[^}]*\}/,
    primaryHoverSelector: /\.nav a\.proof:hover\s*\{[^}]*\}/,
    interactiveSelectors: ['.nav a', '.btn', 'input[type="search"]', '.link-card'],
    dividerSelectors: ['.topbar', '.kpi', '.panel', '.table-wrap'],
  },
  {
    name: 'docs/archive/v1-404201.html',
    file: path.join(DOCS_DIR, 'archive', 'v1-404201.html'),
    contrastCssHref: '../styles/contrast-tokens.css',
    primarySelector: /\.btn\.primary\s*\{[^}]*\}/,
    primaryHoverSelector: /\.btn\.primary:hover\s*\{[^}]*\}/,
    interactiveSelectors: ['.btn', '.copy-btn', 'input[type="search"]', '.card', '.link-card'],
    dividerSelectors: ['.kpi', '.panel'],
  },
];

function hexToRgb(hex) {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('docs/styles/contrast-tokens.css defines WCAG 2.2 contrast tokens, link underlines, and focus-visible rules', () => {
  assert.equal(fs.existsSync(CONTRAST_CSS_PATH), true, 'docs/styles/contrast-tokens.css must exist');
  const css = fs.readFileSync(CONTRAST_CSS_PATH, 'utf8');

  // Required CSS custom properties
  assert.match(css, /--primary-bg\s*:\s*#0369a1\s*;/i);
  assert.match(css, /--primary-bg-hover\s*:\s*#075985\s*;/i);
  assert.match(css, /--primary-fg\s*:\s*#ffffff\s*;/i);
  assert.match(css, /--border-control\s*:\s*#64748b\s*;/i);

  // Verify WCAG contrast ratios of the declared tokens
  assert.ok(contrastRatio('#ffffff', '#0369a1') >= 5.9, 'Primary button default contrast must be >= 5.9:1 (WCAG AA >= 4.5:1)');
  assert.ok(contrastRatio('#ffffff', '#075985') >= 7.5, 'Primary button hover contrast must be >= 7.5:1 (WCAG AA >= 4.5:1)');

  for (const surface of ['#182030', '#172133', '#121722', '#111826', '#0b111c', '#0b0e14', '#0a0e16']) {
    const ratio = contrastRatio('#64748b', surface);
    assert.ok(ratio >= 3.0, `Control border #64748b on ${surface} must be >= 3.0:1, got ${ratio.toFixed(2)}:1`);
  }

  // Default inline link underline cue
  assert.match(css, /\ba\s*\{[^}]*text-decoration\s*:\s*underline\s*;[^}]*text-underline-offset\s*:\s*2px\s*;/s);

  // Non-underlined explicit link classes
  assert.match(css, /\.nav a[\s\S]*?\.btn[\s\S]*?\.link-card[\s\S]*?\{[^}]*text-decoration\s*:\s*none\s*;/);

  // Visible :focus-visible outline using --accent
  assert.match(css, /:focus-visible[\s\S]*?\{[^}]*outline\s*:\s*2px solid var\(--accent,\s*#38bdf8\)\s*;/);
});

test('docs/shared/showcase-a11y.css uses --border-control for .nav a', () => {
  const css = fs.readFileSync(A11Y_CSS_PATH, 'utf8');
  assert.match(css, /\.nav a\s*\{[^}]*border\s*:\s*1px solid var\(--border-control,\s*#64748b\)\s*;/s);
});

for (const page of PAGES) {
  test(`${page.name} links ${page.contrastCssHref} and uses shared contrast tokens`, () => {
    const html = fs.readFileSync(page.file, 'utf8');

    assert.ok(
      html.includes(`<link rel="stylesheet" href="${page.contrastCssHref}" />`),
      `${page.name} must link ${page.contrastCssHref}`
    );

    const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch, `${page.name} must contain a <style> block`);
    const inlineCss = styleMatch[1];

    // No failing #0284c7 primary background left inline
    assert.doesNotMatch(inlineCss, /#0284c7/i, `${page.name} must not hardcode failing #0284c7`);

    // Inline `a` rule must not strip underlines globally
    assert.doesNotMatch(
      inlineCss,
      /(?:^|\n)\s*a\s*\{[^}]*text-decoration\s*:\s*none/i,
      `${page.name} must not override default a underline with text-decoration: none`
    );

    // Primary button/link uses shared tokens
    const primaryMatch = inlineCss.match(page.primarySelector);
    assert.ok(primaryMatch, `${page.name} missing primary action rule`);
    assert.match(primaryMatch[0], /background\s*:\s*var\(--primary-bg\)/);
    assert.match(primaryMatch[0], /color\s*:\s*var\(--primary-fg\)/);

    const primaryHoverMatch = inlineCss.match(page.primaryHoverSelector);
    assert.ok(primaryHoverMatch, `${page.name} missing primary action hover rule`);
    assert.match(primaryHoverMatch[0], /background\s*:\s*var\(--primary-bg-hover\)/);

    // Interactive controls use --border-control
    for (const selector of page.interactiveSelectors) {
      const ruleRe = new RegExp(`(?:^|\\n)\\s*${escapeRegex(selector)}\\s*\\{([^}]*)\\}`);
      const match = inlineCss.match(ruleRe);
      assert.ok(match, `${page.name} missing rule for ${selector}`);
      assert.match(
        match[1],
        /border\s*:\s*1px solid var\(--border-control\)/,
        `${page.name} ${selector} must use var(--border-control)`
      );
    }

    // Non-interactive layout dividers keep --border
    for (const selector of page.dividerSelectors) {
      const ruleRe = new RegExp(`(?:^|\\n)\\s*${escapeRegex(selector)}\\s*\\{([^}]*)\\}`);
      const match = inlineCss.match(ruleRe);
      assert.ok(match, `${page.name} missing layout divider rule for ${selector}`);
      assert.match(
        match[1],
        /border(?:-[a-z]+)?\s*:\s*1px solid var\(--border\)/,
        `${page.name} layout divider ${selector} must keep var(--border)`
      );
    }

    // Search input must not suppress :focus-visible outline
    assert.doesNotMatch(
      inlineCss,
      /input\[type="search"\]:focus\s*\{[^}]*outline\s*:\s*none/i,
      `${page.name} must not suppress :focus-visible outline on input[type="search"]:focus`
    );
  });
}
