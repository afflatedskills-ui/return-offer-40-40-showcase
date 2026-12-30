import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function extractBlock(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.notEqual(start, -1, `Marker not found: ${startMarker}`);
  const end = src.indexOf(endMarker, start);
  assert.notEqual(end, -1, `End marker not found: ${endMarker}`);
  return src.slice(start, end);
}

function buildPrepControlsFromSource(filePath) {
  const src = fs.readFileSync(path.join(REPO_ROOT, filePath), 'utf8');
  const fnSrc = extractBlock(
    src,
    'const prepControls = (',
    '\n    const paceUpload =',
  );
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const UK = 1 / 60;
  const neutral = () => ({ value: 0, pressed: false, touched: false });
  const pad = {
    id: 'T', connected: true, index: 0, mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, neutral),
    timestamp: 0,
  };
  let pollCount = 0;
  const g = {
    time: 0,
    driving: { active: true },
    controls: {
      held: new Set(),
      presses: new Set(),
      driving: false,
      lookX: 0,
      lookY: 0,
      choice: undefined,
      dragArea: undefined,
      swipe: undefined,
      pollGamepad() { pollCount++; },
    },
  };
  const prepControls = new Function('g', 'pad', 'clamp', 'UK', `${fnSrc}\nreturn prepControls;`)(g, pad, clamp, UK);
  return { prepControls, pad, g, getPollCount: () => pollCount };
}

function buildBaselinePrepControls() {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const UK = 1 / 60;
  const neutral = () => ({ value: 0, pressed: false, touched: false });
  const pad = {
    id: 'T', connected: true, index: 0, mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, neutral),
    timestamp: 0,
  };
  const g = {
    time: 0,
    driving: { active: true },
    controls: {
      held: new Set(),
      presses: new Set(),
      driving: false,
      lookX: 0,
      lookY: 0,
      choice: undefined,
      dragArea: undefined,
      swipe: undefined,
      pollGamepad() {},
    },
  };
  const prepControls = (held = [], pressed = [], ps = {}, lookX = 0, lookY = 0, driving = false, choice = undefined, gpDrivingArg = false, swipe = undefined) => {
    g.controls.held.clear(); g.controls.presses.clear();
    for (const k of held) g.controls.held.add(k);
    for (const k of pressed) g.controls.presses.add(k);
    pad.axes[0] = clamp(ps.side || 0, -1, 1);
    pad.axes[1] = driving ? 0 : clamp(-(ps.forward || 0), -1, 1);
    pad.buttons[2] = { value: ps.space ? 1 : 0, pressed: !!ps.space, touched: !!ps.space };
    pad.buttons[6] = { value: ps.brake || 0, pressed: (ps.brake || 0) > 0.5, touched: (ps.brake || 0) > 0.5 };
    pad.buttons[7] = { value: ps.accelerate || 0, pressed: (ps.accelerate || 0) > 0.5, touched: (ps.accelerate || 0) > 0.5 };
    pad.buttons[5] = { value: ps.sprint ? 1 : 0, pressed: !!ps.sprint, touched: !!ps.sprint };
    pad.buttons[10] = { value: ps.sprint ? 1 : 0, pressed: !!ps.sprint, touched: !!ps.sprint };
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
  return { prepControls, pad, g };
}

function buildSmoothPinnedFromSource() {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'prod/mission_runner.mjs'), 'utf8');
  const fnSrc = extractBlock(src, 'const smoothPinned = (', '\n    if (cfg.tape)');
  return new Function(`${fnSrc}\nreturn smoothPinned;`)();
}

function baselineSmoothPinned(basePts, iters, pinGates, maxDist) {
  let pts = basePts.map(p => ({ ...p }));
  const pins = pinGates.map(gt => {
    let bi = 0, bd = Infinity;
    pts.forEach((p, i) => { const d = Math.hypot(p.x - gt[0], p.z - gt[1]); if (d < bd) { bd = d; bi = i; } });
    return { idx: bi, x: gt[0], z: gt[1] };
  });
  for (let it = 0; it < iters; it++) {
    const nxt = pts.map(p => ({ ...p }));
    for (let i = 1; i < pts.length - 1; i++) {
      nxt[i].x = 0.25 * pts[i - 1].x + 0.5 * pts[i].x + 0.25 * pts[i + 1].x;
      nxt[i].z = 0.25 * pts[i - 1].z + 0.5 * pts[i].z + 0.25 * pts[i + 1].z;
    }
    for (const pin of pins) {
      const p = nxt[pin.idx];
      const dx = p.x - pin.x, dz = p.z - pin.z, d = Math.hypot(dx, dz);
      if (d > maxDist) { p.x = pin.x + dx / d * maxDist; p.z = pin.z + dz / d * maxDist; }
    }
    pts = nxt;
  }
  return pts;
}

