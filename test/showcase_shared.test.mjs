import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SHARED_PATH = path.join(REPO_ROOT, 'docs/showcase-shared.js');

const PAGES = [
  {
    name: 'docs/index.html',
    relPath: 'docs/index.html',
    scriptSrc: './showcase-shared.js',
    dataPath: 'docs/missions.json',
    buttonIds: ['src-web', 'src-active', 'src-full'],
    initialActiveSrcId: 'src-web',
    extraIds: ['btn-v5-proof'],
    expectedClipPrefix: 'clips-v6b/',
    expectImprovedClass: true,
    expectedDeltaText: 'vs v1',
    expectedMetaSnippet: 'vs v5:',
  },
  {
    name: 'docs/archive/v1-404201.html',
    relPath: 'docs/archive/v1-404201.html',
    scriptSrc: '../showcase-shared.js',
    dataPath: 'docs/missions-v1.json',
    buttonIds: ['src-active', 'src-full'],
    initialActiveSrcId: 'src-active',
    extraIds: ['btn-pb-proof'],
    expectedClipPrefix: '../clips/',
    expectImprovedClass: false,
    expectedDeltaText: 'vs PB',
    expectedMetaSnippet: 'Source:',
  },
];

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

function createElement(id, tag = 'div', initialClasses = []) {
  const listeners = new Map();
  const attributes = new Map();
  const children = [];
  const el = {
    id,
    tagName: tag.toUpperCase(),
    type: '',
    className: initialClasses.join(' '),
    classList: createClassList(initialClasses),
    dataset: {},
    value: '',
    textContent: '',
    innerHTML: '',
    href: '',
    open: false,
    hidden: false,
    onclick: null,
    parentNode: null,
    children,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    click() {
      const ev = { target: this, currentTarget: this };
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
  };
  return el;
}

function loadPageWithShared(page) {
  const absPath = path.join(REPO_ROOT, page.relPath);
  const html = fs.readFileSync(absPath, 'utf8');
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match, `Expected inline <script> in ${page.name}`);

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
    'btn-proof', 'btn-release', 'btn-repo', ...page.extraIds,
  ]) {
    reg(createElement(id));
  }
  for (const id of page.buttonIds) {
    reg(createElement(id, 'button', id === page.initialActiveSrcId ? ['active'] : []));
  }

  let resolveFetch;
  const fetchPromise = new Promise((r) => { resolveFetch = r; });

  const sandbox = {
    window: { matchMedia: () => ({ matches: false }) },
    document: {
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: () => [],
      createElement: (tag) => createElement('', tag),
      createDocumentFragment: () => ({
        nodeType: 11,
        children: [],
        appendChild(child) { this.children.push(child); return child; },
      }),
      createTextNode: (text) => ({ nodeValue: String(text) }),
    },
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    fetch: () => fetchPromise,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    Promise,
    WeakMap,
    String,
    Number,
    Math,
    console,
  };

  const sharedSource = fs.readFileSync(SHARED_PATH, 'utf8');
  const ctx = vm.createContext(sandbox);
  vm.runInContext(sharedSource, ctx, { filename: SHARED_PATH });
  vm.runInContext(match[1], ctx, { filename: absPath });

  return {
    elements,
    clipModal,
    async resolveData(data) {
      resolveFetch({ json: async () => data });
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
  };
}

test('docs/showcase-shared.js exists and exports createShowcaseController and ensureCommandRegion', () => {
  assert.equal(fs.existsSync(SHARED_PATH), true, 'docs/showcase-shared.js must exist');
  const src = fs.readFileSync(SHARED_PATH, 'utf8');
  assert.match(src, /createShowcaseController/);
  assert.match(src, /ensureCommandRegion/);
  assert.match(src, /createElement\('button'\)/);
});

