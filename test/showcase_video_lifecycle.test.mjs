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
    add(...names) {
      for (const n of names) classes.add(n);
    },
    remove(...names) {
      for (const n of names) classes.delete(n);
    },
    toggle(name, force) {
      if (force === undefined) {
        if (classes.has(name)) {
          classes.delete(name);
          return false;
        }
        classes.add(name);
        return true;
      }
      if (force) {
        classes.add(name);
        return true;
      }
      classes.delete(name);
      return false;
    },
    contains(name) {
      return classes.has(name);
    },
  };
}

function createElement(id, initialClasses = []) {
  const listeners = new Map();
  const attributes = new Map();
  const children = [];
  const el = {
    id,
    className: initialClasses.join(' '),
    classList: createClassList(initialClasses),
    dataset: {},
    value: '',
    textContent: '',
    innerHTML: '',
    href: '',
    onclick: null,
    parentNode: null,
    children,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(type, event = {}) {
      for (const fn of listeners.get(type) || []) {
        fn(event);
      }
    },
    click() {
      const ev = { target: this, currentTarget: this };
      if (typeof this.onclick === 'function') {
        this.onclick(ev);
      }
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

function createVideoElement(id) {
  const el = createElement(id);
  const events = [];
  let srcAssignCount = 0;
  let pauseCount = 0;
  let loadCount = 0;
  let removeSrcCount = 0;

  const origRemoveAttribute = el.removeAttribute.bind(el);
  el.removeAttribute = (name) => {
    if (name === 'src') {
      removeSrcCount += 1;
      events.push('removeAttribute:src');
    }
    origRemoveAttribute(name);
  };

  Object.defineProperty(el, 'src', {
    get() {
      return el.getAttribute('src') || '';
    },
    set(val) {
      srcAssignCount += 1;
      events.push(`src:${val}`);
      el.setAttribute('src', val);
    },
  });

  el.currentTime = 0;
  el.pause = () => {
    pauseCount += 1;
    events.push('pause');
  };
  el.load = () => {
    loadCount += 1;
    events.push('load');
  };
  el.stats = () => ({ srcAssignCount, pauseCount, loadCount, removeSrcCount, events: [...events] });
  return el;
}

function createDialogElement(id, ownedElements = []) {
  const el = createElement(id);
  el.open = false;
  el.showModal = () => {
    el.open = true;
  };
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

  assert.ok(inlineSource !== null, `Expected inline <script> block in ${absPath}`);
  return { externalSync, externalDefer, inlineSource };
}

function loadShowcasePage(relPath, { initialActiveSrcId, buttonIds, extraIds = [] }) {
  const absPath = path.join(REPO_ROOT, relPath);
  const html = fs.readFileSync(absPath, 'utf8');
  const { externalSync, externalDefer, inlineSource } = extractScripts(html, absPath);

  const elements = new Map();
  const register = (el) => {
    elements.set(el.id, el);
    return el;
  };

  const mainVideo = register(createVideoElement('main-video'));
  const modalVideo = register(createVideoElement('m-video'));
  const modalCopy = register(createElement('m-copy'));
  const modalCopyStatus = register(createElement('modal-copy-status'));
  const clipModal = register(createDialogElement('clip-modal', [modalVideo, modalCopy, modalCopyStatus]));

  for (const id of [
    'shown-count',
    'copy-status',
    'search',
    'grid',
    'm-num',
    'm-title',
    'm-meta',
    'm-cmd',
    'm-dl',
    'm-close',
    'm-prev',
    'm-next',
    'btn-proof',
    'btn-release',
    'btn-repo',
    ...extraIds,
  ]) {
    register(createElement(id));
  }

  for (const id of buttonIds) {
    register(createElement(id, id === initialActiveSrcId ? ['active'] : []));
  }

  let resolveFetch;
  const fetchPromise = new Promise((resolve) => {
    resolveFetch = resolve;
  });

  const pendingTimers = new Map();
  let nextTimerId = 1;
  const clearedTimers = [];
  const domContentLoadedListeners = [];

  const sandbox = {
    document: {
      readyState: 'loading',
      activeElement: null,
      getElementById(id) {
        return elements.get(id) || null;
      },
      querySelector(sel) {
        if (sel && sel.startsWith('#')) {
          return elements.get(sel.slice(1)) || null;
        }
        return null;
      },
      querySelectorAll() {
        return [];
      },
      createElement(tag) {
        return createElement(tag);
      },
      addEventListener(type, fn) {
        if (type === 'DOMContentLoaded') {
          domContentLoadedListeners.push(fn);
        }
      },
      createDocumentFragment() {
        return {
          nodeType: 11,
          children: [],
          appendChild(child) {
            this.children.push(child);
            return child;
          },
        };
      },
    },
    navigator: {
      clipboard: {
        writeText: () => Promise.resolve(),
      },
    },
    fetch: () => fetchPromise,
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      pendingTimers.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) {
      if (pendingTimers.delete(id)) {
        clearedTimers.push(id);
      }
    },
    Promise,
    WeakMap,
    WeakSet,
    URL,
    String,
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
    mainVideo,
    modalVideo,
    modalCopy,
    modalCopyStatus,
    clipModal,
    pendingTimers,
    clearedTimers,
    async resolveData(data) {
      resolveFetch({ json: async () => data });
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
  };
}

const SAMPLE_V6B_DATA = {
  repoUrl: 'https://github.com/afflatedskills-ui/return-offer-40-40-showcase',
  releaseTag: 'v6b-402652',
  webActiveVideoReleaseUrl: 'https://example.invalid/v6b/web-active.mp4',
  activeVideoReleaseUrl: 'https://example.invalid/v6b/full-active.mp4',
  fullVideoReleaseUrl: 'https://example.invalid/v6b/uncut-full.mp4',
  showcaseRun: { viewerLink: 'https://example.invalid/v6b/proof' },
  previousV5Run: { viewerLink: 'https://example.invalid/v5/proof' },
  missions: [
    {
      num: 1,
      id: 'localhost',
      name: 'Localhost',
      isStory: true,
      category: 'story',
      kindLabel: 'Story',
      activeMs: 5120,
      activeCapturedFrames: 154,
      errors: 0,
      configName: 'cfg_1',
      sourceFile: 'acts12.mjs',
      durationSec: 5.12,
      clipSizeMB: 6.98,
      deltaVsV1Ms: -120,
      deltaVsV5Ms: 0,
      clip: 'clips-v6b/01_localhost.mp4',
      replayCmd: 'node v6b/run_full_40_v6b_9224.mjs --mission localhost',
    },
  ],
};

const SAMPLE_V1_DATA = {
  repoUrl: 'https://github.com/afflatedskills-ui/return-offer-40-40-showcase',
  releaseTag: 'v1.0-showcase',
  activeVideoReleaseUrl: 'https://example.invalid/v1/active.mp4',
  fullVideoReleaseUrl: 'https://example.invalid/v1/full.mp4',
  showcaseRun: { viewerLink: 'https://example.invalid/v1/proof' },
  bankedProdRun: { viewerLink: 'https://example.invalid/v1/pb' },
  missions: [
    {
      num: 1,
      id: 'localhost',
      name: 'Localhost',
      isStory: true,
      category: 'story',
      kindLabel: 'Story',
      activeMs: 5240,
      activeCapturedFrames: 157,
      errors: 0,
      configName: 'cfg_1',
      sourceFile: 'acts12.mjs',
      durationSec: 5.24,
      clipSizeMB: 7.01,
      deltaMs: 0,
      clip: 'clips/01_localhost.mp4',
      replayCmd: 'node prod/prod_full_40_run_9224.mjs --mission localhost',
    },
  ],
};

const SHOWCASE_PAGES = [
  {
    name: 'docs/index.html',
    relPath: 'docs/index.html',
    initialActiveSrcId: 'src-web',
    buttonIds: ['src-web', 'src-active', 'src-full'],
    extraIds: ['btn-v5-proof'],
    data: SAMPLE_V6B_DATA,
    defaultUrl: SAMPLE_V6B_DATA.webActiveVideoReleaseUrl,
    altButtonId: 'src-active',
    altUrl: SAMPLE_V6B_DATA.activeVideoReleaseUrl,
    thirdButtonId: 'src-full',
    thirdUrl: SAMPLE_V6B_DATA.fullVideoReleaseUrl,
    expectedClipSrc: SAMPLE_V6B_DATA.missions[0].clip,
  },
  {
    name: 'docs/archive/v1-404201.html',
    relPath: 'docs/archive/v1-404201.html',
    initialActiveSrcId: 'src-active',
    buttonIds: ['src-active', 'src-full'],
    extraIds: ['btn-pb-proof'],
    data: SAMPLE_V1_DATA,
    defaultUrl: SAMPLE_V1_DATA.activeVideoReleaseUrl,
    altButtonId: 'src-full',
    altUrl: SAMPLE_V1_DATA.fullVideoReleaseUrl,
    thirdButtonId: null,
    thirdUrl: null,
    expectedClipSrc: '../' + SAMPLE_V1_DATA.missions[0].clip,
  },
];

for (const page of SHOWCASE_PAGES) {
  test(`${page.name}: #main-video declares preload="none"`, () => {
    const absPath = path.join(REPO_ROOT, page.relPath);
    const html = fs.readFileSync(absPath, 'utf8');
    const videoTagMatch = html.match(/<video[^>]*id="main-video"[^>]*>/);
    assert.ok(videoTagMatch, `Expected <video id="main-video"> in ${page.name}`);
    assert.match(videoTagMatch[0], /\bpreload="none"/);
    assert.doesNotMatch(videoTagMatch[0], /\bpreload="metadata"/);
  });

  test(`${page.name}: setMainVideo guards missing DATA, deduplicates toggles, and pauses before switching`, async () => {
    const ctx = loadShowcasePage(page.relPath, page);

    // Clicking source buttons before DATA finishes loading must not throw or assign src.
    assert.doesNotThrow(() => ctx.elements.get(page.altButtonId).click());
    assert.equal(ctx.elements.get(page.altButtonId).classList.contains('active'), true);
    assert.equal(ctx.elements.get(page.initialActiveSrcId).classList.contains('active'), false);
    assert.equal(ctx.mainVideo.getAttribute('src'), null);
    assert.equal(ctx.mainVideo.stats().srcAssignCount, 0);
    assert.equal(ctx.mainVideo.stats().pauseCount, 0);

    // Resolving fetch initializes the default source once.
    await ctx.resolveData(page.data);
    assert.equal(ctx.mainVideo.getAttribute('src'), page.defaultUrl);
    assert.equal(ctx.elements.get(page.initialActiveSrcId).classList.contains('active'), true);
    assert.equal(ctx.elements.get(page.altButtonId).classList.contains('active'), false);
    assert.equal(ctx.mainVideo.stats().srcAssignCount, 1);
    assert.equal(ctx.mainVideo.stats().pauseCount, 1);

    // Repeated clicks on the currently active source must be a no-op.
    ctx.elements.get(page.initialActiveSrcId).click();
    ctx.elements.get(page.initialActiveSrcId).click();
    assert.equal(ctx.mainVideo.stats().srcAssignCount, 1);
    assert.equal(ctx.mainVideo.stats().pauseCount, 1);

    // Switching to another source pauses before assigning the new URL and updates active classes.
    ctx.elements.get(page.altButtonId).click();
    assert.equal(ctx.mainVideo.getAttribute('src'), page.altUrl);
    assert.equal(ctx.elements.get(page.altButtonId).classList.contains('active'), true);
    assert.equal(ctx.elements.get(page.initialActiveSrcId).classList.contains('active'), false);
    assert.equal(ctx.mainVideo.stats().srcAssignCount, 2);
    assert.equal(ctx.mainVideo.stats().pauseCount, 2);
    const eventsAfterSwitch = ctx.mainVideo.stats().events;
    assert.deepEqual(eventsAfterSwitch.slice(-2), ['pause', `src:${page.altUrl}`]);

    // Clicking the newly active source again must also be a no-op.
    ctx.elements.get(page.altButtonId).click();
    assert.equal(ctx.mainVideo.stats().srcAssignCount, 2);
    assert.equal(ctx.mainVideo.stats().pauseCount, 2);

    if (page.thirdButtonId) {
      ctx.elements.get(page.thirdButtonId).click();
      assert.equal(ctx.mainVideo.getAttribute('src'), page.thirdUrl);
      assert.equal(ctx.elements.get(page.thirdButtonId).classList.contains('active'), true);
      assert.equal(ctx.elements.get(page.altButtonId).classList.contains('active'), false);
      assert.equal(ctx.mainVideo.stats().srcAssignCount, 3);
      assert.equal(ctx.mainVideo.stats().pauseCount, 3);
    }
  });

  test(`${page.name}: #clip-modal close releases #m-video buffers, preserves copy-status cleanup, and supports reopen`, async () => {
    const ctx = loadShowcasePage(page.relPath, page);
    await ctx.resolveData(page.data);

    const grid = ctx.elements.get('grid');
    assert.equal(grid.children.length, 1, 'Expected rendered mission card');

    // Open modal via card click
    grid.children[0].click();
    assert.equal(ctx.clipModal.open, true);
    assert.equal(ctx.modalVideo.getAttribute('src'), page.expectedClipSrc);

    // Trigger modal copy status so a pending live-region timer exists
    ctx.modalCopy.click();
    await new Promise((r) => setImmediate(r));
    assert.ok(ctx.pendingTimers.size > 0, 'Expected pending copy status timer');

    // Close via #m-close (delegates to clip-modal.close())
    ctx.elements.get('m-close').click();
    assert.equal(ctx.clipModal.open, false);
    assert.equal(ctx.modalVideo.hasAttribute('src'), false);
    assert.equal(ctx.modalCopyStatus.textContent, '');
    assert.ok(ctx.clearedTimers.length > 0, 'Expected modal copy status timer to be cleared on close');
    assert.deepEqual(ctx.modalVideo.stats().events.slice(-3), ['pause', 'removeAttribute:src', 'load']);

    // Reopen modal cleanly after removeAttribute('src') + load()
    grid.children[0].click();
    assert.equal(ctx.clipModal.open, true);
    assert.equal(ctx.modalVideo.getAttribute('src'), page.expectedClipSrc);

    // Close directly via dialog.close() (simulating Escape key)
    ctx.modalCopyStatus.textContent = 'Copied command to clipboard.';
    ctx.clipModal.close();
    assert.equal(ctx.clipModal.open, false);
    assert.equal(ctx.modalVideo.hasAttribute('src'), false);
    assert.equal(ctx.modalCopyStatus.textContent, '');
    assert.deepEqual(ctx.modalVideo.stats().events.slice(-3), ['pause', 'removeAttribute:src', 'load']);
  });
}
