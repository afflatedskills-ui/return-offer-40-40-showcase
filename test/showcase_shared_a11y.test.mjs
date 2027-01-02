import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const SHARED_JS_PATH = path.join(DOCS_DIR, 'showcase-shared.js');

const PAGES = [
  {
    name: 'docs/index.html',
    file: path.join(DOCS_DIR, 'index.html'),
    dataFile: path.join(DOCS_DIR, 'missions.json'),
    sharedScriptSrc: './showcase-shared.js',
    expectedClipPrefix: '',
    extraIds: ['btn-v5-proof', 'src-web', 'src-active', 'src-full'],
  },
  {
    name: 'docs/archive/v1-404201.html',
    file: path.join(DOCS_DIR, 'archive', 'v1-404201.html'),
    dataFile: path.join(DOCS_DIR, 'missions-v1.json'),
    sharedScriptSrc: '../showcase-shared.js',
    expectedClipPrefix: '../',
    extraIds: ['btn-pb-proof', 'src-active', 'src-full'],
  },
];

function createMockElement(id, tag = 'div', initialClasses = []) {
  const listeners = new Map();
  const attributes = new Map();
  const classes = new Set(initialClasses);
  const children = [];
  let innerHtmlValue = '';

  const el = {
    id,
    tagName: tag.toUpperCase(),
    type: '',
    className: initialClasses.join(' '),
    classList: {
      add(...names) { for (const n of names) classes.add(n); },
      remove(...names) { for (const n of names) classes.delete(n); },
      toggle(name, force) {
        const next = force === undefined ? !classes.has(name) : Boolean(force);
        if (next) classes.add(name);
        else classes.delete(name);
        return next;
      },
      contains(name) { return classes.has(name); },
    },
    dataset: {},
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
      innerHtmlValue = String(val);
      if (innerHtmlValue === '') {
        for (const c of children) c.parentNode = null;
        children.length = 0;
      }
    },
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

test('docs/showcase-shared.js exists and exports card builder and modal controller', () => {
  assert.equal(fs.existsSync(SHARED_JS_PATH), true, 'docs/showcase-shared.js must exist');
  const source = fs.readFileSync(SHARED_JS_PATH, 'utf8');
  const sandbox = { window: null };
  const ctx = vm.createContext(sandbox);
  sandbox.window = ctx;
  vm.runInContext(source, ctx, { filename: SHARED_JS_PATH });

  assert.ok(ctx.ShowcaseShared, 'window.ShowcaseShared must be defined');
  for (const fnName of [
    'createMissionCard',
    'buildMissionGrid',
    'bindGridCardActivation',
    'createModalController',
    'ensureCommandRegionAccessibility',
  ]) {
    assert.equal(typeof ctx.ShowcaseShared[fnName], 'function', `Expected ShowcaseShared.${fnName} function`);
  }

  // ensureCommandRegionAccessibility enforces tabindex, role, and aria-label on #m-cmd
  const cmdEl = createMockElement('m-cmd', 'code');
  ctx.ShowcaseShared.ensureCommandRegionAccessibility(cmdEl);
  assert.equal(cmdEl.getAttribute('tabindex'), '0');
  assert.equal(cmdEl.getAttribute('role'), 'region');
  assert.equal(cmdEl.getAttribute('aria-label'), 'Replay CLI command');
});

for (const page of PAGES) {
  test(`${page.name} loads ${page.sharedScriptSrc}, configures #m-cmd, and defines button reset & focus-visible CSS`, () => {
    const html = fs.readFileSync(page.file, 'utf8');

    assert.ok(
      html.includes(`<script src="${page.sharedScriptSrc}"></script>`),
      `${page.name} must include <script src="${page.sharedScriptSrc}"></script>`
    );

    // Static #m-cmd attributes
    const cmdMatch = html.match(/<code\b[^>]*id="m-cmd"[^>]*>/);
    assert.ok(cmdMatch, `${page.name} must contain <code id="m-cmd">`);
    assert.match(cmdMatch[0], /\btabindex="0"/);
    assert.match(cmdMatch[0], /\brole="region"/);
    assert.match(cmdMatch[0], /\baria-label="Replay CLI command"/);

    // Page-level .cmd-box code elements follow the same focusable region contract as #m-cmd
    const pageCmdMatches = Array.from(html.matchAll(/<div class="cmd-box">\s*(<code\b(?![^>]*id="m-cmd")[^>]*>)/g));
    assert.equal(pageCmdMatches.length, 2, `${page.name} must contain 2 page-level .cmd-box code elements`);
    const pageCmdLabels = new Set();
    for (const [, codeTag] of pageCmdMatches) {
      assert.match(codeTag, /\btabindex="0"/, `${page.name} page-level .cmd-box code missing tabindex="0"`);
      assert.match(codeTag, /\brole="region"/, `${page.name} page-level .cmd-box code missing role="region"`);
      const labelMatch = codeTag.match(/\baria-label="([^"]+)"/);
      assert.ok(labelMatch && labelMatch[1].trim().length > 0, `${page.name} page-level .cmd-box code missing aria-label`);
      pageCmdLabels.add(labelMatch[1].trim());
    }
    assert.equal(pageCmdLabels.size, pageCmdMatches.length, `${page.name} page-level .cmd-box code aria-labels must be distinct`);

    // Inline styles: button reset and :focus-visible outlines
    const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch, `${page.name} must contain <style>`);
    const css = styleMatch[1];

    const cardRule = css.match(/(?:^|\n)\s*\.card\s*\{([^}]*)\}/);
    assert.ok(cardRule, `${page.name} missing .card CSS rule`);
    for (const prop of [
      /font:\s*inherit/,
      /color:\s*inherit/,
      /text-align:\s*left/,
      /width:\s*100%/,
      /appearance:\s*none/,
    ]) {
      assert.match(cardRule[1], prop, `${page.name} .card missing reset rule ${prop}`);
    }

    assert.match(css, /\.card:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\);[^}]*outline-offset:\s*2px;/s);
    assert.match(css, /#m-cmd:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\);[^}]*outline-offset:\s*2px;/s);

    // Calls ShowcaseShared instead of duplicating card/modal DOM wiring
    const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(inlineScript, `${page.name} must contain inline <script>`);
    assert.match(inlineScript[1], /ShowcaseShared/);
    assert.match(inlineScript[1], /buildMissionGrid/);
    assert.match(inlineScript[1], /createModalController/);
    assert.match(inlineScript[1], /bindGridCardActivation/);
  });

  test(`${page.name} renders 40 native <button type="button" class="card"> elements with zero nested <div> and wires modal`, async () => {
    const html = fs.readFileSync(page.file, 'utf8');
    const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const sharedSource = fs.readFileSync(SHARED_JS_PATH, 'utf8');
    const realData = JSON.parse(fs.readFileSync(page.dataFile, 'utf8'));

    const elements = new Map();
    const reg = (el) => { elements.set(el.id, el); return el; };

    const makeVideo = (id) => {
      const v = reg(createMockElement(id, 'video'));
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
    const clipModal = reg(createMockElement('clip-modal', 'dialog'));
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
      reg(createMockElement(id));
    }

    let resolveFetch;
    const fetchPromise = new Promise((r) => { resolveFetch = r; });

    const sandbox = {
      window: { matchMedia: () => ({ matches: false }) },
      document: {
        getElementById: (id) => elements.get(id) || null,
        querySelectorAll: () => [],
        createElement: (tag) => createMockElement('', tag),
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
      console,
    };

    const ctx = vm.createContext(sandbox);
    vm.runInContext(sharedSource, ctx, { filename: SHARED_JS_PATH });
    ctx.ShowcaseShared = sandbox.window.ShowcaseShared || ctx.ShowcaseShared;
    vm.runInContext(inlineScript, ctx, { filename: page.file });

    resolveFetch({ json: async () => realData });
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    const grid = elements.get('grid');
    assert.equal(grid.children.length, 40, `${page.name} must render 40 mission cards`);
    for (let i = 0; i < 40; i++) {
      const card = grid.children[i];
      assert.equal(card.tagName, 'BUTTON', `Card #${i + 1} must be a native <button>`);
      assert.equal(card.type, 'button', `Card #${i + 1} must have type="button"`);
      assert.equal(card.getAttribute('type'), 'button', `Card #${i + 1} must set type="button" attribute`);
      assert.doesNotMatch(card.innerHTML, /<div\b/i, `Card #${i + 1} must not contain nested <div> elements`);
      assert.match(card.innerHTML, /<span class="card-top">/, `Card #${i + 1} must use phrasing <span> children`);
    }

    // Open modal and verify #m-cmd accessibility attributes and clip path prefix
    grid.children[0].click();
    assert.equal(clipModal.open, true);
    const cmdEl = elements.get('m-cmd');
    assert.equal(cmdEl.getAttribute('tabindex'), '0');
    assert.equal(cmdEl.getAttribute('role'), 'region');
    assert.equal(cmdEl.getAttribute('aria-label'), 'Replay CLI command');
    assert.ok(cmdEl.textContent.length > 0, '#m-cmd must be populated with replay command');
    assert.equal(elements.get('m-dl').href, page.expectedClipPrefix + realData.missions[0].clip);

    // Next / Previous navigation works
    elements.get('m-next').click();
    assert.ok(elements.get('m-num').textContent.includes('#02'));
    elements.get('m-prev').click();
    assert.ok(elements.get('m-num').textContent.includes('#01'));
  });
}
