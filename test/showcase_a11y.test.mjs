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
    cssHref: './shared/showcase-a11y.css',
    jsSrc: './shared/showcase-a11y.js',
    activeNavHref: './index.html',
    hasModal: true,
    hasVideoToggles: true,
  },
  {
    name: 'docs/archive/v5-402702.html',
    file: path.join(DOCS_DIR, 'archive', 'v5-402702.html'),
    cssHref: '../shared/showcase-a11y.css',
    jsSrc: '../shared/showcase-a11y.js',
    activeNavHref: './v5-402702.html',
    hasModal: false,
    hasVideoToggles: false,
  },
  {
    name: 'docs/archive/v1-404201.html',
    file: path.join(DOCS_DIR, 'archive', 'v1-404201.html'),
    cssHref: '../shared/showcase-a11y.css',
    jsSrc: '../shared/showcase-a11y.js',
    activeNavHref: './v1-404201.html',
    hasModal: true,
    hasVideoToggles: true,
  },
];

test('shared accessibility CSS and JS assets exist and define expected contracts', () => {
  const cssPath = path.join(DOCS_DIR, 'shared', 'showcase-a11y.css');
  const jsPath = path.join(DOCS_DIR, 'shared', 'showcase-a11y.js');

  assert.equal(fs.existsSync(cssPath), true, 'docs/shared/showcase-a11y.css must exist');
  assert.equal(fs.existsSync(jsPath), true, 'docs/shared/showcase-a11y.js must exist');

  const css = fs.readFileSync(cssPath, 'utf8');
  assert.match(css, /\.skip-link\b/);
  assert.match(css, /\.skip-link:focus/);
  assert.match(css, /\.sr-only\b/);
  assert.match(css, /\.panel-head\b/);
  assert.match(css, /#m-title\b/);
  assert.match(css, /--site-header-height:\s*72px/);
  assert.match(css, /--focus-scroll-clearance:\s*16px/);
  assert.match(
    css,
    /html\s*\{[^}]*scroll-padding-top:\s*calc\(var\(--site-header-height,\s*72px\)\s*\+\s*var\(--focus-scroll-clearance,\s*16px\)\)/s
  );
  assert.match(css, /\.site-header\s+\.topbar\s*\{[^}]*position:\s*static;/s);
  assert.match(
    css,
    /@media\s*\(max-width:\s*768px\),\s*\(max-height:\s*500px\)\s*\{[\s\S]*html\s*\{[^}]*scroll-padding-top:\s*16px;[\s\S]*\.site-header\s*\{[^}]*position:\s*static;/s
  );
  assert.match(
    css,
    /\.cmd-box code:focus-visible,\s*#m-cmd:focus-visible,\s*\.table-wrap:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent,\s*#38bdf8\);[^}]*outline-offset:\s*2px;/s
  );

  const js = fs.readFileSync(jsPath, 'utf8');
  assert.match(js, /syncPressedGroup/);
  assert.match(js, /syncCurrentNav/);
  assert.match(js, /ensureDialogLabel/);
  assert.match(js, /syncHeaderScrollPadding/);
  assert.match(js, /syncScrollableRegions/);
});

for (const page of PAGES) {
  test(`${page.name} links shared a11y assets and declares static semantic landmarks & ARIA states`, () => {
    const html = fs.readFileSync(page.file, 'utf8');

    // Relative links to shared assets
    assert.ok(
      html.includes(`<link rel="stylesheet" href="${page.cssHref}" />`),
      `${page.name} must link ${page.cssHref}`
    );
    assert.ok(
      html.includes(`<script src="${page.jsSrc}"></script>`),
      `${page.name} must include ${page.jsSrc}`
    );

    // Skip link targeting #main-content and <header> wrapping .topbar
    assert.match(html, /<header[^>]*class="site-header"[^>]*>[\s\S]*<a[^>]*class="skip-link"[^>]*href="#main-content"[^>]*>/);
    assert.match(html, /<header[^>]*class="site-header"[^>]*>[\s\S]*<div class="topbar">/);

    // Single <main id="main-content"> and <footer> landmark
    const mainMatches = html.match(/<main\b[^>]*id="main-content"[^>]*>/g) || [];
    assert.equal(mainMatches.length, 1, `${page.name} must have exactly one <main id="main-content">`);
    assert.match(html, /<\/main>\s*<footer>/);

    // <nav aria-label="Archive navigation"> with aria-current="page" on active page link
    assert.match(html, /<nav\b[^>]*aria-label="Archive navigation"[^>]*>/);
    assert.ok(
      html.includes(`aria-current="page" href="${page.activeNavHref}"`),
      `${page.name} must mark ${page.activeNavHref} with aria-current="page"`
    );

    // Explicit <label for="search" class="sr-only">
    assert.match(html, /<label\b[^>]*for="search"[^>]*class="sr-only"[^>]*>/);
    assert.match(html, /<input\b[^>]*id="search"[^>]*type="search"/);

    // All [data-filter] buttons have static aria-pressed
    const filterBtns = html.match(/<button\b[^>]*data-filter="[^"]+"[^>]*>/g) || [];
    assert.ok(filterBtns.length >= 4, `${page.name} must have filter buttons`);
    for (const btn of filterBtns) {
      assert.match(btn, /aria-pressed="(true|false)"/, `Filter button missing aria-pressed: ${btn}`);
    }

    // No <h2> element contains interactive <button> controls
    const h2Blocks = html.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/g) || [];
    assert.ok(h2Blocks.length > 0, `${page.name} must contain <h2> headings`);
    for (const h2 of h2Blocks) {
      assert.doesNotMatch(h2, /<button\b/, `${page.name} must not nest <button> inside <h2>: ${h2}`);
    }

    // Existing live region preserved
    assert.match(html, /id="shown-count"[^>]*role="status"[^>]*aria-live="polite"/);

    if (page.hasVideoToggles) {
      const videoBtns = html.match(/<button\b[^>]*data-video-source="[^"]+"[^>]*>/g) || [];
      assert.ok(videoBtns.length >= 2, `${page.name} must have video source toggle buttons`);
      for (const btn of videoBtns) {
        assert.match(btn, /aria-pressed="(true|false)"/, `Video toggle button missing aria-pressed: ${btn}`);
      }
    }

    if (page.hasModal) {
      assert.match(html, /<dialog\b[^>]*id="clip-modal"[^>]*aria-labelledby="m-title"[^>]*>/);
      assert.match(html, /<h2\b[^>]*id="m-title"[^>]*><\/h2>/);
      assert.doesNotMatch(html, /<strong\b[^>]*id="m-title"/);
      assert.match(html, /id="copy-status"[^>]*role="status"[^>]*aria-live="polite"/);
      assert.match(html, /id="modal-copy-status"[^>]*role="status"[^>]*aria-live="polite"/);

      // Every .cmd-box code element has static tabindex="0", role="region", and a distinct aria-label
      const cmdBoxMatches = [...html.matchAll(/<div class="cmd-box">\s*(<code\b[^>]*>)/g)];
      assert.ok(cmdBoxMatches.length >= 3, `${page.name} must have page-level and modal .cmd-box code elements`);
      const cmdLabels = new Set();
      for (const [, codeTag] of cmdBoxMatches) {
        assert.match(codeTag, /\btabindex="0"/, `${page.name} .cmd-box code missing tabindex="0": ${codeTag}`);
        assert.match(codeTag, /\brole="region"/, `${page.name} .cmd-box code missing role="region": ${codeTag}`);
        const labelMatch = codeTag.match(/\baria-label="([^"]+)"/);
        assert.ok(labelMatch && labelMatch[1].trim().length > 0, `${page.name} .cmd-box code missing aria-label: ${codeTag}`);
        assert.equal(cmdLabels.has(labelMatch[1]), false, `${page.name} duplicate .cmd-box code aria-label: ${labelMatch[1]}`);
        cmdLabels.add(labelMatch[1]);
      }
    } else {
      // Archive v5 .table-wrap declares tabindex="0", role="region", and descriptive aria-label
      const tableWrapMatch = html.match(/<div\b[^>]*class="table-wrap"[^>]*>/);
      assert.ok(tableWrapMatch, `${page.name} must contain <div class="table-wrap">`);
      assert.match(tableWrapMatch[0], /\btabindex="0"/);
      assert.match(tableWrapMatch[0], /\brole="region"/);
      const labelMatch = tableWrapMatch[0].match(/\baria-label="([^"]+)"/);
      assert.ok(labelMatch && labelMatch[1].trim().length > 0, `${page.name} .table-wrap missing descriptive aria-label`);
    }
  });
}

