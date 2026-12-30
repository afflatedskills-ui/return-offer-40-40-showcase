import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { runHotLoopVerification } from './verify_hot_loop_bench.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function extractBlock(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.notEqual(start, -1, `Marker not found: ${startMarker}`);
  const end = src.indexOf(endMarker, start);
  assert.notEqual(end, -1, `End marker not found: ${endMarker}`);
  return src.slice(start, end);
}

test('REGRESSION: all five runners mutate preallocated pad.buttons in place inside prepControls', () => {
  const runners = [
    'prod/prod_full_40_run_9224.mjs',
    'showcase/run_full_40_showcase_9224.mjs',
    'harness_v2/run_mission_v2_9224.mjs',
    'v5/run_full_40_v5_9224.mjs',
    'v6b/run_full_40_v6b_9224.mjs',
  ];

  for (const rel of runners) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    assert.match(
      src,
      /buttons:\s*Array\.from\(\{\s*length:\s*17\s*\},\s*neutral\)/,
      `${rel} must retain 17-button preallocation`,
    );

    const prepStart = src.indexOf('const prepControls = (');
    assert.notEqual(prepStart, -1, `${rel} must define prepControls`);
    const prepSlice = src.slice(prepStart, prepStart + 1400);

    assert.doesNotMatch(
      prepSlice,
      /pad\.buttons\[\d+\]\s*=\s*\{/,
      `${rel} must not allocate fresh button objects inside prepControls`,
    );
    for (const idx of [2, 5, 6, 7, 10]) {
      assert.ok(
        prepSlice.includes(`pad.buttons[${idx}]`),
        `${rel} prepControls must update pad.buttons[${idx}] in place`,
      );
    }
  }
});

test('REGRESSION: smoothPinned, twin-peaks-drift smoothing, and evalSpline use double-buffering and monotonic cursor', () => {
  const files = [
    'prod/mission_runner.mjs',
    'v5/run_full_40_v5_9224.mjs',
    'v6b/run_full_40_v6b_9224.mjs',
  ];

  for (const rel of files) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    assert.doesNotMatch(
      src,
      /const nxt = pts\.map\(p => \(\{ \.\.\.p \}\)\)/,
      `${rel} must not clone pts on every smoothing iteration`,
    );
    assert.match(
      src,
      /const tmp = pts; pts = nxt; nxt = tmp;/,
      `${rel} must swap double-buffered smoothing arrays`,
    );
    assert.match(
      src,
      /let splineCursor = 0;/,
      `${rel} must maintain a monotonic splineCursor in evalSpline`,
    );
    assert.match(
      src,
      /while \(splineCursor < n - 2 && kf\[splineCursor \+ 1\] < f\)/,
      `${rel} must advance splineCursor monotonically`,
    );
  }
});

test('smoothPinned handles edge cases (iters=0, length<3, endpoint pins, non-mutation of basePts) with exact parity', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'prod/mission_runner.mjs'), 'utf8');
  const fnSrc = extractBlock(src, 'const smoothPinned = (', '\n    if (cfg.tape)');
  const smoothPinned = vm.runInNewContext(`(() => {\n${fnSrc}\nreturn smoothPinned;\n})()`, { Math, Infinity });

  const baseline = (basePts, iters, pinGates, maxDist) => {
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
  };

  const assertPointsEqual = (actual, expected, label) => {
    assert.strictEqual(actual.length, expected.length, `${label}: length mismatch`);
    for (let i = 0; i < expected.length; i++) {
      assert.ok(
        Object.is(actual[i].x, expected[i].x) && Object.is(actual[i].z, expected[i].z),
        `${label}: mismatch at index ${i}`,
      );
    }
  };

  // Case 1: iters === 0 must not mutate basePts and must return a clone
  const base1 = [{ x: 1, z: 2 }, { x: 3, z: 4 }, { x: 5, z: 6 }];
  const snap1 = structuredClone(base1);
  const res1 = smoothPinned(base1, 0, [[1, 2]], 0.5);
  assertPointsEqual(res1, baseline(base1, 0, [[1, 2]], 0.5), 'iters=0');
  assert.notStrictEqual(res1[0], base1[0]);
  assert.deepEqual(base1, snap1);

  // Case 2: length < 3 (0, 1, 2 points)
  assertPointsEqual(smoothPinned([], 10, [], 1), [], 'len=0');
  assertPointsEqual(smoothPinned([{ x: 10, z: 20 }], 10, [[0, 0]], 5), baseline([{ x: 10, z: 20 }], 10, [[0, 0]], 5), 'len=1');
  assertPointsEqual(
    smoothPinned([{ x: 10, z: 20 }, { x: 30, z: 40 }], 10, [[0, 0], [31, 41]], 2),
    baseline([{ x: 10, z: 20 }, { x: 30, z: 40 }], 10, [[0, 0], [31, 41]], 2),
    'len=2',
  );

  // Case 3: pins landing directly on endpoints (index 0 and length - 1) across odd & even iterations
  const base3 = [{ x: 0, z: 0 }, { x: 5, z: 10 }, { x: 10, z: 0 }, { x: 15, z: 10 }, { x: 20, z: 0 }];
  const snap3 = structuredClone(base3);
  for (const iters of [1, 2, 3, 25, 26]) {
    assertPointsEqual(
      smoothPinned(base3, iters, [[-5, -5], [10, 2], [25, 5]], 1.5),
      baseline(base3, iters, [[-5, -5], [10, 2], [25, 5]], 1.5),
      `endpoint-pins-iters-${iters}`,
    );
  }
  assert.deepEqual(base3, snap3, 'basePts must never be mutated');
});