function buildEvalSplineFromSource() {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'prod/mission_runner.mjs'), 'utf8');
  const fnSrc = extractBlock(src, 'let splineCursor = 0;', '\n    const resample = (raw)');
  return () => new Function(`${fnSrc}\nreturn evalSpline;`)();
}

function baselineEvalSpline(kf, kd, f) {
  if (!kf || !kd) return 0;
  const n = kf.length;
  if (f <= kf[0]) return kd[0];
  if (f >= kf[n - 1]) return kd[n - 1];
  for (let i = 0; i < n - 1; i++) {
    const f0 = kf[i], f1 = kf[i + 1];
    if (f >= f0 && f <= f1) return kd[i] + (kd[i + 1] - kd[i]) * (f - f0) / (f1 - f0);
  }
  return 0;
}

function resample(raw) {
  const pts = [];
  for (let i = 0; i < raw.length - 1; i++) {
    const [x0, z0] = raw[i], [x1, z1] = raw[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len));
    for (let k = 0; k < n; k++) pts.push({ x: x0 + (x1 - x0) * k / n, z: z0 + (z1 - z0) * k / n });
  }
  pts.push({ x: raw.at(-1)[0], z: raw.at(-1)[1] });
  return pts;
}

function bench(fn, warmup = 3, rounds = 9) {
  for (let i = 0; i < warmup; i++) fn();
  const times = [];
  for (let i = 0; i < rounds; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)];
}

