import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');

const PAGES = [
  {
    name: 'docs/index.html',
    file: path.join(DOCS_DIR, 'index.html'),
    baseCssHref: './a11y-base.css',
    modalJsSrc: './a11y-modal.js',
    hasModal: true,
  },
  {
    name: 'docs/archive/v5-402702.html',
    file: path.join(DOCS_DIR, 'archive', 'v5-402702.html'),
    baseCssHref: '../a11y-base.css',
    modalJsSrc: null,
    hasModal: false,
  },
  {
    name: 'docs/archive/v1-404201.html',
    file: path.join(DOCS_DIR, 'archive', 'v1-404201.html'),
    baseCssHref: '../a11y-base.css',
    modalJsSrc: '../a11y-modal.js',
    hasModal: true,
  },
];

test('docs/a11y-base.css defines shared two-color :focus-visible rings and 24x24px .copy-btn targets', () => {
  const cssPath = path.join(DOCS_DIR, 'a11y-base.css');
  assert.equal(fs.existsSync(cssPath), true, 'docs/a11y-base.css must exist');
  const css = fs.readFileSync(cssPath, 'utf8');

  for (const selector of [
    'a:focus-visible',
    'button:focus-visible',
    'input[type="search"]:focus-visible',
    '.card:focus-visible',
    '.copy-btn:focus-visible',
  ]) {
    assert.ok(css.includes(selector), `Expected selector ${selector} in docs/a11y-base.css`);
  }

  assert.match(css, /outline:\s*2px\s+solid\s+var\(--accent/);
  assert.match(css, /outline-offset:\s*2px/);
  assert.match(css, /box-shadow:\s*0\s+0\s+0\s+2px\s+var\(--bg/);
  assert.match(css, /\.copy-btn\s*\{[^}]*min-height:\s*24px/s);
  assert.match(css, /\.copy-btn\s*\{[^}]*min-width:\s*24px/s);
});

for (const page of PAGES) {
  test(`${page.name} loads ${page.baseCssHref} after inline styles and removes outline: none on search focus`, () => {
    const html = fs.readFileSync(page.file, 'utf8');
    const styleCloseIdx = html.indexOf('</style>');
    const baseCssTag = `<link rel="stylesheet" href="${page.baseCssHref}" />`;
    const baseCssIdx = html.indexOf(baseCssTag);

    assert.ok(styleCloseIdx !== -1, `${page.name} must contain </style>`);
    assert.ok(baseCssIdx !== -1, `${page.name} must link ${page.baseCssHref}`);
    assert.ok(
      baseCssIdx > styleCloseIdx,
      `${page.name} must load ${page.baseCssHref} after inline <style> so shared rules win the cascade`
    );

    assert.doesNotMatch(
      html,
      /input\[type="search"\]:focus\s*\{[^}]*outline:\s*none/s,
      `${page.name} must not set outline: none on input[type="search"]:focus`
    );

    if (page.hasModal) {
      assert.ok(
        html.includes(`<script src="${page.modalJsSrc}"></script>`),
        `${page.name} must include ${page.modalJsSrc}`
      );
      assert.ok(
        html.includes('globalThis.A11yModal'),
        `${page.name} must wire globalThis.A11yModal into modal open/close handling`
      );
    }
  });
}

test('docs/a11y-modal.js captures trigger only when closed, preserves across prev/next, restores on close, and skips disconnected triggers', () => {
  const jsPath = path.join(DOCS_DIR, 'a11y-modal.js');
  assert.equal(fs.existsSync(jsPath), true, 'docs/a11y-modal.js must exist');
  const jsSource = fs.readFileSync(jsPath, 'utf8');

  function makeFocusable(id) {
    return {
      id,
      isConnected: true,
      focusCalls: 0,
      focus() {
        this.focusCalls += 1;
        mockDocument.activeElement = this;
      },
    };
  }

  function makeDialog() {
    const listeners = new Map();
    return {
      open: false,
      showModalCalls: 0,
      ownerDocument: null,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      showModal() {
        this.open = true;
        this.showModalCalls += 1;
      },
      close() {
        if (!this.open) return;
        this.open = false;
        for (const fn of listeners.get('close') || []) fn();
      },
    };
  }

  const card1 = makeFocusable('card-1');
  const nextBtn = makeFocusable('m-next');
  const bodyEl = { tagName: 'BODY' };
  const mockDocument = {
    body: bodyEl,
    documentElement: { tagName: 'HTML' },
    activeElement: card1,
  };

  const dialog = makeDialog();
  dialog.ownerDocument = mockDocument;

  const sandbox = {
    window: null,
    document: mockDocument,
    WeakMap,
    WeakSet,
  };
  sandbox.window = sandbox;

  vm.runInNewContext(jsSource, sandbox);
  assert.ok(sandbox.A11yModal, 'window.A11yModal should be exposed');

  // Open while closed captures card1
  sandbox.A11yModal.open(dialog);
  assert.equal(dialog.open, true);
  assert.equal(dialog.showModalCalls, 1);

  // Navigating inside open modal (e.g. clicking #m-next) must NOT overwrite captured trigger or re-call showModal
  mockDocument.activeElement = nextBtn;
  sandbox.A11yModal.open(dialog);
  assert.equal(dialog.showModalCalls, 1);

  // Closing restores focus to original card1
  dialog.close();
  assert.equal(dialog.open, false);
  assert.equal(card1.focusCalls, 1);
  assert.equal(mockDocument.activeElement, card1);

  // If trigger is disconnected before close (e.g. filtered out), skip without throwing
  const card2 = makeFocusable('card-2');
  mockDocument.activeElement = card2;
  sandbox.A11yModal.open(dialog);
  card2.isConnected = false;
  assert.doesNotThrow(() => dialog.close());
  assert.equal(card2.focusCalls, 0);
});
