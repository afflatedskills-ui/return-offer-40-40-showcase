(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ShowcaseShared = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtMs(ms) {
    return `${ms.toLocaleString()} ms (${(ms / 1000).toFixed(3)}s)`;
  }

  function tagClass(m) {
    if (m.isStory) return ['story', m.kindLabel];
    if (m.category === 'timed_run') return ['timed', 'Timed Run'];
    return ['side', 'Side Job'];
  }

  function defaultMatchesFilter(m, filter) {
    if (filter === 'story' && !m.isStory) return false;
    if (filter === 'side_job' && m.category !== 'side_job') return false;
    if (filter === 'timed_run' && m.category !== 'timed_run') return false;
    return true;
  }

  function defaultReplayCmd(m) {
    return m.replayCmd || `node harness_v2/run_mission_v2_9224.mjs --mission ${m.id} --tape <path/to/${m.id}_tape.json> --tag showcase_replay`;
  }

  function prefersReducedMotion() {
    return Boolean(
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function renderTranscriptContent(container, overviewText, items, doc) {
    const d = doc || document;
    if (!container) return;
    container.innerHTML = '';
    const p = d.createElement('p');
    p.textContent = overviewText;
    container.appendChild(p);
    if (items && items.length) {
      const ul = d.createElement('ul');
      for (const [label, value] of items) {
        const li = d.createElement('li');
        const strong = d.createElement('strong');
        strong.textContent = `${label}: `;
        li.appendChild(strong);
        if (typeof d.createTextNode === 'function') {
          li.appendChild(d.createTextNode(String(value)));
        } else {
          const span = d.createElement('span');
          span.textContent = String(value);
          li.appendChild(span);
        }
        ul.appendChild(li);
      }
      container.appendChild(ul);
    }
  }

  function ensureCommandRegionAttributes(cmdEl) {
    if (!cmdEl) return;
    cmdEl.setAttribute('tabindex', '0');
    cmdEl.setAttribute('role', 'region');
    cmdEl.setAttribute('aria-label', 'Replay CLI command');
  }

  function buildMissionCard(m, options = {}) {
    const doc = options.document || document;
    const getCardClass = options.getCardClass || (() => '');
    const getConfigName = options.getConfigName || ((mission) => mission.configName || mission.name || '');
    const renderCardDelta = options.renderCardDelta || (() => '');
    const onOpen = options.onOpen;

    const [tc, tl] = tagClass(m);
    const extraClass = String(getCardClass(m) || '').trim();
    const configName = getConfigName(m);
    const deltaHtml = renderCardDelta(m) || '';

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = extraClass ? `card ${extraClass}` : 'card';
    if (btn.dataset) {
      btn.dataset.idx = String(m.num - 1);
    } else if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('data-idx', String(m.num - 1));
    }
    btn.innerHTML = `
      <span class="card-top">
        <span class="card-head">
          <span class="num">#${String(m.num).padStart(2, '0')} · ${escapeHtml(m.id)}</span>
          <span class="m-title">${escapeHtml(m.name)}</span>
        </span>
        <span class="tag ${escapeHtml(tc)}">${escapeHtml(tl)}</span>
      </span>
      <span class="stats">
        <span class="stat-item"><span class="stat-label">active</span> ${m.activeMs.toLocaleString()} ms</span>
        <span class="stat-item"><span class="stat-label">frames</span> ${escapeHtml(m.activeCapturedFrames)}</span>
        <span class="stat-item"><span class="stat-label">err</span> ${escapeHtml(m.errors)}</span>
      </span>
      <span class="cfg" title="${escapeHtml(configName)} (${escapeHtml(m.sourceFile)})">cfg: ${escapeHtml(configName)}</span>
      <span class="card-foot">
        <span>${m.durationSec.toFixed(2)}s · ${m.clipSizeMB.toFixed(2)} MB</span>
        ${deltaHtml}
      </span>
    `;

    if (typeof onOpen === 'function') {
      btn.addEventListener('click', () => onOpen(m.num - 1, m, btn));
    }

    return btn;
  }

  function initShowcase(options = {}) {
    const doc = options.document || document;
    const matchesFilter = options.matchesFilter || defaultMatchesFilter;
    const getCardClass = options.getCardClass || (() => '');
    const getConfigName = options.getConfigName || ((m) => m.configName || m.name || '');
    const renderCardDelta = options.renderCardDelta || (() => '');
    const getClipUrl = options.getClipUrl || ((m) => m.clip);
    const getReplayCmd = options.getReplayCmd || defaultReplayCmd;
    const renderModalMeta = options.renderModalMeta || (() => '');

    let data = null;
    let cardEntries = [];
    let currentFilter = 'all';
    let currentIdx = 0;
    let shownCountTimer = null;
    let lastFocusedEl = null;
    const copyStatusTimers = new WeakMap();
    const copyBtnTimers = new WeakMap();

    const modalEl = doc.getElementById('clip-modal');
    const cmdEl = doc.getElementById('m-cmd');
    const videoEl = doc.getElementById('m-video');
    const closeBtn = doc.getElementById('m-close');
    const prevBtn = doc.getElementById('m-prev');
    const nextBtn = doc.getElementById('m-next');
    const copyModalBtn = doc.getElementById('m-copy');
    const searchEl = doc.getElementById('search');
    const gridEl = doc.getElementById('grid');

    ensureCommandRegionAttributes(cmdEl);

    function updateShownCount(count, { immediate = true } = {}) {
      clearTimeout(shownCountTimer);
      const el = doc.getElementById('shown-count');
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

    function announceCopyStatus(btn, message) {
      const region = btn && modalEl && modalEl.contains(btn)
        ? doc.getElementById('modal-copy-status')
        : doc.getElementById('copy-status');
      if (!region) return;
      const prevTimer = copyStatusTimers.get(region);
      if (prevTimer) clearTimeout(prevTimer);
      region.textContent = '';
      const timer = setTimeout(() => {
        region.textContent = message;
        copyStatusTimers.delete(region);
      }, 20);
      copyStatusTimers.set(region, timer);
    }

    function flashCopyButton(btn, stateClass) {
      if (!btn) return;
      const prevTimer = copyBtnTimers.get(btn);
      if (prevTimer) clearTimeout(prevTimer);
      btn.classList.remove('copied', 'copy-error');
      btn.classList.add(stateClass);
      const timer = setTimeout(() => {
        btn.classList.remove('copied', 'copy-error');
        copyBtnTimers.delete(btn);
      }, 1200);
      copyBtnTimers.set(btn, timer);
    }

    function copyText(txt, btn) {
      if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        announceCopyStatus(btn, 'Unable to copy command. Clipboard access is unavailable; please copy it manually.');
        flashCopyButton(btn, 'copy-error');
        return;
      }
      try {
        Promise.resolve(navigator.clipboard.writeText(txt)).then(() => {
          announceCopyStatus(btn, 'Copied command to clipboard.');
          flashCopyButton(btn, 'copied');
        }).catch(() => {
          announceCopyStatus(btn, 'Failed to copy command to clipboard. Please copy it manually.');
          flashCopyButton(btn, 'copy-error');
        });
      } catch {
        announceCopyStatus(btn, 'Failed to copy command to clipboard. Please copy it manually.');
        flashCopyButton(btn, 'copy-error');
      }
    }

    doc.querySelectorAll('.copy-btn[data-copy]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.dataset.copy, btn));
    });

    function openModal(idx) {
      if (!data || !Array.isArray(data.missions) || data.missions.length === 0) return;
      currentIdx = (idx + data.missions.length) % data.missions.length;
      const m = data.missions[currentIdx];

      const numLabel = `#${String(m.num).padStart(2, '0')}`;
      const cfgName = getConfigName(m);
      const numEl = doc.getElementById('m-num');
      const titleEl = doc.getElementById('m-title');
      const metaEl = doc.getElementById('m-meta');
      const dlEl = doc.getElementById('m-dl');
      const clipUrl = getClipUrl(m);
      const replayCmd = getReplayCmd(m);

      if (numEl) numEl.textContent = `${numLabel} · ${m.id} · ${m.kindLabel}`;
      if (titleEl) titleEl.textContent = m.name;
      if (videoEl) {
        videoEl.pause();
        videoEl.setAttribute('aria-label', `Mission ${numLabel} ${m.id} (${m.name}) — ${m.kindLabel} silent gameplay clip`);
        videoEl.src = clipUrl;
        videoEl.currentTime = 0;
      }

      const summaryEl = doc.getElementById('m-video-transcript-summary');
      const bodyEl = doc.getElementById('m-video-transcript-body');
      if (summaryEl) {
        summaryEl.textContent = `Text alternative (silent clip): Mission ${numLabel} ${m.id} — ${m.kindLabel}, ${m.durationSec.toFixed(2)}s (${m.activeMs.toLocaleString()} ms active, ${m.errors} errors).`;
      }
      const overview = (
        `Silent 30 fps prerecorded gameplay clip for Mission ${numLabel} (${m.id}), categorized as ${m.kindLabel}. ` +
        `Automated controller "${cfgName}" completes the mission in ${fmtMs(m.activeMs)} across ${m.activeCapturedFrames} captured frames (${m.durationSec.toFixed(2)}s clip duration) with ${m.errors} errors.`
      );
      renderTranscriptContent(bodyEl, overview, [
        ['Mission', `${numLabel} · ${m.id} (${m.kindLabel})`],
        ['Active time', fmtMs(m.activeMs)],
        ['Clip duration', `${m.durationSec.toFixed(2)}s (${m.activeCapturedFrames} frames @ 30 fps)`],
        ['Errors', String(m.errors)],
        ['Controller config', cfgName],
        ['Source file', m.sourceFile],
      ], doc);

      if (metaEl) {
        metaEl.innerHTML = renderModalMeta(m, { fmtMs, escapeHtml, getConfigName });
      }
      if (cmdEl) {
        ensureCommandRegionAttributes(cmdEl);
        cmdEl.textContent = replayCmd;
        cmdEl.scrollLeft = 0;
      }
      if (copyModalBtn) {
        copyModalBtn.onclick = (e) => copyText(replayCmd, e.currentTarget);
      }
      if (dlEl) {
        dlEl.href = clipUrl;
      }
      if (modalEl && !modalEl.open) {
        lastFocusedEl = doc.activeElement;
        modalEl.showModal();
      }
      if (videoEl && !prefersReducedMotion() && typeof videoEl.play === 'function') {
        try {
          const playPromise = videoEl.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {});
          }
        } catch {}
      }
    }

    function buildGrid() {
      const grid = gridEl || doc.getElementById('grid');
      if (!data || !grid) return;
      grid.innerHTML = '';
      cardEntries = [];
      const frag = typeof doc.createDocumentFragment === 'function'
        ? doc.createDocumentFragment()
        : grid;

      for (const m of data.missions) {
        const configName = getConfigName(m);
        const searchText = `${m.num} ${m.id} ${m.name} ${configName} ${m.sourceFile} ${m.kindLabel}`.toLowerCase();
        const card = buildMissionCard(m, {
          document: doc,
          getCardClass,
          getConfigName,
          renderCardDelta,
        });
        frag.appendChild(card);
        cardEntries.push({ el: card, mission: m, searchText });
      }

      if (frag !== grid) {
        grid.appendChild(frag);
      }
    }

    function renderGrid({ immediateCount = true } = {}) {
      if (!data) return;
      if (cardEntries.length === 0 && Array.isArray(data.missions) && data.missions.length > 0) {
        buildGrid();
      }
      const q = searchEl ? searchEl.value.trim().toLowerCase() : '';
      let visibleCount = 0;
      for (const entry of cardEntries) {
        const m = entry.mission;
        let matches = matchesFilter(m, currentFilter);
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

    if (gridEl) {
      gridEl.addEventListener('click', (event) => {
        if (!data || !event || !event.target || typeof event.target.closest !== 'function') return;
        const card = event.target.closest('.card');
        if (!card || !gridEl.contains(card)) return;
        const idx = Number(card.dataset.idx);
        if (Number.isInteger(idx)) openModal(idx);
      });
    }

    if (closeBtn) {
      closeBtn.onclick = () => {
        const transcript = doc.getElementById('m-video-transcript');
        if (transcript) transcript.open = false;
        if (modalEl && modalEl.open) modalEl.close();
      };
    }
    if (prevBtn) {
      prevBtn.onclick = () => openModal(currentIdx - 1);
    }
    if (nextBtn) {
      nextBtn.onclick = () => openModal(currentIdx + 1);
    }
    if (modalEl) {
      modalEl.addEventListener('close', () => {
        const transcript = doc.getElementById('m-video-transcript');
        if (transcript) transcript.open = false;
        const modalCopyStatus = doc.getElementById('modal-copy-status');
        if (modalCopyStatus) {
          const prevTimer = copyStatusTimers.get(modalCopyStatus);
          if (prevTimer) {
            clearTimeout(prevTimer);
            copyStatusTimers.delete(modalCopyStatus);
          }
          modalCopyStatus.textContent = '';
        }
        if (videoEl) {
          videoEl.pause();
          videoEl.removeAttribute('src');
          videoEl.load();
        }
        if (lastFocusedEl && lastFocusedEl.isConnected && typeof lastFocusedEl.focus === 'function') {
          lastFocusedEl.focus();
        }
        lastFocusedEl = null;
      });
    }

    const filterButtons = doc.querySelectorAll('[data-filter]');
    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof globalThis !== 'undefined' && globalThis.ShowcaseA11y) {
          globalThis.ShowcaseA11y.syncPressedGroup(filterButtons, btn);
        } else {
          filterButtons.forEach((b) => {
            b.classList.toggle('active', b === btn);
            b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
          });
        }
        currentFilter = btn.dataset.filter;
        renderGrid();
      });
    });

    if (searchEl) {
      searchEl.addEventListener('input', () => renderGrid({ immediateCount: false }));
    }

    return {
      setData(nextData) {
        data = nextData;
        cardEntries = [];
      },
      buildGrid,
      renderGrid,
      openModal,
      copyText,
      updateShownCount,
    };
  }

  return {
    escapeHtml,
    fmtMs,
    tagClass,
    defaultMatchesFilter,
    defaultReplayCmd,
    prefersReducedMotion,
    renderTranscriptContent,
    ensureCommandRegionAttributes,
    buildMissionCard,
    initShowcase,
  };
});