export function runHotLoopVerification() {
  // 1. prepControls parity + benchmark (96,120 ticks matches full 40-mission run)
  const basePrep = buildBaselinePrepControls();
  const optPrep = buildPrepControlsFromSource('prod/prod_full_40_run_9224.mjs');
  const origRefs = optPrep.pad.buttons.slice();
  const sampleInputs = [
    { side: 0.35, forward: 0.8, space: true, brake: 0, accelerate: 1, sprint: true },
    { side: -0.75, forward: -0.2, space: false, brake: 0.7, accelerate: 0.2, sprint: false },
    { side: 0, forward: 0, space: false, brake: 0.5, accelerate: 0.5, sprint: false },
    { side: 1.5, forward: -1.2, space: 1, brake: 0.51, accelerate: 0.51, sprint: 1 },
    {},
  ];
  for (let i = 0; i < sampleInputs.length; i++) {
    const ps = sampleInputs[i];
    basePrep.prepControls(['KeyW'], ['KeyE'], ps, 0.1 * i, -0.05 * i, i % 2 === 0, i % 3, i % 2 === 1);
    optPrep.prepControls(['KeyW'], ['KeyE'], ps, 0.1 * i, -0.05 * i, i % 2 === 0, i % 3, i % 2 === 1);
    assert.deepEqual(optPrep.pad.axes, basePrep.pad.axes);
    assert.deepEqual(optPrep.pad.buttons, basePrep.pad.buttons);
    for (let b = 0; b < 17; b++) {
      assert.strictEqual(optPrep.pad.buttons[b], origRefs[b], `pad.buttons[${b}] reference changed`);
    }
  }

  const TICKS = 96120;
  const empty = [];
  const prepBeforeMs = bench(() => {
    for (let i = 0; i < TICKS; i++) {
      basePrep.prepControls(empty, empty, sampleInputs[i % sampleInputs.length], 0, 0, true);
    }
  });
  const prepAfterMs = bench(() => {
    for (let i = 0; i < TICKS; i++) {
      optPrep.prepControls(empty, empty, sampleInputs[i % sampleInputs.length], 0, 0, true);
    }
  });
  for (let b = 0; b < 17; b++) {
    assert.strictEqual(optPrep.pad.buttons[b], origRefs[b], `pad.buttons[${b}] reference changed after ${TICKS} ticks`);
  }

  // 2. smoothPinned parity + benchmark
  const rawBase = [
    [2734, -4675.8], [2740, -4667], [2742, -4666.5], [2745.3, -4667.5], [2747.3, -4669.5],
    [2753.3, -4680.5], [2756, -4682.5], [2758.5, -4682.8], [2761.3, -4681.8],
    [2768.8, -4672], [2770.5, -4671], [2773.3, -4671.3], [2775.5, -4672.5],
    [2783.5, -4686.8], [2786.3, -4687.8], [2789.3, -4687],
    [2797.8, -4675.8], [2800.3, -4675.5], [2803, -4677.8],
    [2814.3, -4688.5], [2817.3, -4689], [2822.3, -4686.5],
  ];
  const lombGates = [[2748.94, -4672.59], [2765, -4676.87], [2780.64, -4681.66], [2796.57, -4677.31], [2814.66, -4688.57]];
  const basePts = resample(rawBase);
  const optSmoothPinned = buildSmoothPinnedFromSource();

  const refSmooth = baselineSmoothPinned(basePts, 400, lombGates, 5.8);
  const optSmooth = optSmoothPinned(basePts, 400, lombGates, 5.8);
  assert.strictEqual(optSmooth.length, refSmooth.length, 'smoothPinned length mismatch');
  for (let i = 0; i < refSmooth.length; i++) {
    assert.ok(
      Object.is(optSmooth[i].x, refSmooth[i].x) && Object.is(optSmooth[i].z, refSmooth[i].z),
      `smoothPinned mismatch at index ${i}: ${JSON.stringify(optSmooth[i])} !== ${JSON.stringify(refSmooth[i])}`,
    );
  }

  const smoothBeforeMs = bench(() => {
    for (let r = 0; r < 20; r++) baselineSmoothPinned(basePts, 400, lombGates, 5.8);
  });
  const smoothAfterMs = bench(() => {
    for (let r = 0; r < 20; r++) optSmoothPinned(basePts, 400, lombGates, 5.8);
  });

  // 3. evalSpline parity + benchmark (32 knots and 64 knots over 4040 monotonic frames)
  const makeEvalSpline = buildEvalSplineFromSource();
  const splineResults = {};
  for (const knotCount of [32, 64]) {
    const kf = Array.from({ length: knotCount }, (_, i) => Math.round((i * 4000) / (knotCount - 1)));
    const kd = Array.from({ length: knotCount }, (_, i) => Math.sin(i * 0.45) * 0.35);
    const optEval = makeEvalSpline();
    for (let f = -10; f <= 4050; f++) {
      const expected = baselineEvalSpline(kf, kd, f);
      const actual = optEval(kf, kd, f);
      assert.strictEqual(actual, expected, `evalSpline mismatch at K=${knotCount}, f=${f}`);
    }
    const beforeMs = bench(() => {
      let acc = 0;
      for (let rep = 0; rep < 200; rep++) {
        for (let f = 0; f < 4040; f++) acc += baselineEvalSpline(kf, kd, f);
      }
      return acc;
    });
    const afterMs = bench(() => {
      let acc = 0;
      const fn = makeEvalSpline();
      for (let rep = 0; rep < 200; rep++) {
        for (let f = 0; f < 4040; f++) acc += fn(kf, kd, f);
      }
      return acc;
    });
    splineResults[`K${knotCount}`] = {
      beforeMs: +beforeMs.toFixed(3),
      afterMs: +afterMs.toFixed(3),
      speedup: +(beforeMs / afterMs).toFixed(2),
    };
  }

  return {
    parity: 'EXACT_BIT_FOR_BIT',
    prepControls: {
      ticks: TICKS,
      beforeMs: +prepBeforeMs.toFixed(3),
      afterMs: +prepAfterMs.toFixed(3),
      speedup: +(prepBeforeMs / prepAfterMs).toFixed(2),
    },
    smoothPinned: {
      points: basePts.length,
      iters: 400,
      beforeMs: +smoothBeforeMs.toFixed(3),
      afterMs: +smoothAfterMs.toFixed(3),
      speedup: +(smoothBeforeMs / smoothAfterMs).toFixed(2),
    },
    evalSpline: splineResults,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = runHotLoopVerification();
  console.log(JSON.stringify(report, null, 2));
}
