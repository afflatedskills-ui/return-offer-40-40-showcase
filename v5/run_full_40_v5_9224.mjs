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
import { buildMissionInvocation } from '../prod/mission_runner.mjs';
import { buildV6MissionRunnerRegistration } from '../v6b/mission_runner_v6.mjs';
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

const OUT_DIR = '/home/username/return-offer-live-telemetry/experimental/iter4_nextgen/full40_v5';
const RESULTS_PATH = path.join(OUT_DIR, 'full_40_v5_results.json');
const RECORD_VIDEO = process.env.FULL40_V5_RECORD === '1';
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
  if (RECORD_VIDEO) {
    await prod.send('Runtime.addBinding', { name: '__capFrame' });
    prod.onBinding(
      '__capFrame',
      createCapFrameHandler({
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
      }),
    );
  }

  // Install shared runtime helpers once inside the page.
  const initRuntime = await prod.evaluate(`(() => {
    const RECORD_VIDEO = ${JSON.stringify(RECORD_VIDEO)};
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
      if (!RECORD_VIDEO) return;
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
      if (!RECORD_VIDEO) {
        capTick += count;
        return;
      }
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
      if (RECORD_VIDEO) lastTravelCap += 2;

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
          if (RECORD_VIDEO && travelTick % 2 === 0 && !travelDone) {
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
      if (RECORD_VIDEO) lastTravelCap += 2;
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

  // Register shared 40-mission v5 dispatch runner once on window.__f40.
  await prod.evaluate(buildV6MissionRunnerRegistration('v5'), 30000);

  console.log('[INIT]', JSON.stringify({
    isFreshSave: initRuntime.isFreshSave,
    nextId: initRuntime.nextId,
    sideJobsLeft: initRuntime.sideJobsLeft,
  }));

  // Capture 15 pre-opening / launch frames (0.5s at 30fps) before #01 localhost starts
  if (RECORD_VIDEO) {
    console.log('[LAUNCH_HOLD] Capturing 15 pre-opening frames (0.5s) from initial state...');
    await prod.evaluate(`(async () => {
      await window.__f40.rawCapOnly('launch_pre', 15);
    })()`, 60000);
    console.log('[LAUNCH_HOLD] Done (totalCapFrames=' + capStats.totalCapFrames + ').');
  }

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
    const runRes = await prod.evaluate(
      buildMissionInvocation(item.id, item.category, item.cfg),
      600000,
    );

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
  if (RECORD_VIDEO) {
    console.log('[END_HOLD] Capturing 150 extra frames (5.0s) on final Finish/Score screen...');
    await prod.evaluate(`(async () => {
      const g = globalThis[Symbol.for('rog-game')]();
      await g.campaign.uploaded;
      await window.__f40.emitCap(false, 150);
    })()`, 180000);
  }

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
