// Headless Verified Production Harness — PORT 9224 ONLY
// NEVER connects to port 9222 (Dev Chrome Canary) or port 9223 (Staging).
// ZERO blocked URLs, ZERO campaign stubs, ZERO clear() overrides.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { rmSync } from 'node:fs';

export const PROD_PORT = 9224;
export const PROD_USER_DATA_DIR = '/tmp/rog_prod_fresh_9224';
export const CHROME_BIN = '/usr/bin/google-chrome-canary';
export const GAME_URL = 'https://www.returnoffergame.com/';
const LOCAL_CLIENT_ASSET =
  '/home/username/Documents/Codex/2026-12-25/okay-a-game-called-return-of/work/gameplay-client.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isApiUrl = (url = '') =>
  url.includes('/api/campaigns') || url.includes('/api/fundraises') || url.includes('/api/history/');

async function waitForDevTools(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {}
    await sleep(100);
  }
  throw new Error(`Timed out waiting for headless Chrome DevTools on port ${port}`);
}

export async function evaluate(session, expression, timeoutMs = 60000) {
  const r = await session.send(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    timeoutMs,
  );
  if (r.exceptionDetails) {
    throw new Error(
      `${r.exceptionDetails.text} ${r.result?.description || r.exceptionDetails.exception?.description || ''}`.trim(),
    );
  }
  return r.result?.value;
}

export async function closeProd(session, { removeUserDataDir = false } = {}) {
  if (!session) return;
  try {
    session.socket?.close();
  } catch {}
  const proc = session.proc;
  if (proc && proc.exitCode === null) {
    await new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {}
        resolve();
      }, 3000);
      proc.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      try {
        proc.kill('SIGTERM');
      } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });
  }
  if (removeUserDataDir) {
    try {
      rmSync(PROD_USER_DATA_DIR, { recursive: true, force: true });
    } catch {}
  }
}