test('docs/shared/showcase-a11y.js synchronizes aria-pressed, aria-current, and dialog aria-labelledby', () => {
  const jsSource = fs.readFileSync(path.join(DOCS_DIR, 'shared', 'showcase-a11y.js'), 'utf8');

  function makeElement(tag, attrs = {}, classes = []) {
    const classSet = new Set(classes);
    const attrMap = new Map(Object.entries(attrs));
    const listeners = new Map();
    return {
      tagName: tag.toUpperCase(),
      classList: {
        contains: (c) => classSet.has(c),
        add: (c) => classSet.add(c),
        remove: (c) => classSet.delete(c),
        toggle: (c, force) => {
          const next = force === undefined ? !classSet.has(c) : Boolean(force);
          if (next) classSet.add(c);
          else classSet.delete(c);
          return next;
        },
      },
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      setAttribute: (k, v) => attrMap.set(k, String(v)),
      removeAttribute: (k) => attrMap.delete(k),
      hasAttribute: (k) => attrMap.has(k),
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click: () => {
        for (const fn of listeners.get('click') || []) fn();
      },
      focused: false,
      focus() {
        this.focused = true;
      },
      querySelector: () => null,
      querySelectorAll: () => [],
    };
  }

  const filterAll = makeElement('button', { 'data-filter': 'all' }, ['btn', 'active']);
  const filterStory = makeElement('button', { 'data-filter': 'story' }, ['btn']);
  const vidWeb = makeElement('button', { id: 'src-web', 'data-video-source': 'web' }, ['btn', 'active']);
  const vidFull = makeElement('button', { id: 'src-full', 'data-video-source': 'full' }, ['btn']);

  const linkHome = makeElement('a', { href: './index.html' });
  const linkV5 = makeElement('a', { href: './archive/v5-402702.html', 'aria-current': 'page' });
  const nav = makeElement('nav');
  nav.querySelectorAll = (sel) => (sel === 'a[href]' ? [linkHome, linkV5] : []);

  const titleEl = makeElement('h2', { id: 'm-title' });
  const modal = makeElement('dialog', { id: 'clip-modal' });
  modal.querySelector = (sel) => (sel === '#m-title' ? titleEl : null);

  const mainEl = makeElement('main', { id: 'main-content' });
  const skipLink = makeElement('a', { href: '#main-content' }, ['skip-link']);

  const mockDocument = {
    readyState: 'complete',
    querySelectorAll: (sel) => {
      if (sel === '[data-filter]') return [filterAll, filterStory];
      if (sel === '[data-video-source]') return [vidWeb, vidFull];
      if (sel === 'nav') return [nav];
      if (sel === '.skip-link[href^="#"]') return [skipLink];
      return [];
    },
    querySelector: (sel) => {
      if (sel === '#src-web') return vidWeb;
      if (sel === '#src-full') return vidFull;
      return null;
    },
    getElementById: (id) => {
      if (id === 'clip-modal') return modal;
      if (id === 'm-title') return titleEl;
      if (id === 'main-content') return mainEl;
      return null;
    },
    addEventListener: () => {},
  };

  const sandbox = {
    window: null,
    document: mockDocument,
    location: { href: 'https://example.test/return-offer-40-40-showcase/' },
    URL,
    WeakSet,
  };
  sandbox.window = sandbox;

  vm.runInNewContext(jsSource, sandbox);

  assert.ok(sandbox.ShowcaseA11y, 'window.ShowcaseA11y should be defined');

  // Initial sync
  assert.equal(filterAll.getAttribute('aria-pressed'), 'true');
  assert.equal(filterStory.getAttribute('aria-pressed'), 'false');
  assert.equal(vidWeb.getAttribute('aria-pressed'), 'true');
  assert.equal(vidFull.getAttribute('aria-pressed'), 'false');

  // Nav aria-current="page" synced to normalized root / === ./index.html
  assert.equal(linkHome.getAttribute('aria-current'), 'page');
  assert.equal(linkV5.getAttribute('aria-current'), null);

  // Dialog aria-labelledby verified
  assert.equal(modal.getAttribute('aria-labelledby'), 'm-title');

  // Click filter toggles .active and aria-pressed
  filterStory.click();
  assert.equal(filterStory.classList.contains('active'), true);
  assert.equal(filterStory.getAttribute('aria-pressed'), 'true');
  assert.equal(filterAll.classList.contains('active'), false);
  assert.equal(filterAll.getAttribute('aria-pressed'), 'false');

  // Click video source toggles .active and aria-pressed
  vidFull.click();
  assert.equal(vidFull.classList.contains('active'), true);
  assert.equal(vidFull.getAttribute('aria-pressed'), 'true');
  assert.equal(vidWeb.classList.contains('active'), false);
  assert.equal(vidWeb.getAttribute('aria-pressed'), 'false');

  // Skip link moves focus to #main-content
  skipLink.click();
  assert.equal(mainEl.getAttribute('tabindex'), '-1');
  assert.equal(mainEl.focused, true);
});

