import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add(...names) { for (const n of names) classes.add(n); },
    remove(...names) { for (const n of names) classes.delete(n); },
    toggle(name, force) {
      const next = force === undefined ? !classes.has(name) : Boolean(force);
      if (next) classes.add(name);
      else classes.delete(name);
      return next;
    },
    contains(name) { return classes.has(name); },
  };
}

function createElement(id, tag = 'div', initialClasses = [], dataset = {}) {
  const listeners = new Map();
  const attributes = new Map();
  const children = [];
  let innerHtmlValue = '';
  let innerHtmlSets = 0;

  const el = {
    id,
    tagName: tag.toUpperCase(),
    className: initialClasses.join(' '),
    classList: createClassList(initialClasses),
    dataset: { ...dataset },
    value: '',
    textContent: '',
    href: '',
    open: false,
    hidden: false,
    onclick: null,
    parentNode: null,
    children,
    get innerHTML() {
      return innerHtmlValue;
    },
    set innerHTML(val) {
      innerHtmlSets += 1;
      innerHtmlValue = String(val);
      if (innerHtmlValue === '') {
        for (const c of children) c.parentNode = null;
        children.length = 0;
      }
    },
    getInnerHtmlSets() {
      return innerHtmlSets;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    getListenerCount(type) {
      return (listeners.get(type) || []).length;
    },
    dispatchEvent(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    click(customTarget) {
      const ev = { target: customTarget || this, currentTarget: this };
      if (typeof this.onclick === 'function') this.onclick(ev);
      this.dispatchEvent('click', ev);
      let parent = this.parentNode;
      while (parent) {
        ev.currentTarget = parent;
        parent.dispatchEvent('click', ev);
        parent = parent.parentNode;
      }
    },
    closest(selector) {
      const cls = selector && selector.startsWith('.') ? selector.slice(1) : null;
      let cur = this;
      while (cur) {
        if (cls) {
          const tokens = typeof cur.className === 'string' ? cur.className.split(/\s+/) : [];
          if ((cur.classList && cur.classList.contains(cls)) || tokens.includes(cls)) return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    appendChild(child) {
      if (child && child.nodeType === 11 && Array.isArray(child.children)) {
        for (const grand of child.children) {
          grand.parentNode = this;
          children.push(grand);
        }
        child.children.length = 0;
        return child;
      }
      if (child && typeof child === 'object') child.parentNode = this;
      children.push(child);
      return child;
    },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, val) {
      attributes.set(name, String(val));
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    hasAttribute(name) {
      return attributes.has(name);
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  return el;
}

function extractScripts(html, absPath) {
  const pageDir = path.dirname(absPath);
  const externalSync = [];
  const externalDefer = [];
  let inlineSource = null;

  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    const srcMatch = attrs.match(/\bsrc="([^"]+)"/i);
    if (srcMatch) {
      const scriptPath = path.resolve(pageDir, srcMatch[1]);
      const entry = { scriptPath, source: fs.readFileSync(scriptPath, 'utf8') };
      if (/\bdefer\b/i.test(attrs)) {
        externalDefer.push(entry);
      } else {
        externalSync.push(entry);
      }
    } else if (inlineSource === null) {
      inlineSource = body;
    }
  }

  assert.ok(inlineSource !== null, `Expected inline <script> in ${absPath}`);
  return { externalSync, externalDefer, inlineSource };
}

function loadIndexVm() {
  const absPath = path.join(REPO_ROOT, 'docs/index.html');
  const html = fs.readFileSync(absPath, 'utf8');
  const { externalSync, externalDefer, inlineSource } = extractScripts(html, absPath);

  const elements = new Map();
  const reg = (el) => { elements.set(el.id, el); return el; };

  const makeVideo = (id) => {
    const v = reg(createElement(id, 'video'));
    Object.defineProperty(v, 'src', {
      get() { return v.getAttribute('src') || ''; },
      set(val) { v.setAttribute('src', val); },
    });
    v.currentTime = 0;
    v.pause = () => {};
    v.load = () => {};
    v.play = () => Promise.resolve();
    return v;
  };

  makeVideo('main-video');
  makeVideo('m-video');
  const clipModal = reg(createElement('clip-modal', 'dialog'));
  clipModal.showModal = () => { clipModal.open = true; };
  clipModal.close = () => {
    if (!clipModal.open) return;
    clipModal.open = false;
    clipModal.dispatchEvent('close');
  };

  for (const id of [
    'shown-count', 'copy-status', 'modal-copy-status', 'search', 'grid',
    'main-video-transcript', 'main-video-transcript-summary', 'main-video-transcript-body',
    'm-video-transcript', 'm-video-transcript-summary', 'm-video-transcript-body',
    'm-num', 'm-title', 'm-meta', 'm-cmd', 'm-copy', 'm-dl', 'm-close', 'm-prev', 'm-next',
    'btn-proof', 'btn-v5-proof', 'btn-release', 'btn-repo',
    'src-web', 'src-active', 'src-full',
  ]) {
    reg(createElement(id));
  }

  const filterButtons = [
    'all', 'story', 'side_job', 'timed_run', 'improved_v1', 'improved_v5',
  ].map((f) => createElement('', 'button', f === 'all' ? ['btn', 'active'] : ['btn'], { filter: f }));

  let fragmentCount = 0;
  let createCardCount = 0;
  let resolveFetch;
  const fetchPromise = new Promise((r) => { resolveFetch = r; });
  const domContentLoadedListeners = [];

  const sandbox = {
    document: {
      readyState: 'loading',
      activeElement: null,
      getElementById: (id) => elements.get(id) || null,
      querySelector: (sel) => (sel && sel.startsWith('#') ? elements.get(sel.slice(1)) || null : null),
      querySelectorAll: (sel) => (sel === '[data-filter]' ? filterButtons : []),
      createElement: (tag) => {
        if (tag === 'div' || tag === 'button') createCardCount += 1;
        return createElement('', tag);
      },
      addEventListener: (type, fn) => {
        if (type === 'DOMContentLoaded') domContentLoadedListeners.push(fn);
      },
      createDocumentFragment: () => {
        fragmentCount += 1;
        return {
          nodeType: 11,
          children: [],
          appendChild(child) {
            this.children.push(child);
            return child;
          },
        };
      },
      createTextNode: (text) => ({ nodeValue: String(text) }),
    },
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    fetch: () => fetchPromise,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    matchMedia: () => ({ matches: false }),
    Promise,
    WeakMap,
    WeakSet,
    URL,
    String,
    Number,
    Math,
    console,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  for (const ext of externalSync) {
    vm.runInContext(ext.source, ctx, { filename: ext.scriptPath });
  }
  vm.runInContext(inlineSource, ctx, { filename: absPath });
  for (const ext of externalDefer) {
    vm.runInContext(ext.source, ctx, { filename: ext.scriptPath });
  }
  sandbox.document.readyState = 'interactive';
  for (const fn of domContentLoadedListeners) {
    fn();
  }

  return {
    html,
    elements,
    filterButtons,
    clipModal,
    getStats: () => ({ fragmentCount, createCardCount }),
    async resolveData(data) {
      resolveFetch({ json: async () => data });
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
  };
}

test('docs/index.html defines .card[hidden] { display: none; } rule', () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'docs/index.html'), 'utf8');
  assert.match(html, /\.card\[hidden\]\s*\{\s*display:\s*none;\s*\}/);
});

test('docs/index.html renders 40 cards once via DocumentFragment, toggles hidden on filter/search, and delegates clicks', async () => {
  const realData = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/missions.json'), 'utf8'));
  const ctx = loadIndexVm();
  const grid = ctx.elements.get('grid');
  const search = ctx.elements.get('search');
  const shownCount = ctx.elements.get('shown-count');

  // Early typing and grid clicks before missions.json loads must not throw
  search.value = 'paidpilot';
  assert.doesNotThrow(() => search.dispatchEvent('input'));
  assert.doesNotThrow(() => grid.click());
  assert.equal(ctx.clipModal.open, false);

  // Reset search and resolve data
  search.value = '';
  await ctx.resolveData(realData);

  assert.equal(ctx.getStats().fragmentCount, 1, 'Expected single DocumentFragment build');
  assert.equal(grid.children.length, 40, 'Expected all 40 mission cards mounted');
  assert.equal(grid.getInnerHtmlSets(), 1, 'Expected grid.innerHTML cleared only once during initial build');
  assert.equal(grid.getListenerCount('click'), 1, 'Expected one delegated click listener on #grid');
  assert.equal(shownCount.textContent, '40 shown');

  const initialCards = [...grid.children];
  const initialCardCreates = ctx.getStats().createCardCount;
  for (let i = 0; i < initialCards.length; i++) {
    assert.equal(initialCards[i].dataset.idx, String(i));
    assert.equal(initialCards[i].hidden, false);
    assert.equal(initialCards[i].getListenerCount('click'), 0, 'Cards must not bind individual click listeners');
  }

  // Test all category filters
  const expectedCounts = {
    story: 25,
    side_job: 8,
    timed_run: 7,
    improved_v1: 13,
    improved_v5: 1,
    all: 40,
  };
  for (const [filterName, expected] of Object.entries(expectedCounts)) {
    const btn = ctx.filterButtons.find((b) => b.dataset.filter === filterName);
    btn.click();
    const visible = grid.children.filter((c) => !c.hidden);
    assert.equal(visible.length, expected, `Expected ${expected} visible cards for filter=${filterName}`);
    assert.equal(shownCount.textContent, `${expected} shown`);
  }

  // Test search updates preserve exact DOM node identity
  for (const q of ['paidpilot', 'localhost', 'act 1', 'nonexistent_xyz', '']) {
    search.value = q;
    search.dispatchEvent('input');
  }
  assert.equal(grid.children.length, 40);
  assert.equal(grid.getInnerHtmlSets(), 1, 'grid.innerHTML must never be cleared on filter/search');
  assert.equal(ctx.getStats().createCardCount, initialCardCreates, 'No new card divs created during filtering');
  for (let i = 0; i < 40; i++) {
    assert.strictEqual(grid.children[i], initialCards[i], `Card node #${i} must remain identical`);
  }

  // Clicking on #grid gap (target is #grid itself) must not open modal
  grid.click(grid);
  assert.equal(ctx.clipModal.open, false);

  // Clicking a card outside #grid must not open modal
  const strayCard = createElement('', 'div', ['card'], { idx: '0' });
  grid.click(strayCard);
  assert.equal(ctx.clipModal.open, false);

  // Clicking a child inside card #15 (index 14) opens modal to that mission
  const childSpan = createElement('', 'span');
  initialCards[14].appendChild(childSpan);
  childSpan.click();
  assert.equal(ctx.clipModal.open, true);
  assert.ok(ctx.elements.get('m-num').textContent.includes('#15'));
});
