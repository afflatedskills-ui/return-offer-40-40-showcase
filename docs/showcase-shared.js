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
    const getReplayCmd = options.getReplayCmd || ((m) => m.replayCmd || '');
    const renderModalMeta = options.renderModalMeta || (() => '');

    let data = null;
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

      const numEl = doc.getElementById('m-num');
      const titleEl = doc.getElementById('m-title');
      const metaEl = doc.getElementById('m-meta');
      const dlEl = doc.getElementById('m-dl');
      const clipUrl = getClipUrl(m);
      const replayCmd = getReplayCmd(m);

      if (numEl) numEl.textContent = `#${String(m.num).padStart(2, '0')} · ${m.id} · ${m.kindLabel}`;
      if (titleEl) titleEl.textContent = m.name;
      if (videoEl) {
        videoEl.src = clipUrl;
        videoEl.currentTime = 0;
      }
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
    }

    function renderGrid({ immediateCount = true } = {}) {
      if (!data) return;
      const q = searchEl ? searchEl.value.trim().toLowerCase() : '';
      const grid = doc.getElementById('grid');
      if (!grid) return;
      grid.innerHTML = '';

      const filtered = data.missions.filter((m) => {
        if (!matchesFilter(m, currentFilter)) return false;
        if (!q) return true;
        const configName = getConfigName(m);
        return `${m.num} ${m.id} ${m.name} ${configName} ${m.sourceFile} ${m.kindLabel}`.toLowerCase().includes(q);
      });

      updateShownCount(filtered.length, { immediate: immediateCount });

      for (const m of filtered) {
        const card = buildMissionCard(m, {
          document: doc,
          getCardClass,
          getConfigName,
          renderCardDelta,
          onOpen: (idx) => openModal(idx),
        });
        grid.appendChild(card);
      }
    }

    if (closeBtn) {
      closeBtn.onclick = () => {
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
      },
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
    ensureCommandRegionAttributes,
    buildMissionCard,
    initShowcase,
  };
});
