import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const SHARED_JS_PATH = path.join(DOCS_DIR, 'showcase-shared.js');

const PAGES = [
  {
    name: 'docs/index.html',
    file: path.join(DOCS_DIR, 'index.html'),
    sharedSrc: './showcase-shared.js',
  },
  {
    name: 'docs/archive/v1-404201.html',
    file: path.join(DOCS_DIR, 'archive', 'v1-404201.html'),
    sharedSrc: '../showcase-shared.js',
  },
];

function createMockElement(tag) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    type: '',
    className: '',
    innerHTML: '',
    textContent: '',
    href: '',
    src: '',
    currentTime: 0,
    open: false,
    onclick: null,
    children,
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'src') el.src = '';
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    click() {
      if (typeof el.onclick === 'function') el.onclick({ currentTarget: el });
      el.dispatchEvent('click', { currentTarget: el });
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    showModal() {
      el.open = true;
    },
    close() {
      if (!el.open) return;
      el.open = false;
      el.dispatchEvent('close');
    },
    pause() {
      el.paused = true;
    },
    load() {
      el.loaded = true;
    },
  };
  return el;
}

test('docs/showcase-shared.js renders native <button type="button" class="card"> with phrasing-content spans and enforces #m-cmd a11y', () => {
  assert.equal(fs.existsSync(SHARED_JS_PATH), true, 'docs/showcase-shared.js must exist');
  const source = fs.readFileSync(SHARED_JS_PATH, 'utf8');

  const elements = new Map();
  const register = (id, tag = 'div') => {
    const el = createMockElement(tag);
    el.id = id;
    elements.set(id, el);
    return el;
  };

  const grid = register('grid', 'div');
  const modal = register('clip-modal', 'dialog');
  const cmdEl = register('m-cmd', 'code');
  const videoEl = register('m-video', 'video');
  const metaEl = register('m-meta', 'div');
  const numEl = register('m-num', 'div');
  const titleEl = register('m-title', 'h2');
  const copyBtn = register('m-copy', 'button');
  const dlEl = register('m-dl', 'a');
  const closeBtn = register('m-close', 'button');
  const prevBtn = register('m-prev', 'button');
  const nextBtn = register('m-next', 'button');

  const mockDoc = {
    createElement: (tag) => createMockElement(tag),
    getElementById: (id) => elements.get(id) || null,
  };

  const sandbox = { document: mockDoc, String };
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox, { filename: SHARED_JS_PATH });

  assert.ok(sandbox.ShowcaseShared, 'window.ShowcaseShared must be defined');

  const missions = [
    {
      num: 1,
      id: 'localhost',
      name: 'Localhost',
      isStory: true,
      category: 'story',
      kindLabel: 'Story (Act 1-2)',
      activeMs: 38267,
      activeCapturedFrames: 1147,
      errors: 0,
      sourceFile: 'prod/controllers/acts12_data.mjs',
      durationSec: 38.23,
      clipSizeMB: 6.98,
      deltaVsV1Ms: -116,
      deltaVsV5Ms: 0,
      clip: 'clips-v6b/01_localhost.mp4',
    },
    {
      num: 2,
      id: 'whiteboard',
      name: 'Whiteboard',
      isStory: false,
      category: 'timed_run',
      kindLabel: 'Timed Run',
      activeMs: 12000,
      activeCapturedFrames: 360,
      errors: 0,
      sourceFile: 'prod/controllers/gigs.mjs',
      durationSec: 12.0,
      clipSizeMB: 2.5,
      deltaVsV1Ms: 0,
      deltaVsV5Ms: -50,
      clip: 'clips-v6b/02_whiteboard.mp4',
    },
  ];

  let copied = null;
  let beforeCloseCalls = 0;

  const controller = sandbox.ShowcaseShared.createModalController({
    doc: mockDoc,
    getMissions: () => missions,
    getClipUrl: (m) => '../' + m.clip,
    renderMetaHtml: (m) => `<span>Config: <strong>${m.name}</strong></span>`,
    onCopy: (cmd) => {
      copied = cmd;
    },
    onBeforeClose: () => {
      beforeCloseCalls += 1;
    },
  });

  // #m-cmd accessibility attributes enforced immediately on controller creation
  assert.equal(cmdEl.getAttribute('tabindex'), '0');
  assert.equal(cmdEl.getAttribute('role'), 'region');
  assert.equal(cmdEl.getAttribute('aria-label'), 'Replay CLI command');

  const cards = sandbox.ShowcaseShared.renderMissionGrid({
    doc: mockDoc,
    grid,
    missions,
    getCardClass: (m) => (m.deltaVsV1Ms < 0 ? 'improved' : ''),
    renderDeltaHtml: (m) => `<span class="delta-good">${m.deltaVsV1Ms} ms</span>`,
    onSelect: (m) => controller.open(m.num - 1),
  });

  assert.equal(cards.length, 2);
  assert.equal(grid.children.length, 2);
  for (const card of cards) {
    assert.equal(card.tagName, 'BUTTON');
    assert.equal(card.type, 'button');
    assert.doesNotMatch(card.innerHTML, /<div\b/i, 'Card button must not contain nested <div> elements');
    assert.match(card.innerHTML, /<span class="card-top">/);
    assert.match(card.innerHTML, /<span class="card-head">/);
  }
  assert.equal(cards[0].className, 'card improved');
  assert.equal(cards[1].className, 'card');

  // Clicking card opens modal and populates fields
  cards[0].click();
  assert.equal(modal.open, true);
  assert.equal(titleEl.textContent, 'Localhost');
  assert.equal(numEl.textContent, '#01 · localhost · Story (Act 1-2)');
  assert.equal(videoEl.src, '../clips-v6b/01_localhost.mp4');
  assert.equal(dlEl.href, '../clips-v6b/01_localhost.mp4');
  assert.match(metaEl.innerHTML, /Localhost/);
  assert.match(cmdEl.textContent, /--mission localhost/);

  // Copy button invokes adapter callback
  copyBtn.click();
  assert.equal(copied, cmdEl.textContent);

  // Next / Prev navigation wraps cleanly without throwing when modal is already open
  nextBtn.click();
  assert.equal(controller.getCurrentIndex(), 1);
  assert.equal(titleEl.textContent, 'Whiteboard');
  prevBtn.click();
  assert.equal(controller.getCurrentIndex(), 0);
  assert.equal(titleEl.textContent, 'Localhost');

  // Closing modal triggers onBeforeClose and releases video
  closeBtn.click();
  assert.equal(modal.open, false);
  assert.equal(beforeCloseCalls, 1);
  assert.equal(videoEl.paused, true);
  assert.equal(videoEl.loaded, true);
  assert.equal(videoEl.src, '');
});

