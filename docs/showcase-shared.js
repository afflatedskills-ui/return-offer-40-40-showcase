/* Shared accessible mission card builder and clip modal controller
 * for Return Offer 40/40 Showcase pages (docs/index.html and docs/archive/v1-404201.html).
 *
 * Ensures WCAG 2.2 compliance across releases:
 * - SC 2.1.1 Keyboard & SC 4.1.2 Name, Role, Value (G202, G108): native <button type="button" class="card">
 *   elements with phrasing-only <span> descendants (no nested block <div> elements).
 * - SC 2.1.1 Keyboard & ARIA14: focusable #m-cmd scrollable region with tabindex="0",
 *   role="region", and aria-label="Replay CLI command".
 */
(function (root) {
  'use strict';

  function getDoc() {
    if (root && root.document) return root.document;
    if (typeof document !== 'undefined') return document;
    return null;
  }

  function getWin() {
    if (root && root.window) return root.window;
    if (typeof window !== 'undefined') return window;
    return root || null;
  }

  function fmtMs(ms) {
    return `${ms.toLocaleString()} ms (${(ms / 1000).toFixed(3)}s)`;
  }

  function missionConfigName(m) {
    return m.configName || m.name;
  }

  function missionReplayCmd(m) {
    return (
      m.replayCmd ||
      `node harness_v2/run_mission_v2_9224.mjs --mission ${m.id} --tape <path/to/${m.id}_tape.json> --tag showcase_replay`
    );
  }

  function tagClass(m) {
    if (m.isStory) return ['story', m.kindLabel];
    if (m.category === 'timed_run') return ['timed', 'Timed Run'];
    return ['side', 'Side Job'];
  }

  function prefersReducedMotion() {
    const win = getWin();
    return Boolean(
      win &&
        typeof win.matchMedia === 'function' &&
        win.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function renderTranscriptContent(container, overviewText, items) {
    const doc = getDoc();
    if (!container || !doc) return;
    container.innerHTML = '';
    const p = doc.createElement('p');
    p.textContent = overviewText;
    container.appendChild(p);
    if (items && items.length) {
      const ul = doc.createElement('ul');
      for (const [label, value] of items) {
        const li = doc.createElement('li');
        const strong = doc.createElement('strong');
        strong.textContent = `${label}: `;
        li.appendChild(strong);
        if (typeof doc.createTextNode === 'function') {
          li.appendChild(doc.createTextNode(String(value)));
        } else {
          const span = doc.createElement('span');
          span.textContent = String(value);
          li.appendChild(span);
        }
        ul.appendChild(li);
      }
      container.appendChild(ul);
    }
  }

  function ensureCommandRegion(cmdEl) {
    const doc = getDoc();
    const el = cmdEl || (doc ? doc.getElementById('m-cmd') : null);
    if (!el || typeof el.setAttribute !== 'function') return el;
    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Replay CLI command');
    return el;
  }

  function createShowcaseController(options) {
    const opts = options || {};
    const doc = getDoc();
    const helpers = {
      fmtMs,
      missionConfigName,
      missionReplayCmd,
      tagClass,
      prefersReducedMotion,
      renderTranscriptContent,
      ensureCommandRegion,
    };

    let cardEntries = [];
    let currentIdx = 0;
    let shownCountTimer = null;

    function getData() {
      return typeof opts.getData === 'function' ? opts.getData() : null;
    }

    function getFilter() {
      return typeof opts.getFilter === 'function' ? opts.getFilter() : 'all';
    }

    function resolveClipUrl(m) {
      return typeof opts.resolveClipUrl === 'function' ? opts.resolveClipUrl(m) : m.clip;
    }

    function getCardClassName(m) {
      return typeof opts.getCardClassName === 'function' ? opts.getCardClassName(m) : 'card';
    }

    function formatDeltaHtml(m) {
      return typeof opts.formatDeltaHtml === 'function' ? opts.formatDeltaHtml(m, helpers) : '';
    }

    function matchesFilter(m, filter) {
      if (typeof opts.matchesFilter === 'function') {
        return opts.matchesFilter(m, filter);
      }
      if (filter === 'story') return Boolean(m.isStory);
      if (filter === 'side_job') return m.category === 'side_job';
      if (filter === 'timed_run') return m.category === 'timed_run';
      return true;
    }

    function formatModalMeta(m) {
      if (typeof opts.formatModalMeta === 'function') {
        return opts.formatModalMeta(m, helpers);
      }
      return `
        <span>Active: <strong>${fmtMs(m.activeMs)}</strong></span>
        <span>Frames: <strong>${m.activeCapturedFrames} @ 30fps</strong></span>
        <span>Errors: <strong>${m.errors}</strong></span>
        <span>Config: <strong>${missionConfigName(m)}</strong></span>
      `;
    }

    function updateShownCount(count, { immediate = true } = {}) {
      clearTimeout(shownCountTimer);
      const el = doc ? doc.getElementById('shown-count') : null;
      if (!el) return;
      const nextText = `${count} shown`;
      const apply = () => {
        if (el.textContent !== nextText) {
          el.textContent = nextText;
        }
      };
      if (immediate) {
        apply();
      } else {
        shownCountTimer = setTimeout(apply, 300);
      }
    }

    function buildCardElement(m) {
      const cfgName = missionConfigName(m);
      const [tc, tl] = tagClass(m);
      const activeMsText = m.activeMs.toLocaleString();
      const durationText = m.durationSec.toFixed(2);
      const clipSizeText = m.clipSizeMB.toFixed(2);
      const deltaHtml = formatDeltaHtml(m);

      const el = doc.createElement('button');
      el.type = 'button';
      if (typeof el.setAttribute === 'function') {
        el.setAttribute('type', 'button');
      }
      el.className = getCardClassName(m);
      el.dataset.idx = String(m.num - 1);
      el.hidden = false;
      el.innerHTML = `
        <span class="card-top">
          <span class="card-head">
            <span class="num">#${String(m.num).padStart(2, '0')} · ${m.id}</span>
            <span class="m-title">${m.name}</span>
          </span>
          <span class="tag ${tc}">${tl}</span>
        </span>
        <span class="stats">
          <span class="stat-item"><span class="stat-label">active</span> ${activeMsText} ms</span>
          <span class="stat-item"><span class="stat-label">frames</span> ${m.activeCapturedFrames}</span>
          <span class="stat-item"><span class="stat-label">err</span> ${m.errors}</span>
        </span>
        <span class="cfg" title="${cfgName} (${m.sourceFile})">cfg: ${cfgName}</span>
        <span class="card-foot">
          <span>${durationText}s · ${clipSizeText} MB</span>
          ${deltaHtml}
        </span>
      `;
      return el;
    }

    function buildGrid() {
      const data = getData();
      const grid = doc ? doc.getElementById('grid') : null;
      if (!data || !grid) return;
      grid.innerHTML = '';
      cardEntries = [];
      const frag =
        typeof doc.createDocumentFragment === 'function' ? doc.createDocumentFragment() : grid;
      for (const m of data.missions) {
        const cfgName = missionConfigName(m);
        const searchText = `${m.num} ${m.id} ${m.name} ${cfgName} ${m.sourceFile} ${m.kindLabel}`.toLowerCase();
        const el = buildCardElement(m);
        frag.appendChild(el);
        cardEntries.push({ el, mission: m, searchText });
      }
      if (frag !== grid) {
        grid.appendChild(frag);
      }
    }

    function renderGrid({ immediateCount = true } = {}) {
      const data = getData();
      if (!data) return;
      const searchEl = doc ? doc.getElementById('search') : null;
      const q = searchEl ? searchEl.value.trim().toLowerCase() : '';
      const filter = getFilter();
      let visibleCount = 0;
      for (const entry of cardEntries) {
        const m = entry.mission;
        let matches = matchesFilter(m, filter);
        if (matches && q && !entry.searchText.includes(q)) {
          matches = false;
        }
        const shouldHide = !matches;
        if (entry.el.hidden !== shouldHide) {
          entry.el.hidden = shouldHide;
        }
        if (matches) visibleCount += 1;
      }
      updateShownCount(visibleCount, { immediate: immediateCount });
    }

    function openModal(idx) {
      const data = getData();
      if (!data || !data.missions || data.missions.length === 0 || !doc) return;
      currentIdx = (idx + data.missions.length) % data.missions.length;
      const m = data.missions[currentIdx];
      const numLabel = `#${String(m.num).padStart(2, '0')}`;
      const cfgName = missionConfigName(m);
      const clipUrl = resolveClipUrl(m);

      doc.getElementById('m-num').textContent = `${numLabel} · ${m.id} · ${m.kindLabel}`;
      doc.getElementById('m-title').textContent = m.name;

      const v = doc.getElementById('m-video');
      v.pause();
      v.setAttribute(
        'aria-label',
        `Mission ${numLabel} ${m.id} (${m.name}) — ${m.kindLabel} silent gameplay clip`
      );
      v.src = clipUrl;
      v.currentTime = 0;

      const summaryEl = doc.getElementById('m-video-transcript-summary');
      const bodyEl = doc.getElementById('m-video-transcript-body');
      if (summaryEl) {
        summaryEl.textContent = `Text alternative (silent clip): Mission ${numLabel} ${m.id} — ${m.kindLabel}, ${m.durationSec.toFixed(2)}s (${m.activeMs.toLocaleString()} ms active, ${m.errors} errors).`;
      }
      const overview =
        `Silent 30 fps prerecorded gameplay clip for Mission ${numLabel} (${m.id}), categorized as ${m.kindLabel}. ` +
        `Automated controller "${cfgName}" completes the mission in ${fmtMs(m.activeMs)} across ${m.activeCapturedFrames} captured frames (${m.durationSec.toFixed(2)}s clip duration) with ${m.errors} errors.`;
      renderTranscriptContent(bodyEl, overview, [
        ['Mission', `${numLabel} · ${m.id} (${m.kindLabel})`],
        ['Active time', fmtMs(m.activeMs)],
        ['Clip duration', `${m.durationSec.toFixed(2)}s (${m.activeCapturedFrames} frames @ 30 fps)`],
        ['Errors', String(m.errors)],
        ['Controller config', cfgName],
        ['Source file', m.sourceFile],
      ]);

      doc.getElementById('m-meta').innerHTML = formatModalMeta(m);

      const replayCmd = missionReplayCmd(m);
      const cmdEl = ensureCommandRegion(doc.getElementById('m-cmd'));
      if (cmdEl) {
        cmdEl.textContent = replayCmd;
      }

      const copyBtn = doc.getElementById('m-copy');
      if (copyBtn && typeof opts.copyText === 'function') {
        copyBtn.onclick = (e) => opts.copyText(replayCmd, e.currentTarget);
      }
      doc.getElementById('m-dl').href = clipUrl;

      const modal = doc.getElementById('clip-modal');
      if (!modal.open) modal.showModal();
      if (!prefersReducedMotion() && typeof v.play === 'function') {
        try {
          const playPromise = v.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {});
          }
        } catch {}
      }
    }

    function wireEvents() {
      if (!doc) return;
      ensureCommandRegion(doc.getElementById('m-cmd'));

      const closeBtn = doc.getElementById('m-close');
      if (closeBtn) {
        closeBtn.onclick = () => {
          const transcript = doc.getElementById('m-video-transcript');
          if (transcript) transcript.open = false;
          doc.getElementById('clip-modal').close();
        };
      }

      const prevBtn = doc.getElementById('m-prev');
      if (prevBtn) prevBtn.onclick = () => openModal(currentIdx - 1);

      const nextBtn = doc.getElementById('m-next');
      if (nextBtn) nextBtn.onclick = () => openModal(currentIdx + 1);

      const modal = doc.getElementById('clip-modal');
      if (modal) {
        modal.addEventListener('close', () => {
          const transcript = doc.getElementById('m-video-transcript');
          if (transcript) transcript.open = false;
          const modalCopyStatus = doc.getElementById('modal-copy-status');
          if (modalCopyStatus) {
            if (opts.copyStatusTimers) {
              const prevTimer = opts.copyStatusTimers.get(modalCopyStatus);
              if (prevTimer) {
                clearTimeout(prevTimer);
                opts.copyStatusTimers.delete(modalCopyStatus);
              }
            }
            modalCopyStatus.textContent = '';
          }
          const v = doc.getElementById('m-video');
          v.pause();
          v.removeAttribute('src');
          v.load();
        });
      }

      const gridEl = doc.getElementById('grid');
      if (gridEl) {
        gridEl.addEventListener('click', (event) => {
          if (!getData() || !event || !event.target || typeof event.target.closest !== 'function') {
            return;
          }
          const card = event.target.closest('.card');
          if (!card || !gridEl.contains(card)) return;
          const idx = Number(card.dataset.idx);
          if (Number.isInteger(idx)) openModal(idx);
        });
      }
    }

    wireEvents();

    return {
      buildCardElement,
      buildGrid,
      renderGrid,
      openModal,
      updateShownCount,
      ensureCommandRegion,
      getCurrentIdx: () => currentIdx,
    };
  }

  const api = {
    fmtMs,
    missionConfigName,
    missionReplayCmd,
    tagClass,
    prefersReducedMotion,
    renderTranscriptContent,
    ensureCommandRegion,
    createShowcaseController,
  };

  if (root) {
    root.ShowcaseShared = api;
    if (root.window && root.window !== root) {
      root.window.ShowcaseShared = api;
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
