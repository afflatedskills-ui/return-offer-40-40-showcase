// Headless Verified Production FULL 40/40 Single-Session Run — PORT 9224 ONLY
// NEVER connects to port 9222 (Dev) or port 9223 (Staging).
// Uses native g.updateOpening(UK) for localhost and g.updateAssignment(UK, m) for #2..#40.
import fs from 'node:fs';
import { launchProd, closeProd } from './prod_harness_9224.mjs';
import { buildPagePacerBootstrap } from './upload_pacer.mjs';
import { buildMissionRunnerRegistration, buildMissionInvocation } from './mission_runner.mjs';
import { ACTS12_ORDER, ACTS12_CONFIGS } from './controllers/acts12_data.mjs';
import { ACTS35_ORDER, ACTS35_CONFIGS } from './controllers/acts35_data.mjs';
import { GIGS_ORDER, GIGS_CONFIGS } from './controllers/gigs_data.mjs';

const RESULTS_PATH = '/home/username/WorkBuddy AI/2026-12-25-10-07-52/return-offer-tas/prod/prod_run_results_v1.json';
const ACTS35_PRE_FINAL = ACTS35_ORDER.filter(x => x.id !== 'returnoffer');
const RETURNOFFER_ITEM = ACTS35_ORDER.find(x => x.id === 'returnoffer');
if (!RETURNOFFER_ITEM) throw new Error('Missing returnoffer in ACTS35_ORDER');
const ALL_EVENTS = [
  ...ACTS12_ORDER.map(x => ({ ...x, category: 'story_1_13', cfg: ACTS12_CONFIGS[x.id] })),
  ...ACTS35_PRE_FINAL.map(x => ({ ...x, category: 'story_14_25', cfg: ACTS35_CONFIGS[x.id] })),
  ...GIGS_ORDER.map(x => ({ ...x, category: x.kind === 'Job' ? 'side_job' : 'timed_run', cfg: GIGS_CONFIGS[x.id] })),
  { ...RETURNOFFER_ITEM, category: 'story_14_25', cfg: ACTS35_CONFIGS[RETURNOFFER_ITEM.id] },
].map((item, idx) => ({ ...item, num: idx + 1 }));

let prod;
try {
  let seedBackup = null;
  if (fs.existsSync(RESULTS_PATH)) {
    try {
      const b = JSON.parse(fs.readFileSync(RESULTS_PATH, 'utf8'));
      if (b?.campaignId && Array.isArray(b?.rows)) seedBackup = b;
    } catch {}
  }
  prod = await launchProd({ verbose: true, freshProfile: false });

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

    const stepAssign = async (m, held = [], pressed = [], ps = {}, lookX = 0, lookY = 0, driving = false, choice = undefined, gpDrivingArg = false, swipe = undefined) => {
      await paceUpload();
      prepControls(held, pressed, ps, lookX, lookY, driving, choice, gpDrivingArg, swipe);
      g.updateAssignment(UK, m);
      g.sound.update(UK, g.runner.position);
      g.controls.endFrame();
      if (swipe !== undefined) { g.controls.swipe = undefined; g.controls.dragArea = undefined; }
      if (g.campaign?.frames?.length === 0) await g.campaign.uploaded;
    };

    const stepOpening = async (held = [], pressed = [], ps = {}, lookX = 0) => {
      await paceUpload();
      prepControls(held, pressed, ps, lookX, 0, false, undefined, false, undefined);
      g.updateOpening(UK);
      g.sound.update(UK, g.runner.position);
      g.controls.endFrame();
      if (g.campaign?.frames?.length === 0) await g.campaign.uploaded;
    };

    const travelClean = async (id) => {
      window.requestAnimationFrame = fastRAF;
      
      g.busy = false;
      const job = g.career.jobs.find(j => j.id === id);
      if (!job) throw new Error('Job not found: ' + id);
      await g.travel(job);
      g.atlas.close(); g.sound.pause(false); g.busy = false;
      
      g.controls.reset?.();
      g.controls.padActionNeedsRelease = false;
      g.controls.padSprint = false; g.controls.padStickHeld = false;
      g.controls.swipe = undefined;
      stopFastRAF();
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
      travelClean, finishAssignmentNative, walkTo, fastRAF, stopFastRAF,
    };
    return snap('init');
  })()`, 30000);

  // Register shared 40-mission dispatch runner once on window.__f40.
  await prod.evaluate(buildMissionRunnerRegistration(), 30000);

  console.log('[INIT]', JSON.stringify({
    isFreshSave: initRuntime.isFreshSave,
    nextId: initRuntime.nextId,
    sideJobsLeft: initRuntime.sideJobsLeft,
  }));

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
    console.log(
      `[${String(row.num).padStart(2)}/40] ${row.id.padEnd(19)} exp=${row.expectedSec.toFixed(3)}s act=${row.actualSec.toFixed(3)}s Δ=${(delta >= 0 ? '+' : '') + delta.toFixed(3)}s err=${row.errors} ok=${row.st === 'done'} pers=${row.persisted} seq=${row.campSt?.sequence ?? '?'} comp=${row.campSt?.completed ?? '?'} side=${row.campSt?.sideCount ?? '?'}${row.campNotice?.kind ? ' NOTICE=' + row.campNotice.kind : ''}${row.campSt?.link ? ' LINK=YES' : ''}`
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
      await window.__f40?.uploadPacer?.waitForCooldown?.();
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
  await closeProd(prod);
}