test('evalSpline handles monotonic, non-monotonic, out-of-bounds, duplicate-knot, and empty inputs with exact parity', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'prod/mission_runner.mjs'), 'utf8');
  const fnSrc = extractBlock(src, 'let splineCursor = 0;', '\n    const resample = (raw)');
  const evalSpline = vm.runInNewContext(`(() => {\n${fnSrc}\nreturn evalSpline;\n})()`, {});

  const baseline = (kf, kd, f) => {
    if (!kf || !kd) return 0;
    const n = kf.length;
    if (f <= kf[0]) return kd[0];
    if (f >= kf[n - 1]) return kd[n - 1];
    for (let i = 0; i < n - 1; i++) {
      const f0 = kf[i], f1 = kf[i + 1];
      if (f >= f0 && f <= f1) return kd[i] + (kd[i + 1] - kd[i]) * (f - f0) / (f1 - f0);
    }
    return 0;
  };

  assert.strictEqual(evalSpline(null, [1], 5), 0);
  assert.strictEqual(evalSpline([0], null, 5), 0);
  assert.strictEqual(evalSpline([], [], 5), 0);
  assert.strictEqual(evalSpline([10], [0.42], 5), 0.42);
  assert.strictEqual(evalSpline([10], [0.42], 15), 0.42);

  const kf = [0, 50, 100, 100, 250, 500];
  const kd = [0.1, -0.2, 0.3, 0.8, -0.4, 0.25];
  // Non-monotonic queries, boundary hits, clamping, duplicate knot boundary
  const queries = [-5, 0, 25, 50, 75, 100, 101, 250, 499, 500, 600, 100, 30, 0, 200, 450, 12];
  for (const f of queries) {
    assert.strictEqual(evalSpline(kf, kd, f), baseline(kf, kd, f), `mismatch at f=${f}`);
  }

  // Switching to a different kf array resets cursor cleanly
  const kf2 = [10, 20, 30];
  const kd2 = [1.0, 2.0, 3.0];
  for (const f of [5, 10, 15, 20, 25, 30, 35, 12]) {
    assert.strictEqual(evalSpline(kf2, kd2, f), baseline(kf2, kd2, f), `kf2 mismatch at f=${f}`);
  }
});

test('standalone parity and microbenchmark verification passes with speedup on all hot loops', () => {
  const report = runHotLoopVerification();
  assert.equal(report.parity, 'EXACT_BIT_FOR_BIT');
  assert.ok(report.prepControls.speedup > 1.0, `Expected prepControls speedup > 1.0x, got ${report.prepControls.speedup}x`);
  assert.ok(report.smoothPinned.speedup > 1.5, `Expected smoothPinned speedup > 1.5x, got ${report.smoothPinned.speedup}x`);
  assert.ok(report.evalSpline.K32.speedup > 1.2, `Expected evalSpline K32 speedup > 1.2x, got ${report.evalSpline.K32.speedup}x`);
  assert.ok(report.evalSpline.K64.speedup > 1.5, `Expected evalSpline K64 speedup > 1.5x, got ${report.evalSpline.K64.speedup}x`);
});
