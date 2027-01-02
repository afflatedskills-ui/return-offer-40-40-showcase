/* Shared accessibility helpers for Return Offer 40/40 Showcase pages */
(function (global) {
  'use strict';

  const boundButtons = new WeakSet();
  const boundSkipLinks = new WeakSet();
  const observedHeaders = new WeakSet();
  const boundResizeTargets = new WeakSet();
  const boundFontDocs = new WeakSet();

  function toElementList(selectorOrElements, root) {
    const scope = root || global.document;
    if (!selectorOrElements) return [];
    if (typeof selectorOrElements === 'string') {
      return scope ? Array.from(scope.querySelectorAll(selectorOrElements)) : [];
    }
    if (Array.isArray(selectorOrElements)) {
      return selectorOrElements.filter(Boolean);
    }
    if (typeof selectorOrElements.length === 'number') {
      return Array.from(selectorOrElements).filter(Boolean);
    }
    return [];
  }

  function syncPressedGroup(selectorOrElements, activeButton, root) {
    const buttons = toElementList(selectorOrElements, root);
    if (buttons.length === 0) return buttons;

    let selected = activeButton || null;
    if (!selected) {
      selected =
        buttons.find((btn) => btn.classList && btn.classList.contains('active')) ||
        buttons.find((btn) => btn.getAttribute && btn.getAttribute('aria-pressed') === 'true') ||
        null;
    }

    buttons.forEach((btn) => {
      const isSelected = selected ? btn === selected : false;
      if (activeButton && btn.classList) {
        btn.classList.toggle('active', isSelected);
      }
      if (btn.setAttribute) {
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      }
    });

    return buttons;
  }

  function bindToggleGroup(selectorOrElements, options) {
    const opts = options || {};
    const buttons = toElementList(selectorOrElements, opts.root);
    if (buttons.length === 0) return buttons;

    syncPressedGroup(buttons, null, opts.root);

    buttons.forEach((btn) => {
      if (boundButtons.has(btn)) return;
      boundButtons.add(btn);
      btn.addEventListener('click', () => {
        syncPressedGroup(buttons, btn, opts.root);
        if (typeof opts.onSelect === 'function') {
          opts.onSelect(btn);
        }
      });
    });

    return buttons;
  }

  function normalizePathname(pathname) {
    if (!pathname) return '/';
    let normalized = pathname.replace(/\/index\.html$/i, '/');
    if (normalized.length > 1 && normalized.endsWith('/')) {
      normalized = normalized.slice(0, -1);
    }
    return normalized || '/';
  }

  function syncCurrentNav(root) {
    const doc = root || global.document;
    const loc = global.location;
    if (!doc || !loc || !loc.href) return null;

    let currentUrl;
    try {
      currentUrl = new URL(loc.href);
    } catch {
      return null;
    }
    const currentPath = normalizePathname(currentUrl.pathname);

    let matchedLink = null;
    const navs = Array.from(doc.querySelectorAll('nav'));
    navs.forEach((nav) => {
      const links = Array.from(nav.querySelectorAll('a[href]'));
      let navMatch = null;

      links.forEach((link) => {
        const rawHref = link.getAttribute('href');
        if (!rawHref || rawHref.startsWith('#')) return;
        let resolved;
        try {
          resolved = new URL(rawHref, currentUrl.href);
        } catch {
          return;
        }
        if (resolved.origin !== currentUrl.origin) return;
        if (normalizePathname(resolved.pathname) === currentPath) {
          navMatch = link;
        }
      });

      if (navMatch) {
        matchedLink = navMatch;
        links.forEach((link) => {
          if (link === navMatch) {
            link.setAttribute('aria-current', 'page');
            if (link.classList) link.classList.add('active');
          } else {
            if (link.getAttribute('aria-current') === 'page') {
              link.removeAttribute('aria-current');
            }
          }
        });
      }
    });

    return matchedLink;
  }

  function ensureDialogLabel(dialog) {
    const doc = global.document;
    const modal = dialog || (doc ? doc.getElementById('clip-modal') : null);
    if (!modal) return false;

    const title = modal.querySelector('#m-title') || (doc ? doc.getElementById('m-title') : null);
    if (!title) return false;

    if (modal.getAttribute('aria-labelledby') !== 'm-title') {
      modal.setAttribute('aria-labelledby', 'm-title');
    }
    return true;
  }

  function setupSkipLink(root) {
    const doc = root || global.document;
    if (!doc) return;

    const skipLinks = Array.from(doc.querySelectorAll('.skip-link[href^="#"]'));
    skipLinks.forEach((link) => {
      if (boundSkipLinks.has(link)) return;
      boundSkipLinks.add(link);
      link.addEventListener('click', () => {
        const targetId = link.getAttribute('href').slice(1);
        if (!targetId) return;
        const target = doc.getElementById(targetId);
        if (!target) return;
        if (!target.hasAttribute('tabindex')) {
          target.setAttribute('tabindex', '-1');
        }
        target.focus();
      });
    });
  }

  function getVideoSourceButtons(root) {
    const doc = root || global.document;
    if (!doc) return [];
    const byData = Array.from(doc.querySelectorAll('[data-video-source]'));
    if (byData.length > 0) return byData;
    return ['#src-web', '#src-active', '#src-full']
      .map((sel) => doc.querySelector(sel))
      .filter(Boolean);
  }

  function syncHeaderScrollPadding(root) {
    const doc = root || global.document;
    if (!doc || typeof doc.querySelector !== 'function') return null;

    const docEl = doc.documentElement || (global.document ? global.document.documentElement : null);
    if (!docEl || !docEl.style || typeof docEl.style.setProperty !== 'function') return null;

    const header = doc.querySelector('.site-header');
    if (!header) return null;

    if (typeof global.getComputedStyle !== 'function') return null;
    const computed = global.getComputedStyle(header);
    const position = computed ? computed.position : '';

    if (position === 'sticky' || position === 'fixed') {
      const rect = typeof header.getBoundingClientRect === 'function' ? header.getBoundingClientRect() : null;
      const rawHeight = rect && typeof rect.height === 'number' ? rect.height : NaN;
      if (!Number.isFinite(rawHeight)) return null;
      const heightPx = `${Math.max(0, Math.ceil(rawHeight))}px`;
      docEl.style.setProperty('--site-header-height', heightPx);
      return heightPx;
    }

    docEl.style.setProperty('--site-header-height', '0px');
    return '0px';
  }

  function observeHeaderScrollPadding(root) {
    const doc = root || global.document;
    if (!doc || typeof doc.querySelector !== 'function') return;

    const header = doc.querySelector('.site-header');
    if (header && !observedHeaders.has(header) && typeof global.ResizeObserver === 'function') {
      observedHeaders.add(header);
      const observer = new global.ResizeObserver(() => {
        syncHeaderScrollPadding(doc);
      });
      if (observer && typeof observer.observe === 'function') {
        observer.observe(header);
      }
    }

    if (typeof global.addEventListener === 'function' && !boundResizeTargets.has(global)) {
      boundResizeTargets.add(global);
      global.addEventListener('resize', () => {
        syncHeaderScrollPadding(doc);
      });
    }

    if (
      doc.fonts &&
      doc.fonts.ready &&
      typeof doc.fonts.ready.then === 'function' &&
      !boundFontDocs.has(doc)
    ) {
      boundFontDocs.add(doc);
      doc.fonts.ready.then(
        () => {
          syncHeaderScrollPadding(doc);
        },
        () => {}
      );
    }
  }

  function init(root) {
    const doc = root || global.document;
    if (!doc) return;

    syncCurrentNav(doc);
    ensureDialogLabel(doc.getElementById ? doc.getElementById('clip-modal') : null);
    setupSkipLink(doc);
    bindToggleGroup('[data-filter]', { root: doc });
    bindToggleGroup(getVideoSourceButtons(doc), { root: doc });
    syncHeaderScrollPadding(doc);
    observeHeaderScrollPadding(doc);
  }

  const api = {
    syncPressedGroup,
    bindToggleGroup,
    syncCurrentNav,
    ensureDialogLabel,
    setupSkipLink,
    getVideoSourceButtons,
    normalizePathname,
    syncHeaderScrollPadding,
    init,
  };

  global.ShowcaseA11y = api;

  if (global.document) {
    if (global.document.readyState === 'loading') {
      global.document.addEventListener('DOMContentLoaded', () => init(global.document));
    } else {
      init(global.document);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
