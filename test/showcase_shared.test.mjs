import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '..');
const shared = require(path.join(repoRoot, 'docs/showcase-shared.js'));

function createMockElement(tagName) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    tagName: tagName.toUpperCase(),
    type: '',
    className: '',
    innerHTML: '',
    textContent: '',
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    addEventListener(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },
    click() {
      for (const fn of listeners.get('click') || []) fn();
    },
  };
}

test('buildMissionCard renders a native <button type="button" class="card"> with only phrasing-content <span> children', () => {
  const mockDoc = {
    createElement: (tag) => createMockElement(tag),
  };
  let openedIdx = null;
  const mission = {
    num: 1,
    id: 'localhost',
    name: 'b36_i5_lh_wp0_flip_rp300_rn035_rl15',
    category: 'story_1_13',
    isStory: true,
    kindLabel: 'Story (Act 1-2)',
    sourceFile: 'prod/controllers/acts12_data.mjs',
    configName: 'b36_i5_lh_wp0_flip_rp300_rn035_rl15',
    activeMs: 38267,
    activeCapturedFrames: 1147,
    errors: 0,
    durationSec: 38.23,
    clipSizeMB: 6.98,
    deltaVsV1Ms: -116,
    deltaVsV5Ms: 0,
  };

  const card = shared.buildMissionCard(mission, {
    document: mockDoc,
    getCardClass: (m) => (m.deltaVsV1Ms < 0 ? 'improved' : ''),
    renderCardDelta: (m) => `<span class="delta-good">${m.deltaVsV1Ms} ms vs v1</span>`,
    onOpen: (idx) => {
      openedIdx = idx;
    },
  });

  assert.equal(card.tagName, 'BUTTON');
  assert.equal(card.type, 'button');
  assert.equal(card.className, 'card improved');
  assert.equal(/<div\b/i.test(card.innerHTML), false, 'Card button must not contain nested <div> elements');
  assert.match(card.innerHTML, /<span class="card-top">/);
  assert.match(card.innerHTML, /<span class="stat-label">active<\/span>/);
  assert.match(card.innerHTML, /-116 ms vs v1/);

  card.click();
  assert.equal(openedIdx, 0);
});

test('ensureCommandRegionAttributes enforces tabindex, role="region", and aria-label on #m-cmd', () => {
  const el = createMockElement('code');
  shared.ensureCommandRegionAttributes(el);
  assert.equal(el.getAttribute('tabindex'), '0');
  assert.equal(el.getAttribute('role'), 'region');
  assert.equal(el.getAttribute('aria-label'), 'Replay CLI command');
});

test('both docs/index.html and docs/archive/v1-404201.html load showcase-shared.js and configure accessible #m-cmd and button styles', () => {
  const pages = [
    { file: 'docs/index.html', scriptSrc: './showcase-shared.js' },
    { file: 'docs/archive/v1-404201.html', scriptSrc: '../showcase-shared.js' },
  ];

  for (const { file, scriptSrc } of pages) {
    const html = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    assert.ok(
      html.includes(`<script defer src="${scriptSrc}"></script>`),
      `${file} should load ${scriptSrc} with defer`
    );
    assert.ok(
      html.includes('window.ShowcaseShared.initShowcase'),
      `${file} should initialize via window.ShowcaseShared.initShowcase`
    );
    assert.equal(
      html.includes("document.createElement('div')"),
      false,
      `${file} should not duplicate clickable div card creation`
    );
    assert.match(
      html,
      /<code\s+id="m-cmd"\s+tabindex="0"\s+role="region"\s+aria-label="Replay CLI command"><\/code>/,
      `${file} should configure #m-cmd with tabindex="0", role="region", and aria-label="Replay CLI command"`
    );
    assert.match(html, /\.card:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
    assert.match(html, /#m-cmd:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)/);
    assert.match(html, /\.card\s*\{[^}]*font:\s*inherit;[^}]*appearance:\s*none;/);
  }
});
