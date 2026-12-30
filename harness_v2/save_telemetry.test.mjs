import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { saveTelemetry } from './run_mission_v2_9224.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNNER_PATH = path.join(__dirname, 'run_mission_v2_9224.mjs');

function makeFrame(index) {
  const f = index + 1;
  const driving = index % 5 === 0;
  return {
    f,
    ph: index % 3 === 0 ? 'drive' : 'walk',
    status: 'active',
    activeMs: f * 16.666666666666668,
    clock: f * 0.016666666666666666,
    interactive: index % 2 === 0,
    working: index % 4 === 0,
    x: 10.123456789 + index * 0.05,
    y: 0.5,
    z: -42.987654321 + index * 0.03,
    vx: 1.25,
    vz: -0.75,
    yaw: 0.42,
    yawView: 0.41,
    lift: 0,
    stepDist: 0.058309518948453,
    in: {
      held: driving ? ['KeyW'] : ['KeyW', 'ShiftLeft'],
      pressed: index % 60 === 0 ? ['Space'] : [],
      side: 0,
      forward: 1,
      accelerate: driving ? 1 : 0,
      brake: 0,
      space: index % 60 === 0,
      sprint: !driving,
      lookX: 0.01,
      lookY: 0,
      driving,
      choice: null,
    },
    cueBits: index % 10,
    endedCues: Math.floor(index / 100),
    speaking: index % 20 === 0,
    line: index % 20 === 0 ? `cue_line_${index}` : '',
    recording: true,
    bumped: false,
    cp: Math.floor(index / 500),
    car: driving
      ? { x: 10.12 + index * 0.05, z: -42.98 + index * 0.03, yaw: 0.42, speed: 12.5, slide: 0.02 }
      : null,
  };
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('saveTelemetry writes valid empty gzip stream and summary when frames is empty', async () => {
  const tmpDir = makeTempDir('save-telemetry-empty-');
  const outDir = path.join(tmpDir, 'nested', 'out');
  try {
    const summary = {
      mission: 'm_empty',
      tag: 'empty_tag',
      status: 'done',
      activeMs: 0,
      sec: 0,
      err: 0,
      frames: 0,
    };
    const returned = await saveTelemetry(outDir, 'empty_tag', summary, []);
    const expectedJsonlPath = path.join(outDir, 'empty_tag.jsonl.gz');
    const expectedSummaryPath = path.join(outDir, 'empty_tag.summary.json');

    const expectedSummary = {
      ...summary,
      frameCount: 0,
      jsonlGzPath: expectedJsonlPath,
      summaryJsonPath: expectedSummaryPath,
    };
    assert.deepEqual(returned, expectedSummary);

    const gzBuf = fs.readFileSync(expectedJsonlPath);
    const decompressed = zlib.gunzipSync(gzBuf);
    const legacyEmpty = zlib.gunzipSync(zlib.gzipSync(Buffer.from('', 'utf8')));
    assert.deepEqual(decompressed, legacyEmpty);
    assert.equal(decompressed.toString('utf8'), '');

    const rawSummary = fs.readFileSync(expectedSummaryPath, 'utf8');
    assert.equal(rawSummary, JSON.stringify(expectedSummary, null, 2));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('saveTelemetry produces byte-for-byte identical JSONL after gunzip and identical summary fields', async () => {
  const tmpDir = makeTempDir('save-telemetry-equiv-');
  try {
    // 600 frames spans multiple 256-row batches plus a partial trailing batch
    const frames = Array.from({ length: 600 }, (_, i) => makeFrame(i));
    const summary = {
      mission: 'm_equiv',
      tag: 'equiv_tag',
      status: 'done',
      activeMs: 10000,
      sec: 10,
      err: 0,
      frames: frames.length,
      launchMs: 1234,
      focusEmulationEnabled: true,
      webLifecycleState: 'active',
    };

    const returned = await saveTelemetry(tmpDir, 'equiv_tag', summary, frames);
    const expectedJsonlPath = path.join(tmpDir, 'equiv_tag.jsonl.gz');
    const expectedSummaryPath = path.join(tmpDir, 'equiv_tag.summary.json');

    const expectedPayload =
      frames.map((row) => JSON.stringify(row)).join('\n') + (frames.length ? '\n' : '');
    const actualPayload = zlib.gunzipSync(fs.readFileSync(expectedJsonlPath)).toString('utf8');
    assert.equal(actualPayload, expectedPayload);

    const expectedSummary = {
      ...summary,
      frameCount: frames.length,
      jsonlGzPath: expectedJsonlPath,
      summaryJsonPath: expectedSummaryPath,
    };
    assert.deepEqual(returned, expectedSummary);
    assert.equal(
      fs.readFileSync(expectedSummaryPath, 'utf8'),
      JSON.stringify(expectedSummary, null, 2),
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('saveTelemetry propagates pipeline errors without writing .summary.json', async () => {
  const tmpDir = makeTempDir('save-telemetry-err-');
  try {
    const tag = 'fail_tag';
    // Collide jsonlPath with a directory so fs.createWriteStream fails with EISDIR
    fs.mkdirSync(path.join(tmpDir, `${tag}.jsonl.gz`));
    const frames = [makeFrame(0), makeFrame(1)];

    await assert.rejects(
      () => saveTelemetry(tmpDir, tag, { mission: 'm_fail', tag }, frames),
      (err) => err && (err.code === 'EISDIR' || err instanceof Error),
    );

    assert.equal(fs.existsSync(path.join(tmpDir, `${tag}.summary.json`)), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('saveTelemetry keeps event-loop lag and heap growth bounded on 45,708 frames', async () => {
  const tmpDir = makeTempDir('save-telemetry-bench-');
  const FRAME_COUNT = 45708;
  try {
    const frames = new Array(FRAME_COUNT);
    for (let i = 0; i < FRAME_COUNT; i++) {
      frames[i] = makeFrame(i);
    }

    const summary = {
      mission: 'm_bench',
      tag: 'bench_45708',
      status: 'done',
      activeMs: FRAME_COUNT * 16.6667,
      sec: (FRAME_COUNT * 16.6667) / 1000,
      err: 0,
      frames: FRAME_COUNT,
    };

    const delayHistogram = monitorEventLoopDelay({ resolution: 1 });
    let timerTicks = 0;
    const interval = setInterval(() => {
      timerTicks++;
    }, 5);

    const heapBefore = process.memoryUsage().heapUsed;
    let peakHeap = heapBefore;
    const heapSampler = setInterval(() => {
      const current = process.memoryUsage().heapUsed;
      if (current > peakHeap) peakHeap = current;
    }, 5);

    delayHistogram.enable();
    let returned;
    try {
      returned = await saveTelemetry(tmpDir, 'bench_45708', summary, frames);
    } finally {
      delayHistogram.disable();
      clearInterval(interval);
      clearInterval(heapSampler);
    }

    const heapAfter = process.memoryUsage().heapUsed;
    if (heapAfter > peakHeap) peakHeap = heapAfter;

    const maxLagMs = delayHistogram.max / 1e6;
    const p99LagMs = delayHistogram.percentile(99) / 1e6;
    const peakHeapDeltaMiB = (peakHeap - heapBefore) / (1024 * 1024);

    assert.equal(returned.frameCount, FRAME_COUNT);
    assert.ok(
      timerTicks > 0,
      `Expected event loop timers to tick during async export, got ${timerTicks} ticks`,
    );
    assert.ok(
      maxLagMs < 150,
      `Expected max event-loop lag < 150ms (sync baseline was 629.97ms), got ${maxLagMs.toFixed(2)}ms (p99=${p99LagMs.toFixed(2)}ms)`,
    );
    assert.ok(
      peakHeapDeltaMiB < 50,
      `Expected peak heap delta < 50 MiB (sync baseline was 75.75 MiB), got ${peakHeapDeltaMiB.toFixed(2)} MiB`,
    );

    // Verify decompressed output integrity on first, middle, and last rows
    const decompressed = zlib.gunzipSync(fs.readFileSync(returned.jsonlGzPath)).toString('utf8');
    assert.ok(decompressed.endsWith('\n'));
    const lines = decompressed.slice(0, -1).split('\n');
    assert.equal(lines.length, FRAME_COUNT);
    assert.equal(lines[0], JSON.stringify(frames[0]));
    assert.equal(lines[Math.floor(FRAME_COUNT / 2)], JSON.stringify(frames[Math.floor(FRAME_COUNT / 2)]));
    assert.equal(lines[FRAME_COUNT - 1], JSON.stringify(frames[FRAME_COUNT - 1]));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('run_mission_v2_9224.mjs awaits saveTelemetry in mainCli and avoids sync gzip/write in saveTelemetry', () => {
  const src = fs.readFileSync(RUNNER_PATH, 'utf8');
  assert.match(src, /export\s+async\s+function\s+saveTelemetry\s*\(/);
  assert.match(src, /await\s+saveTelemetry\s*\(/);
  assert.doesNotMatch(src, /zlib\.gzipSync/);
  assert.doesNotMatch(src, /fs\.writeFileSync\s*\(\s*(jsonlPath|summaryPath)/);
});