export async function launchProd({ gameUrl = GAME_URL, verbose = false, seedRawProgress = null, freshProfile = false } = {}) {
  if (freshProfile) {
    rmSync(PROD_USER_DATA_DIR, { recursive: true, force: true });
  }

  const args = [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${PROD_USER_DATA_DIR}`,
    `--remote-debugging-port=${PROD_PORT}`,
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader-webgl',
    '--enable-webgl',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--window-size=1280,720',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--mute-audio',
    'about:blank',
  ];

  const proc = spawn(CHROME_BIN, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  const stderrLines = [];
  proc.stderr.on('data', (chunk) => {
    stderrLines.push(chunk.toString());
    if (stderrLines.length > 50) stderrLines.shift();
  });

  const session = {
    port: PROD_PORT,
    userDataDir: PROD_USER_DATA_DIR,
    proc,
    socket: null,
    send: null,
    evaluate: null,
    network: {
      totalRequests: 0,
      apiEvents: [],
    },
    getNetworkStats: () => ({
      totalRequests: session.network.totalRequests,
      apiEventCount: session.network.apiEvents.length,
      apiEvents: [...session.network.apiEvents],
    }),
    close: () => closeProd(session),
  };

  try {
    const target = await waitForDevTools(PROD_PORT);
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    session.socket = socket;

    let id = 0;
    const pending = new Map();
    const requestMeta = new Map();

    socket.addEventListener('message', ({ data }) => {
      const m = JSON.parse(data);
      if (m.id) {
        const p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        clearTimeout(p.timer);
        m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
        return;
      }
      if (m.method === 'Network.requestWillBeSent') {
        session.network.totalRequests++;
        const url = m.params?.request?.url || '';
        const method = m.params?.request?.method || 'GET';
        if (isApiUrl(url)) {
          requestMeta.set(m.params.requestId, { url, method, t: Date.now() });
        }
      } else if (m.method === 'Network.responseReceived') {
        const meta = requestMeta.get(m.params.requestId);
        if (meta) {
          const ev = {
            method: meta.method,
            url: meta.url,
            status: m.params?.response?.status,
            t: new Date().toISOString(),
          };
          session.network.apiEvents.push(ev);
          if (verbose) console.log(`[api] ${ev.method} ${ev.status} ${ev.url}`);
          requestMeta.delete(m.params.requestId);
        }
      } else if (m.method === 'Network.loadingFailed') {
        const meta = requestMeta.get(m.params.requestId);
        if (meta) {
          const ev = {
            method: meta.method,
            url: meta.url,
            status: 0,
            errorText: m.params?.errorText || m.params?.blockedReason || 'failed',
            t: new Date().toISOString(),
          };
          session.network.apiEvents.push(ev);
          if (verbose) console.log(`[api-fail] ${ev.method} ${ev.url} ${ev.errorText}`);
          requestMeta.delete(m.params.requestId);
        }
      }
    });

    await new Promise((res, rej) => {
      socket.addEventListener('open', res, { once: true });
      socket.addEventListener('error', rej, { once: true });
    });

    session.send = (method, params = {}, timeoutMs = 15000) =>
      new Promise((resolve, reject) => {
        const myId = ++id;
        const timer = setTimeout(() => {
          pending.delete(myId);
          reject(new Error(`CDP timeout on ${method}`));
        }, timeoutMs);
        pending.set(myId, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: myId, method, params }));
      });
    session.evaluate = (expr, timeoutMs) => evaluate(session, expr, timeoutMs);

    // Passive network logging ONLY — NO Network.setBlockedURLs
    await session.send('Network.enable');
    await session.send('Page.enable');
    await session.send('Runtime.enable');
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await session.send('Page.setWebLifecycleState', { state: 'active' });

    if (seedRawProgress) {
      await session.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `if (!localStorage.getItem('return-offer.progress.v1')) { localStorage.setItem('return-offer.progress.v1', ${JSON.stringify(seedRawProgress)}); }`,
      });
      if (verbose) console.log('[prod:9224] Seeded localStorage return-offer.progress.v1 for campaign resume');
    }
    if (verbose) console.log(`[prod:9224] Navigating to ${gameUrl} (live Prod APIs enabled)`);
    await session.send('Page.navigate', { url: gameUrl });

    let scriptUrl = null;
    for (let i = 0; i < 150; i++) {
      scriptUrl = await session.evaluate(
        `[...document.scripts].find(s => s.src.endsWith('/index-B3pz2Eo1.js') || (s.src.includes('/assets/index-') && s.src.endsWith('.js')))?.src || null`,
      );
      if (scriptUrl) break;
      await sleep(100);
    }
    if (!scriptUrl) throw new Error('Game client script not found after navigation');
    if (verbose) console.log(`[prod:9224] Found client script: ${scriptUrl}`);

    const asset = await readFile(LOCAL_CLIENT_ASSET, 'utf8');
    const marker = 'frame=e=>{let t=Math.min';
    const d3Idx = asset.indexOf('D3=class');
    const markerIdx = asset.indexOf(marker, d3Idx);
    if (d3Idx < 0 || markerIdx < 0) throw new Error('Could not locate frame marker in local client asset');
    const offset = markerIdx + 'frame=e=>{'.length;
    const prefix = asset.slice(0, offset);
    const lineNumber = prefix.split('\n').length - 1;
    const columnNumber = offset - prefix.lastIndexOf('\n') - 1;

    if (verbose) console.log(`[prod:9224] Setting breakpoint at ${lineNumber}:${columnNumber}`);
    await session.send('Debugger.enable');
    let bp;
    try {
      ({ breakpointId: bp } = await session.send('Debugger.setBreakpointByUrl', {
        url: scriptUrl,
        lineNumber,
        columnNumber,
        condition: `(globalThis[Symbol.for('rog-game')] = (() => this), false)`,
      }));
      for (let i = 0; i < 1200; i++) {
        const ready = await session.evaluate(`typeof globalThis[Symbol.for('rog-game')] === 'function'`, 60000);
        if (ready) {
          if (verbose) console.log(`[prod:9224] Injected on poll #${i + 1}`);
          break;
        }
        if (verbose && (i + 1) % 25 === 0) {
          const st = await session.evaluate(`document.body?.innerText?.slice(0,80)?.replace(/\\n/g,' | ') || ''`, 15000).catch(() => '');
          console.log(`[prod:9224] Waiting for injection poll #${i + 1} (${st})`);
        }
        await sleep(200);
      }
    } finally {
      if (bp) {
        try {
          await session.send('Debugger.removeBreakpoint', { breakpointId: bp });
        } catch {}
      }
      try {
        await session.send('Debugger.disable');
      } catch {}
    }

    const injected = await session.evaluate(`typeof globalThis[Symbol.for('rog-game')] === 'function'`, 30000);
    if (!injected) {
      throw new Error(`rog-game symbol injection failed (stderr tail: ${stderrLines.slice(-5).join(' ')})`);
    }
    if (verbose) console.log(`[prod:9224] Verified rog-game symbol; waiting for live campaign connect`);

    // Wait for live g.campaign.status (native POST ./api/campaigns)
    const initCheck = await session.evaluate(`(async () => {
      const g = globalThis[Symbol.for('rog-game')]();
      const rawSave = localStorage.getItem('return-offer.progress.v1');
      for (let i = 0; i < 150; i++) {
        if (g.campaign?.status?.id) break;
        await new Promise(r => setTimeout(r, 100));
      }
      return {
        rawSave,
        isFreshSave: rawSave === null,
        nextId: g.career?.next?.id ?? null,
        nextName: g.career?.next?.name ?? null,
        jobsCount: g.career?.jobs?.length ?? 0,
        sideJobsLeft: g.career?.sideJobsLeft ?? null,
        campaignOnline: !!g.campaign?.online,
        campaignId: g.campaign?.status?.id ?? g.career?.state?.campaign ?? null,
        campaignPhase: g.campaign?.status?.phase ?? null,
        campaignSeq: g.campaign?.status?.sequence ?? null,
      };
    })()`, 30000);

    session.initCheck = initCheck;
    return session;
  } catch (err) {
    await closeProd(session);
    throw err;
  }
}
