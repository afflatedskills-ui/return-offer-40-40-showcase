/* Shared mission card builder and accessible clip modal controller
 * for Return Offer 40/40 Showcase pages (docs/index.html & docs/archive/v1-404201.html).
 *
 * Ensures WCAG 2.2 compliance:
 * - SC 2.1.1 Keyboard & SC 4.1.2 Name, Role, Value (G202, G108): native <button type="button"> cards
 *   with phrasing-content <span> descendants (no nested block <div> elements).
 * - SC 2.1.1 & Technique ARIA14: #m-cmd configured with tabindex="0", role="region",
 *   and aria-label="Replay CLI command" for keyboard horizontal scrolling.
 */
(function (global) {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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

  function ensureCommandBoxAccessibility(cmdEl) {
    if (!cmdEl || typeof cmdEl.setAttribute !== 'function') return cmdEl;
    if (cmdEl.getAttribute('tabindex') !== '0') {
      cmdEl.setAttribute('tabindex', '0');
    }
    if (cmdEl.getAttribute('role') !== 'region') {
      cmdEl.setAttribute('role', 'region');
    }
    if (cmdEl.getAttribute('aria-label') !== 'Replay CLI command') {
      cmdEl.setAttribute('aria-label', 'Replay CLI command');
    }
    return cmdEl;
  }

  function createMissionCard(mission, options) {
    const opts = options || {};
    const doc = opts.doc || global.document;
    const [tc, tl] = tagClass(mission);
    const extraClass = typeof opts.getCardClass === 'function' ? opts.getCardClass(mission) : '';
    const footerRightHtml =
      typeof opts.renderDeltaHtml === 'function' ? opts.renderDeltaHtml(mission) : '';
    const cfgName = missionConfigName(mission);

    const el = doc.createElement('button');
    el.type = 'button';
    el.className = extraClass ? `card ${extraClass}` : 'card';
    el.innerHTML = `
      <span class="card-top">
        <span class="card-head">
          <span class="num">#${String(mission.num).padStart(2, '0')} · ${escapeHtml(mission.id)}</span>
          <span class="m-title">${escapeHtml(mission.name)}</span>
        </span>
        <span class="tag ${escapeHtml(tc)}">${escapeHtml(tl)}</span>
      </span>
      <span class="stats">
        <span class="stat-item"><span class="stat-label">active</span> ${mission.activeMs.toLocaleString()} ms</span>
        <span class="stat-item"><span class="stat-label">frames</span> ${mission.activeCapturedFrames}</span>
        <span class="stat-item"><span class="stat-label">err</span> ${mission.errors}</span>
      </span>
      <span class="cfg" title="${escapeHtml(cfgName)} (${escapeHtml(mission.sourceFile)})">cfg: ${escapeHtml(cfgName)}</span>
      <span class="card-foot">
        <span>${mission.durationSec.toFixed(2)}s · ${mission.clipSizeMB.toFixed(2)} MB</span>
        ${footerRightHtml}
      </span>
    `;
    if (typeof opts.onSelect === 'function') {
      el.addEventListener('click', () => opts.onSelect(mission));
    }
    return el;
  }

  function renderMissionGrid(options) {
    const opts = options || {};
    const grid = opts.grid;
    const missions = opts.missions || [];
    if (!grid) return [];
    grid.innerHTML = '';
    const cards = [];
    for (const mission of missions) {
      const card = createMissionCard(mission, opts);
      grid.appendChild(card);
      cards.push(card);
    }
    return cards;
  }

  function createModalController(options) {
    const opts = options || {};
    const doc = opts.doc || global.document;
    let currentIdx = 0;

    const modal = doc.getElementById('clip-modal');
    const cmdEl = doc.getElementById('m-cmd');
    ensureCommandBoxAccessibility(cmdEl);

    function open(idx) {
      const missions = typeof opts.getMissions === 'function' ? opts.getMissions() : [];
      if (!missions || missions.length === 0) return;

      currentIdx = ((idx % missions.length) + missions.length) % missions.length;
      const m = missions[currentIdx];

      const numEl = doc.getElementById('m-num');
      if (numEl) {
        numEl.textContent = `#${String(m.num).padStart(2, '0')} · ${m.id} · ${m.kindLabel}`;
      }
      const titleEl = doc.getElementById('m-title');
      if (titleEl) {
        titleEl.textContent = m.name;
      }

      const clipUrl = typeof opts.getClipUrl === 'function' ? opts.getClipUrl(m) : m.clip;
      const videoEl = doc.getElementById('m-video');
      if (videoEl) {
        videoEl.src = clipUrl;
        videoEl.currentTime = 0;
      }

      const metaEl = doc.getElementById('m-meta');
      if (metaEl && typeof opts.renderMetaHtml === 'function') {
        metaEl.innerHTML = opts.renderMetaHtml(m);
      }

      const replayCmd = missionReplayCmd(m);
      const currentCmdEl = doc.getElementById('m-cmd');
      if (currentCmdEl) {
        ensureCommandBoxAccessibility(currentCmdEl);
        currentCmdEl.textContent = replayCmd;
      }

      const copyBtn = doc.getElementById('m-copy');
      if (copyBtn && typeof opts.onCopy === 'function') {
        copyBtn.onclick = (e) => opts.onCopy(replayCmd, e.currentTarget);
      }

      const dlEl = doc.getElementById('m-dl');
      if (dlEl) {
        dlEl.href = clipUrl;
      }

      if (modal && !modal.open) {
        modal.showModal();
      }
    }

    function close() {
      if (modal && typeof modal.close === 'function') {
        modal.close();
      }
    }

    const closeBtn = doc.getElementById('m-close');
    if (closeBtn) {
      closeBtn.onclick = () => close();
    }
    const prevBtn = doc.getElementById('m-prev');
    if (prevBtn) {
      prevBtn.onclick = () => open(currentIdx - 1);
    }
    const nextBtn = doc.getElementById('m-next');
    if (nextBtn) {
      nextBtn.onclick = () => open(currentIdx + 1);
    }

    if (modal) {
      modal.addEventListener('close', () => {
        if (typeof opts.onBeforeClose === 'function') {
          opts.onBeforeClose();
        }
        const videoEl = doc.getElementById('m-video');
        if (videoEl) {
          videoEl.pause();
          videoEl.removeAttribute('src');
          videoEl.load();
        }
      });
    }

    return {
      open,
      close,
      getCurrentIndex: () => currentIdx,
    };
  }

  global.ShowcaseShared = {
    escapeHtml,
    fmtMs,
    missionConfigName,
    missionReplayCmd,
    tagClass,
    ensureCommandBoxAccessibility,
    createMissionCard,
    renderMissionGrid,
    createModalController,
  };
})(typeof window !== 'undefined' ? window : globalThis);