for (const page of PAGES) {
  test(`${page.name} loads ${page.sharedSrc}, configures #m-cmd a11y, and defines button reset & focus-visible styles`, () => {
    const html = fs.readFileSync(page.file, 'utf8');

    assert.ok(
      html.includes(`<script src="${page.sharedSrc}"></script>`),
      `${page.name} must include ${page.sharedSrc}`
    );
    assert.match(html, /ShowcaseShared\.createModalController\(/);
    assert.match(html, /ShowcaseShared\.renderMissionGrid\(/);
    assert.doesNotMatch(
      html,
      /document\.createElement\(['"]div['"]\)/,
      `${page.name} must not create div mission cards inline`
    );

    assert.match(
      html,
      /<code\b[^>]*id="m-cmd"[^>]*tabindex="0"[^>]*role="region"[^>]*aria-label="Replay CLI command"[^>]*>/
    );

    const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch, `${page.name} must contain a <style> block`);
    const css = styleMatch[1];

    // Button reset styles on .card
    assert.match(css, /\.card\s*\{[^}]*font:\s*inherit/s);
    assert.match(css, /\.card\s*\{[^}]*color:\s*inherit/s);
    assert.match(css, /\.card\s*\{[^}]*text-align:\s*left/s);
    assert.match(css, /\.card\s*\{[^}]*width:\s*100%/s);
    assert.match(css, /\.card\s*\{[^}]*appearance:\s*none/s);

    // Focus-visible outlines on .card and #m-cmd
    assert.match(css, /\.card:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/s);
    assert.match(css, /\.card:focus-visible\s*\{[^}]*outline-offset:\s*2px/s);
    assert.match(css, /#m-cmd:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/s);
    assert.match(css, /#m-cmd:focus-visible\s*\{[^}]*outline-offset:\s*2px/s);
  });
}
