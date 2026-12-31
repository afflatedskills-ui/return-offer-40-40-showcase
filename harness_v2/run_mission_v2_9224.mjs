// Harness V2 — Reusable Experimental Mission Runner (PORT 9224 ONLY)
// Upgrades over run_single_mission_9224.mjs:
//   - Upgrade #2: Emulation.setFocusEmulationEnabled({enabled:true}) + Page.setWebLifecycleState({state:'active'})
//                 called right after Page.navigate; native requestAnimationFrame used for g.travel() (no fastRAF hack).
//   - Upgrade #3: Full unrounded float64 input & state telemetry recording (.jsonl.gz + .summary.json),
//                 Input.dispatchKeyEvent (isTrusted: true) helper alongside navigator.getGamepads(),
//                 live cueBits (sound.endedCues, sound.speaking, sound.line) & campaign.recording logging,
//                 interactive / clock / working telemetry logging,
//                 and automatic WebGL/memory hygiene (HeapProfiler.collectGarbage + recycle counter).
//
// SAFETY: NEVER connects to port 9222/9223. NEVER touches prod/, staging_*, iter8/, or iter9/.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

export const EXP_PORT = 9224;
export const EXP_USER_DATA_DIR = '/tmp/rog_exp_probe_9224';
export const CHROME_BIN = '/usr/bin/google-chrome-canary';
export const GAME_URL = 'https://www.returnoffergame.com/';
export const LOCAL_CLIENT_ASSET =
  '/home/username/Documents/Codex/2026-12-25/okay-a-game-called-return-of/work/gameplay-client.js';
export const DEFAULT_OUT_DIR =
  '/home/username/return-offer-live-telemetry/experimental/iter8_neon_redo/live_harness_v2';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

export async function evaluate(session, expression, timeoutMs = 120000) {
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

// Upgrade #3: Trusted CDP keyboard input helper (produces isTrusted: true DOM events)
export async function dispatchTrustedKey(
  session,
  key,
  code,
  { windowsVirtualKeyCode = 0, downMs = 0, text = '' } = {},
) {
  const base = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
  await session.send('Input.dispatchKeyEvent', {
    type: text ? 'keyDown' : 'rawKeyDown',
    ...base,
    ...(text ? { text, unmodifiedText: text } : {}),
  });
  if (downMs > 0) await sleep(downMs);
  await session.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    ...base,
  });
  return { ok: true, key, code, isTrusted: true };
}

// Upgrade #3: WebGL / JS heap hygiene helper
export async function collectGarbageAndStats(session) {
  let gcOk = false;
  try {
    await session.send('HeapProfiler.enable');
    await session.send('HeapProfiler.collectGarbage');
    gcOk = true;
  } catch {}
  let heap = null;
  try {
    heap = await session.send('Runtime.getHeapUsage');
  } catch {}
  return {
    gcOk,
    usedSizeMB: heap ? +(heap.usedSize / (1024 * 1024)).toFixed(2) : null,
    totalSizeMB: heap ? +(heap.totalSize / (1024 * 1024)).toFixed(2) : null,
    missionsRun: session.recycleCounter,
    recycleAfterMissions: session.recycleAfterMissions,
    shouldRecycle: session.recycleCounter >= session.recycleAfterMissions,
  };
}

export async function closeExp9224(session, { removeUserDataDir = false } = {}) {
  if (!session) return;
  try { session.socket?.close(); } catch {}
  const proc = session.proc;
  if (proc && proc.exitCode === null) {
    await new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch {}
        resolve();
      }, 3000);
      proc.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      try { proc.kill('SIGTERM'); } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });
  }
  if (removeUserDataDir) {
    try { fs.rmSync(session.userDataDir || EXP_USER_DATA_DIR, { recursive: true, force: true }); } catch {}
  }
}

