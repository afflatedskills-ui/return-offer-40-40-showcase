// Headless Verified Production FULL 40/40 Single-Session Run — PORT 9224 ONLY
// NEVER connects to port 9222 (Dev) or port 9223 (Staging).
// Uses native g.updateOpening(UK) for localhost and g.updateAssignment(UK, m) for #2..#40.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { launchShowcase as launchProd, closeShowcase as closeProd } from '../../showcase_full_40_video/showcase_harness_9224.mjs';
import { buildPagePacerBootstrap } from '../prod/upload_pacer.mjs';
import {
  DEFAULT_MAX_QUEUE_DEPTH,
  buildVideoTelemetry,
  createCapFrameHandler,
  createCapStats,
  createFrameCaptureQueue,
  finishFfmpegPipe,
} from '../showcase/frame_capture_queue.mjs';
import { ACTS12_ORDER, ACTS12_CONFIGS } from 'file:///home/username/WorkBuddy%20AI/2026-12-25-10-07-52/return-offer-tas/prod/controllers/acts12_data.mjs';
import { ACTS35_ORDER, ACTS35_CONFIGS } from 'file:///home/username/WorkBuddy%20AI/2026-12-25-10-07-52/return-offer-tas/prod/controllers/acts35_data.mjs';
import { GIGS_ORDER, GIGS_CONFIGS } from 'file:///home/username/WorkBuddy%20AI/2026-12-25-10-07-52/return-offer-tas/prod/controllers/gigs_data.mjs';

const OUT_DIR = '/home/username/return-offer-live-telemetry/experimental/iter4_nextgen/full40_v6b';
const RESULTS_PATH = path.join(OUT_DIR, 'full_40_v6b_results.json');
const RECORD_VIDEO = process.env.FULL40_V6B_RECORD !== '0';
const LOCALHOST_2295_RETURN_YAWS = JSON.parse(fs.readFileSync('/tmp/ro_v8_opt/wave35/01_localhost_best.json', 'utf8')).return_yaws;
const ALIGNMENT_926_BEST = JSON.parse(fs.readFileSync('/tmp/ro_v8_opt/wave35/06_alignment_best.json', 'utf8'));
const TP38_W36_TAPE = JSON.parse(fs.readFileSync('/tmp/ro_v8_opt/wave36/38_twinpeaks_w36_best.json', 'utf8')).tape;
const EXIT_TC010_ANGS = JSON.parse(fs.readFileSync('/home/username/return-offer-live-telemetry/experimental/iter10_neon/exit_iter10_free_k627_tc010.json', 'utf8')).angs;
const TERMSHEETWAR_259_ANGS = JSON.parse(fs.readFileSync('/tmp/ro_v8_opt/depth3/24_termsheetwar_best.json', 'utf8')).angs;
const LOMBARD_472_RAW = JSON.parse(fs.readFileSync('/tmp/ro_v8_opt/ceiling/36_lombard_ceiling.json', 'utf8')).tape;
const LOMBARD_472_TAPE = {
  steer: LOMBARD_472_RAW.steer,
  acc: LOMBARD_472_RAW.fwd.map(f => (f > 0 ? Math.min(1, 0.05 + 0.95 * f) : (f < 0 ? f : 0))),
  space: LOMBARD_472_RAW.space,
};
const MORNINGAFTER_70_TAPE = JSON.parse(fs.readFileSync('/tmp/ro_v8_opt/depth3/14_morningafter_best.json', 'utf8')).tape;
const FULL_MP4 = path.join(OUT_DIR, 'return_offer_full_40_showcase_30fps.mp4');
const ACTIVE_MP4 = path.join(OUT_DIR, 'return_offer_active_gameplay_30fps.mp4');
const FFMPEG_BIN = '/home/username/.local/opt/minimax-design/resources/ffmpeg/ffmpeg';

function startFfmpegPipe(outPath, label) {
  const args = [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-framerate', '30',
    '-i', '-',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '19',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outPath,
  ];
  const proc = spawn(FFMPEG_BIN, args, { stdio: ['pipe', 'ignore', 'pipe'] });
  const stderrTail = [];
  proc.stderr.on('data', (chunk) => {
    const s = chunk.toString();
    stderrTail.push(s);
    if (stderrTail.length > 20) stderrTail.shift();
  });
  const pipe = { proc, label, outPath, stderrTail, frames: 0, lastError: null };
  proc.on('error', (err) => {
    pipe.lastError = err;
    console.error(`[ffmpeg:${label}:error]`, err);
  });
  proc.stdin.on('error', (err) => {
    pipe.lastError = err;
    console.error(`[ffmpeg:${label}:stdin:error]`, err?.message || err);
  });
  return pipe;
}
const ACTS35_PRE_FINAL = ACTS35_ORDER.filter(x => x.id !== 'returnoffer');
const RETURNOFFER_ITEM = ACTS35_ORDER.find(x => x.id === 'returnoffer');
if (!RETURNOFFER_ITEM) throw new Error('Missing returnoffer in ACTS35_ORDER');
const ALL_EVENTS = [
  ...ACTS12_ORDER.map(x => ({ ...x, category: 'story_1_13', cfg: ACTS12_CONFIGS[x.id] })),
  ...ACTS35_PRE_FINAL.map(x => ({ ...x, category: 'story_14_25', cfg: ACTS35_CONFIGS[x.id] })),
  ...GIGS_ORDER.map(x => ({ ...x, category: x.kind === 'Job' ? 'side_job' : 'timed_run', cfg: GIGS_CONFIGS[x.id] })),
  { ...RETURNOFFER_ITEM, category: 'story_14_25', cfg: ACTS35_CONFIGS[RETURNOFFER_ITEM.id] },
].map((item, idx) => {
  const num = idx + 1;
  let cfg = item.cfg;
  if (item.id === 'localhost') {
    cfg = {
      ...cfg,
      name: 'w22_e72_p16_32_obs035',
      obsR: 0.35,
      probeD1: 1.6,
      probeD2: 3.2,
      returnProactiveERadius: 7.2,
      returnYaws: LOCALHOST_2295_RETURN_YAWS,
    };
  } else if (item.id === 'driver') {
    cfg = {
      ...cfg,
      name: 'H1_stop0_266W_1C_100Sp_baseS1',
      mode: 'seq',
      s0W: 266, s0C: 1, s0S: 0, s0Sp: 100,
      s1W: 429, s1C: 0, s1S: 0, s1Sp: 124,
    };
  } else if (item.id === 'alignment') {
    cfg = {
      ...cfg,
      name: 'w35_926f',
      mode: 'w35_tape',
      cand: ALIGNMENT_926_BEST,
    };
  } else if (item.id === 'boardbudget') {
    cfg = {
      ...cfg,
      name: 'C_53p5_72p5',
      proR: 1.90,
      ringM: 1.2495,
      edgeCreep: true,
      stopTol: 0.02,
      serveOff: 0.005,
      p1: true,
      p1BackUntilZ: -4776.6,
      p1SprintStartF: 53,
      p1Pre: 0.5,
      p2: true,
      p2BackUntilZ: -4777.5,
      p2SprintStartF: 72,
      p2Pre: 0.5,
    };
  } else if (item.id === 'thekeynote') {
    cfg = { ...cfg, name: 'pb_p0_check', p0: true };
  } else if (item.id === 'exit') {
    cfg = { ...cfg, name: 'iter10_free_k627_tc010', angs: EXIT_TC010_ANGS };
  } else if (item.id === 'morningafter') {
    cfg = { ...cfg, name: 'd4c_70f', tape: MORNINGAFTER_70_TAPE };
  } else if (item.id === 'renewal') {
    cfg = { ...cfg, name: 'ws5_270f', mode: 'cand_270f' };
  } else if (item.id === 'termsheetwar') {
    cfg = { ...cfg, name: 'd4a_259f', angs: TERMSHEETWAR_259_ANGS };
  } else if (item.id === 'lombard-trial') {
    cfg = { ...cfg, name: 'd4a_472f', tape: LOMBARD_472_TAPE };
  } else if (item.id === 'burrito') {
    cfg = { ...cfg, name: 'w36_take3_cd125_sp645_r25', warnBrakeCd: 0.125, scanHoldSpd: 0.645, reach: 2.5, cycleTake3: true };
  } else if (item.id === 'twin-peaks-drift') {
    cfg = { ...cfg, name: 'w36_942f_dither0121', mode: 'w36_tape', tape: TP38_W36_TAPE };
  } else if (item.id === 'ferry-dash') {
    cfg = { ...cfg, name: 'w39_dz_780_840', dzWin: [780, 840] };
  }
  return { ...item, cfg, num };
});

let prod;
let ffFull = null;
let ffActive = null;
let capQueue = null;
const runStartWall = Date.now();
const capStats = createCapStats();

