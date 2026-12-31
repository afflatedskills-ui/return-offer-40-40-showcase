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

function createElement(id, tag = 'div', initialClasses = []) {
  const listeners = new Map();
  const attributes = new Map();
  const children = [];
  const el = {
    id,
    tagName: tag.toUpperCase(),
    className: initialClasses.join(' '),
    classList: createClassList(initialClasses),
    dataset: {},
    value: '',
    textContent: '',
    innerHTML: '',
    href: '',
    open: false,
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
      return target === this || children.includes(target);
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

function collectText(node) {
  if (!node) return '';
  if (typeof node.nodeValue === 'string') return node.nodeValue;
  const own = typeof node.textContent === 'string' ? node.textContent : '';
  if (!node.children || node.children.length === 0) return own;
  return own + node.children.map(collectText).join('');
}

function createVideoElement(id, { playImpl } = {}) {
  const el = createElement(id, 'video');
  let playCalls = 0;
  let pauseCalls = 0;
  Object.defineProperty(el, 'src', {
    get() { return el.getAttribute('src') || ''; },
    set(val) { el.setAttribute('src', val); },
  });
  el.currentTime = 0;
  el.pause = () => { pauseCalls += 1; };
  el.load = () => {};
  el.play = () => {
    playCalls += 1;
    if (playImpl) return playImpl();
    return Promise.resolve();
  };
  el.stats = () => ({ playCalls, pauseCalls });
  return el;
}

function createDialogElement(id, ownedElements = []) {
  const el = createElement(id, 'dialog');
  el.open = false;
  el.showModal = () => { el.open = true; };
  el.close = () => {
    if (!el.open) return;
    el.open = false;
    el.dispatchEvent('close');
  };
  el.contains = (target) => target === el || ownedElements.includes(target);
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

function loadPageVm(relPath, { buttonIds, initialActiveSrcId, extraIds = [], reducedMotion = false, omitMatchMedia = false, playImpl } = {}) {
  const absPath = path.join(REPO_ROOT, relPath);
  const html = fs.readFileSync(absPath, 'utf8');
  const { externalSync, externalDefer, inlineSource } = extractScripts(html, absPath);

  const elements = new Map();
  const reg = (el) => { elements.set(el.id, el); return el; };

  const mainVideo = reg(createVideoElement('main-video'));
  const modalVideo = reg(createVideoElement('m-video', { playImpl }));
  const mainTranscript = reg(createElement('main-video-transcript', 'details'));
  const mainTranscriptSummary = reg(createElement('main-video-transcript-summary', 'summary'));
  const mainTranscriptBody = reg(createElement('main-video-transcript-body', 'div'));
  const modalTranscript = reg(createElement('m-video-transcript', 'details'));
  const modalTranscriptSummary = reg(createElement('m-video-transcript-summary', 'summary'));
  const modalTranscriptBody = reg(createElement('m-video-transcript-body', 'div'));
  const modalCopy = reg(createElement('m-copy', 'button'));
  const modalCopyStatus = reg(createElement('modal-copy-status', 'div'));
  const clipModal = reg(createDialogElement('clip-modal', [modalVideo, modalTranscript, modalCopy, modalCopyStatus]));

  for (const id of [
    'shown-count', 'copy-status', 'search', 'grid',
    'm-num', 'm-title', 'm-meta', 'm-cmd', 'm-dl', 'm-close', 'm-prev', 'm-next',
    'btn-proof', 'btn-release', 'btn-repo', ...extraIds,
  ]) {
    reg(createElement(id));
  }
  for (const id of buttonIds) {
    reg(createElement(id, 'button', id === initialActiveSrcId ? ['active'] : []));
  }

  let resolveFetch;
  const fetchPromise = new Promise((r) => { resolveFetch = r; });
  const domContentLoadedListeners = [];

  const sandbox = {
    document: {
      readyState: 'loading',
      activeElement: null,
      getElementById: (id) => elements.get(id) || null,
      querySelector: (sel) => (sel && sel.startsWith('#') ? elements.get(sel.slice(1)) || null : null),
      querySelectorAll: () => [],
      createElement: (tag) => createElement('', tag),
      addEventListener: (type, fn) => {
        if (type === 'DOMContentLoaded') domContentLoadedListeners.push(fn);
      },
      createDocumentFragment: () => ({
        nodeType: 11,
        children: [],
        appendChild(child) { this.children.push(child); return child; },
      }),
      createTextNode: (text) => ({ nodeValue: String(text) }),
    },
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    fetch: () => fetchPromise,
    setTimeout,
    clearTimeout,
    Promise,
    WeakMap,
    WeakSet,
    URL,
    String,
    Number,
    Math,
    console,
  };
  if (!omitMatchMedia) {
    sandbox.matchMedia = (q) => ({
      matches: q === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
      media: q,
    });
  }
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
    elements,
    mainVideo,
    modalVideo,
    mainTranscript,
    mainTranscriptSummary,
    mainTranscriptBody,
    modalTranscript,
    modalTranscriptSummary,
    modalTranscriptBody,
    clipModal,
    async resolveData(data) {
      resolveFetch({ json: async () => data });
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
  };
}

const PAGES = [
  {
    name: 'docs/index.html',
    relPath: 'docs/index.html',
    dataPath: 'docs/missions.json',
    buttonIds: ['src-web', 'src-active', 'src-full'],
    initialActiveSrcId: 'src-web',
    extraIds: ['btn-v5-proof'],
  },
  {
    name: 'docs/archive/v1-404201.html',
    relPath: 'docs/archive/v1-404201.html',
    dataPath: 'docs/missions-v1.json',
    buttonIds: ['src-active', 'src-full'],
    initialActiveSrcId: 'src-active',
    extraIds: ['btn-pb-proof'],
  },
];

for (const page of PAGES) {
  test(`${page.name}: static HTML declares video ARIA labels, descriptions, transcripts, scrollable dialog, and no autoplay`, () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, page.relPath), 'utf8');

    const mainVideoTag = html.match(/<video[^>]*id="main-video"[^>]*>/);
    assert.ok(mainVideoTag, 'Expected #main-video');
    assert.match(mainVideoTag[0], /\baria-label="[^"]+"/);
    assert.match(mainVideoTag[0], /\baria-describedby="main-video-transcript-summary"/);
    assert.match(mainVideoTag[0], /\bcontrols\b/);

    const modalVideoTag = html.match(/<video[^>]*id="m-video"[^>]*>/);
    assert.ok(modalVideoTag, 'Expected #m-video');
    assert.match(modalVideoTag[0], /\baria-label="[^"]+"/);
    assert.match(modalVideoTag[0], /\baria-describedby="m-video-transcript-summary"/);
    assert.match(modalVideoTag[0], /\bcontrols\b/);
    assert.doesNotMatch(modalVideoTag[0], /\bautoplay\b/, '#m-video must not set autoplay attribute');

    assert.match(html, /<details[^>]*class="video-transcript"[^>]*id="main-video-transcript"[^>]*>/);
    assert.match(html, /<summary[^>]*id="main-video-transcript-summary"[^>]*>/);
    assert.match(html, /<div[^>]*class="transcript-body"[^>]*id="main-video-transcript-body"[^>]*>/);

    assert.match(html, /<details[^>]*class="video-transcript"[^>]*id="m-video-transcript"[^>]*>/);
    assert.match(html, /<summary[^>]*id="m-video-transcript-summary"[^>]*>/);
    assert.match(html, /<div[^>]*class="transcript-body"[^>]*id="m-video-transcript-body"[^>]*>/);

    assert.match(html, /\.video-transcript summary:focus-visible\s*\{/);
    assert.match(html, /dialog\s*\{[^}]*overflow-y:\s*auto/);
  });

  test(`${page.name}: updates #main-video and #m-video labels/transcripts using real JSON and resets modal transcript on close`, async () => {
    const realData = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, page.dataPath), 'utf8'));
    const ctx = loadPageVm(page.relPath, { ...page, reducedMotion: false });
    await ctx.resolveData(realData);

    // Main video initial mode
    const initialLabel = ctx.mainVideo.getAttribute('aria-label');
    assert.ok(initialLabel && initialLabel.includes('40/40'), `Expected 40/40 in aria-label, got: ${initialLabel}`);
    assert.ok(ctx.mainTranscriptSummary.textContent.includes('40 missions'));
    const mainBodyText = collectText(ctx.mainTranscriptBody);
    assert.ok(mainBodyText.includes('25 Story missions + 15 Side Jobs'), `Expected mission breakdown in transcript body, got: ${mainBodyText}`);
    assert.ok(!mainBodyText.includes('undefined'), 'Main transcript must not contain undefined');

    // Switch to Uncut Full Run
    ctx.elements.get('src-full').click();
    assert.ok(ctx.mainVideo.getAttribute('aria-label').includes('Uncut Full Run'));
    assert.ok(ctx.mainTranscriptSummary.textContent.includes('Uncut Full 40/40 Run'));

    // Open modal on first mission
    const grid = ctx.elements.get('grid');
    assert.equal(grid.children.length, 40);
    grid.children[0].click();

    assert.equal(ctx.clipModal.open, true);
    assert.equal(ctx.modalVideo.stats().playCalls, 1, 'Should call play() when reduced motion is off');
    const modalLabel = ctx.modalVideo.getAttribute('aria-label');
    assert.ok(modalLabel.includes('#01') && modalLabel.includes('localhost'), `Unexpected modal aria-label: ${modalLabel}`);
    assert.ok(ctx.modalTranscriptSummary.textContent.includes('Mission #01 localhost'));
    const modalBodyText = collectText(ctx.modalTranscriptBody);
    assert.ok(modalBodyText.includes('Controller config: b36_i5_lh_wp0_flip_rp300_rn035_rl15'));
    assert.ok(!modalBodyText.includes('undefined'), 'Modal transcript must not contain undefined');

    // Expand transcript, then close modal — transcript must reset to closed
    ctx.modalTranscript.open = true;
    ctx.elements.get('m-close').click();
    assert.equal(ctx.clipModal.open, false);
    assert.equal(ctx.modalTranscript.open, false);
  });

  test(`${page.name}: skips modal v.play() under prefers-reduced-motion: reduce and handles rejected play() / missing matchMedia`, async () => {
    const realData = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, page.dataPath), 'utf8'));

    // prefers-reduced-motion: reduce
    const reducedCtx = loadPageVm(page.relPath, { ...page, reducedMotion: true });
    await reducedCtx.resolveData(realData);
    reducedCtx.elements.get('grid').children[0].click();
    assert.equal(reducedCtx.clipModal.open, true);
    assert.equal(reducedCtx.modalVideo.stats().playCalls, 0, 'Must not call play() when prefers-reduced-motion: reduce');

    // Missing matchMedia + rejected play() promise must not throw
    const rejectedCtx = loadPageVm(page.relPath, {
      ...page,
      omitMatchMedia: true,
      playImpl: () => Promise.reject(new Error('Autoplay blocked')),
    });
    await rejectedCtx.resolveData(realData);
    assert.doesNotThrow(() => rejectedCtx.elements.get('grid').children[0].click());
    assert.equal(rejectedCtx.modalVideo.stats().playCalls, 1);
  });
}