export async function launchExp9224({
  gameUrl = GAME_URL,
  userDataDir = EXP_USER_DATA_DIR,
  freshProfile = false,
  verbose = true,
  timeoutPolls = 1200,
  recycleAfterMissions = 10,
  useGpu = false,
} = {}) {
  const tStart = Date.now();
  if (freshProfile) {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
  fs.mkdirSync(userDataDir, { recursive: true });

  const glArgs = useGpu
    ? [
        '--disable-gpu-sandbox',
        '--use-gl=angle',
        '--use-angle=gl-egl',
        '--ignore-gpu-blocklist',
        '--enable-gpu',
        '--enable-webgl',
      ]
    : [
        '--disable-gpu-sandbox',
        '--use-gl=angle',
        '--use-angle=swiftshader-webgl',
        '--enable-webgl',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ];

  const args = [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${EXP_PORT}`,
    ...glArgs,
    '--window-size=1280,720',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--mute-audio',
    'about:blank',
  ];

  const proc = spawn(CHROME_BIN, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const stderrLines = [];
  proc.stderr.on('data', (chunk) => {
    stderrLines.push(chunk.toString());
    if (stderrLines.length > 50) stderrLines.shift();
  });

  const session = {
    port: EXP_PORT,
    userDataDir,
    proc,
    socket: null,
    send: null,
    evaluate: null,
    recycleCounter: 0,
    recycleAfterMissions,
    focusEmulationEnabled: false,
    webLifecycleState: null,
    dispatchTrustedKey: (key, code, opts) => dispatchTrustedKey(session, key, code, opts),
    hygiene: () => collectGarbageAndStats(session),
    close: (opts) => closeExp9224(session, opts),
  };

  try {
    const target = await waitForDevTools(EXP_PORT);
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    session.socket = socket;

    let id = 0;
    const pending = new Map();
    let scriptParsed = false;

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
      if (m.method === 'Debugger.scriptParsed') {
        const u = m.params?.url || '';
        if (u.includes('/assets/index-') && u.endsWith('.js')) scriptParsed = true;
      }
    });

    await new Promise((res, rej) => {
      socket.addEventListener('open', res, { once: true });
      socket.addEventListener('error', rej, { once: true });
    });

    session.send = (method, params = {}, timeoutMs = 20000) =>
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

    await session.send('Page.enable');
    await session.send('Runtime.enable');
    // Force exact even 1280x720 viewport so Page.captureScreenshot never returns odd height (e.g. 1280x577)
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    if (verbose) console.log(`[v2:9224] Navigating to ${gameUrl} (profile=${userDataDir})`);
    await session.send('Page.navigate', { url: gameUrl });

    // Upgrade #2: Activate Chromium Focus Emulation + active web lifecycle RIGHT AFTER Page.navigate
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    session.focusEmulationEnabled = true;
    await session.send('Page.setWebLifecycleState', { state: 'active' });
    session.webLifecycleState = 'active';
    if (verbose) console.log(`[v2:9224] Focus emulation ON + web lifecycle 'active' (${Date.now() - tStart}ms)`);

    let scriptUrl = null;
    for (let i = 0; i < 200; i++) {
      scriptUrl = await session.evaluate(
        `[...document.scripts].find(s => s.src.endsWith('/index-B3pz2Eo1.js') || (s.src.includes('/assets/index-') && s.src.endsWith('.js')))?.src || null`,
      ).catch(() => null);
      if (scriptUrl) break;
      await sleep(100);
    }
    if (!scriptUrl) throw new Error('Game client script not found after navigation');
    if (verbose) console.log(`[v2:9224] Found script: ${scriptUrl} (${Date.now() - tStart}ms)`);

    const asset = await readFile(LOCAL_CLIENT_ASSET, 'utf8');
    const marker = 'frame=e=>{let t=Math.min';
    const d3Idx = asset.indexOf('D3=class');
    const markerIdx = asset.indexOf(marker, d3Idx);
    if (d3Idx < 0 || markerIdx < 0) throw new Error('Could not locate frame marker in local client asset');
    const offset = markerIdx + 'frame=e=>{'.length;
    const prefix = asset.slice(0, offset);
    const lineNumber = prefix.split('\n').length - 1;
    const columnNumber = offset - prefix.lastIndexOf('\n') - 1;

    await session.send('Debugger.enable');
    let bp;
    let injected = false;
    try {
      ({ breakpointId: bp } = await session.send('Debugger.setBreakpointByUrl', {
        url: scriptUrl,
        lineNumber,
        columnNumber,
        condition: `(globalThis[Symbol.for('rog-game')] = (() => this), false)`,
      }));
      if (verbose) console.log(`[v2:9224] Breakpoint set at ${lineNumber}:${columnNumber}`);
      for (let i = 0; i < timeoutPolls; i++) {
        const ready = await session.evaluate(`typeof globalThis[Symbol.for('rog-game')] === 'function'`, 60000).catch(() => false);
        if (ready) {
          injected = true;
          if (verbose) console.log(`[v2:9224] Injected on poll #${i + 1} (${Date.now() - tStart}ms, scriptParsed=${scriptParsed})`);
          break;
        }
        if (verbose && (i + 1) % 25 === 0) {
          const st = await session.evaluate(`document.body?.innerText?.slice(0,80)?.replace(/\\\\n/g,' | ') || ''`, 15000).catch(() => '');
          console.log(`[v2:9224] Waiting poll #${i + 1} (${Date.now() - tStart}ms, scriptParsed=${scriptParsed}) [${st}]`);
        }
        await sleep(200);
      }
    } finally {
      if (bp) {
        try { await session.send('Debugger.removeBreakpoint', { breakpointId: bp }); } catch {}
      }
      try { await session.send('Debugger.disable'); } catch {}
    }

    if (!injected) {
      injected = await session.evaluate(`typeof globalThis[Symbol.for('rog-game')] === 'function'`, 30000).catch(() => false);
    }
    if (!injected) {
      throw new Error(`rog-game injection failed after ${Date.now() - tStart}ms (stderr: ${stderrLines.slice(-5).join(' ')})`);
    }

    // Install V2 shared runtime helpers (NO float rounding on inputs/state; native rAF preserved)
    const initInfo = await session.evaluate(`(async () => {
      const g = globalThis[Symbol.for('rog-game')]();
      const nativeRAF = window.requestAnimationFrame.bind(window);
      // Temporarily pause title-screen rAF while waiting for jobs/campaign metadata so SwiftShader doesn't starve the main thread
      window.requestAnimationFrame = () => 0;
      for (let i = 0; i < 200; i++) {
        if ((g.career?.jobs?.length ?? 0) > 0 && g.campaign?.status?.id) break;
        await new Promise(r => setTimeout(r, 100));
      }
      window.requestAnimationFrame = nativeRAF;
      const fastRAF = cb => setTimeout(() => cb(performance.now()), 16);
      const UK = 1 / 60;
      const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
      const K = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
      const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
      const yawTo = (a, b) => Math.atan2(b.x - a.x, -(b.z - a.z));
      const neutral = () => ({ value: 0, pressed: false, touched: false });
      const pad = {
        id: 'T', connected: true, index: 0, mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, neutral),
        timestamp: performance.now(),
      };
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });

      const prepControls = (held = [], pressed = [], ps = {}, lookX = 0, lookY = 0, driving = false, choice = undefined, gpDrivingArg = false, swipe = undefined) => {
        g.controls.held.clear(); g.controls.presses.clear();
        for (const k of held) g.controls.held.add(k);
        for (const k of pressed) g.controls.presses.add(k);
        pad.axes[0] = clamp(ps.side || 0, -1, 1);
        pad.axes[1] = driving ? 0 : clamp(-(ps.forward || 0), -1, 1);
        const sp = !!ps.space, spVal = sp ? 1 : 0;
        const br = ps.brake || 0, brOn = br > 0.5;
        const ac = ps.accelerate || 0, acOn = ac > 0.5;
        const sr = !!ps.sprint, srVal = sr ? 1 : 0;
        const b2 = pad.buttons[2]; b2.value = spVal; b2.pressed = sp; b2.touched = sp;
        const b6 = pad.buttons[6]; b6.value = br; b6.pressed = brOn; b6.touched = brOn;
        const b7 = pad.buttons[7]; b7.value = ac; b7.pressed = acOn; b7.touched = acOn;
        const b5 = pad.buttons[5]; b5.value = srVal; b5.pressed = sr; b5.touched = sr;
        const b10 = pad.buttons[10]; b10.value = srVal; b10.pressed = sr; b10.touched = sr;
        g.controls.driving = driving ? !!g.driving.active : false;
        g.controls.pollGamepad(UK, false, gpDrivingArg);
        g.controls.lookX = lookX;
        g.controls.lookY = lookY;
        g.controls.choice = choice;
        if (swipe !== undefined) {
          g.controls.dragArea = g.controls.dragArea || { x: 36, y: 145, width: 480, height: 275 };
          g.controls.swipe = swipe;
        }
        g.time += UK;
      };

      const readSoundCue = (prevEndedCues) => {
        const s = g.sound;
        const endedCues = s?.endedCues ?? 0;
        const speaking = !!s?.speaking;
        const rawLine = s?.line;
        const line = rawLine ? (typeof rawLine === 'string' ? rawLine : (rawLine.id || rawLine.text || true)) : null;
        const cueBits = Number(prevEndedCues !== endedCues) + (speaking && !rawLine ? 2 : 0);
        return { endedCues, speaking, line, cueBits };
      };

      window.__EXP_V2 = {
        g, UK, clamp, K, wrap, yawTo, nativeRAF, fastRAF, prepControls, readSoundCue,
        lastTravel: null,
        stepAssign(m, held = [], pressed = [], ps = {}, lookX = 0, lookY = 0, driving = false, choice = undefined, gpDrivingArg = false, swipe = undefined) {
          prepControls(held, pressed, ps, lookX, lookY, driving, choice, gpDrivingArg, swipe);
          g.updateAssignment(UK, m);
          g.sound.update(UK, g.runner.position);
          g.controls.endFrame();
          if (swipe !== undefined) { g.controls.swipe = undefined; g.controls.dragArea = undefined; }
        },
        stepOpening(held = [], pressed = [], ps = {}, lookX = 0) {
          prepControls(held, pressed, ps, lookX, 0, false, undefined, false, undefined);
          g.updateOpening(UK);
          g.sound.update(UK, g.runner.position);
          g.controls.endFrame();
        },
        async travelClean(id, { useNativeRAF = true } = {}) {
          const t0 = performance.now();
          let rafTicks = 0;
          const rafMode = useNativeRAF ? 'native' : 'fastRAF';
          window.requestAnimationFrame = useNativeRAF
            ? (cb) => nativeRAF((ts) => { rafTicks++; cb(ts); })
            : (cb) => fastRAF((ts) => { rafTicks++; cb(ts); });
          g.busy = false;
          if (g.inOpening) g.inOpening = false;
          const job = g.career.jobs.find(j => j.id === id);
          if (!job) throw new Error('Job not found: ' + id);
          await g.travel(job);
          const travelMs = performance.now() - t0;
          g.atlas.close();
          g.sound.pause(false);
          g.busy = false;
          if (g.inOpening) g.inOpening = false;
          g.controls.reset?.();
          g.controls.padActionNeedsRelease = false;
          g.controls.padSprint = false;
          g.controls.padStickHeld = false;
          g.controls.swipe = undefined;
          const m = g.active;
          if (m?.attempt && typeof m.attempt.activeMs === 'number') {
            m.__expStartMs = m.attempt.activeMs;
            m.__expStartErr = m.attempt.errors || 0;
          }
          // Freeze rAF only after g.travel completes so deterministic 1/60s stepping stays isolated
          window.requestAnimationFrame = () => 0;
          window.__EXP_V2.lastTravel = { id, rafMode, travelMs, rafTicks, phase: m?.phase ?? null, status: m?.status ?? null };
          return m;
        },
        restoreNativeRAF() {
          window.requestAnimationFrame = nativeRAF;
        },
        checkWebGLParity() {
          const gl = g.view.gl.getContext();
          const dom = g.view.gl.domElement;
          return {
            w: dom?.width ?? null,
            h: dom?.height ?? null,
            clientW: dom?.clientWidth ?? null,
            clientH: dom?.clientHeight ?? null,
            dpr: window.devicePixelRatio ?? null,
            floatRT: !!gl.getExtension('EXT_color_buffer_float'),
            clipControl: !!gl.getExtension('EXT_clip_control'),
            adapt: !!g.view?.uniforms?.adapt?.value,
            shadowSize: g.view?.sun?.shadow?.mapSize?.x ?? null,
          };
        },
        renderFramePure() {
          const r = g.runner;
          const i = g.driving;
          const c = g.controls;
          const me = g.active?.objective;
          const he = i.active ?? g.active?.ride;
          g.view.uniforms.flash.value = me?.flash ?? g.pressDrone?.flash ?? 0;
          i.rider.update(he, UK, !!g.active?.ride && !i.active);
          if (!he && !g.railway.aboard) r.animate(UK);
          const ge = g.inOpening ? g.opening.camera(g.view.camera) : g.active?.camera(g.view.camera);
          g.view.uniforms.focus.value = ge ? g.view.camera.focus : 0;
          let be = r.firstPerson && !ge && !g.locked && !g.viewer;
          if (!ge) {
            if (he) i.camera(g.view.camera, UK, he);
            else if (g.railway.aboard) g.railway.camera(g.view.camera, UK);
            else be = r.camera(g.view.camera, UK, be);
          }
          g.view.uniforms.speed.value = Math.max(0, (Math.abs(i.active?.speed ?? 0) - 9) / 32);
          g.world.update(r.position, g.time);
          g.marina.update(r.position, g.time);
          if (be && he) i.cockpit.render(g.view, he, g.time);
          else if (be) g.view.render(g.railway.aboard ? g.railway.passenger : r.model);
          else g.view.render();

          // Snapshot/restore display-mutated fields so HUD + DOM update 1:1 with 0 impact on physics/Kk()
          const savedStunt = i.stuntLanding;
          const savedControls = {
            choosing: c.choosing,
            tape: c.tape,
            useAct: c.useAct,
            dialogue: c.dialogue,
            actionOnly: c.actionOnly,
          };
          try {
            g.display(UK, be, !!ge);
          } finally {
            i.stuntLanding = savedStunt;
            c.choosing = savedControls.choosing;
            c.tape = savedControls.tape;
            c.useAct = savedControls.useAct;
            c.dialogue = savedControls.dialogue;
            c.actionOnly = savedControls.actionOnly;
          }
        },
      };

      return {
        jobsCount: g.career?.jobs?.length ?? 0,
        campaignOnline: !!g.campaign?.online,
        campaignRecording: !!g.campaign?.recording,
        campaignId: g.campaign?.status?.id ?? null,
        hasFocus: document.hasFocus(),
        visibilityState: document.visibilityState,
      };
    })()`, 120000);

    session.initInfo = initInfo;
    session.launchMs = Date.now() - tStart;
    if (verbose) console.log(`[v2:9224] Ready in ${session.launchMs}ms: ${JSON.stringify(initInfo)}`);
    return session;
  } catch (err) {
    await closeExp9224(session);
    throw err;
  }
}