try {
  const seedBackup = null;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  if (RECORD_VIDEO) {
    ffFull = startFfmpegPipe(FULL_MP4, 'full');
    ffActive = startFfmpegPipe(ACTIVE_MP4, 'active');
    capQueue = createFrameCaptureQueue({
      ffFull,
      ffActive,
      maxQueueDepth: DEFAULT_MAX_QUEUE_DEPTH,
      capStats,
    });
  }

  prod = await launchProd({ verbose: true, freshProfile: false });
  console.log('[VIEWPORT]', JSON.stringify(prod.initCheck?.viewport));
  console.log('[GPU]', JSON.stringify(prod.initCheck?.gpu));

  // Register frame-locked capture binding (decoupled ack + bounded async dual-pipe queue)
  await prod.send('Runtime.addBinding', { name: '__capFrame' });
  prod.onBinding(
    '__capFrame',
    RECORD_VIDEO
      ? createCapFrameHandler({
          captureScreenshot: () => prod.send('Page.captureScreenshot', {
            format: 'jpeg',
            quality: 86,
            fromSurface: true,
            optimizeForSpeed: true,
          }, 30000),
          ackBrowser: () => prod.send('Runtime.evaluate', {
            expression: 'window.__capResolve && window.__capResolve()',
          }, 15000).catch(() => {}),
          queue: capQueue,
          capStats,
        })
      : async () => {
          await prod.send('Runtime.evaluate', {
            expression: 'window.__capResolve && window.__capResolve()',
          }, 15000).catch(() => {});
        },
  );

  // Install shared runtime helpers once inside the page.
  const initRuntime = await prod.evaluate(`(() => {
    const g = globalThis[Symbol.for('rog-game')]();
    const origRAF = (window.__realRAF ??= window.requestAnimationFrame);
    const fastRAFPending = new Set();
    const fastRAF = cb => {
      const tid = setTimeout(() => {
        fastRAFPending.delete(tid);
        cb(performance.now());
      }, 16);
      fastRAFPending.add(tid);
      return tid;
    };
    const stopFastRAF = () => {
      for (const tid of fastRAFPending) clearTimeout(tid);
      fastRAFPending.clear();
      window.requestAnimationFrame = () => 0;
    };
    const UK = 1 / 60;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const K = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
    const yawTo = (a, b) => Math.atan2(b.x - a.x, -(b.z - a.z));
    const invSteer = t => {
      if (Math.abs(t) < 1e-6) return 0;
      return Math.sign(t) * clamp(0.12 + 0.80 * Math.pow(Math.min(1, Math.abs(t)), 1 / 1.35), 0, 1);
    };
    const invPG = (targetX, targetY, dz = 0.16) => {
      const m = Math.hypot(targetX, targetY);
      if (m < 1e-6) return [0, 0];
      const clampedM = Math.min(1, m);
      const rawM = dz + (1 - dz) * clampedM;
      return [(targetX / m) * rawM, (targetY / m) * rawM];
    };
    const invPg1 = (y) => {
      const a = Math.abs(y);
      if (a < 1e-6) return 0;
      return Math.sign(y) * (0.16 + 0.84 * Math.min(1, a));
    };
    const neutral = () => ({ value: 0, pressed: false, touched: false });
    const pad = {
      id: 'T', connected: true, index: 0, mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, neutral),
      timestamp: performance.now(),
    };
    const origGP = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });

    // PROD: live g.campaign untouched (zero stubs).
    // Extend only the client-side AbortSignal timeout (4s -> 30s) for slow live /api/fundraises RTT,
    // and passively observe /api/campaigns/ responses to pace 180-frame chunk flushes.
    const pacerRuntime = ${buildPagePacerBootstrap()};
    const uploadPacer = window.__uploadPacer ?? pacerRuntime.createUploadPacer(pacerRuntime.DEFAULT_PACER_CONFIG);
    pacerRuntime.installFetchObserver(window, uploadPacer, pacerRuntime.DEFAULT_PACER_CONFIG);

    const snap = (label) => {
      const st = g.career.state;
      const raw = localStorage.getItem('return-offer.progress.v1');
      const ls = raw ? JSON.parse(raw) : null;
      return {
        label,
        isFreshSave: raw === null,
        nextId: g.career?.next?.id ?? null,
        sideJobsLeft: g.career?.sideJobsLeft ?? null,
        completedCount: (st.completed ?? []).length,
        completed: [...(st.completed ?? [])],
        storyRuns: structuredClone(st.runs ?? {}),
        sideRuns: structuredClone(st.side?.runs ?? {}),
        lsStoryRunKeys: ls?.runs ? Object.keys(ls.runs) : [],
        lsSideRunKeys: ls?.side?.runs ? Object.keys(ls.side.runs) : [],
        lsCompleted: ls?.completed ?? [],
        lsRawBytes: raw ? raw.length : 0,
      };
    };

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

    const paceUpload = pacerRuntime.createPaceUpload(() => g.campaign, uploadPacer);

    const renderFramePure = () => {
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
    };

    let capTick = 0;
    let prevAssignActiveMs = -1;
    let prevOpeningActiveMs = -1;
    const emitCap = async (isActiveTick, repeat = 1) => {
      renderFramePure();
      const count = Math.max(1, Math.floor(Number(repeat) || 1));
      await new Promise((resolve) => {
        window.__capResolve = resolve;
        window.__capFrame(JSON.stringify({ tick: capTick, active: !!isActiveTick, repeat: count }));
      });
    };

    const stepAssign = async (m, held = [], pressed = [], ps = {}, lookX = 0, lookY = 0, driving = false, choice = undefined, gpDrivingArg = false, swipe = undefined) => {
      await paceUpload();
      const beforeMs = m?.attempt?.activeMs ?? 0;
      prepControls(held, pressed, ps, lookX, lookY, driving, choice, gpDrivingArg, swipe);
      g.updateAssignment(UK, m);
      g.sound.update(UK, g.runner.position);
      g.controls.endFrame();
      if (swipe !== undefined) { g.controls.swipe = undefined; g.controls.dragArea = undefined; }
      const afterMs = m?.attempt?.activeMs ?? 0;
      const isActiveTick = afterMs > beforeMs;
      prevAssignActiveMs = afterMs;
      capTick++;
      if (capTick % 2 === 0) await emitCap(isActiveTick);
      if (g.campaign?.frames?.length === 0) await g.campaign.uploaded;
    };

    const stepOpening = async (held = [], pressed = [], ps = {}, lookX = 0) => {
      await paceUpload();
      const beforeMs = g.opening?.attempt?.activeMs ?? 0;
      prepControls(held, pressed, ps, lookX, 0, false, undefined, false, undefined);
      g.updateOpening(UK);
      g.sound.update(UK, g.runner.position);
      g.controls.endFrame();
      const afterMs = g.opening?.attempt?.activeMs ?? 0;
      const isActiveTick = afterMs > beforeMs;
      prevOpeningActiveMs = afterMs;
      capTick++;
      if (capTick % 2 === 0) await emitCap(isActiveTick);
      if (g.campaign?.frames?.length === 0) await g.campaign.uploaded;
    };

    let lastTravelCap = 0;
    const rawCapOnly = async (phase, repeat = 1) => {
      const count = Math.max(1, Math.floor(Number(repeat) || 1));
      await new Promise((resolve) => {
        window.__capResolve = resolve;
        window.__capFrame(JSON.stringify({ tick: capTick, active: false, phase, repeat: count }));
        capTick += count;
      });
    };

    const travelClean = async (id) => {
      lastTravelCap = 0;
      // 2 frames right before g.travel(job)
      await rawCapOnly('travel_pre', 2);
      lastTravelCap += 2;

      let travelTick = 0;
      let travelDone = false;
      let capBusy = false;
      let capInFlight = Promise.resolve();
      const travelPending = new Set();

      const travelRAF = (cb) => {
        const tid = setTimeout(async () => {
          travelPending.delete(tid);
          if (travelDone) return;
          if (capBusy) {
            await capInFlight;
            if (travelDone) return;
          }
          cb(performance.now());
          travelTick++;
          if (travelTick % 2 === 0 && !travelDone) {
            capBusy = true;
            lastTravelCap++;
            capInFlight = new Promise((resolve) => {
              window.__capResolve = () => { capBusy = false; resolve(); };
              window.__capFrame(JSON.stringify({ tick: travelTick, active: false, phase: 'travel' }));
            });
          }
        }, 16);
        travelPending.add(tid);
        return tid;
      };

      window.requestAnimationFrame = travelRAF;
      g.busy = false;
      const job = g.career.jobs.find(j => j.id === id);
      if (!job) throw new Error('Job not found: ' + id);
      try {
        await g.travel(job);
      } finally {
        travelDone = true;
        for (const tid of travelPending) clearTimeout(tid);
        travelPending.clear();
        await capInFlight;
        stopFastRAF();
      }
      g.atlas.close(); g.sound.pause(false); g.busy = false;
      g.controls.reset?.();
      g.controls.padActionNeedsRelease = false;
      g.controls.padSprint = false; g.controls.padStickHeld = false;
      g.controls.swipe = undefined;

      // 2 frames right after g.travel(job) settles
      await rawCapOnly('travel_post', 2);
      lastTravelCap += 2;
      return g.active;
    };

    const finishAssignmentNative = async (m, maxF = 450) => {
      let postDoneF = 0;
      for (let f = 0; f < maxF && g.active === m; f++) {
        postDoneF++;
        await stepAssign(m);
      }
      return { postDoneF, exitedNatively: g.active === null || g.active === undefined };
    };

    const walkTo = async (dest, sprint = true) => {
      const dx = dest.x - g.runner.position.x, dz = dest.z - g.runner.position.z;
      if (Math.hypot(dx, dz) < 0.01) return { lookX: 0, pad: {} };
      return { lookX: wrap(Math.atan2(dx, -dz) - g.runner.yawView), pad: { forward: 1, sprint } };
    };

    window.__f40 = {
      g, origRAF, origGP, UK, clamp, K, wrap, yawTo, invSteer, invPG, invPg1,
      snap, stepAssign, stepOpening, uploadPacer,
      travelClean, finishAssignmentNative, walkTo, fastRAF, stopFastRAF, renderFramePure, emitCap,
      rawCapOnly, getLastTravelCap: () => lastTravelCap,
    };
    return snap('init');
  })()`, 30000);

  console.log('[INIT]', JSON.stringify({
    isFreshSave: initRuntime.isFreshSave,
    nextId: initRuntime.nextId,
    sideJobsLeft: initRuntime.sideJobsLeft,
  }));

  // Capture 15 pre-opening / launch frames (0.5s at 30fps) before #01 localhost starts
  console.log('[LAUNCH_HOLD] Capturing 15 pre-opening frames (0.5s) from initial state...');
  await prod.evaluate(`(async () => {
    await window.__f40.rawCapOnly('launch_pre', 15);
  })()`, 60000);
  console.log('[LAUNCH_HOLD] Done (totalCapFrames=' + capStats.totalCapFrames + ').');

  const resumedState = await prod.evaluate(`(() => {
    const g = globalThis[Symbol.for('rog-game')]();
    return {
      campaignId: g.campaign?.status?.id ?? g.career?.state?.campaign ?? null,
      completed: g.career?.state?.completed ?? [],
      sideRuns: Object.keys(g.campaign?.status?.side?.runs ?? {}),
      nextId: g.career?.next?.id ?? null,
    };
  })()`, 30000);
  console.log('[RESUME]', JSON.stringify(resumedState));
  const resumedDoneSet = new Set([...(resumedState.completed || []), ...(resumedState.sideRuns || [])]);
  const backupRowById = new Map((seedBackup?.rows || []).map(x => [x.id, x]));
  const rows = [];

  for (const item of ALL_EVENTS) {
    if (resumedDoneSet.has(item.id)) {
      const prev = backupRowById.get(item.id);
      if (prev) {
        rows.push({ ...prev, num: item.num, category: item.category });
        console.log(`[${String(item.num).padStart(2)}/40] ${item.id.padEnd(19)} RESUMED (verified act=${prev.actualSec.toFixed(3)}s err=${prev.errors} comp=${prev.campSt?.completed ?? '?'})`);
      } else {
        console.log(`[${String(item.num).padStart(2)}/40] ${item.id.padEnd(19)} RESUMED (already done)`);
      }
      continue;
    }
    capStats.missionCapFrames = 0;
    capStats.missionActiveCapFrames = 0;
    capStats.missionTravelCapFrames = 0;
    capStats.missionCapMs = 0;
    const runRes = await prod.evaluate(`(async () => {
      const B = window.__f40;
      const { g, UK, clamp, K, wrap, yawTo, invSteer, invPG, invPg1, snap, stepAssign, stepOpening, travelClean, finishAssignmentNative, walkTo, fastRAF, stopFastRAF } = B;
      const id = ${JSON.stringify(item.id)};
      const category = ${JSON.stringify(item.category)};
      const cfg = ${JSON.stringify(item.cfg)};
      const isStory = category.startsWith('story_');
      const nextBefore = g.career?.next?.id ?? null;
      const sideLeftBefore = g.career?.sideJobsLeft ?? null;

      // ===== #1 localhost (Opening sequence) =====
      if (id === 'localhost') {
        window.requestAnimationFrame = fastRAF;
        
        g.busy = false;
        g.active?.leave();
        g.active = null;
        g.inOpening = true;
        const op = g.opening;
        stopFastRAF();

        op.restart();
        g.beginMission(g.firstJob);
        op.start(g.career.startAttempt(g.firstJob));
        g.started = true;

        const LEGACY_OFFSETS = [0.25, -0.25, 0.5, -0.5, 0.85, -0.85, 1.2, -1.2];
        let wpIdx = 0, retIdx = 0, loopF = 0, postDoneF = 0;
        for (let f = 0; f < 6600 && op.stage !== 'done'; f++) {
          loopF = f + 1;
          const curPos = g.runner.position;
          const st = op.stage;
          if (st === 'chase') {
            if (op.nearTrunk) await stepOpening(['KeyE'], ['KeyE'], { forward: 1, sprint: true });
            else {
              let tgt = op.trunk;
              if (cfg.chaseMode === 'chord_to_intercept' && cfg.chaseTarget && K(curPos, op.trunk) > (cfg.chaseFallbackDist ?? 3.0)) {
                tgt = cfg.chaseTarget;
              }
              const des = yawTo(curPos, tgt);
              await stepOpening(['KeyE'], ['KeyE'], { forward: 1, sprint: true }, wrap(des - g.runner.yawView));
            }
          } else if (st === 'verify' || (st === 'unlocked' && !op.locked)) {
            await stepOpening(['KeyE'], ['KeyE']);
          } else if (st === 'return') {
            const r = op.recall, rInfo = r.player, pos = g.runner.position;
            if (K(pos, op.drop) < cfg.returnProactiveERadius) {
              retIdx++;
              await stepOpening(['KeyE'], ['KeyE'], { forward: 1, sprint: true });
              continue;
            }
            if (cfg.returnYaws && cfg.returnYaws.length) {
              const yawCmd = cfg.returnYaws[Math.min(retIdx++, cfg.returnYaws.length - 1)];
              await stepOpening([], [], { forward: 1, sprint: true }, wrap(yawCmd - g.runner.yawView));
              continue;
            }
            const probe = (ang, dist, rad = cfg.obsR) => {
              const px = pos.x + Math.sin(ang) * dist, pz = pos.z - Math.cos(ang) * dist;
              const py = g.city.ground({ x: px, z: pz });
              const sf = g.collision.safePoint({ x: px, z: pz, y: py }, rad, py);
              return Math.hypot(sf.x - px, sf.z - pz);
            };
            let target = op.drop;
            if (r.phase === 'retired' && cfg.waypoints && wpIdx < cfg.waypoints.length) {
              while (wpIdx < cfg.waypoints.length && K(pos, cfg.waypoints[wpIdx]) < cfg.waypoints[wpIdx].r) wpIdx++;
              if (wpIdx < cfg.waypoints.length) target = cfg.waypoints[wpIdx];
            }
            let des = yawTo(pos, target);
            const inDanger = (r.phase === 'lock' || r.phase === 'sweep') && !r.swept;
            if (inDanger && r.near(cfg.redNear)) {
              const sign = Math.sign(r.clear || 1) * (cfg.flipRedSide ? -1 : 1);
              const safeAcross = r.side - cfg.redPush * sign;
              const p = op.road.sample(Math.max(0, rInfo.s - cfg.redLook));
              des = yawTo(pos, { x: p.x + Math.cos(p.yaw) * safeAcross, z: p.z + Math.sin(p.yaw) * safeAcross });
            } else {
              if (probe(des, cfg.probeD1) > 0.12 || probe(des, cfg.probeD2) > 0.15) {
                for (const off of LEGACY_OFFSETS) {
                  if (probe(des + off, cfg.probeD1) < 0.08 && probe(des + off, cfg.probeD2) < 0.12) {
                    des += off;
                    break;
                  }
                }
              }
            }
            for (const cart of r.carts) {
              if (cart.hit || (cart.travel ?? 0) >= 7.4) continue;
              const cp = cart.robot.root.position;
              if (K(pos, cp) < cfg.cartR) des = yawTo(cp, pos);
            }
            await stepOpening([], [], { forward: 1, sprint: true }, wrap(des - g.runner.yawView));
          } else {
            await stepOpening();
          }
        }
        const stAtDone = op.stage;
        const activeMs = op.attempt.activeMs;
        const sec = +(activeMs / 1000).toFixed(3);
        const err = op.attempt.errors;
        for (let f = 0; f < 3450 && g.inOpening; f++) {
          postDoneF++;
          await stepOpening();
        }
        await g.campaign.uploaded;
        const campSt = g.campaign.status ? {
          id: g.campaign.status.id,
          phase: g.campaign.status.phase,
          sequence: g.campaign.status.sequence,
          completed: g.campaign.status.completed,
          forgiven: !!g.campaign.status.forgiven,
          hasRestart: !!g.campaign.status.restart,
          link: g.campaign.status.link ?? null,
          sideCount: Object.keys(g.campaign.status.side?.runs ?? {}).length,
          perf: g.campaign.status.performance ?? null,
        } : null;
        const campNotice = g.campaign.notice ? { ...g.campaign.notice } : null;
        const s = snap('after_' + id);
        return {
          id, st: stAtDone, activeMs, sec, err, frames: loopF, postDoneF,
          exitedNatively: !g.inOpening,
          nextBefore, nextAfter: s.nextId,
          sideLeftBefore, sideLeftAfter: s.sideJobsLeft,
          persisted: !!s.storyRuns[id] && s.lsStoryRunKeys.includes(id),
          recordedActiveMs: s.storyRuns[id]?.activeMs ?? null,
          recordedSec: s.storyRuns[id] ? +(s.storyRuns[id].activeMs / 1000).toFixed(3) : null,
          recordedErr: s.storyRuns[id]?.errors ?? null,
          campSt, campNotice,
        };
      }

      const prevMuted = g.sound.muted;
      if (id === 'burrito') g.sound.muted = true;
      let m = await travelClean(id);
      let burritoCycles = 0;
      if (id === 'burrito' && cfg.cycleTake3) {
        for (let c = 0; c < 12; c++) {
          burritoCycles++;
          await stepAssign(m, [], [], {}, 0, 0);
          if (g.sound?.sample === 'sidecar01-3') break;
          m = await travelClean(id);
        }
      }
      let frames = 0;
      const diag = id === 'runwayweather' ? { sprintBuyer: m.sprint?.buyer ?? null } : null;

      // ===== ACTS I–II (#2..#13) =====
      if (id === 'whiteboard') {
        let rollingF = 0;
        for (let f = 0; f < 3600 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const ph = m.phase, obj = m.objective;
          if (ph === 'catch' && m.window) {
            const nc = m.clock + UK;
            const cursor = 0.5 + 0.48 * Math.sin(nc * 3.77 - 1.57);
            const ok = Math.abs(cursor - m.window.center) <= m.window.tolerance;
            await stepAssign(m, [], ok ? ['KeyE'] : []);
          } else if (m.board?.frame?.position && ph !== 'catch') {
            const p = m.board.frame.position;
            let w;
            if (ph !== 'rolling') {
              const tgt = (typeof m.path === 'function' && typeof m.at === 'number') ? (m.path(m.at + (cfg.preLead ?? 8.0)) || p) : p;
              w = await walkTo(tgt);
            } else {
              if (cfg.mode === 'bptt' && cfg.yawView && rollingF < cfg.yawView.length) {
                w = { pad: { forward: 1, sprint: true }, lookX: wrap(cfg.yawView[rollingF] - g.runner.yawView) };
              } else {
                const tgt = (typeof m.path === 'function' && typeof m.at === 'number') ? (m.path(m.at + (cfg.lead ?? 5.0)) || p) : p;
                w = await walkTo(tgt);
              }
              rollingF++;
            }
            await stepAssign(m, ['KeyE'], ['KeyE'], w.pad, w.lookX);
          } else if (obj?.prompt) await stepAssign(m, [], ['KeyE']);
          else if (obj?.destination) { const w = await walkTo(obj.destination); await stepAssign(m, [], [], w.pad, w.lookX); }
          else await stepAssign(m, [], ['KeyE']);
        }
      } else if (id === 'thermal') {
        const yaw = m.job.yaw;
        const legDash = [0, 0, 0];
        for (let f = 0; f < 4400 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'call') {
            await stepAssign(m, ['KeyE'], ['KeyE']);
          } else if (m.phase === 'run') {
            if (m.cooldown > 0) { await stepAssign(m); continue; }
            const li = m.index;
            const leg = m.course.legs[li];
            const clk = cfg.useCourseClock ? m.course.clock : m.clock;
            const vec = cfg.angles[li] || [];
            const di = legDash[li];
            let doE = false, des = yaw, jump = false;
            if (di < vec.length) {
              des = vec[di];
              for (const j of leg.joints) {
                const ph = (clk + (j.phase || 0)) % 2.7;
                if (ph >= 1.15 && ph <= 1.85 && K(g.runner.position, j) < cfg.jDist && !g.runner.lift) jump = true;
              }
            } else {
              doE = true;
              des = yaw;
            }
            if (doE) {
              await stepAssign(m, ['KeyE'], ['KeyE'], { forward: 0, sprint: false }, wrap(des - g.runner.yawView));
            } else {
              legDash[li]++;
              await stepAssign(m, jump ? ['Space'] : [], jump ? ['Space'] : [], { forward: 1, sprint: true }, wrap(des - g.runner.yawView));
            }
          } else await stepAssign(m);
        }
      } else if (id === 'labels') {
        for (let f = 0; f < 4800 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.playing) {
            if (m.phase === 'brief') await stepAssign(m, [], ['KeyE']);
            else { await stepAssign(m); }
            continue;
          }
          if (m.phase === 'walk') {
            const dest = cfg.tx[m.shot];
            const w = await walkTo(dest, true);
            const fireE = cfg.alwaysE ? K(g.runner.position, dest) < 3.5 : !!m.close;
            await stepAssign(m, [], fireE ? ['KeyE'] : [], w.pad, w.lookX);
          } else if (m.phase === 'focus') {
            const ans = Number(m.shot === 1);
            await stepAssign(m, [], ['KeyE'], {}, 0, 0, false, ans);
          } else await stepAssign(m);
        }
      } else if (id === 'driver') {
        const reach = m.reach;
        let s0f = 0, s1f = 0;
        for (let f = 0; f < 4300 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const ph = m.phase;
          if (ph === 'brief' || ph === 'ready' || ph === 'sign') {
            await stepAssign(m, [], ['KeyE']);
          } else if (ph === 'drive') {
            const car = g.driving.active;
            if (!car) { await stepAssign(m); continue; }
            const ahead = m.road.sample(Math.min(m.road.length, m.at + Math.max(8, Math.abs(car.speed) * 0.45)));
            const turn = wrap(Math.atan2(ahead.x - car.x, -(ahead.z - car.z)) - car.yaw);
            if (cfg.mode === 'seq') {
              const rawSteerAccel = clamp(turn * 3.0, -1, 1);
              const rawSteerBrake = Math.abs(m.side) > 0.25 ? clamp(turn * 1.5, -0.20, 0.20) : 0;
              const idx = m.stop === 0 ? s0f++ : s1f++;
              const W = m.stop === 0 ? cfg.s0W : cfg.s1W;
              const C = m.stop === 0 ? cfg.s0C : cfg.s1C;
              const S = m.stop === 0 ? cfg.s0S : cfg.s1S;
              if (idx < W) {
                await stepAssign(m, [], [], { side: invSteer(rawSteerAccel), accelerate: 1, brake: 0 }, 0, 0, true);
              } else if (idx < W + C) {
                await stepAssign(m, [], [], { side: invSteer(rawSteerAccel), accelerate: 0, brake: 0 }, 0, 0, true);
              } else if (idx < W + C + S) {
                await stepAssign(m, [], [], { side: invSteer(rawSteerBrake), accelerate: 0, brake: 1 }, 0, 0, true);
              } else {
                await stepAssign(m, ['Space'], [], { side: invSteer(rawSteerBrake), accelerate: 0, brake: 0 }, 0, 0, true);
              }
            } else {
              const stopAt = m.stop === 0 ? 163 : 373;
              const margin = m.stop === 0 ? cfg.m0 : cfg.m1;
              const targetS = stopAt - reach + margin;
              const rem = targetS - m.at;
              const v = Math.max(0, car.speed);
              const brakeDist = Math.max(0, (v * v - 0.47 * 0.47) / (2 * cfg.k));
              if (rem <= brakeDist) {
                const rawSteer = Math.abs(m.side) > 0.25 ? clamp(turn * 1.5, -cfg.brakeClamp, cfg.brakeClamp) : 0;
                await stepAssign(m, ['Space'], [], { side: invSteer(rawSteer), brake: 1, accelerate: 0 }, 0, 0, true);
              } else {
                const rawSteer = clamp(turn * cfg.accelGain, -1, 1);
                await stepAssign(m, [], [], { side: invSteer(rawSteer), accelerate: 1, brake: 0 }, 0, 0, true);
              }
            }
          } else await stepAssign(m);
        }
      } else if (id === 'alignment') {
        if (cfg.mode === 'w35_tape' && cfg.cand) {
          const sneakFwd = cfg.cand.sneak_cfg.fwd;
          const cableAngs = cfg.cand.cable_cfg.angs;
          const tgtHandoverX = cfg.cand.weights_cfg.target_end_x;
          let sneakIdx = 0, cableIdx = 0;
          for (let f = 0; f < 4400 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
            frames++;
            const ph = m.phase;
            if (ph === 'brief') await stepAssign(m, [], ['KeyE']);
            else if (ph === 'weights') {
              const pl = m.place, drop = m.drop;
              const good = drop.plates.filter(p => !p.bad).sort((a, b) => (b.fall - a.fall) || (b.size - a.size));
              let tgtX = 0.0;
              if (good.length) {
                const topFall = good[0].fall;
                const sameWave = good.filter(p => topFall - p.fall < 0.05);
                if (drop.loaded >= 14) tgtX = tgtHandoverX;
                else { sameWave.sort((a, b) => b.size - a.size); tgtX = sameWave[0].x; }
              }
              const dx = tgtX - pl.x;
              const side = Math.abs(dx) > 0.001 ? clamp(dx * 8.0, -1, 1) : 0;
              await stepAssign(m, [], [], { side: invPg1(side), forward: 0, sprint: true });
            } else if (ph === 'sneak') {
              const u = sneakIdx < sneakFwd.length ? sneakFwd[sneakIdx] : 0.373333;
              sneakIdx++;
              await stepAssign(m, [], [], { forward: invPg1(u), side: 0, sprint: false });
            } else if (ph === 'photo') {
              const ready = m.clock >= 0.35 && m.watch?.gaze === 'away';
              await stepAssign(m, ready ? ['KeyE'] : [], ready ? ['KeyE'] : []);
            } else if (ph === 'cable') {
              const a = cableIdx < cableAngs.length ? cableAngs[cableIdx] : cableAngs[cableAngs.length - 1];
              cableIdx++;
              const [pgSide, pgFwd] = invPG(Math.sin(a), Math.cos(a));
              await stepAssign(m, [], [], { side: pgSide, forward: pgFwd, sprint: true });
            } else if (ph === 'choose') {
              await stepAssign(m, [], ['KeyE'], {}, 0, 0, false, 0);
            } else {
              await stepAssign(m);
            }
          }
        } else {
        const DT_A = 1 / 60, PE_A = 3.4, IE_A = -0.5, NE_A = 2.4, LE_A = 1.2, JE_A = 0.30;
        const GE_A = [1, 1.4, 1.1, 1.6], KE_A = 0.65, qE_A = 1.35;
        const Lp_A = (e, t, n) => e + clamp(t - e, -n, n);
        const Rp_A = (e, t, n, r) => e + (t - e) * (1 - Math.exp(-n * r));
        const invPg1_A = (y) => {
          const a = Math.abs(y);
          if (a < 1e-6) return 0;
          return Math.sign(y) * (0.16 + 0.84 * Math.min(1, a));
        };
        const oD_A = (oldZ, pos, dt, lim) => {
          const i = clamp(pos.z, lim.far, lim.near);
          const a = oldZ > lim.near + 0.01 || oldZ < lim.far - 0.01;
          return { x: clamp(pos.x, -lim.x, lim.x), z: a ? Lp_A(oldZ, i, dt * 5) : i };
        };
        const predictSpeed_A = (r, pl, fwd) => {
          const sneaked = clamp((PE_A - pl.z) / (PE_A - IE_A), 0, 1);
          const limX = 0.5 + (NE_A - 0.5) * (1 - sneaked);
          const c = Math.min(1, Math.abs(fwd));
          const d = fwd >= 0 ? 0 : Math.PI;
          const f = c * LE_A;
          const p = f > 0 ? 11 : 16;
          const vx = Rp_A(r.velocity.x, Math.sin(d) * f, p, DT_A);
          const vy = Rp_A(r.velocity.y, -Math.cos(d) * f, p, DT_A);
          const con = oD_A(pl.z, { x: pl.x + vx * DT_A, z: pl.z + vy * DT_A }, DT_A, { x: limX, near: PE_A, far: IE_A });
          const b = Math.hypot(con.x - pl.x, con.z - pl.z);
          return Rp_A(r.speed, b / DT_A, 23, DT_A);
        };
        const nextWatchDanger_A = (w) => {
          let gaze = w.gaze, left = w.left - DT_A, nap = w.nap, demo = w.demo, knock = Math.max(0, w.knock - DT_A), watched = w.watched;
          if (left <= 0) {
            if (gaze === 'watching') { gaze = 'away'; left += GE_A[nap++ % GE_A.length]; demo = false; }
            else if (gaze === 'away') { gaze = 'waking'; left += KE_A; }
            else { gaze = 'watching'; left += qE_A; watched = 0; }
          }
          if (gaze !== 'watching') return false;
          watched += DT_A;
          return (!demo && !(knock > 0) && watched >= JE_A - 1e-6);
        };
        let wpIdx = 0, cableStep = 0, prevCanRun = true, brakeLeft = 0, sneakF = 0;
        for (let f = 0; f < 4400 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'brief') await stepAssign(m, [], ['KeyE']);
          else if (m.phase === 'weights') {
            const pl = m.place;
            const drop = m.drop;
            const good = drop.plates.filter(p => !p.bad);
            good.sort((a, b) => (b.fall - a.fall) || (b.size - a.size));
            let tgtX = cfg.weightsPreX ?? 0;
            if (cfg.weightsPreX == null) {
              tgtX = 0;
              if (good.length) {
                const topFall = good[0].fall;
                const sameWave = good.filter(p => topFall - p.fall < 0.05);
                sameWave.sort((a, b) => b.size - a.size);
                tgtX = sameWave[0].x;
              }
            } else if (good.length) {
              const preX = cfg.weightsPreX, em = cfg.weightsEdgeMargin ?? 0.62, tgtEndX = cfg.weightsTgtEndX ?? 0.0;
              const topFall = good[0].fall;
              const sameWave = good.filter(p => topFall - p.fall < 0.05).sort((a, b) => b.size - a.size);
              const plate = sameWave[0];
              const bads = drop.plates.filter(p => p.bad && Math.abs(p.fall - plate.fall) < 0.08);
              if (drop.loaded >= 11) {
                let best = plate.x, bestScore = Math.abs(plate.x - tgtEndX);
                for (let off = -em; off <= em; off += 0.02) {
                  const cx = clamp(plate.x + off, -2.4, 2.4);
                  if (Math.abs(cx - plate.x) > em) continue;
                  if (bads.some(b => Math.abs(cx - b.x) < 0.58)) continue;
                  if (Math.abs(cx - tgtEndX) < bestScore) { bestScore = Math.abs(cx - tgtEndX); best = cx; }
                }
                tgtX = best;
              } else if (drop.next < 0.35 && plate.fall < 0.72) {
                tgtX = preX;
              } else {
                let best = plate.x, bestScore = Math.abs(plate.x - preX);
                for (let off = -em; off <= em; off += 0.02) {
                  const cx = clamp(plate.x + off, -2.4, 2.4);
                  if (Math.abs(cx - plate.x) > em) continue;
                  if (bads.some(b => Math.abs(cx - b.x) < 0.58)) continue;
                  if (Math.abs(cx - preX) < bestScore) { bestScore = Math.abs(cx - preX); best = cx; }
                }
                tgtX = best;
              }
            }
            const dx = tgtX - pl.x;
            const tol = cfg.weightsTol ?? cfg.wTol;
            const side = Math.abs(dx) > tol ? Math.sign(dx) : 0;
            await stepAssign(m, side > 0 ? ['KeyD', 'ShiftLeft'] : side < 0 ? ['KeyA', 'ShiftLeft'] : []);
          } else if (m.phase === 'sneak') {
            const w = m.watch, pl = m.place;
            if (cfg.mode === 'opt') {
              const danger = nextWatchDanger_A(w);
              if (danger) {
                const spMin = predictSpeed_A(g.runner, pl, -1);
                let fwd = -1;
                if (spMin < cfg.speedCap) {
                  let lo = -1, hi = 1;
                  for (let it = 0; it < 20; it++) {
                    const mid = (lo + hi) * 0.5;
                    if (predictSpeed_A(g.runner, pl, mid) <= cfg.speedCap) lo = mid; else hi = mid;
                  }
                  fwd = lo;
                }
                await stepAssign(m, [], [], { forward: invPg1_A(fwd) });
              } else if (sneakF >= cfg.brakeSf) {
                await stepAssign(m, [], [], { forward: -1 });
              } else {
                await stepAssign(m, ['KeyW', 'ShiftLeft']);
              }
              sneakF++;
            } else {
              const canRun = w.demo || w.gaze !== 'watching' || w.watched < cfg.stopW;
              if (!canRun && prevCanRun) brakeLeft = cfg.rbFrames || 0;
              prevCanRun = canRun;
              if (canRun) await stepAssign(m, ['KeyW', 'ShiftLeft']);
              else if (brakeLeft > 0) {
                brakeLeft--;
                await stepAssign(m, [], [], { forward: -1 });
              } else {
                const spLim = w.watched < 0.30 ? cfg.sp1 : cfg.sp2;
                if (g.runner.speed >= spLim) await stepAssign(m);
                else {
                  const fwd = cfg.useInvPg1 ? invPg1(cfg.creepFwd) : cfg.creepFwd;
                  await stepAssign(m, [], [], { forward: fwd });
                }
              }
            }
          } else if (m.phase === 'photo') {
            const ready = m.clock >= cfg.photoT && m.watch.gaze === 'away';
            await stepAssign(m, cfg.holdPhotoE && ready ? ['KeyE'] : [], ready ? ['KeyE'] : []);
          } else if (m.phase === 'cable') {
            const pl = m.place, run = m.run;
            if (cableStep < cfg.angs.length) {
              const a = cfg.angs[cableStep++];
              await stepAssign(m, [], [], { side: Math.sin(a), forward: Math.cos(a), sprint: true });
            } else {
              let tgt;
              if (!run.attached) { tgt = { x: cfg.z0a[0], z: cfg.z0a[1] }; wpIdx = 0; }
              else if (run.linked === 0) { tgt = { x: cfg.z0b[0], z: cfg.z0b[1] }; wpIdx = 0; }
              else {
                if (wpIdx === 0 && run.linked >= 2) wpIdx = 1;
                const [wx, wz] = cfg.sw[Math.min(wpIdx, cfg.sw.length - 1)];
                tgt = { x: wx, z: wz };
                const rad = wpIdx < cfg.sw.length - 1 ? cfg.rad : 0.2;
                if (wpIdx >= 1 && Math.hypot(pl.x - wx, pl.z - wz) < rad && wpIdx < cfg.sw.length - 1) wpIdx++;
              }
              const dx = tgt.x - pl.x, dz = tgt.z - pl.z, div = Math.hypot(dx, dz) || 1;
              await stepAssign(m, [], [], { side: dx / div, forward: -dz / div, sprint: true });
            }
          } else if (m.phase === 'choose') await stepAssign(m, [], ['KeyE'], {}, 0, 0, false, 0);
          else await stepAssign(m);
        }
        }
      } else if (id === 'found') {
        let cratePt = null, ex = null, ey = null;
        const attachPt = cfg.attachRef ?? null;
        for (let f = 0; f < 4600 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const p = m.phase;
          if (p === 'quit' || p === 'ready' || p === 'unmute' || p === 'brief' || p === 'tour' || p === 'name' || p === 'code') {
            await stepAssign(m, [], ['KeyE']);
          } else if (p === 'collect') {
            if (!cratePt && m.target) {
              cratePt = { x: m.target.x, z: m.target.z };
              const dx = cratePt.x - g.runner.position.x, dz = cratePt.z - g.runner.position.z;
              const len = Math.hypot(dx, dz) || 1;
              ex = { x: dx / len, z: dz / len };
              ey = { x: -ex.z, z: ex.x };
              if (attachPt) {
                const dot = (attachPt.x - cratePt.x) * ey.x + (attachPt.z - cratePt.z) * ey.z;
                if (dot < 0) ey = { x: -ey.x, z: -ey.z };
              }
            }
            const dCrate = K(g.runner.position, m.target);
            const use = m.close || dCrate < 2.4 + cfg.buf;
            let aimPt = m.target;
            if (cfg.mode === 'curve' && cratePt && ex && ey && attachPt) {
              const rad = cfg.deg * Math.PI / 180;
              const rr = cfg.r ?? 2.08;
              const c = Math.cos(rad), s = -Math.sin(rad);
              const entryPt = {
                x: cratePt.x + rr * (c * ex.x + s * ey.x),
                z: cratePt.z + rr * (c * ex.z + s * ey.z),
              };
              aimPt = dCrate <= cfg.turnDist ? attachPt : entryPt;
            }
            const des = yawTo(g.runner.position, aimPt);
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(des - g.runner.yawView));
          } else if (p === 'attach') {
            const use = m.close || K(g.runner.position, m.target) < 2.4 + cfg.buf;
            const des = yawTo(g.runner.position, m.target);
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(des - g.runner.yawView));
          } else if (p === 'pilot') {
            await stepAssign(m, ['KeyW', 'KeyD'], [], { forward: 1, side: 1 });
          } else await stepAssign(m);
        }
      } else if (id === 'podcast') {
        const zw = cfg.zw || { Grinder: -1.92, Miles: -1.04, Toni: 1.04 };
        const tol = cfg.tol ?? 0.001;
        for (let f = 0; f < 6000 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'brief' || m.phase === 'approach') {
            const dAisle = K(g.runner.position, m.aisle);
            if (m.near && !g.sound.speaking) {
              await stepAssign(m, ['KeyE'], ['KeyE']);
            } else if (!m.near) {
              const use = cfg.proE && dAisle < cfg.aisleDist && !g.sound.speaking;
              const des = yawTo(g.runner.position, m.aisle);
              await stepAssign(m, use ? ['ShiftLeft', 'KeyE'] : ['ShiftLeft'], use ? ['KeyE'] : [], { forward: 1 }, wrap(des - g.runner.yawView));
            } else await stepAssign(m);
          } else if (m.phase === 'cue' || m.phase === 'live' || m.phase === 'rehearsal') {
            if (cfg.exactLookXSnap && zw[m.target] !== undefined) {
              const diff = zw[m.target] - m.aim;
              const lookX = Math.abs(diff) > tol ? diff / 2.5 : 0;
              await stepAssign(m, [], [], { side: 0 }, lookX);
            } else {
              const d = m.direction;
              await stepAssign(m, [], [], { side: d }, d * 0.14);
            }
          } else await stepAssign(m);
        }
      } else if (id === 'pitch') {
        const dirKey = { U: 'KeyW', D: 'KeyS', L: 'KeyA', R: 'KeyD' };
        for (let f = 0; f < 5500 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.raise?.queued && !m.raise?.id && m.raise?.online) {
            await m.raise.queued;
          }
          if (m.raise && !m.raise.online) {
            throw new Error('FUNDRAISE_OFFLINE: POST /api/fundraises timed out or failed (online=false at phase=' + m.phase + ', f=' + f + ')');
          }
          if (m.raise?.pending) {
            await new Promise(r => setTimeout(r, 15));
            continue;
          }
          if (m.phase === 'seat' && !m.playing && !g.campaign?.pitch && m.raise?.attemptId) {
            await new Promise(r => setTimeout(r, 15));
          }
          const p = m.phase;
          if (p === 'approach') {
            const dest = m.task.destination;
            const des = yawTo(g.runner.position, dest);
            const use = m.near || K(g.runner.position, dest) < 3.5;
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(des - g.runner.yawView));
          } else if (p === 'intro' || p === 'invitation') {
            await stepAssign(m, ['KeyE'], ['KeyE']);
          } else if (p === 'warmup' || p === 'demo' || p === 'marketplace') {
            const mv = m.demo?.game?.route?.first;
            if (mv && dirKey[mv] && m.demo.queued.length === 0) await stepAssign(m, [], [dirKey[mv]]);
            else await stepAssign(m);
          } else if (p === 'bids') {
            const bid = m.raise?.book?.bid;
            let bestIdx = 0;
            if (bid?.quotes) {
              let bestVal = -Infinity;
              bid.quotes.forEach((q, idx) => {
                const v = q.net ?? q.cash ?? q.value ?? 0;
                if (v > bestVal) { bestVal = v; bestIdx = idx; }
              });
            }
            await stepAssign(m, ['KeyE'], ['KeyE'], {}, 0, 0, false, bestIdx);
          } else if (p === 'terms') {
            await stepAssign(m, ['KeyE'], ['KeyE'], {}, 0, 0, false, 0);
          } else await stepAssign(m);
        }
      } else if (id === 'firsthire') {
        const jy = m.job.yaw;
        const orig = { x: m.spawn.x + 3.5 * Math.sin(jy), z: m.spawn.z - 3.5 * Math.cos(jy) };
        const toLocal = (p) => {
          const dx = p.x - orig.x, dz = p.z - orig.z;
          return { forward: dx * Math.sin(jy) - dz * Math.cos(jy), side: dx * Math.cos(jy) + dz * Math.sin(jy) };
        };
        for (let f = 0; f < 4000 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'intro') await stepAssign(m, [], ['KeyE']);
          else if (m.phase === 'herd') {
            const r = toLocal(g.runner.position);
            let tgtF = r.forward, tgtS = r.side;
            if (m.muted < 2) {
              const rem = [0, 1].map(i => m.bots[i]).filter(b => b.forward < 8);
              if (rem.length === 2) {
                tgtS = cfg.muteS;
                const minF = Math.min(rem[0].forward, rem[1].forward);
                tgtF = Math.abs(r.side - tgtS) < 0.9 ? minF - 0.5 : Math.min(minF - 1.0, r.forward + 2.0);
              } else if (rem.length === 1) {
                tgtS = rem[0].side;
                tgtF = rem[0].forward - 0.45;
              }
            } else {
              tgtF = cfg.waitF;
              if (m.dodges < 2) {
                tgtS = (m.last === 'lock' || m.last === 'charge') ? cfg.dodgeS : cfg.waitS;
              } else {
                tgtS = (m.last === 'lock' || m.last === 'charge') ? clamp(m.target.side + (m.target.side > 0 ? -1.6 : 1.6), -2.8, 2.8) : 0;
              }
            }
            const df = tgtF - r.forward, ds = tgtS - r.side;
            if (Math.hypot(df, ds) > cfg.dz) {
              const mx = Math.max(Math.abs(df), Math.abs(ds));
              await stepAssign(m, [], [], { forward: df / mx, side: ds / mx, sprint: true });
            } else await stepAssign(m);
          } else await stepAssign(m);
        }
      } else if (id === 'publicbeta') {
        for (let f = 0; f < 3400 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.playing) { await stepAssign(m); continue; }
          if (m.phase === 'walk') {
            if (m.near) await stepAssign(m, ['KeyE'], ['KeyE'], {}, 0, 0, false, 0);
            else {
              const dest = m.objective?.destination;
              if (dest) {
                const dx = dest.x - g.runner.position.x, dz = dest.z - g.runner.position.z;
                await stepAssign(m, [], ['KeyE'], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView), 0, false, 0);
              } else await stepAssign(m, ['KeyE'], ['KeyE'], {}, 0, 0, false, 0);
            }
          } else if (m.phase === 'work' && m.run) {
            const run = m.run, ranges = [3.2, 5.8, 8.4];
            if (run.flight === undefined && !run.complete && !run.failed) {
              const baseR = ranges[Math.min(run.landed, 2)];
              const tr = baseR - cfg.off;
              const dx = (run.landing - run.aim.x) / 7;
              const dy = (tr - run.aim.range) / 7;
              await stepAssign(m, cfg.holdE ? ['KeyE'] : [], ['KeyE'], {}, dx, dy);
            } else await stepAssign(m);
          } else await stepAssign(m);
        }
      } else if (id === 'boardbudget') {
        const ey = [{ x: 255.38, z: -4767.5 }, { x: 255.18, z: -4772 }, { x: 255.38, z: -4776.5 }];
        const boardAnalog = (dest) => {
          const dx = dest.x - g.runner.position.x, dz = dest.z - g.runner.position.z, len = Math.hypot(dx, dz) || 1;
          return { forward: clamp(-dx / len, -1, 1), side: clamp(-dz / len, -1, 1), sprint: true };
        };
        const ringM = cfg.ringM;
        const stopTol = cfg.stopTol ?? (cfg.edgeCreep ? 0.02 : 0.06);
        const serveOff = cfg.serveOff ?? (cfg.edgeCreep ? 0.005 : 0.02);
        let clearWave = -1, clearF = 0;
        for (let f = 0; f < 4400 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'walk') {
            const cp = m.consolePoint;
            const dx = cp.x - g.runner.position.x, dz = cp.z - g.runner.position.z;
            const walkR = Math.max(2.2, cfg.proR + 1.0);
            const use = K(g.runner.position, cp) < walkR;
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else if (m.phase === 'brief') {
            await stepAssign(m, ['KeyE'], ['KeyE']);
          } else if (m.phase === 'work') {
            let tgt = null, use = false, holdE = false, overrideAnalog = null;
            const pos = g.runner.position;
            if (m.stage === 'clear') {
              if (clearWave !== m.wave) { clearWave = m.wave; clearF = 0; }
              clearF++;
              if (cfg.p1 && m.wave === 0) {
                if (cfg.p1Pre > 0 && clearF === cfg.p1SprintStartF - 1) {
                  overrideAnalog = { forward: 0, side: -cfg.p1Pre, sprint: true };
                } else if (clearF < cfg.p1SprintStartF) {
                  if (pos.z > cfg.p1BackUntilZ + 0.05) tgt = { x: ey[1].x, z: cfg.p1BackUntilZ };
                  else overrideAnalog = { forward: 0, side: 0, sprint: false };
                } else tgt = { x: ey[1].x, z: -4766.5 };
              } else if (cfg.p2 && m.wave === 1) {
                if (cfg.p2Pre > 0 && clearF === cfg.p2SprintStartF - 1) {
                  overrideAnalog = { forward: 0, side: -cfg.p2Pre, sprint: true };
                } else if (clearF < cfg.p2SprintStartF) {
                  if (pos.z > cfg.p2BackUntilZ + 0.05) tgt = { x: ey[2].x, z: cfg.p2BackUntilZ };
                  else overrideAnalog = { forward: 0, side: 0, sprint: false };
                } else tgt = { x: ey[2].x, z: -4766.5 };
              } else {
                const nextHi = m.wave === 0 ? cfg.h1 : cfg.h2;
                const nextServe = m.wave === 0 ? cfg.w1First : cfg.w2Serve;
                const dirZ = Math.sign(ey[nextServe].z - ey[nextHi].z);
                tgt = { x: ey[nextHi].x, z: ey[nextHi].z + dirZ * ringM };
              }
            } else if (m.stage === 'hire') {
              clearWave = -1;
              const hi = m.wave === 1 ? cfg.h1 : cfg.h2;
              tgt = ey[hi];
              if (m.nearby === hi) {
                use = true; holdE = true;
                if ((cfg.p1 && m.wave === 1) || (cfg.p2 && m.wave === 2)) {
                  tgt = { x: ey[0].x, z: ey[0].z - ringM + serveOff };
                }
              } else if (K(pos, ey[hi]) < cfg.proR) { use = true; holdE = true; }
            } else if (m.stage === 'rush') {
              clearWave = -1;
              let ti = -1;
              if (m.wave === 0) ti = cfg.w0Order.find(i => m.queue[i] > 0) ?? -1;
              else if (m.wave === 1) {
                const rem = [0, 1, 2].filter(i => !m.staffed(i) && m.queue[i] > 0);
                ti = rem.includes(cfg.w1First) ? cfg.w1First : (rem[0] ?? -1);
              } else if (m.wave === 2) {
                if (m.busAt !== undefined && !m.backup) ti = m.busAt;
                else {
                  const rem = [0, 1, 2].filter(i => !m.staffed(i) && m.queue[i] > 0);
                  ti = rem[0] ?? m.busAt ?? 1;
                }
              }
              if (ti >= 0) {
                tgt = ey[ti];
                const wantsServe = m.swamped(ti) || (!m.staffed(ti) && m.queue[ti] > 0);
                const nearTgt = m.nearby === ti || K(g.runner.position, ey[ti]) < cfg.proR;
                if (wantsServe && nearTgt) {
                  use = true; holdE = true;
                  let nextTi = -1;
                  if (m.wave === 0) nextTi = cfg.w0Order.find(i => i !== ti && m.queue[i] > 0) ?? -1;
                  else if (m.wave === 1) nextTi = [0, 1, 2].find(i => i !== ti && !m.staffed(i) && m.queue[i] > 0) ?? -1;
                  else if (m.wave === 2) nextTi = (m.busAt === undefined) ? cfg.h1 : (m.queue[cfg.w2Serve] > 0 ? cfg.w2Serve : -1);
                  if (nextTi >= 0 && nextTi !== ti) {
                    const dirZ = Math.sign(ey[nextTi].z - ey[ti].z);
                    tgt = { x: ey[ti].x, z: ey[ti].z + dirZ * (ringM - serveOff) };
                  }
                }
              }
            }
            if (overrideAnalog) await stepAssign(m, holdE ? ['KeyE'] : [], use ? ['KeyE'] : [], overrideAnalog);
            else if (holdE && tgt && K(g.runner.position, tgt) > stopTol) await stepAssign(m, ['KeyE'], use ? ['KeyE'] : [], boardAnalog(tgt));
            else if (tgt && !holdE && K(g.runner.position, tgt) > stopTol) await stepAssign(m, [], use ? ['KeyE'] : [], boardAnalog(tgt));
            else await stepAssign(m, holdE ? ['KeyE'] : [], use ? ['KeyE'] : []);
          } else await stepAssign(m);
        }
      } else if (id === 'incidentreview') {
        for (let f = 0; f < 3600 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.briefing) {
            await stepAssign(m, [], ['KeyE']);
          } else if (!m.rollback.recovered) {
            const rb = m.rollback;
            if (rb.gripping) {
              if (rb.clearRun) await stepAssign(m, ['KeyE', 'KeyA'], [], { side: -1 });
              else await stepAssign(m);
            } else if (rb.atSwitch) {
              if (rb.clearRun) await stepAssign(m, ['KeyE', 'KeyA'], ['KeyE'], { side: -1 });
              else await stepAssign(m);
            } else {
              await stepAssign(m, ['KeyD'], [], { side: 1 });
            }
          } else await stepAssign(m);
        }

      // ===== ACTS III–V (#14..#25) =====
      } else if (id === 'morningafter') {
        if (cfg.tape) {
          for (let f = 0; f < 3600 && m.status === 'running' && g.active === m; f++) {
            frames++;
            const step = cfg.tape[Math.min(f, cfg.tape.length - 1)];
            const held = step.use ? ['KeyE'] : [];
            const pressed = step.use ? ['KeyE'] : [];
            await stepAssign(m, held, pressed, { forward: step.fwd ?? 0, side: step.side ?? 0, sprint: !!step.sprint }, step.lookX ?? 0, step.lookY ?? 0);
          }
        } else {
        const qx = { x: 4960.25, z: -3921.75, yaw: Math.PI / 4 };
        const q = (p, y, f, s = 0) => ({ x: p.x + Math.sin(y) * f + Math.cos(y) * s, z: p.z - Math.cos(y) * f + Math.sin(y) * s });
        const Jx = (e, t) => q(qx, qx.yaw, -t, e);
        const names = ['No reply', 'Sent twice', 'Yesterday\\u2019s lunch'];
        const apps = cfg.pts.map(([x, z]) => Jx(x, z));
        let ti = 0;
        for (let f = 0; f < 3600 && m.status === 'running'; f++) {
          frames++;
          if (m.phase === 'walk') {
            if (m.shots.size > ti) ti = m.shots.size;
            const tIdx = Math.min(ti, 2);
            const cl = m.closest;
            const isRight = cl.near && cl.near.complaint === names[tIdx];
            const canShoot = isRight && cl.range <= cfg.maxRange;
            const des = yawTo(g.runner.position, apps[tIdx]);
            const lk = wrap(des - g.runner.yawView);
            await stepAssign(m, [], canShoot ? ['KeyE'] : [], { forward: 1, sprint: true }, lk);
          } else if (m.phase === 'aim') {
            const tIdx = Math.min(m.shots.size, 2);
            const des = yawTo(g.runner.position, apps[tIdx]);
            const rel = wrap(des - g.runner.yawView);
            const ps = { forward: Math.cos(rel), side: Math.sin(rel), sprint: true };
            await stepAssign(m, [], !m.hint ? ['KeyE'] : [], ps, 0);
          } else {
            await stepAssign(m);
          }
        }
        }
      } else if (id === 'paidpilot') {
        // Wave 49/52 verified w49_ref (753f, -3f / -50.00 ms vs full40_v5 756f, 2x BIT_EXACT)
        const ppCfg = {
          ...cfg,
          preTurnS: 0.30,
          preBrakeF: 6,
          startS: 1.05,
          matchS: 1.08,
          signSpd: 2.525,
          sVal: -0.84,
          dodgeS: 21.0,
          dodgeL: -0.30,
          dodgeStartS: 32.0,
          wpF: 22.5,
          pump: { startF: 82, period: 9, relD: 1, fwdRel: 0.85 },
        };
        const gC = m.job.yaw, hC = { x: 4937.875, z: -2396.375 };
        const sg = Math.sin(gC), cg = Math.cos(gC);
        const GC = p => (p.x - hC.x) * sg - (p.z - hC.z) * cg;
        const vC = (f, s) => ({ x: hC.x + f * sg + s * cg, z: hC.z - f * cg + s * sg });
        const alpha = 1 - Math.exp(-11 * UK);
        let prevO = null, turnDoneF = 0, matchK = 0, inPumpMatch = false, wasRelease = false;
        for (let f = 0; f < 4200 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const ph = m.phase;
          if (ph === 'pickup') {
            const d = K(g.runner.position, m.contact.position);
            const dx = m.contact.position.x - g.runner.position.x, dz = m.contact.position.z - g.runner.position.z;
            await stepAssign(m, d < 2.3 ? ['KeyE'] : [], d < 2.3 ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else if (ph === 'intercept') {
            if (m.matching) inPumpMatch = true;
            const dir = (m.matching || inPumpMatch) ? (m.direction || (m.kimX > 10 ? -1 : 1)) : (m.kimX > 10 ? -1 : 1);
            const moveYaw = dir > 0 ? gC : gC + Math.PI;
            const curO = GC(g.runner.position);
            const s = (m.kimX - curO) * dir;
            const dx = m.kim.position.x - g.runner.position.x, dz = m.kim.position.z - g.runner.position.z;
            const lat = dx * cg + dz * sg;
            if (!m.matching && !(ppCfg.pump && inPumpMatch)) {
              prevO = curO;
              matchK = 0;
              wasRelease = false;
              const ready = m.nearKim && s >= ppCfg.startS - 0.12 && s <= ppCfg.matchS && Math.abs(lat) <= 1.1;
              if (ready) {
                await stepAssign(m, ['KeyE'], ['KeyE'], { forward: 1, sprint: true }, wrap(moveYaw - g.runner.yawView));
              } else if (ppCfg.preTurnS !== null && s >= ppCfg.preTurnS && s <= 0.99 && turnDoneF < ppCfg.preBrakeF) {
                turnDoneF++;
                await stepAssign(m, [], [], { forward: 0, sprint: true }, wrap(moveYaw - g.runner.yawView));
              } else {
                let tgt = { x: m.kim.position.x - Math.sin(moveYaw) * ppCfg.startS, z: m.kim.position.z + Math.cos(moveYaw) * ppCfg.startS };
                if (ppCfg.dodgeS !== null && ppCfg.dodgeS !== undefined && curO > ppCfg.dodgeS && curO <= ppCfg.dodgeStartS) {
                  tgt = vC(ppCfg.dodgeS, ppCfg.dodgeL);
                }
                let vx = tgt.x - g.runner.position.x, vz = tgt.z - g.runner.position.z;
                const vl = Math.hypot(vx, vz) || 1; vx /= vl; vz /= vl;
                for (const qm of m.route.queue) {
                  const qp = qm.position, qd = K(g.runner.position, qp);
                  if (qd < 1.35) { vx += (g.runner.position.x - qp.x) / (qd || 1) * 1.8; vz += (g.runner.position.z - qp.z) / (qd || 1) * 1.8; }
                }
                await stepAssign(m, [], [], { forward: 1, sprint: true }, wrap(Math.atan2(vx, -vz) - g.runner.yawView));
              }
            } else {
              matchK++;
              let isRelease = false;
              if (ppCfg.pump && matchK >= ppCfg.pump.startF) {
                const pPhase = (matchK - ppCfg.pump.startF) % ppCfg.pump.period;
                if (pPhase < ppCfg.pump.relD) isRelease = true;
              }
              const rawSide = clamp(lat * 1.5, -0.4, 0.4);
              let tFwd;
              if (isRelease) {
                tFwd = ppCfg.pump.fwdRel;
              } else {
                const u = clamp(1.65 + s * 1.7, 0.6, 4);
                const vAlong = prevO !== null ? (curO - prevO) * dir / UK : 0;
                const desiredF = (ppCfg.signSpd - vAlong * (1 - alpha)) / alpha;
                tFwd = clamp(desiredF / u, 0, 1);
              }
              const [psSide, psFwd] = invPG(rawSide, tFwd, 0.16);
              prevO = curO;
              const heldKeys = isRelease ? [] : ['KeyE'];
              const pressKeys = (!isRelease && wasRelease) ? ['KeyE'] : [];
              wasRelease = isRelease;
              await stepAssign(m, heldKeys, pressKeys, { forward: psFwd, side: psSide, sprint: true }, wrap(moveYaw - g.runner.yawView));
            }
          } else if (ph === 'return') {
            const meF = GC(g.runner.position);
            const dest = (m.route?.signs?.visible && meF < 22.5) ? vC(ppCfg.wpF ?? 22.5, ppCfg.sVal) : m.contact.position;
            const dx = dest.x - g.runner.position.x, dz = dest.z - g.runner.position.z;
            await stepAssign(m, [], [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else await stepAssign(m);
        }
      } else if (id === 'renewal') {
        let workF = 0;
        for (let f = 0; f < 4800 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.playing) {
            if (m.phase === 'brief') await stepAssign(m, ['KeyE'], ['KeyE']);
            else { await stepAssign(m); }
            continue;
          }
          if (m.phase === 'walk') {
            if (cfg.coastBelow > 0 && K(g.runner.position, m.approach) < cfg.coastBelow) {
              await stepAssign(m, [], [], {});
            } else {
              const w = await walkTo(m.approach, true);
              const use = cfg.proWalk && K(g.runner.position, m.approach) < cfg.proR;
              await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], w.pad, w.lookX);
            }
          } else if (m.phase === 'work') {
            workF++;
            const b = m.board, at = m.at;
            if (cfg.mode === 'cand_270f') {
              let side = 1;
              if (workF <= 201) side = -1;
              else if (workF >= 202 && workF <= 205) side = 1;
              else if (workF === 206) side = -1;
              else side = 1;
              if (b.phase === 'offer') {
                if (at === 'desk') await stepAssign(m, ['KeyE'], ['KeyE'], {});
                else await stepAssign(m, ['KeyE'], ['KeyE'], { side, sprint: true });
              } else {
                await stepAssign(m, [], [], { side, sprint: true });
              }
            } else if (b.phase === 'ready' || b.phase === 'live') {
              const disp = b.calls?.find(x => x.id === 'dispatch');
              const shouldRev = at === 'dispatch' && disp && disp.progress >= 1 - cfg.revF * UK / disp.work;
              if (shouldRev) await stepAssign(m, [], [], { side: 1, sprint: true });
              else await stepAssign(m, [], [], { side: -1, sprint: true });
            } else if (b.phase === 'offer') {
              if (at === 'desk') await stepAssign(m, ['KeyE'], ['KeyE'], {});
              else if (cfg.proOffer) await stepAssign(m, ['KeyE'], ['KeyE'], { side: 1, sprint: true });
              else await stepAssign(m, [], [], { side: 1, sprint: true });
            } else await stepAssign(m);
          } else await stepAssign(m);
        }
      } else if (id === 'notafeature') {
        let workF = 0;
        for (let f = 0; f < 3900 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.playing) { await stepAssign(m); continue; }
          if (m.phase === 'walk') {
            const dx = m.approach.x - g.runner.position.x, dz = m.approach.z - g.runner.position.z;
            await stepAssign(m, [], K(g.runner.position, m.approach) < 1.8 ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else if (m.phase === 'work') {
            const fl = m.flight, d = fl.drone;
            const u = cfg.controls[workF] || cfg.controls[cfg.controls.length - 1];
            const distKS = Math.hypot(d.x - 0.0, d.z - 5.0);
            const pressE = (workF === 0 || (!fl.slots.has('dispatch') && fl.target === 'dispatch') || (fl.slots.has('buyer') && (fl.near({ x: 0, z: 5 }) || distKS < 3.6)));
            await stepAssign(m, ['KeyE'], pressE ? ['KeyE'] : [], { side: u[0], forward: u[1] });
            workF++;
          } else await stepAssign(m);
        }
      } else if (id === 'runwayweather') {
        const eE = [-4.4, 0, 4.4];
        const gE = m.job.yaw;
        const ZT = [
          [[0,1],[.5,1],[2.2,0],[2.7,0],[4.6,2],[5.1,2]],
          [[0,2],[.4,2],[1.2,0],[1.6,0],[2.6,1],[3.2,1],[3.8,0],[4.3,2],[5,2],[5.8,0],[6.3,0],[6.8,1]],
          [[0,1],[.5,1],[1.4,0],[2.4,2],[2.9,2]]
        ];
        for (let f = 0; f < 4500 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'brief') { await stepAssign(m, [], ['KeyE']); continue; }
          if (m.phase === 'plan') { await stepAssign(m, [], ['KeyE'], {}, 0, 0, false, cfg.buyer ? 0 : 1); continue; }
          if (m.phase === 'practice' || m.phase === 'run') {
            const run = m.run;
            const dx0 = g.runner.position.x - m.job.x, dz0 = g.runner.position.z - m.job.z;
            const curX = dx0 * Math.cos(gE) + dz0 * Math.sin(gE);
            let tgtIdx = -1;
            if (m.phase === 'practice') tgtIdx = 0;
            else {
              let bestScore = -1e9;
              for (let i = 0; i < 3; i++) {
                if (!run.lines[i].length) continue;
                const sc = run.lines[i][0] * 10 - Math.abs(eE[i] - curX) * 0.5 + (m.at === i ? 2 : 0);
                if (sc > bestScore) { bestScore = sc; tgtIdx = i; }
              }
              if (tgtIdx < 0 && run.month >= 0 && run.month < 3) {
                const arr = ZT[run.month];
                if (run.arrived < arr.length) tgtIdx = arr[run.arrived][1];
                else if (run.month < 2) tgtIdx = ZT[run.month + 1][0][1];
              }
            }
            const tgtX = tgtIdx >= 0 ? eE[tgtIdx] : 0;
            const diff = tgtX - curX;
            let useBurst = false;
            if (m.phase === 'run' && run.bursts > 0 && !run.burst && run.queued > 0) {
              if (run.time >= cfg.burstAt[run.month] || run.bursts > (3 - run.month)) useBurst = true;
            }
            const side = Math.abs(diff) > 0.15 ? Math.sign(diff) : 0;
            const lx = wrap(gE - g.runner.yawView);
            await stepAssign(m, side > 0 ? ['KeyD','ShiftLeft'] : side < 0 ? ['KeyA','ShiftLeft'] : [], useBurst ? ['KeyE'] : [], {}, lx);
          } else await stepAssign(m);
        }
      } else if (id === 'secondshift') {
        const OO = { x: m.deck.root.position.x, z: m.deck.root.position.z };
        const kO = -m.deck.root.rotation.y;
        const toLocal = (p) => {
          const dx = p.x - OO.x, dz = p.z - OO.z;
          return { f: dx * Math.sin(kO) - dz * Math.cos(kO), s: dx * Math.cos(kO) + dz * Math.sin(kO) };
        };
        const posts = [-3.6, 0, 3.6], boxes = [0, 3.6, -3.6];
        const testOrder = [0, 1, 2], patchTarget = [1, 2, 0];
        let activeIdx = 0;
        for (let f = 0; f < 3600 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.playing) {
            if (m.phase === 'brief') await stepAssign(m, [], ['KeyE']);
            else { await stepAssign(m); }
            continue;
          }
          const loc = toLocal(g.runner.position);
          let wantIdx = 0;
          if (m.phase === 'test') wantIdx = testOrder.find(i => m.backups[i] < 0);
          else if (m.phase === 'trace') wantIdx = m.lost;
          else if (m.phase === 'carry') wantIdx = patchTarget[m.lost];
          const cs = m.phase === 'trace' ? boxes[wantIdx] : posts[wantIdx];
          const cf = m.phase === 'trace' ? -2.15 : 2.15;
          let ps = {};
          if (activeIdx < cfg.angs.length) {
            const a = cfg.angs[activeIdx];
            ps = { side: Math.sin(a), forward: Math.cos(a), sprint: true };
          } else {
            const ds = cs - loc.s, df = cf - loc.f;
            const dist = Math.hypot(ds, df);
            ps = dist > 0.05 ? { side: ds / dist, forward: df / dist, sprint: true } : {};
          }
          const fireE = m.nearby === wantIdx || Math.hypot(loc.s - cs, loc.f - cf) < cfg.proR;
          await stepAssign(m, [], fireE ? ['KeyE'] : [], ps);
          activeIdx++;
        }
      } else if (id === 'showyourwork') {
        let swipeStep = 0;
        for (let f = 0; f < 3900 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.playing) { await stepAssign(m); continue; }
          if (m.phase === 'walk') {
            const dx = m.approach.x - g.runner.position.x, dz = m.approach.z - g.runner.position.z;
            const d = Math.hypot(dx, dz);
            await stepAssign(m, [], d < cfg.walkProE ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else if (m.phase === 'work') {
            const rev = m.review;
            if (rev.stage === 'mask') {
              if (swipeStep === 0) await stepAssign(m, [], [], {}, 0, 0, false, undefined, false, { startX: 0.5/3, startY: 2.5/3, x: 0.5/3, y: 0.5/3, ended: false });
              else if (swipeStep === 1) await stepAssign(m, [], [], {}, 0, 0, false, undefined, false, { startX: 2.5/3, startY: 1.5/3, x: 0.5/3, y: 1.5/3, ended: false });
              else if (swipeStep === 2) await stepAssign(m, [], ['KeyE'], {}, 0, 0, false, undefined, false, { startX: 2.5/3, startY: 0.5/3, x: 2.5/3, y: 2.5/3, ended: false });
              else await stepAssign(m, [], ['KeyE']);
              swipeStep++;
            } else if (rev.stage === 'trace') {
              await stepAssign(m, [], [], {}, 0, 0, false, undefined, false, { startX: 0, startY: 0.5, x: 1, y: 0.5, ended: true });
            } else if (rev.stage === 'rewind') {
              if (rev.day === cfg.rewindDay) await stepAssign(m, [], ['KeyE']);
              else await stepAssign(m, [], cfg.rewindKeyE ? ['KeyE'] : [], {}, 0, 0, false, undefined, false, { startX: 1, startY: 0.5, x: cfg.rewindDay/30, y: 0.5, ended: true });
            } else await stepAssign(m);
          } else await stepAssign(m);
        }
      } else if (id === 'seriesaroom') {
        let topupLeft = 0, topupDone = false;
        for (let f = 0; f < 4800 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.playing) { await stepAssign(m); continue; }
          if (m.phase === 'walk') {
            const w = await walkTo(m.approach, true);
            const use = K(g.runner.position, m.approach) < 2.2;
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], w.pad, w.lookX);
          } else if (m.phase === 'work') {
            const [t0, t1] = m.tables;
            let wantX = t0.x;
            if (!t0.raised) wantX = t0.x;
            else if (topupDone) wantX = t1.x;
            else if (topupLeft > 0) {
              wantX = t0.x; topupLeft--;
              if (topupLeft === 0) topupDone = true;
            } else if (t0.interest <= cfg.th) {
              wantX = t0.x; topupLeft = cfg.k0 - 1;
              if (topupLeft === 0) topupDone = true;
            } else wantX = t1.x;
            await stepAssign(m, [], [], {}, (wantX - m.aim) / 4.5);
          } else await stepAssign(m);
        }
      } else if (id === 'acquihirerumor') {
        const pToni = m.team[1].stop, pDev = m.team[0].stop, pKim = m.team[2].stop;
        const dxT = pKim.x - pToni.x, dzT = pKim.z - pToni.z;
        const lenT = Math.hypot(dxT, dzT);
        const tx = dxT / lenT, tz = dzT / lenT;
        let nx = -tz, nz = tx;
        const sx = m.spawn.x - pDev.x, sz = m.spawn.z - pDev.z;
        if (sx * nx + sz * nz < 0) { nx = -nx; nz = -nz; }
        let chaseF = 0;
        for (let f = 0; f < 4000 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'intro') {
            await stepAssign(m, [], ['KeyE']);
          } else if (m.phase === 'chase') {
            const a = cfg.angs[Math.min(chaseF, cfg.angs.length - 1)];
            const wdx = Math.cos(a) * tx + Math.sin(a) * nx;
            const wdz = Math.cos(a) * tz + Math.sin(a) * nz;
            const worldYaw = Math.atan2(wdx, -wdz);
            await stepAssign(m, [], [], { forward: 1, sprint: true }, wrap(worldYaw - g.runner.yawView));
            chaseF++;
          } else await stepAssign(m);
        }
      } else if (id === 'thekeynote') {
        const smooth = (a, b, t) => { const r = clamp((t - a) / (b - a), 0, 1); return r * r * (3 - 2 * r); };
        const evalTrack = (arr, t) => {
          for (let i = 0; i < arr.length; i++) {
            if (arr[i][0] > t) {
              const [t0, v0] = arr[Math.max(0, i - 1)];
              const [t1, v1] = arr[i];
              return v0 + (v1 - v0) * smooth(t0, t1, t);
            }
          }
          return arr[arr.length - 1][1];
        };
        const cutCopyTrack = [[0,7.2],[1.3,7.2],[2.4,2],[3.2,2],[4,7.2],[4.8,7.2],[5.4,4.4],[6.1,6.2],[7,2],[8,2],[8.9,7.2]];
        let detourF = 0;
        for (let f = 0; f < 5200 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'walk') {
            const cp = m.consolePoint;
            const dx = cp.x - g.runner.position.x, dz = cp.z - g.runner.position.z;
            const use = K(g.runner.position, cp) < 2.2;
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else if (m.phase === 'brief') {
            let lookX = 0;
            if (cfg.p0 && m.shot?.gold && m.shot?.lens) {
              const sh = m.shot;
              const gYaw = Math.atan2(sh.gold.side - sh.lens.side, sh.gold.forward - sh.lens.forward);
              lookX = (clamp(gYaw, -0.75, 0.75) - sh.yaw) / 0.8;
            }
            await stepAssign(m, [], ['KeyE'], {}, lookX);
          } else if (m.phase === 'work') {
            const sh = m.shot;
            if (sh.kind === 'pan') {
              const gYaw = Math.atan2(sh.gold.side - sh.lens.side, sh.gold.forward - sh.lens.forward);
              const cYaw = Math.atan2(sh.copy.side - sh.lens.side, sh.copy.forward - sh.lens.forward);
              let desYaw = gYaw;
              if (Math.abs(cYaw - gYaw) < 0.42) desYaw = gYaw - Math.sign(cYaw - gYaw) * 0.14;
              desYaw = clamp(desYaw, -0.75, 0.75);
              await stepAssign(m, [], [], {}, (desYaw - sh.yaw) / 0.8);
            } else if (sh.kind === 'block') {
              const mil = m.miles, c = sh.copy;
              let tgtF = clamp(c.forward - 0.3, 6.5, 13.5);
              let tgtS = c.side - Math.sign(c.side || 1) * 0.9;
              if (!sh.live) { tgtF = 9.0; tgtS = 3.5; }
              const df = tgtF - mil.forward, ds = tgtS - mil.side;
              const mx = Math.max(Math.abs(df), Math.abs(ds)) || 1;
              await stepAssign(m, [], [], { forward: df / mx, side: ds / mx, sprint: true });
            } else if (sh.kind === 'walk') {
              detourF++;
              const d = cfg.detour;
              const sgn = sh.circle >= 0 ? 1 : -1;
              let fwd, side;
              if (!sh.live) {
                if (detourF < d.switch_frame) { fwd = d.f_pre; side = d.s_pre * sgn; }
                else { fwd = d.f_mid; side = d.s_mid * sgn; }
              } else {
                fwd = d.f_live; side = d.s_live * sgn;
              }
              await stepAssign(m, [], [], { forward: fwd, side, sprint: true });
            } else if (sh.kind === 'cut') {
              const nextS = sh.live ? Math.min(sh.limit, sh.seconds + UK) : sh.seconds;
              const safe = Math.abs(evalTrack(cutCopyTrack, nextS)) >= cfg.cut.threshold;
              await stepAssign(m, safe ? ['KeyE'] : [], (!sh.live && safe) ? ['KeyE'] : []);
            } else await stepAssign(m);
          } else await stepAssign(m);
        }
      } else if (id === 'termsheetwar') {
        const angs = cfg.angs || [];
        for (let f = 0; f < 3600 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const a = angs[Math.min(f, angs.length - 1)] ?? 0;
          const sd = Math.sin(a), fw = Math.cos(a);
          const mAx = Math.max(Math.abs(fw), Math.abs(sd), 0.001);
          await stepAssign(m, ['KeyE'], ['KeyE'], { forward: fw / mAx, side: sd / mAx, sprint: true }, 0);
        }
      } else if (id === 'returnoffer') {
        for (let f = 0; f < 4400 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'chase') {
            const p = g.runner.position, tgt = m.taxi;
            const dx = tgt.x - p.x, dz = tgt.z - p.z;
            await stepAssign(m, ['KeyE'], ['KeyE'], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else if (m.phase === 'dance') {
            const hit = m.onBeat(m.clock + cfg.beatLook);
            await stepAssign(m, [], hit ? ['KeyE'] : []);
          } else if (m.phase === 'trunk') {
            const p = g.runner.position, tr = m.trunk;
            const dx = tr.x - p.x, dz = tr.z - p.z;
            const use = (m.clock + cfg.trunkLook) >= 1.1 && K(p, tr) < 1.90;
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else if (m.phase === 'return') {
            const p = g.runner.position, ip = m.intern.position;
            const dx = ip.x - p.x, dz = ip.z - p.z;
            const use = K(p, ip) < 2.25;
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else if (m.phase === 'bell') {
            const p = g.runner.position, bp = m.bell.stand.position;
            const dx = bp.x - p.x, dz = bp.z - p.z;
            const use = K(p, bp) < 2.45;
            await stepAssign(m, use ? ['KeyE'] : [], use ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(Math.atan2(dx, -dz) - g.runner.yawView));
          } else await stepAssign(m);
        }

      // ===== 8 SIDE JOBS (#26..#33) =====
      } else if (id === 'attendance') {
        for (let f = 0; f < 4600 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const ph = m.phase;
          if (ph === 'code') await stepAssign(m, [], ['KeyE'], {}, 0, 0, false, 0);
          else if (ph === 'read') await stepAssign(m, [], m.verified ? ['KeyE'] : []);
          else if (m.objective?.destination) {
            const w = await walkTo(m.objective.destination, true);
            await stepAssign(m, ['KeyE'], ['KeyE'], w.pad, w.lookX);
          } else await stepAssign(m, [], ['KeyE']);
        }
      } else if (id === 'burrito') {
        const bTel = { briefFrames: 0, scanCount: 0, escapeCount: 0, scanMinSpd: Infinity, scanMaxSpd: -Infinity, scanFrames: 0, brakeFrames: 0, warnFrames: 0 };
        let prevSensor = null;
        for (let f = 0; f < 3400 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'brief') bTel.briefFrames++;
          if (m.sensor === 'scanning' && prevSensor !== 'scanning') bTel.scanCount++;
          if (m.sensor === 'escape' && prevSensor !== 'escape') bTel.escapeCount++;
          if (m.sensor === 'warning') bTel.warnFrames++;
          if (m.sensor === 'scanning') {
            bTel.scanFrames++;
            const sp = g.runner.speed;
            if (sp < bTel.scanMinSpd) bTel.scanMinSpd = sp;
            if (sp > bTel.scanMaxSpd) bTel.scanMaxSpd = sp;
          }
          prevSensor = m.sensor;
          const obj = m.objective;
          if (m.robot?.root?.position) {
            const p = m.robot.root.position;
            const d = K(g.runner.position, p);
            const lookX = wrap(Math.atan2(p.x - g.runner.position.x, -(p.z - g.runner.position.z)) - g.runner.yawView);
            let w, extraHeld = [];
            if (m.phase === 'chase' && !m.inReach) {
              const a = Math.exp(-11 / 60);
              const aSpd = Math.exp(-23 / 60);
              const yaw = g.runner.yawView;
              const fv = g.runner.velocity.x * Math.sin(yaw) + g.runner.velocity.y * (-Math.cos(yaw));
              const curSpd = g.runner.speed;
              if (m.sensor === 'warning' && m.countdown <= (cfg.warnBrakeCd ?? 0.145)) {
                bTel.brakeFrames++;
                if (cfg.exactZeroBrake) {
                  if (fv > 0.02) {
                    const uRaw = clamp((-fv * a) / ((1 - a) * 7.92), -1, 0);
                    w = { pad: { forward: Math.abs(uRaw) > 0.01 ? invPg1(uRaw) : 0, side: 0, sprint: !!cfg.sprintRev }, lookX };
                    if (cfg.sprintRev) extraHeld = ['ShiftLeft'];
                  } else {
                    w = { pad: { forward: 0, side: 0, sprint: false }, lookX };
                  }
                } else if (fv > (cfg.revSprintUntilVx ?? 0.55)) {
                  w = { pad: { forward: -1, side: 0, sprint: !!cfg.sprintRev }, lookX };
                  if (cfg.sprintRev) extraHeld = ['ShiftLeft'];
                } else {
                  // Batch 14 fix: hold coast (forward: 0) whenever fv <= revSprintUntilVx (incl. fv < 0!)
                  w = { pad: { forward: 0, side: 0, sprint: false }, lookX };
                }
              } else if (m.sensor === 'scanning') {
                const hold = cfg.scanHoldSpd ?? 0.64;
                let tgtSpd = hold;
                if (cfg.useSmoothedSpeedGuard) {
                  const maxNextFv = (hold - curSpd * aSpd) / (1 - aSpd);
                  tgtSpd = Math.min(hold, Math.max(0, maxNextFv));
                }
                const tgt = (tgtSpd - fv * a) / (1 - a);
                const rawF = clamp(tgt / 4.32, -1, 1);
                w = { pad: { forward: Math.abs(rawF) > 0.01 ? invPg1(rawF) : 0, side: 0, sprint: false }, lookX };
              } else {
                w = await walkTo(p, true);
                extraHeld = ['ShiftLeft'];
              }
            } else {
              w = await walkTo(p, true);
              extraHeld = ['ShiftLeft'];
            }
            const pressE = m.inReach || d <= cfg.reach || (m.locked && !g.sound.speaking) || !!obj?.prompt;
            await stepAssign(m, pressE ? [...extraHeld, 'KeyE'] : extraHeld, pressE ? ['KeyE'] : [], w.pad, w.lookX);
          } else if (obj?.prompt) {
            await stepAssign(m, [], ['KeyE']);
          } else if (obj?.destination) {
            const w = await walkTo(obj.destination, true);
            await stepAssign(m, [], [], w.pad, w.lookX);
          } else {
            await stepAssign(m, [], ['KeyE']);
          }
        }
        window.__BURRITO_TELEM__ = {
          cyclesUsed: burritoCycles,
          briefFrames: bTel.briefFrames,
          scanCount: bTel.scanCount,
          escapeCount: bTel.escapeCount,
          warnFrames: bTel.warnFrames,
          brakeFrames: bTel.brakeFrames,
          scanFrames: bTel.scanFrames,
          scanMinSpd: bTel.scanMinSpd === Infinity ? null : +bTel.scanMinSpd.toFixed(4),
          scanMaxSpd: bTel.scanMaxSpd === -Infinity ? null : +bTel.scanMaxSpd.toFixed(4),
        };
      } else if (id === 'chairs') {
        for (let f = 0; f < 4300 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'brief' || m.phase === 'grid') await stepAssign(m, ['KeyE'], ['KeyE']);
          else if (m.phase === 'race') {
            const ts = cfg.targetSide_1m;
            const q = clamp(m.at + cfg.lookAhead, 0, ts.length - 1);
            const i0 = Math.floor(q), i1 = Math.min(ts.length - 1, i0 + 1);
            const frac = q - i0;
            const tgtSide = ts[i0] * (1 - frac) + ts[i1] * frac;
            const raw = clamp((tgtSide - m.side) * cfg.gainK - m.steering * cfg.kd, -1, 1);
            await stepAssign(m, [], [], { side: cfg.invPg ? invPg1(raw) : raw });
          } else await stepAssign(m);
        }
      } else if (id === 'tip') {
        for (let f = 0; f < 3400 && m.status === 'running'; f++) {
          frames++;
          if (m.phase === 'confirm') {
            const fire = !!(m.hit && m.clock > 0.18);
            await stepAssign(m, fire ? ['KeyE'] : [], fire ? ['KeyE'] : []);
          } else {
            await stepAssign(m);
          }
        }
      } else if (id === 'routine') {
        const wpDone = { pickup: false, desk: false, wall: false };
        for (let f = 0; f < 9000 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const ph = m.phase;
          const obj = m.objective;
          if (ph === 'climb') {
            let ok = false; const c = m.climb;
            if ((cfg.climbLook ?? 0) === 0) {
              const tm = c?.timing;
              ok = !!(tm && Math.abs(tm.cursor - tm.center) <= tm.tolerance);
            } else if (c && !c.fall && c.step < 7) {
              const el = c.elapsed + UK;
              if (el >= 0.74) {
                const e = Math.max(0, el - 0.74) / (1.54 - c.step * 0.074);
                ok = Math.abs((1 - Math.abs((e % 2) - 1)) - (c.step % 2 ? 0.42 : 0.63)) <= 0.16;
              }
            }
            await stepAssign(m, [], ok ? ['KeyE'] : []);
          } else if (ph === 'wardrobe') {
            await stepAssign(m, cfg.holdE ? ['KeyE'] : [], ['KeyE']);
          } else if (ph === 'ride') {
            await stepAssign(m, [], m.clock > 4.5 ? ['KeyE'] : []);
          } else if (ph === 'arrival') {
            await stepAssign(m, cfg.holdE ? ['KeyE'] : [], ['KeyE']);
          } else {
            const st = m.stops?.[ph];
            if (st) {
              let dest = st.point;
              if (m.house && m.gym) {
                let wp = null;
                if (ph === 'pickup' && !wpDone.pickup) wp = m.house.point(cfg.pk[0], cfg.pk[1]);
                else if (ph === 'desk' && !wpDone.desk) wp = m.gym.point(cfg.dk[0], cfg.dk[1]);
                else if (ph === 'wall' && !wpDone.wall) wp = m.gym.point(cfg.wl[0], cfg.wl[1]);
                if (wp) {
                  const swR = (cfg.wpSwitchR && typeof cfg.wpSwitchR[ph] === 'number')
                    ? cfg.wpSwitchR[ph]
                    : (typeof cfg.wpRad === 'number' ? cfg.wpRad : 0.35);
                  if (K(g.runner.position, wp) < swR) wpDone[ph] = true;
                  else dest = wp;
                }
              }
              const w = await walkTo(dest, true);
              await stepAssign(m, cfg.holdE ? ['KeyE'] : [], ['KeyE'], w.pad, w.lookX);
            } else if (obj?.prompt) {
              await stepAssign(m, cfg.holdE ? ['KeyE'] : [], ['KeyE']);
            } else if (obj?.destination) {
              const w = await walkTo(obj.destination, true);
              await stepAssign(m, cfg.holdE ? ['KeyE'] : [], ['KeyE'], w.pad, w.lookX);
            } else await stepAssign(m, [], ['KeyE']);
          }
        }
      } else if (id === 'dinner') {
        for (let f = 0; f < 12000 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (m.phase === 'patio') {
            const des = yawTo(g.runner.position, m.patio.aisle);
            await stepAssign(m, ['KeyE'], ['KeyE'], { forward: 1, sprint: true }, wrap(des - g.runner.yawView));
          } else if (m.phase === 'reservation' || m.phase === 'send' || m.phase === 'topic' || m.phase === 'access') {
            await stepAssign(m, [], ['KeyE'], {}, 0, 0, false, 1);
          } else {
            await stepAssign(m);
          }
        }
      } else if (id === 'exit') {
        const gC = Math.PI / 4;
        let ctrlIdx = 0;
        for (let f = 0; f < 6500 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const ph = m.phase;
          if (ph === 'offer' || ph === 'deal' || ph === 'feed' || ph === 'gust') {
            await stepAssign(m);
          } else if (ph === 'books') {
            await stepAssign(m, ['KeyE'], ['KeyE'], {}, 0, 0, false, 2);
          } else if (ph === 'wire' || ph === 'post') {
            await stepAssign(m, ['KeyE'], ['KeyE'], {}, 0, 0, false, 0);
          } else if (ph === 'chase' || ph === 'return') {
            const pos = g.runner.position;
            const distI = K(pos, m.contact.position);
            const useE = ph === 'return' && (m.nearIsaac || distI < 2.65);
            let worldYaw;
            if (ph === 'return' && (m.nearIsaac || ctrlIdx >= cfg.angs.length)) {
              worldYaw = yawTo(pos, m.contact.position);
            } else {
              worldYaw = gC + cfg.angs[Math.min(ctrlIdx, cfg.angs.length - 1)];
            }
            ctrlIdx++;
            await stepAssign(m, useE ? ['KeyE'] : [], useE ? ['KeyE'] : [], { forward: 1, sprint: true }, wrap(worldYaw - g.runner.yawView));
          } else await stepAssign(m);
        }
      } else if (id === 'theft') {
        for (let f = 0; f < 4500 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.playing) { await stepAssign(m); continue; }
          if (m.phase === 'photo' || m.phase === 'lock') {
            await stepAssign(m, [], ['KeyE']);
          } else if (m.phase === 'return') {
            const w = await walkTo(m.window, true);
            const fireE = m.atWindow || (cfg.proE && K(g.runner.position, m.window) < 2.8);
            await stepAssign(m, [], fireE ? ['KeyE'] : [], w.pad, w.lookX);
          } else if (m.phase === 'locate') {
            const w = await walkTo(m.drop, true);
            const fireE = m.range < (cfg.proE ? 2.55 : 2.2);
            await stepAssign(m, [], fireE ? ['KeyE'] : [], w.pad, w.lookX);
          } else if (m.phase === 'identify') {
            await stepAssign(m, [], ['KeyE'], {}, 0, 0, false, 0);
          } else {
            await stepAssign(m);
          }
        }

      // ===== 7 TIMED RUNS (#34..#40) =====
      } else if (id === 'coffeerun') {
        const BM = { x: 4936.3, z: -3951.3 };
        for (let f = 0; f < 3900 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const pos = g.runner.position;
          const lookX = wrap(Math.atan2(BM.x - pos.x, -(BM.z - pos.z)) - g.runner.yawView);
          await stepAssign(m, ['KeyE'], ['KeyE'], { forward: 1, sprint: true }, lookX);
        }
      } else if (id === 'deck-drop') {
        let prevTurn = 0;
        for (let f = 0; f < 3650 && m.status !== 'done' && m.status !== 'failed' && !m.settled; f++) {
          frames++;
          if (!m.started) { await stepAssign(m, [], ['KeyE'], { accelerate: 1 }, 0, 0, true); continue; }
          const car = g.driving.active;
          const dest = m.task?.destination || m.course.finish;
          if (!car || !dest) { await stepAssign(m, [], [], { accelerate: 1 }, 0, 0, true); continue; }
          const dx = dest.x - car.x, dz = dest.z - car.z;
          const turn = wrap(Math.atan2(dx, -dz) - car.yaw);
          const dTurn = turn - prevTurn; prevTurn = turn;
          const desiredSteer = Math.abs(turn) < cfg.dz ? 0 : clamp(turn * cfg.k - dTurn * cfg.damp, -1, 1);
          await stepAssign(m, [], [], { side: clamp(invSteer(desiredSteer), -1, 1), accelerate: 1 }, 0, 0, true);
        }
      } else if (id === 'scooter-slalom') {
        const startPt = { x: 2516.8035, z: 106.3752 };
        const gates = [
          { x: 2515.576, z: 114.494 },
          { x: 2518.939, z: 124.264 },
          { x: 2517.118, z: 134.435 },
          { x: 2519.384, z: 144.289 },
          { x: 2520.200, z: 152.250 },
        ];
        const pts = gates.map(p => ({ x: p.x, z: p.z }));
        for (let it = 0; it < 200; it++) {
          for (let i = 0; i < pts.length; i++) {
            const prev = i === 0 ? startPt : pts[i - 1];
            const next = i === pts.length - 1 ? null : pts[i + 1];
            const tx = next ? 0.5 * (prev.x + next.x) : prev.x;
            const tz = next ? 0.5 * (prev.z + next.z) : prev.z;
            const dx = tx - gates[i].x, dz = tz - gates[i].z;
            const d = Math.hypot(dx, dz) || 1;
            const pull = Math.min(cfg.r, d);
            pts[i] = { x: gates[i].x + (dx / d) * pull, z: gates[i].z + (dz / d) * pull };
          }
        }
        let lastDestKey = '', gateIdx = -1;
        for (let f = 0; f < 3720 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          const dest = m.course?.objective?.destination || m.objective?.destination;
          const dKey = dest ? (dest.x.toFixed(2) + ',' + dest.z.toFixed(2)) : '';
          if (dKey && dKey !== lastDestKey) { lastDestKey = dKey; gateIdx++; }
          const tgt = (gateIdx >= 0 && gateIdx < pts.length) ? pts[gateIdx] : (dest || pts.at(-1));
          const w = await walkTo(tgt, true);
          await stepAssign(m, [], [], w.pad, w.lookX);
        }
      } else if (id === 'lombard-trial') {
        const resample = (raw) => {
          const pts = [];
          for (let i = 0; i < raw.length - 1; i++) {
            const [x0, z0] = raw[i], [x1, z1] = raw[i + 1];
            const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len));
            for (let k = 0; k < n; k++) pts.push({ x: x0 + (x1 - x0) * k / n, z: z0 + (z1 - z0) * k / n });
          }
          pts.push({ x: raw.at(-1)[0], z: raw.at(-1)[1] });
          return pts;
        };
        const smoothPinned = (basePts, iters, pinGates, maxDist) => {
          let pts = basePts.map(p => ({ ...p }));
          if (iters <= 0 || pts.length === 0) return pts;
          let nxt = basePts.map(p => ({ ...p }));
          const pins = pinGates.map(gt => {
            let bi = 0, bd = Infinity;
            pts.forEach((p, i) => { const d = Math.hypot(p.x - gt[0], p.z - gt[1]); if (d < bd) { bd = d; bi = i; } });
            return { idx: bi, x: gt[0], z: gt[1] };
          });
          const last = pts.length - 1;
          for (let it = 0; it < iters; it++) {
            nxt[0].x = pts[0].x; nxt[0].z = pts[0].z;
            nxt[last].x = pts[last].x; nxt[last].z = pts[last].z;
            for (let i = 1; i < last; i++) {
              nxt[i].x = 0.25 * pts[i - 1].x + 0.5 * pts[i].x + 0.25 * pts[i + 1].x;
              nxt[i].z = 0.25 * pts[i - 1].z + 0.5 * pts[i].z + 0.25 * pts[i + 1].z;
            }
            for (const pin of pins) {
              const p = nxt[pin.idx];
              const dx = p.x - pin.x, dz = p.z - pin.z, d = Math.hypot(dx, dz);
              if (d > maxDist) { p.x = pin.x + dx / d * maxDist; p.z = pin.z + dz / d * maxDist; }
            }
            const tmp = pts; pts = nxt; nxt = tmp;
          }
          return pts;
        };
        if (cfg.tape) {
          let driveF = 0;
          for (let f = 0; f < 3900 && m.status !== 'done' && m.status !== 'failed' && !m.settled; f++) {
            frames++;
            const car = g.driving.active;
            if (!m.started) { await stepAssign(m, [], ['KeyE'], {}, 0, 0, true); continue; }
            if (!car) { await stepAssign(m, [], [], {}, 0, 0, true); continue; }
            const idx = Math.min(driveF++, cfg.tape.steer.length - 1);
            const sp = cfg.tape.space[idx] > 0.5;
            const acc = cfg.tape.acc[idx];
            await stepAssign(m, sp ? ['Space'] : [], [], { side: clamp(cfg.tape.steer[idx], -1, 1), accelerate: Math.max(0, acc), brake: acc < 0 ? -acc : 0 }, 0, 0, true);
          }
        } else {
        const rawBase = [
          [2734,-4675.8],[2740,-4667],[2742,-4666.5],[2745.3,-4667.5],[2747.3,-4669.5],
          [2753.3,-4680.5],[2756,-4682.5],[2758.5,-4682.8],[2761.3,-4681.8],
          [2768.8,-4672],[2770.5,-4671],[2773.3,-4671.3],[2775.5,-4672.5],
          [2783.5,-4686.8],[2786.3,-4687.8],[2789.3,-4687],
          [2797.8,-4675.8],[2800.3,-4675.5],[2803,-4677.8],
          [2814.3,-4688.5],[2817.3,-4689],[2822.3,-4686.5],
        ];
        const lombGates = [[2748.94,-4672.59],[2765,-4676.87],[2780.64,-4681.66],[2796.57,-4677.31],[2814.66,-4688.57]];
        const r = rawBase.map((pt, i) => {
          if (i >= 5 && i <= 8) return [pt[0], pt[1] + cfg.s1];
          if (i >= 9 && i <= 12) return [pt[0], pt[1] + cfg.s2];
          if (i >= 13 && i <= 15) return [pt[0], pt[1] + cfg.s3];
          if (i >= 16 && i <= 18) return [pt[0], pt[1] + cfg.s4];
          return [pt[0], pt[1]];
        });
        const pts = smoothPinned(resample(r), cfg.iters, lombGates, cfg.maxDist ?? 5.8);
        const baseCfg = { look: 11, driftAng: 0.25, gain: 5.5, pulseSlide: 0.85 };
        let prog = 0;
        for (let f = 0; f < 3900 && m.status !== 'done' && m.status !== 'failed' && !m.settled; f++) {
          frames++;
          const car = g.driving.active;
          if (!m.started) { await stepAssign(m, [], ['KeyE'], {}, 0, 0, true); continue; }
          if (!car) { await stepAssign(m, [], [], {}, 0, 0, true); continue; }
          let best = Infinity, bestI = prog;
          for (let i = prog; i < Math.min(pts.length, prog + 28); i++) {
            const d = Math.hypot(pts[i].x - car.x, pts[i].z - car.z);
            if (d < best) { best = d; bestI = i; }
          }
          prog = bestI;
          let lc = cfg.baseCfg || baseCfg;
          if (cfg.segBounds && cfg.segs) {
            for (let k = 0; k < cfg.segs.length; k++) {
              if (prog >= cfg.segBounds[k] && prog < cfg.segBounds[k + 1]) { lc = cfg.segs[k]; break; }
            }
          } else {
            lc = (prog >= 40 && prog <= 64) ? { ...baseCfg, gain: 6.8 }
               : (prog >= 82 && prog <= 98) ? { ...baseCfg, driftAng: 0.20 }
               : baseCfg;
          }
          const aim = pts[Math.min(pts.length - 1, Math.round(prog + lc.look))];
          const dir = Math.atan2(aim.x - car.x, car.z - aim.z);
          const turn = wrap(dir - car.yaw);
          const useSpace = car.speed > 4 && Math.abs(turn) > lc.driftAng && g.driving.slide < lc.pulseSlide;
          let side = turn * lc.gain;
          for (const nd of (cfg.nudges || [{ f0: 34, f1: 58, bias: 0.10 }])) {
            if (f >= nd.f0 && f <= nd.f1) side += nd.bias;
          }
          await stepAssign(m, useSpace ? ['Space'] : [], [], { side: clamp(side, -1, 1), accelerate: 1 }, 0, 0, true);
        }
        }
      } else if (id === 'zero-disengagement') {
        const eF = [
          {x:53,z:-4979.741,yaw:-1.74751},
          {x:-25,z:-4966.526,yaw:-1.73059},
          {x:-103,z:-4954.031,yaw:-1.7272},
          {x:-181,z:-4941.784,yaw:-1.72573},
          {x:-260,z:-4929.445,yaw:-1.72573},
          {x:-350,z:-4915.063,yaw:-1.72931},
        ];
        let prevZdErr = null;
        for (let f = 0; f < 4500 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.started) { await stepAssign(m, [], ['KeyE'], { accelerate: 1 }, 0, 0, true); continue; }
          const car = g.driving.active;
          const cp = m.course.timer.checkpoint;
          const gate = eF[Math.min(cp, eF.length - 1)];
          const tx = gate.x + Math.cos(gate.yaw) * cfg.edge;
          const tz = gate.z + Math.sin(gate.yaw) * cfg.edge;
          const err = wrap(Math.atan2(tx - car.x, -(tz - car.z)) - car.yaw);
          const dErr = prevZdErr === null ? 0 : wrap(err - prevZdErr) * 60;
          prevZdErr = err;
          const rawCmd = clamp(err * cfg.gain + dErr * (cfg.kd || 0), -1, 1);
          const side = cfg.inv ? invSteer(rawCmd) : rawCmd;
          await stepAssign(m, [], [], { side, accelerate: 1 }, 0, 0, true);
        }
      } else if (id === 'twin-peaks-drift') {
        if (cfg.mode === 'w36_tape' && cfg.tape) {
          const splitMarks = new Set([0, 246, 339, 582, 736, 844, 942]);
          const tpSplits = [];
          window.__TP38_SPLITS__ = tpSplits;
          let driveF = 0;
          for (let f = 0; f < 4500 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
            frames++;
            if (!m.started) { await stepAssign(m, [], ['KeyE'], {}, 0, 0, true); continue; }
            const car = g.driving.active;
            if (!car) { await stepAssign(m, [], [], {}, 0, 0, true); continue; }
            if (splitMarks.has(driveF)) {
              tpSplits.push({
                df: driveF,
                cp: m.course?.timer?.checkpoint ?? null,
                x: +car.x.toFixed(3),
                z: +car.z.toFixed(3),
                yaw: +car.yaw.toFixed(5),
                speed: +(car.speed ?? 0).toFixed(3),
                manual: +(car.manual ?? 0).toFixed(4),
                styled: !!m.styled,
              });
            }
            const step = cfg.tape[Math.min(driveF++, cfg.tape.length - 1)];
            const st = clamp(step.steer, -1, 1);
            const th = clamp(step.throttle ?? 1, -1, 1);
            await stepAssign(m, step.space ? ['Space'] : [], [], { side: st, accelerate: Math.max(0, th), brake: th < 0 ? -th : 0 }, 0, 0, true);
          }
          if (!tpSplits.some((s) => s.df === driveF)) {
            const curCar = g.driving.active;
            tpSplits.push({
              df: driveF,
              cp: m.course?.timer?.checkpoint ?? null,
              x: curCar ? +curCar.x.toFixed(3) : null,
              z: curCar ? +curCar.z.toFixed(3) : null,
              yaw: curCar ? +curCar.yaw.toFixed(5) : null,
              speed: curCar ? +(curCar.speed ?? 0).toFixed(3) : null,
              manual: curCar ? +(curCar.manual ?? 0).toFixed(4) : null,
              styled: !!m.styled,
              status: m.status,
            });
          }
        } else {
        let splineCursor = 0;
        let splineKf = null;
        const evalSpline = (kf, kd, f) => {
          if (!kf || !kd) return 0;
          const n = kf.length;
          if (n === 0) return 0;
          if (f <= kf[0]) return kd[0];
          if (f >= kf[n - 1]) return kd[n - 1];
          if (kf !== splineKf || splineCursor >= n - 1 || f < kf[splineCursor]) {
            splineKf = kf;
            splineCursor = 0;
          }
          while (splineCursor < n - 2 && kf[splineCursor + 1] < f) {
            splineCursor++;
          }
          const f0 = kf[splineCursor], f1 = kf[splineCursor + 1];
          if (f >= f0 && f <= f1) return kd[splineCursor] + (kd[splineCursor + 1] - kd[splineCursor]) * (f - f0) / (f1 - f0);
          return 0;
        };
        const resample = (raw) => {
          const pts = [];
          for (let i = 0; i < raw.length - 1; i++) {
            const [x0, z0] = raw[i], [x1, z1] = raw[i + 1];
            const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len));
            for (let k = 0; k < n; k++) pts.push({ x: x0 + (x1 - x0) * k / n, z: z0 + (z1 - z0) * k / n });
          }
          pts.push({ x: raw.at(-1)[0], z: raw.at(-1)[1] });
          return pts;
        };
        const roadMargin = (x, z, radius) => {
          let best = -Infinity;
          const blocks = g.city.nearby({ x, z }, 20);
          for (const b of blocks) {
            for (const s of (b.streets || [])) {
              if (s.grade === 1 || s.grade === 6 || typeof s.closest !== 'function') continue;
              const mg = s.halfWidth - (s.closest({ x, z }).distance + radius);
              if (mg > best) best = mg;
            }
          }
          return best;
        };
        const carRadius = g.driving.active?.radius ?? 1.02;
        const nearT = g.city.nearby({ x: 284, z: 358 }, 320), segs = [], seen = new Set();
        for (const b of nearT) for (const s of (b.streets || [])) {
          if (s.name !== 'Twin Peaks Blvd') continue;
          const k = s.points[0].x.toFixed(1) + ',' + s.points[0].z.toFixed(1) + '->' + s.points.at(-1).x.toFixed(1) + ',' + s.points.at(-1).z.toFixed(1);
          if (seen.has(k)) continue; seen.add(k); segs.push(s.points.map(p => ({ x: p.x, z: p.z })));
        }
        const chain = [], used = new Set(); let bestSeg = -1, bestD = Infinity, bestIdx = 0;
        segs.forEach((sg, si) => sg.forEach((p, pi) => { const d = Math.hypot(p.x - 327, p.z - 508.08); if (d < bestD) { bestD = d; bestSeg = si; bestIdx = pi; } }));
        const s0 = segs[bestSeg], dFwd = bestIdx + 1 < s0.length ? Math.hypot(s0[bestIdx + 1].x - 396.59, s0[bestIdx + 1].z - 490.83) : Infinity, dBwd = bestIdx - 1 >= 0 ? Math.hypot(s0[bestIdx - 1].x - 396.59, s0[bestIdx - 1].z - 490.83) : Infinity;
        used.add(bestSeg); if (dFwd < dBwd) chain.push(...s0.slice(bestIdx)); else chain.push(...s0.slice(0, bestIdx + 1).reverse());
        for (let it = 0; it < segs.length; it++) {
          const tail = chain.at(-1); if (tail.z < 180) break;
          let nextSeg = -1, rev = false, bd = 5;
          segs.forEach((sg, si) => {
            if (used.has(si)) return;
            const d0 = Math.hypot(sg[0].x - tail.x, sg[0].z - tail.z), d1 = Math.hypot(sg.at(-1).x - tail.x, sg.at(-1).z - tail.z);
            if (d0 < bd) { bd = d0; nextSeg = si; rev = false; }
            if (d1 < bd) { bd = d1; nextSeg = si; rev = true; }
          });
          if (nextSeg === -1) break;
          used.add(nextSeg);
          const sg = rev ? [...segs[nextSeg]].reverse() : segs[nextSeg];
          chain.push(...sg.slice(1));
        }
        const baseTwin = resample(chain.map(p => [p.x, p.z]));
        const twinGates = [
          [396.59, 490.83,  1.253],
          [418.20, 460.00, -0.204],
          [308.00, 437.80, -0.730],
          [253.75, 347.00, -0.529],
          [197.00, 286.55, -0.546],
          [153.29, 225.00, -0.469],
        ];
        let pts = baseTwin.map(p => ({ ...p }));
        const pins = twinGates.map((gt, gi) => {
          const [gx, gz, gyaw] = gt;
          const maxD = Array.isArray(cfg.pinDs) ? cfg.pinDs[gi] : cfg.pinDs;
          let lat = Array.isArray(cfg.latShifts) ? (cfg.latShifts[gi] || 0) : 0;
          const lx = Math.cos(gyaw), lz = Math.sin(gyaw);
          let tx = gx + lx * lat, tz = gz + lz * lat;
          while (Math.abs(lat) > 0.05 && roadMargin(tx, tz, carRadius) < 0.05) {
            lat *= 0.8; tx = gx + lx * lat; tz = gz + lz * lat;
          }
          let bi = 0, bd = Infinity;
          pts.forEach((p, i) => { const d = Math.hypot(p.x - gx, p.z - gz); if (d < bd) { bd = d; bi = i; } });
          return { idx: bi, gx, gz, tx, tz, latUsed: +lat.toFixed(2), maxD };
        });
        if (cfg.iters > 0 && pts.length > 0) {
          let nxt = baseTwin.map(p => ({ ...p }));
          const last = pts.length - 1;
          for (let it = 0; it < cfg.iters; it++) {
            nxt[0].x = pts[0].x; nxt[0].z = pts[0].z;
            nxt[last].x = pts[last].x; nxt[last].z = pts[last].z;
            for (let i = 1; i < last; i++) {
              nxt[i].x = 0.25 * pts[i - 1].x + 0.5 * pts[i].x + 0.25 * pts[i + 1].x;
              nxt[i].z = 0.25 * pts[i - 1].z + 0.5 * pts[i].z + 0.25 * pts[i + 1].z;
            }
            for (const pin of pins) {
              const p = nxt[pin.idx];
              if (pin.latUsed !== 0 && it >= cfg.iters - 60) {
                p.x = p.x * 0.65 + pin.tx * 0.35;
                p.z = p.z * 0.65 + pin.tz * 0.35;
              }
              const dx = p.x - pin.gx, dz = p.z - pin.gz, d = Math.hypot(dx, dz);
              if (d > pin.maxD) { p.x = pin.gx + dx / d * pin.maxD; p.z = pin.gz + dz / d * pin.maxD; }
            }
            const tmp = pts; pts = nxt; nxt = tmp;
          }
        }
        let prog = 0, driveF = 0;
        for (let f = 0; f < 4040 && m.status !== 'done' && m.status !== 'failed' && !m.settled; f++) {
          frames++;
          const car = g.driving.active;
          if (!m.started) { await stepAssign(m, [], ['KeyE'], {}, 0, 0, true); continue; }
          if (!car) { await stepAssign(m, [], [], {}, 0, 0, true); continue; }
          const rawCp = m.course.timer?.checkpoint ?? 0;
          const gc = cfg.pg[Math.min(5, rawCp)];
          const splF = driveF++;
          let best = Infinity, bestI = prog;
          for (let i = prog; i < Math.min(pts.length, prog + 95); i++) {
            const d = Math.hypot(pts[i].x - car.x, pts[i].z - car.z);
            if (d < best) { best = d; bestI = i; }
          }
          prog = bestI;
          const look = Math.max(10, Math.round(gc.look));
          const aim = pts[Math.min(pts.length - 1, prog + look)];
          const dir = Math.atan2(aim.x - car.x, car.z - aim.z);
          const motionYaw = g.driving.motion ?? car.yaw;
          const turn = wrap(dir - car.yaw) + gc.slipK * wrap(motionYaw - car.yaw);
          const absT = Math.abs(turn);
          let useSpace = false;
          if (gc.useSpace && car.speed > 6) {
            if (absT > gc.hardAng) useSpace = true;
            else if (absT > gc.driftAng) useSpace = g.driving.slide < gc.pulseSlide;
          }
          const dlt = cfg.knotDeltas ? evalSpline(cfg.knotFrames, cfg.knotDeltas, splF) * (cfg.splineScale ?? 1.0) : 0;
          let rawCmd = turn * gc.gain + dlt;
          for (const w of (cfg.steerWindows || [])) {
            if (f >= w.f0 && f <= w.f1) rawCmd += w.bias;
          }
          rawCmd = clamp(rawCmd, -1, 1);
          for (const sw of (cfg.spaceWindows || [])) {
            if (f >= sw.f0 && f <= sw.f1) useSpace = sw.force > 0;
          }
          let accel = 1;
          for (const lw of (cfg.liftWindows || [])) {
            if (f >= lw.f0 && f <= lw.f1) accel = lw.accel ?? 0;
          }
          const side = cfg.useInvSteer ? invSteer(rawCmd) : rawCmd;
          await stepAssign(m, useSpace ? ['Space'] : [], [], { side, accelerate: clamp(accel, 0, 1), brake: accel < 0 ? clamp(-accel, 0, 1) : 0 }, 0, 0, true);
        }
        }
      } else if (id === 'ferry-dash') {
        const VN = [
          {x:5137.10,z:-3683.76,yaw:-0.758},
          {x:5090.10,z:-3735.63,yaw:-0.735},
          {x:5045.61,z:-3786.43,yaw:-0.704},
          {x:4989.96,z:-3853.27,yaw:-0.638},
          {x:4933.40,z:-3929.59,yaw:-0.638},
          {x:4875.76,z:-4007.61,yaw:-0.628},
          {x:4781.58,z:-4136.85,yaw:-0.630},
        ];
        let prevErr = null, driveF = 0;
        for (let f = 0; f < 4500 && m.status !== 'done' && m.status !== 'failed' && g.active === m; f++) {
          frames++;
          if (!m.started) { await stepAssign(m, [], ['KeyE'], {}, 0, 0, true); continue; }
          const car = g.driving.active;
          if (!car) { await stepAssign(m); continue; }
          const rawCp = m.course.timer?.checkpoint ?? 0;
          const cp = Math.min(rawCp, VN.length - 1);
          const gate = VN[cp];
          const s = Array.isArray(cfg.ss) ? cfg.ss[cp] : (cfg.edge ?? 0);
          const tx = gate.x + Math.cos(gate.yaw) * s;
          const tz = gate.z + Math.sin(gate.yaw) * s;
          const des = Math.atan2(tx - car.x, -(tz - car.z));
          const err = wrap(des - car.yaw);
          const dErr = prevErr === null ? 0 : wrap(err - prevErr) * 60;
          prevErr = err;
          const rawCmd = clamp(err * cfg.gain + dErr * (cfg.kd || 0), -1, 1);
          const inDz = cfg.dzWin && driveF >= cfg.dzWin[0] && driveF < cfg.dzWin[1];
          const side = inDz ? 0 : (cfg.inv ? invSteer(rawCmd) : rawCmd);
          driveF++;
          await stepAssign(m, [], [], { side, accelerate: 1 }, 0, 0, true);
        }
      }

      const stAtDone = m.status;
      const activeMs = m.attempt.activeMs;
      const sec = +(activeMs / 1000).toFixed(3);
      const err = m.attempt.errors;
      const exitInfo = await finishAssignmentNative(m, id === 'returnoffer' ? 4500 : 3600);
      if (id === 'burrito') g.sound.muted = prevMuted;
      await g.campaign.uploaded;
      const campSt = g.campaign.status ? {
        id: g.campaign.status.id,
        phase: g.campaign.status.phase,
        sequence: g.campaign.status.sequence,
        completed: g.campaign.status.completed,
        forgiven: !!g.campaign.status.forgiven,
        hasRestart: !!g.campaign.status.restart,
        link: g.campaign.status.link ?? null,
        sideCount: Object.keys(g.campaign.status.side?.runs ?? {}).length,
        perf: g.campaign.status.performance ?? null,
      } : null;
      const campNotice = g.campaign.notice ? { ...g.campaign.notice } : null;
      const s = snap('after_' + id);
      const rec = isStory ? s.storyRuns[id] : s.sideRuns[id];
      const lsHas = isStory ? s.lsStoryRunKeys.includes(id) : s.lsSideRunKeys.includes(id);
      return {
        id, st: stAtDone, activeMs, sec, err, frames,
        postDoneF: exitInfo.postDoneF,
        exitedNatively: exitInfo.exitedNatively,
        nextBefore, nextAfter: s.nextId,
        sideLeftBefore, sideLeftAfter: s.sideJobsLeft,
        persisted: !!rec && lsHas,
        recordedActiveMs: rec?.activeMs ?? null,
        recordedSec: rec ? +(rec.activeMs / 1000).toFixed(3) : null,
        recordedErr: rec?.errors ?? null,
        campSt, campNotice,
        diag,
        burritoTelem: id === 'burrito' ? (window.__BURRITO_TELEM__ ?? null) : undefined,
        tpSplits: id === 'twin-peaks-drift' ? (window.__TP38_SPLITS__ ?? null) : undefined,
      };
    })()`, 600000);

    const delta = +(runRes.sec - item.expectedSec).toFixed(3);
    const row = {
      num: item.num,
      id: item.id,
      category: item.category,
      expectedSec: item.expectedSec,
      actualSec: runRes.sec,
      activeMs: runRes.activeMs,
      recordedActiveMs: runRes.recordedActiveMs,
      delta,
      st: runRes.st,
      errors: runRes.err,
      frames: runRes.frames,
      postDoneF: runRes.postDoneF,
      exitedNatively: runRes.exitedNatively,
      nextBefore: runRes.nextBefore,
      nextAfter: runRes.nextAfter,
      sideLeftBefore: runRes.sideLeftBefore,
      sideLeftAfter: runRes.sideLeftAfter,
      persisted: runRes.persisted,
      recordedSec: runRes.recordedSec,
      recordedErr: runRes.recordedErr,
    };
    rows.push(row);
    row.campSt = runRes.campSt;
    row.campNotice = runRes.campNotice;
    if (runRes.burritoTelem) {
      row.burritoTelem = runRes.burritoTelem;
      console.log('[BURRITO_TELEM]', JSON.stringify(runRes.burritoTelem));
    }
    if (runRes.tpSplits) {
      row.tpSplits = runRes.tpSplits;
      console.log('[TP38_SPLITS]', JSON.stringify(runRes.tpSplits));
    }
    const mAvgMs = capStats.missionCapFrames > 0 ? (capStats.missionCapMs / capStats.missionCapFrames) : 0;
    const elapsedMin = (Date.now() - runStartWall) / 60000;
    row.capturedFrames = capStats.missionCapFrames;
    row.activeCapturedFrames = capStats.missionActiveCapFrames;
    row.travelCapFrames = capStats.missionTravelCapFrames;
    row.avgMsPerCap = +mAvgMs.toFixed(1);
    console.log(
      `[${String(row.num).padStart(2)}/40] ${row.id.padEnd(19)} | act=${row.activeMs}ms | err=${row.errors} | cap=${capStats.missionCapFrames}f (act=${capStats.missionActiveCapFrames}f travelCap=${capStats.missionTravelCapFrames}f) | ${mAvgMs.toFixed(1)}ms/f | ${elapsedMin.toFixed(2)}m | ok=${row.st === 'done'} pers=${row.persisted}${row.campNotice?.kind ? ' NOTICE=' + row.campNotice.kind : ''}${row.campSt?.link ? ' LINK=YES' : ''}`
    );
    if (!row.persisted || row.errors !== 0) {
      console.error(`ABORT: ${row.id} did not finish cleanly (st=${row.st}, err=${row.errors}, pers=${row.persisted})!`);
      break;
    }
    if (row.campNotice?.kind === 'replay') {
      console.error(`ABORT: Server replay divergence on ${row.id}!`, JSON.stringify(row.campNotice), JSON.stringify(row.campSt));
      break;
    }
    await prod.evaluate(`(async () => {
      await window.__f40.uploadPacer.waitForCooldown();
    })()`, 45000);
  }

  // Restore browser state cleanly before reading final localStorage snapshot
  const finalSnap = await prod.evaluate(`(() => {
    const B = window.__f40;
    if (B?.origGP) Object.defineProperty(navigator, 'getGamepads', B.origGP);
    else delete navigator.getGamepads;
    if (B?.origRAF) window.requestAnimationFrame = B.origRAF;
    return B.snap('final');
  })()`, 15000);

  const network = prod.getNetworkStats();
  const storyRows = rows.filter(r => r.category.startsWith('story_'));
  const sideRows = rows.filter(r => !r.category.startsWith('story_'));

  const totalExpectedSec = +rows.reduce((s, r) => s + r.expectedSec, 0).toFixed(3);
  const totalActualSec = +rows.reduce((s, r) => s + r.actualSec, 0).toFixed(3);
  const totalActiveMs = Math.round(rows.reduce((s, r) => s + (r.recordedActiveMs ?? r.activeMs ?? 0), 0));
  const totalDeltaSec = +(totalActualSec - totalExpectedSec).toFixed(3);
  const score = 39_000_000_000 + Math.round(totalActiveMs); // bonus + activeMs (note: leaderboard checks lower time / bonus structure)

  const storyOrderExpected = [...ACTS12_ORDER, ...ACTS35_ORDER].map(x => x.id);
  // Capture 150 extra frames (= 5.0s at 30fps) holding on the final Finish/Score screen
  console.log('[END_HOLD] Capturing 150 extra frames (5.0s) on final Finish/Score screen...');
  await prod.evaluate(`(async () => {
    const g = globalThis[Symbol.for('rog-game')]();
    await g.campaign.uploaded;
    await window.__f40.emitCap(false, 150);
  })()`, 180000);

  const finalCamp = await prod.evaluate(`(async () => {
    const g = globalThis[Symbol.for('rog-game')]();
    await g.campaign.uploaded;
    return {
      campaignId: g.career?.state?.campaign ?? g.campaign?.status?.id ?? null,
      status: g.campaign?.status ?? null,
      notice: g.campaign?.notice ?? null,
      rawProgress: localStorage.getItem('return-offer.progress.v1'),
      uploadPacer: window.__f40?.uploadPacer?.getStats?.() ?? null,
    };
  })()`, 30000);
  const viewerLink = finalCamp?.status?.link ?? null;
  let decodedProof = null;
  if (viewerLink) {
    try {
      const u = new URL(viewerLink);
      const p = u.searchParams.get('proof');
      if (p) {
        const b64 = p.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
        decodedProof = JSON.parse(Buffer.from(pad, 'base64').toString('utf8'));
      }
    } catch (e) {
      decodedProof = { decodeError: String(e) };
    }
  }
  const assertions = {
    freshSaveInit: (initRuntime.isFreshSave && initRuntime.nextId === 'localhost') || (!!seedBackup && resumedState.campaignId === seedBackup.campaignId),
    all40Done: rows.length === 40 && rows.every(r => r.st === 'done'),
    story25Done: storyRows.length === 25 && storyRows.every(r => r.st === 'done'),
    side15Done: sideRows.length === 15 && sideRows.every(r => r.st === 'done'),
    allZeroErrors: rows.every(r => r.errors === 0),
    allPersisted: rows.every(r => r.persisted && r.recordedErr === 0),
    allExitedNatively: rows.every(r => r.exitedNatively),
    sequentialStoryUnlockOrder: storyRows.every((r, i) => {
      const expBefore = storyOrderExpected[i];
      const expAfter = i < storyOrderExpected.length - 1 ? storyOrderExpected[i + 1] : null;
      return r.nextBefore === expBefore && (expAfter === null || r.nextAfter === expAfter);
    }),
    sideJobsLeftZero: finalSnap.sideJobsLeft === 0,
    lsStoryCount25: finalSnap.lsStoryRunKeys.length === 25,
    lsSideCount15: finalSnap.lsSideRunKeys.length === 15,
    noReplayDivergence: rows.every(r => r.campNotice?.kind !== 'replay'),
    hasVerifiedLink: !!viewerLink,
  };

  const payload = {
    port: prod.port,
    initCheck: prod.initCheck,
    campaignId: finalCamp?.campaignId ?? null,
    viewerLink,
    decodedProof,
    finalCampaignStatus: finalCamp?.status ?? null,
    finalCampaignNotice: finalCamp?.notice ?? null,
    rawProgress: finalCamp?.rawProgress ?? null,
    network,
    uploadPacer: finalCamp?.uploadPacer ?? null,
    totals: {
      storyExpectedSec: +storyRows.reduce((s, r) => s + r.expectedSec, 0).toFixed(3),
      storyActualSec: +storyRows.reduce((s, r) => s + r.actualSec, 0).toFixed(3),
      sideExpectedSec: +sideRows.reduce((s, r) => s + r.expectedSec, 0).toFixed(3),
      sideActualSec: +sideRows.reduce((s, r) => s + r.actualSec, 0).toFixed(3),
      totalExpectedSec,
      totalActualSec,
      totalActiveMs,
      totalDeltaSec,
      scoreWith39e9Bonus: score,
    },
    assertions,
    allPassed: Object.values(assertions).every(Boolean),
    rows,
    localStorageSummary: {
      bytes: finalSnap.lsRawBytes,
      completedCount: finalSnap.lsCompleted.length,
      storyRunKeys: finalSnap.lsStoryRunKeys,
      sideRunKeys: finalSnap.lsSideRunKeys,
      sideJobsLeft: finalSnap.sideJobsLeft,
      nextId: finalSnap.nextId,
    },
  };
  if (viewerLink) {
    try {
      const vr = await fetch(viewerLink);
      const vhtml = await vr.text();
      payload.viewerCheck = {
        status: vr.status,
        ok: vr.ok,
        contentLength: vhtml.length,
        titleMatch: (vhtml.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || null,
      };
      console.log('[VIEWER CHECK]', JSON.stringify(payload.viewerCheck));
    } catch (e) {
      payload.viewerCheck = { error: String(e) };
    }
  }
  if (RECORD_VIDEO && capQueue) {
    const drainStart = performance.now();
    await capQueue.drain();
    capStats.finalDrainMs = performance.now() - drainStart;
    const [fullPipeRes, activePipeRes] = await Promise.all([
      finishFfmpegPipe(ffFull, { queue: capQueue }),
      finishFfmpegPipe(ffActive, { queue: capQueue }),
    ]);
    ffFull = null;
    ffActive = null;
    payload.video = buildVideoTelemetry({
      fullMp4: FULL_MP4,
      fullPipeRes,
      activeMp4: ACTIVE_MP4,
      activePipeRes,
      capStats,
      maxQueueDepth: capQueue.maxQueueDepth,
      runStartWall,
    });
  } else {
    payload.video = {
      fullMp4: FULL_MP4,
      fullExitCode: null,
      fullFrames: 0,
      activeMp4: ACTIVE_MP4,
      activeExitCode: null,
      activeFrames: 0,
      totalCapFrames: 0,
      totalActiveCapFrames: 0,
      totalTravelCapFrames: 0,
      avgMsPerCap: null,
      captureErrors: capStats.captureErrors,
      totalElapsedMin: +((Date.now() - runStartWall) / 60000).toFixed(2),
    };
  }
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(payload, null, 2));
  console.log('\n=== FULL 40/40 PROD SUMMARY ===');
  console.log(JSON.stringify({
    port: payload.port,
    campaignId: payload.campaignId,
    viewerLink: payload.viewerLink,
    decodedProof: payload.decodedProof,
    apiEventCount: payload.network.apiEventCount,
    uploadPacer: payload.uploadPacer,
    totals: payload.totals,
    assertions: payload.assertions,
    allPassed: payload.allPassed,
    localStorageSummary: payload.localStorageSummary,
    resultsPath: RESULTS_PATH,
  }, null, 2));
} finally {
  if (ffFull || ffActive) {
    await Promise.all([
      ffFull ? finishFfmpegPipe(ffFull, { queue: capQueue }).catch(() => {}) : Promise.resolve(),
      ffActive ? finishFfmpegPipe(ffActive, { queue: capQueue }).catch(() => {}) : Promise.resolve(),
    ]);
  }
  await closeProd(prod);
}