for (const page of PAGES) {
  test(`${page.name} loads ${page.scriptSrc}, declares accessible #m-cmd, button resets, and focus-visible styles`, () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, page.relPath), 'utf8');

    assert.ok(
      html.includes(`<script src="${page.scriptSrc}"></script>`),
      `${page.name} must include ${page.scriptSrc}`
    );
    assert.match(html, /ShowcaseShared\.createShowcaseController\s*\(/);

    // Static #m-cmd attributes (WCAG SC 2.1.1 & ARIA14)
    const cmdTag = html.match(/<code\b[^>]*id="m-cmd"[^>]*>/);
    assert.ok(cmdTag, `${page.name} must render <code id="m-cmd">`);
    assert.match(cmdTag[0], /\btabindex="0"/);
    assert.match(cmdTag[0], /\brole="region"/);
    assert.match(cmdTag[0], /\baria-label="Replay CLI command"/);

    // Button reset styles on .card
    const cardRule = html.match(/\.card\s*\{([^}]*)\}/);
    assert.ok(cardRule, `${page.name} must define .card CSS rule`);
    assert.match(cardRule[1], /font:\s*inherit/);
    assert.match(cardRule[1], /color:\s*inherit/);
    assert.match(cardRule[1], /text-align:\s*left/);
    assert.match(cardRule[1], /width:\s*100%/);
    assert.match(cardRule[1], /appearance:\s*none/);

    // Focus-visible outlines for .card and #m-cmd (WCAG SC 2.4.7)
    assert.match(html, /\.card:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)[^}]*outline-offset:\s*2px/s);
    assert.match(html, /#m-cmd:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)[^}]*outline-offset:\s*2px/s);

    // No inline card <div> creation left in page script
    const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    assert.doesNotMatch(inlineScript, /document\.createElement\(['"]div['"]\)/);
  });

  test(`${page.name} renders 40 native <button type="button" class="card"> elements with phrasing-only children and wires #m-cmd`, async () => {
    const realData = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, page.dataPath), 'utf8'));
    const ctx = loadPageWithShared(page);

    // #m-cmd attributes enforced even before modal opens
    const cmdEl = ctx.elements.get('m-cmd');
    assert.equal(cmdEl.getAttribute('tabindex'), '0');
    assert.equal(cmdEl.getAttribute('role'), 'region');
    assert.equal(cmdEl.getAttribute('aria-label'), 'Replay CLI command');

    await ctx.resolveData(realData);

    const grid = ctx.elements.get('grid');
    assert.equal(grid.children.length, 40, `${page.name} must render 40 mission cards`);

    let improvedCount = 0;
    for (const card of grid.children) {
      assert.equal(card.tagName, 'BUTTON', 'Every .card must be a native <button>');
      assert.equal(card.type, 'button', 'Every .card must have type="button"');
      assert.equal(card.getAttribute('type'), 'button');
      assert.ok(card.className.split(/\s+/).includes('card'));
      assert.doesNotMatch(card.innerHTML, /<div\b/i, 'Card button must not contain nested <div> elements');
      assert.match(card.innerHTML, /<span class="card-top">/);
      if (card.className.split(/\s+/).includes('improved')) improvedCount += 1;
    }

    if (page.expectImprovedClass) {
      assert.equal(improvedCount, 13, 'index.html must preserve .improved class on 13 improved missions');
    } else {
      assert.equal(improvedCount, 0, 'v1-404201.html must not add .improved class');
    }
    assert.ok(
      grid.children.some((c) => c.innerHTML.includes(page.expectedDeltaText)),
      `${page.name} must preserve page-specific delta badge (${page.expectedDeltaText})`
    );

    // Open modal via first card and verify page-specific clip URL and metadata
    grid.children[0].click();
    assert.equal(ctx.clipModal.open, true);
    assert.ok(
      ctx.elements.get('m-video').getAttribute('src').startsWith(page.expectedClipPrefix),
      `${page.name} clip src must start with ${page.expectedClipPrefix}`
    );
    assert.ok(
      ctx.elements.get('m-dl').href.startsWith(page.expectedClipPrefix),
      `${page.name} download href must start with ${page.expectedClipPrefix}`
    );
    assert.ok(
      ctx.elements.get('m-meta').innerHTML.includes(page.expectedMetaSnippet),
      `${page.name} modal meta must include ${page.expectedMetaSnippet}`
    );
    assert.equal(cmdEl.getAttribute('tabindex'), '0');
    assert.equal(cmdEl.getAttribute('role'), 'region');
    assert.equal(cmdEl.getAttribute('aria-label'), 'Replay CLI command');
  });
}
