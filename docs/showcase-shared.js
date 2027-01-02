/* Shared accessible mission card builder and clip modal controller for Return Offer 40/40 Showcase pages */
(function (global) {
  'use strict';

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMs(ms) {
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
    return Boolean(
      typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function ensureCommandRegionAccessibility(cmdEl) {
    if (!cmdEl || typeof cmdEl.setAttribute !== 'function') return false;
    if (cmdEl.getAttribute('tabindex') !== '0') {
      cmdEl.setAttribute('tabindex', '0');
    }
    if (cmdEl.getAttribute('role') !== 'region') {
      cmdEl.setAttribute('role', 'region');
    }
    if (cmdEl.getAttribute('aria-label') !== 'Replay CLI command') {
      cmdEl.setAttribute('aria-label', 'Replay CLI command');
    }
    return true;
  }

  function resolveDocument(explicitDoc) {
    return explicitDoc || global.document || (typeof document !== 'undefined' ? document : null);
  }

  function renderTranscriptContent(container, overviewText, items, doc) {
    const targetDoc = resolveDocument(doc);
    if (!container || !targetDoc) return;
    container.innerHTML = '';
    const p = targetDoc.createElement('p');
    p.textContent = overviewText;
    container.appendChild(p);
    if (items && items.length) {
      const ul = targetDoc.createElement('ul');
      for (const [label, value] of items) {
        const li = targetDoc.createElement('li');
        const strong = targetDoc.createElement('strong');
        strong.textContent = `${label}: `;
        li.appendChild(strong);
        if (typeof targetDoc.createTextNode === 'function') {
          li.appendChild(targetDoc.createTextNode(String(value)));
        } else {
          const span = targetDoc.createElement('span');
          span.textContent = String(value);
          li.appendChild(span);
        }
        ul.appendChild(li);
      }
      container.appendChild(ul);
    }
  }

  function createMissionCard(mission, options) {
    const opts = options || {};
    const doc = resolveDocument(opts.document);
    const getConfigName = opts.getConfigName || missionConfigName;
    const getTag = opts.getTag || tagClass;
    const getCardClassName = opts.getCardClassName || (() => '');
    const renderDeltaHtml = opts.renderDeltaHtml || (() => '');

    const cfgName = getConfigName(mission);
    const [tc, tl] = getTag(mission);
    const activeMsText = mission.activeMs.toLocaleString();
    const durationText = mission.durationSec.toFixed(2);
    const clipSizeText = mission.clipSizeMB.toFixed(2);
    const extraClass = getCardClassName(mission) || '';
    const deltaHtml = renderDeltaHtml(mission) || '';

    const el = doc.createElement('button');
    el.type = 'button';
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('type', 'button');
    }
    el.className = extraClass ? `card ${extraClass}` : 'card';
    el.dataset.idx = String(mission.num - 1);
    el.innerHTML = `
      <span class="card-top">
        <span class="card-head">
          <span class="num">#${String(mission.num).padStart(2, '0')} · ${escapeHtml(mission.id)}</span>
          <span class="m-title">${escapeHtml(mission.name)}</span>
        </span>
        <span class="tag ${escapeHtml(tc)}">${escapeHtml(tl)}</span>
      </span>
      <span class="stats">
        <span class="stat-item"><span class="stat-label">active</span> ${escapeHtml(activeMsText)} ms</span>
        <span class="stat-item"><span class="stat-label">frames</span> ${escapeHtml(mission.activeCapturedFrames)}</span>
        <span class="stat-item"><span class="stat-label">err</span> ${escapeHtml(mission.errors)}</span>
      </span>
      <span class="cfg" title="${escapeHtml(cfgName)} (${escapeHtml(mission.sourceFile)})">cfg: ${escapeHtml(cfgName)}</span>
      <span class="card-foot">
        <span>${escapeHtml(durationText)}s · ${escapeHtml(clipSizeText)} MB</span>
        ${deltaHtml}
      </span>
    `;
    return el;
  }

  function buildMissionGrid(gridEl, missions, options) {
    const opts = options || {};
    const doc = resolveDocument(opts.document);
    const getConfigName = opts.getConfigName || missionConfigName;
    if (!gridEl || !Array.isArray(missions)) return [];

    gridEl.innerHTML = '';
    const entries = [];
    const frag =
      doc && typeof doc.createDocumentFragment === 'function'
        ? doc.createDocumentFragment()
        : gridEl;

    for (const mission of missions) {
      const cfgName = getConfigName(mission);
      const searchText = `${mission.num} ${mission.id} ${mission.name} ${cfgName} ${mission.sourceFile} ${mission.kindLabel}`.toLowerCase();
      const el = createMissionCard(mission, opts);
      frag.appendChild(el);
      entries.push({ el, mission, searchText });
    }

    if (frag !== gridEl) {
      gridEl.appendChild(frag);
    }
    return entries;
  }

  function bindGridCardActivation(gridEl, onActivate) {
    if (!gridEl || typeof gridEl.addEventListener !== 'function') return;
    gridEl.addEventListener('click', (event) => {
      if (!event || !event.target || typeof event.target.closest !== 'function') return;
      const card = event.target.closest('.card');
      if (!card || !gridEl.contains(card)) return;
      const idx = Number(card.dataset.idx);
      if (Number.isInteger(idx)) {
        onActivate(idx, card);
      }
    });
  }

  function createModalController(config) {
    const cfg = config || {};
    const doc = resolveDocument(cfg.document);
    const getMissions = cfg.getMissions || (() => []);
    const getClipSrc = cfg.getClipSrc || ((m) => m.clip);
    const renderMetaHtml = cfg.renderMetaHtml || (() => '');
    const getConfigName = cfg.getConfigName || missionConfigName;
    const getReplayCmd = cfg.getReplayCmd || missionReplayCmd;
    const fmt = cfg.formatMs || formatMs;
    const copyText = cfg.copyText || (() => {});
    const isReducedMotion = cfg.prefersReducedMotion || prefersReducedMotion;
    const onClearCopyStatus = cfg.onClearCopyStatus || (() => {});

    let currentIdx = 0;

    const cmdElInitial = doc ? doc.getElementById('m-cmd') : null;
    ensureCommandRegionAccessibility(cmdElInitial);

    function openModal(idx, triggerEl) {
      const missions = getMissions();
      if (!missions || missions.length === 0) return;

      currentIdx = (idx + missions.length) % missions.length;
      const m = missions[currentIdx];
      const numLabel = `#${String(m.num).padStart(2, '0')}`;
      const cfgName = getConfigName(m);
      const clipSrc = getClipSrc(m);

      const numEl = doc.getElementById('m-num');
      if (numEl) numEl.textContent = `${numLabel} · ${m.id} · ${m.kindLabel}`;

      const titleEl = doc.getElementById('m-title');
      if (titleEl) titleEl.textContent = m.name;

      const v = doc.getElementById('m-video');
      if (v) {
        v.pause();
        v.setAttribute(
          'aria-label',
          `Mission ${numLabel} ${m.id} (${m.name}) — ${m.kindLabel} silent gameplay clip`
        );
        v.src = clipSrc;
        v.currentTime = 0;
      }

      const summaryEl = doc.getElementById('m-video-transcript-summary');
      const bodyEl = doc.getElementById('m-video-transcript-body');
      if (summaryEl) {
        summaryEl.textContent = `Text alternative (silent clip): Mission ${numLabel} ${m.id} — ${m.kindLabel}, ${m.durationSec.toFixed(2)}s (${m.activeMs.toLocaleString()} ms active, ${m.errors} errors).`;
      }
      const overview =
        `Silent 30 fps prerecorded gameplay clip for Mission ${numLabel} (${m.id}), categorized as ${m.kindLabel}. ` +
        `Automated controller "${cfgName}" completes the mission in ${fmt(m.activeMs)} across ${m.activeCapturedFrames} captured frames (${m.durationSec.toFixed(2)}s clip duration) with ${m.errors} errors.`;
      renderTranscriptContent(
        bodyEl,
        overview,
        [
          ['Mission', `${numLabel} · ${m.id} (${m.kindLabel})`],
          ['Active time', fmt(m.activeMs)],
          ['Clip duration', `${m.durationSec.toFixed(2)}s (${m.activeCapturedFrames} frames @ 30 fps)`],
          ['Errors', String(m.errors)],
          ['Controller config', cfgName],
          ['Source file', m.sourceFile],
        ],
        doc
      );

      const metaEl = doc.getElementById('m-meta');
      if (metaEl) {
        metaEl.innerHTML = renderMetaHtml(m);
      }

      const replayCmd = getReplayCmd(m);
      const cmdEl = doc.getElementById('m-cmd');
      if (cmdEl) {
        ensureCommandRegionAccessibility(cmdEl);
        cmdEl.textContent = replayCmd;
      }

      const copyBtn = doc.getElementById('m-copy');
      if (copyBtn) {
        copyBtn.onclick = (e) => copyText(replayCmd, e.currentTarget);
      }

      const dlLink = doc.getElementById('m-dl');
      if (dlLink) {
        dlLink.href = clipSrc;
      }

      const modal = doc.getElementById('clip-modal');
      const a11yModal = (typeof globalThis !== 'undefined' && globalThis.A11yModal) || global.A11yModal;
      if (modal) {
        if (a11yModal && typeof a11yModal.open === 'function') {
          a11yModal.open(modal, triggerEl);
        } else if (!modal.open) {
          modal.showModal();
        }
      }

      if (v && !isReducedMotion() && typeof v.play === 'function') {
        try {
          const playPromise = v.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {});
          }
        } catch {}
      }
    }

    function closeModal() {
      const transcript = doc.getElementById('m-video-transcript');
      if (transcript) transcript.open = false;
      const modal = doc.getElementById('clip-modal');
      if (modal && typeof modal.close === 'function') {
        modal.close();
      }
    }

    const closeBtn = doc ? doc.getElementById('m-close') : null;
    if (closeBtn) {
      closeBtn.onclick = closeModal;
    }

    const prevBtn = doc ? doc.getElementById('m-prev') : null;
    if (prevBtn) {
      prevBtn.onclick = () => openModal(currentIdx - 1);
    }

    const nextBtn = doc ? doc.getElementById('m-next') : null;
    if (nextBtn) {
      nextBtn.onclick = () => openModal(currentIdx + 1);
    }

    const modalEl = doc ? doc.getElementById('clip-modal') : null;
    if (modalEl && typeof modalEl.addEventListener === 'function') {
      modalEl.addEventListener('close', () => {
        const transcript = doc.getElementById('m-video-transcript');
        if (transcript) transcript.open = false;
        const modalCopyStatus = doc.getElementById('modal-copy-status');
        if (modalCopyStatus) {
          onClearCopyStatus(modalCopyStatus);
        }
        const v = doc.getElementById('m-video');
        if (v) {
          v.pause();
          v.removeAttribute('src');
          v.load();
        }
      });
    }

    return {
      openModal,
      closeModal,
      getCurrentIdx: () => currentIdx,
    };
  }

  const api = {
    escapeHtml,
    formatMs,
    missionConfigName,
    missionReplayCmd,
    tagClass,
    prefersReducedMotion,
    ensureCommandRegionAccessibility,
    renderTranscriptContent,
    createMissionCard,
    buildMissionGrid,
    bindGridCardActivation,
    createModalController,
  };

  global.ShowcaseShared = api;
  if (typeof globalThis !== 'undefined') {
    globalThis.ShowcaseShared = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