const TELEMETRY_JSONL_BATCH_SIZE = 256;

async function* generateJsonl(frames, batchSize = TELEMETRY_JSONL_BATCH_SIZE) {
  for (let i = 0; i < frames.length; i += batchSize) {
    const end = Math.min(i + batchSize, frames.length);
    let chunk = '';
    for (let j = i; j < end; j++) {
      chunk += JSON.stringify(frames[j]) + '\n';
    }
    yield chunk;
    if (end < frames.length) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
}

export async function saveTelemetry(outDir, tag, summary, frames) {
  await mkdir(outDir, { recursive: true });
  const jsonlPath = path.join(outDir, `${tag}.jsonl.gz`);
  const summaryPath = path.join(outDir, `${tag}.summary.json`);
  await pipeline(
    Readable.from(generateJsonl(frames)),
    zlib.createGzip(),
    fs.createWriteStream(jsonlPath),
  );
  const fullSummary = {
    ...summary,
    frameCount: frames.length,
    jsonlGzPath: jsonlPath,
    summaryJsonPath: summaryPath,
  };
  await writeFile(summaryPath, JSON.stringify(fullSummary, null, 2));
  return fullSummary;
}

// CLI mode: node run_mission_v2_9224.mjs --mission <id> --tape <tape.json> [--tag <name>] [--out <dir>] [--fresh] [--fast-raf]
async function mainCli() {
  const args = process.argv.slice(2);
  const getArg = (k, def = null) => {
    const i = args.indexOf(k);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
  };
  const missionId = getArg('--mission');
  const tapePath = getArg('--tape');
  const tag = getArg('--tag', `${missionId || 'mission'}_v2_${Date.now()}`);
  const outDir = getArg('--out', DEFAULT_OUT_DIR);
  const fresh = args.includes('--fresh');
  const useGpu = args.includes('--gpu');
  const useNativeRAF = !args.includes('--fast-raf');

  if (!missionId || !tapePath) {
    console.log('Usage: node run_mission_v2_9224.mjs --mission <id> --tape <tape.json> [--tag <name>] [--out <dir>] [--fresh] [--gpu] [--fast-raf]');
    process.exit(1);
  }

  const tape = JSON.parse(fs.readFileSync(tapePath, 'utf8'));
  const session = await launchExp9224({ verbose: true, freshProfile: fresh, useGpu });
  try {
    const res = await session.evaluate(`(async () => {
      const E = window.__EXP_V2;
      const { g, stepAssign, travelClean, readSoundCue } = E;
      const id = ${JSON.stringify(missionId)};
      const tapeFrames = ${JSON.stringify(tape.frames || [])};
      const useNativeRAF = ${JSON.stringify(useNativeRAF)};
      const rows = [];
      let prevX = null, prevZ = null;
      const m = await travelClean(id, { useNativeRAF });
      let prevEndedCues = g.sound?.endedCues ?? 0;
      for (let f = 0; f < tapeFrames.length && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
        const inp = tapeFrames[f];
        const ps = inp.ps || {};
        stepAssign(m, inp.held || [], inp.pressed || [], ps, inp.lookX || 0, inp.lookY || 0, !!inp.driving, inp.choice);
        const p = g.runner.position;
        const stepDist = prevX === null ? 0 : Math.hypot(p.x - prevX, p.z - prevZ);
        prevX = p.x; prevZ = p.z;
        const cue = readSoundCue(prevEndedCues);
        prevEndedCues = cue.endedCues;
        const car = g.driving?.active;
        rows.push({
          f: f + 1,
          ph: m.phase ?? null,
          status: m.status ?? null,
          activeMs: (m.attempt?.activeMs ?? 0) - (m.__expStartMs ?? 0),
          clock: m.clock ?? null,
          interactive: typeof m.interactive === 'boolean' ? m.interactive : (m.interactive ?? null),
          working: typeof m.working === 'boolean' ? m.working : (m.working ?? null),
          x: p.x, y: p.y, z: p.z,
          vx: g.runner.vx || 0, vz: g.runner.vz || 0,
          yaw: g.runner.yaw ?? 0, yawView: g.runner.yawView ?? 0,
          lift: g.runner.lift ?? 0, stepDist,
          in: {
            held: inp.held || [],
            pressed: inp.pressed || [],
            side: ps.side ?? 0,
            forward: ps.forward ?? 0,
            accelerate: ps.accelerate ?? 0,
            brake: ps.brake ?? 0,
            space: !!ps.space,
            sprint: !!ps.sprint,
            lookX: inp.lookX || 0,
            lookY: inp.lookY || 0,
            driving: !!inp.driving,
            choice: inp.choice ?? null,
          },
          cueBits: cue.cueBits,
          endedCues: cue.endedCues,
          speaking: cue.speaking,
          line: cue.line,
          recording: !!g.campaign?.recording,
          bumped: !!g.driving?.bumped,
          cp: m.course?.timer?.checkpoint ?? null,
          car: car ? { x: car.x, z: car.z, yaw: car.yaw, speed: car.speed, slide: g.driving.slide ?? 0 } : null,
        });
      }
      const activeMs = (m.attempt?.activeMs ?? 0) - (m.__expStartMs ?? 0);
      return {
        summary: {
          mission: id,
          tag: ${JSON.stringify(tag)},
          status: m.status,
          activeMs,
          sec: activeMs / 1000,
          err: (m.attempt?.errors ?? 0) - (m.__expStartErr ?? 0),
          frames: rows.length,
          travel: E.lastTravel,
        },
        rows,
      };
    })()`, 180000);
    session.recycleCounter++;
    const hygiene = await session.hygiene();
    const saved = await saveTelemetry(
      outDir,
      tag,
      {
        ...res.summary,
        launchMs: session.launchMs,
        focusEmulationEnabled: session.focusEmulationEnabled,
        webLifecycleState: session.webLifecycleState,
        initInfo: session.initInfo,
        hygiene,
      },
      res.rows,
    );
    console.log('[SAVED]', JSON.stringify(saved));
  } finally {
    await session.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  mainCli().catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
  });
}