test('ShowcaseA11y.syncHeaderScrollPadding syncs --site-header-height for sticky/fixed/static headers and reacts to ResizeObserver, resize, and fonts.ready', async () => {
  const jsSource = fs.readFileSync(path.join(DOCS_DIR, 'shared', 'showcase-a11y.js'), 'utf8');

  let headerPosition = 'sticky';
  let headerHeight = 53.8;
  const styleProps = new Map();
  let resizeObserverCallback = null;
  let observedTarget = null;
  const windowListeners = new Map();
  let resolveFontsReady;
  const fontsReady = new Promise((resolve) => {
    resolveFontsReady = resolve;
  });

  const headerEl = {
    tagName: 'HEADER',
    getBoundingClientRect: () => ({ height: headerHeight }),
  };

  const mockDocument = {
    readyState: 'complete',
    documentElement: {
      style: {
        setProperty: (prop, val) => styleProps.set(prop, val),
      },
    },
    fonts: { ready: fontsReady },
    querySelectorAll: () => [],
    querySelector: (sel) => (sel === '.site-header' ? headerEl : null),
    getElementById: () => null,
    addEventListener: () => {},
  };

  class MockResizeObserver {
    constructor(cb) {
      resizeObserverCallback = cb;
    }
    observe(target) {
      observedTarget = target;
    }
  }

  const sandbox = {
    window: null,
    document: mockDocument,
    location: { href: 'https://example.test/return-offer-40-40-showcase/' },
    URL,
    WeakSet,
    ResizeObserver: MockResizeObserver,
    getComputedStyle: (el) => (el === headerEl ? { position: headerPosition } : { position: 'static' }),
    addEventListener: (type, fn) => {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
  };
  sandbox.window = sandbox;

  vm.runInNewContext(jsSource, sandbox);

  assert.equal(typeof sandbox.ShowcaseA11y.syncHeaderScrollPadding, 'function');
  assert.equal(observedTarget, headerEl, 'ResizeObserver should observe .site-header');
  assert.equal(styleProps.get('--site-header-height'), '54px');

  // ResizeObserver callback updates height when header wraps to 2 rows
  headerHeight = 96.2;
  resizeObserverCallback();
  assert.equal(styleProps.get('--site-header-height'), '97px');

  // Fixed position also syncs measured height
  headerPosition = 'fixed';
  headerHeight = 64;
  assert.equal(sandbox.ShowcaseA11y.syncHeaderScrollPadding(mockDocument), '64px');
  assert.equal(styleProps.get('--site-header-height'), '64px');

  // Static position resets --site-header-height to 0px on window resize
  headerPosition = 'static';
  for (const fn of windowListeners.get('resize') || []) fn();
  assert.equal(styleProps.get('--site-header-height'), '0px');

  // document.fonts.ready refreshes height after web fonts settle
  headerPosition = 'sticky';
  headerHeight = 72;
  resolveFontsReady();
  await fontsReady;
  await new Promise((r) => setImmediate(r));
  assert.equal(styleProps.get('--site-header-height'), '72px');
});

test('ShowcaseA11y.syncHeaderScrollPadding handles missing .site-header, ResizeObserver, and getComputedStyle safely', () => {
  const jsSource = fs.readFileSync(path.join(DOCS_DIR, 'shared', 'showcase-a11y.js'), 'utf8');

  const styleProps = new Map();
  const mockDocument = {
    readyState: 'complete',
    documentElement: {
      style: {
        setProperty: (prop, val) => styleProps.set(prop, val),
      },
    },
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null,
    addEventListener: () => {},
  };

  const sandbox = {
    window: null,
    document: mockDocument,
    location: { href: 'https://example.test/' },
    URL,
    WeakSet,
  };
  sandbox.window = sandbox;

  assert.doesNotThrow(() => vm.runInNewContext(jsSource, sandbox));
  assert.equal(sandbox.ShowcaseA11y.syncHeaderScrollPadding(mockDocument), null);
  assert.equal(styleProps.has('--site-header-height'), false);
});

test('ShowcaseA11y.syncScrollableRegions ensures keyboard focusability and labels on overflowing regions and reacts to resize', async () => {
  const jsSource = fs.readFileSync(path.join(DOCS_DIR, 'shared', 'showcase-a11y.js'), 'utf8');

  function makeScrollableEl(tag, attrs = {}, classes = [], dims = { scrollWidth: 160, clientWidth: 160 }) {
    const attrMap = new Map(Object.entries(attrs));
    const classSet = new Set(classes);
    return {
      id: attrs.id || '',
      tagName: tag.toUpperCase(),
      scrollWidth: dims.scrollWidth,
      clientWidth: dims.clientWidth,
      classList: {
        contains: (c) => classSet.has(c),
      },
      matches: (sel) => (sel === '.table-wrap' ? classSet.has('table-wrap') : false),
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      setAttribute: (k, v) => attrMap.set(k, String(v)),
      removeAttribute: (k) => attrMap.delete(k),
      hasAttribute: (k) => attrMap.has(k),
    };
  }

  // 1. Statically configured CLI box (should keep its attributes even when not overflowing)
  const staticCmd = makeScrollableEl(
    'code',
    { tabindex: '0', role: 'region', 'aria-label': 'Full 40-mission v6b runner CLI command' },
    [],
    { scrollWidth: 160, clientWidth: 320 }
  );
  // 2. Dynamic CLI box without attributes, initially overflowing
  const dynamicCmd = makeScrollableEl('code', {}, [], { scrollWidth: 253, clientWidth: 160 });
  // 3. Dynamic table wrapper without attributes, initially not overflowing
  const dynamicTable = makeScrollableEl('div', {}, ['table-wrap'], { scrollWidth: 400, clientWidth: 600 });

  const observedTargets = [];
  let resizeObserverCallback = null;
  const windowListeners = new Map();
  let resolveFontsReady;
  const fontsReady = new Promise((resolve) => {
    resolveFontsReady = resolve;
  });

  class MockResizeObserver {
    constructor(cb) {
      resizeObserverCallback = cb;
    }
    observe(target) {
      observedTargets.push(target);
    }
  }

  const mockDocument = {
    readyState: 'complete',
    fonts: { ready: fontsReady },
    querySelectorAll: (sel) => (sel === '.cmd-box code, .table-wrap' ? [staticCmd, dynamicCmd, dynamicTable] : []),
    querySelector: () => null,
    getElementById: () => null,
    addEventListener: () => {},
  };

  const sandbox = {
    window: null,
    document: mockDocument,
    location: { href: 'https://example.test/return-offer-40-40-showcase/' },
    URL,
    WeakSet,
    ResizeObserver: MockResizeObserver,
    addEventListener: (type, fn) => {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
  };
  sandbox.window = sandbox;

  vm.runInNewContext(jsSource, sandbox);

  assert.equal(typeof sandbox.ShowcaseA11y.syncScrollableRegions, 'function');
  assert.deepEqual(observedTargets, [staticCmd, dynamicCmd, dynamicTable]);

  // Static CLI box preserves declarative attributes even when not overflowing
  assert.equal(staticCmd.getAttribute('tabindex'), '0');
  assert.equal(staticCmd.getAttribute('role'), 'region');
  assert.equal(staticCmd.getAttribute('aria-label'), 'Full 40-mission v6b runner CLI command');

  // Overflowing dynamic CLI box receives tabindex, role, and fallback aria-label
  assert.equal(dynamicCmd.getAttribute('tabindex'), '0');
  assert.equal(dynamicCmd.getAttribute('role'), 'region');
  assert.equal(dynamicCmd.getAttribute('aria-label'), 'CLI command');

  // Non-overflowing dynamic table wrapper skips unnecessary dynamic tab stop
  assert.equal(dynamicTable.getAttribute('tabindex'), null);

  // Resize narrower: table overflows and receives tabindex, role, and table fallback label
  dynamicTable.scrollWidth = 1016;
  dynamicTable.clientWidth = 236;
  resizeObserverCallback();
  assert.equal(dynamicTable.getAttribute('tabindex'), '0');
  assert.equal(dynamicTable.getAttribute('role'), 'region');
  assert.equal(dynamicTable.getAttribute('aria-label'), 'Scrollable data table');

  // Resize wider via window resize: dynamically added tabindex is removed on non-overflowing regions,
  // while statically declared tabindex on staticCmd stays intact
  dynamicCmd.scrollWidth = 200;
  dynamicCmd.clientWidth = 400;
  for (const fn of windowListeners.get('resize') || []) fn();
  assert.equal(dynamicCmd.getAttribute('tabindex'), null);
  assert.equal(staticCmd.getAttribute('tabindex'), '0');

  // fonts.ready re-syncs when font metrics cause overflow
  dynamicCmd.scrollWidth = 420;
  dynamicCmd.clientWidth = 400;
  resolveFontsReady();
  await fontsReady;
  await new Promise((r) => setImmediate(r));
  assert.equal(dynamicCmd.getAttribute('tabindex'), '0');
});
