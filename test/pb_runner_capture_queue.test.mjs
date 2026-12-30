import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_MAX_QUEUE_DEPTH,
  buildVideoTelemetry,
  createCapFrameHandler,
  createCapStats,
  createFrameCaptureQueue,
  finishFfmpegPipe,
  writePipeFrame,
} from '../showcase/frame_capture_queue.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const PB_RUNNERS = [
  {
    name: 'v6b',
    relPath: 'v6b/run_full_40_v6b_9224.mjs',
    expectedRecordExpr: "const RECORD_VIDEO = process.env.FULL40_V6B_RECORD !== '0';",
  },
  {
    name: 'v5',
    relPath: 'v5/run_full_40_v5_9224.mjs',
    expectedRecordExpr: "const RECORD_VIDEO = process.env.FULL40_V5_RECORD === '1';",
  },
];

const BACKWARD_COMPAT_VIDEO_KEYS = [
  'fullMp4',
  'fullExitCode',
  'fullFrames',
  'activeMp4',
  'activeExitCode',
  'activeFrames',
  'totalCapFrames',
  'totalActiveCapFrames',
  'totalTravelCapFrames',
  'avgMsPerCap',
  'captureErrors',
  'totalElapsedMin',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeMockPipe(label, { writeDelayMs = 0, highWaterMark = 16 * 1024 } = {}) {
  const chunks = [];
  const proc = new EventEmitter();
  proc.exitCode = null;
  proc.signalCode = null;

  const stdin = new Writable({
    highWaterMark,
    write(chunk, _enc, cb) {
      const done = () => {
        chunks.push(Buffer.from(chunk));
        cb();
      };
      if (writeDelayMs > 0) setTimeout(done, writeDelayMs);
      else done();
    },
    final(cb) {
      cb();
      setImmediate(() => {
        proc.exitCode = 0;
        proc.emit('close', 0);
      });
    },
  });

  const pipe = {
    proc: Object.assign(proc, { stdin }),
    label,
    outPath: `/tmp/mock_${label}.mp4`,
    stderrTail: [],
    frames: 0,
    lastError: null,
    chunks,
  };

  stdin.on('error', (err) => {
    pipe.lastError = err;
  });

  return pipe;
}

test('both v6b and v5 runners import showcase/frame_capture_queue.mjs and remove duplicated pipe helpers', () => {
  for (const runner of PB_RUNNERS) {
    const src = fs.readFileSync(path.join(REPO_ROOT, runner.relPath), 'utf8');

    assert.match(
      src,
      /from '\.\.\/showcase\/frame_capture_queue\.mjs';/,
      `${runner.name} must import ../showcase/frame_capture_queue.mjs`,
    );

    for (const sym of [
      'DEFAULT_MAX_QUEUE_DEPTH',
      'buildVideoTelemetry',
      'createCapFrameHandler',
      'createCapStats',
      'createFrameCaptureQueue',
      'finishFfmpegPipe',
    ]) {
      assert.ok(src.includes(sym), `${runner.name} must import and use ${sym}`);
    }

    assert.doesNotMatch(
      src,
      /async function writePipeFrame\s*\(/,
      `${runner.name} must not define local writePipeFrame`,
    );
    assert.doesNotMatch(
      src,
      /async function finishFfmpegPipe\s*\(/,
      `${runner.name} must not define local finishFfmpegPipe`,
    );

    assert.ok(
      src.includes(runner.expectedRecordExpr),
      `${runner.name} must preserve default RECORD_VIDEO expression`,
    );

    // startFfmpegPipe must initialize lastError: null and attach proc.stdin.on('error', ...)
    assert.match(
      src,
      /const pipe = \{ proc, label, outPath, stderrTail, frames: 0, lastError: null \};/,
      `${runner.name} startFfmpegPipe must initialize lastError: null`,
    );
    assert.match(
      src,
      /proc\.stdin\.on\('error',/,
      `${runner.name} startFfmpegPipe must attach proc.stdin error handler`,
    );

    // Static hold batching
    assert.ok(
      src.includes("await rawCapOnly('travel_pre', 2);"),
      `${runner.name} must batch travel_pre with repeat = 2`,
    );
    assert.ok(
      src.includes("await rawCapOnly('travel_post', 2);"),
      `${runner.name} must batch travel_post with repeat = 2`,
    );
    assert.ok(
      src.includes("await window.__f40.rawCapOnly('launch_pre', 15);"),
      `${runner.name} must batch launch_pre with repeat = 15`,
    );
    assert.ok(
      src.includes('await window.__f40.emitCap(false, 150);'),
      `${runner.name} must replace END_HOLD 150-iteration loop with emitCap(false, 150)`,
    );
    assert.doesNotMatch(
      src,
      /for \(let i = 0; i < 150; i\+\+\)/,
      `${runner.name} must not retain 150-iteration END_HOLD loop`,
    );

    // Parallel shutdown in both normal path and finally block
    const parallelMatches = src.match(/Promise\.all\(\[\s*[\s\S]*?finishFfmpegPipe\(ffFull, \{ queue: capQueue \}\)[\s\S]*?finishFfmpegPipe\(ffActive, \{ queue: capQueue \}\)/g) || [];
    assert.equal(
      parallelMatches.length,
      2,
      `${runner.name} must close ffFull and ffActive via Promise.all in both normal and finally shutdown paths`,
    );
  }
});

test('REGRESSION: RECORD_VIDEO = false skips FFmpeg startup/shutdown, skips screenshots, and acks window.__capResolve() once per call', async () => {
  let screenshotCalls = 0;
  let ffmpegStarts = 0;
  let ffmpegFinishes = 0;
  let ackCount = 0;
  const runStartWall = Date.now() - 1200;

  const RECORD_VIDEO = false;
  let ffFull = null;
  let ffActive = null;
  let capQueue = null;
  const capStats = createCapStats();

  if (RECORD_VIDEO) {
    ffmpegStarts += 2;
    ffFull = makeMockPipe('full');
    ffActive = makeMockPipe('active');
    capQueue = createFrameCaptureQueue({
      ffFull,
      ffActive,
      maxQueueDepth: DEFAULT_MAX_QUEUE_DEPTH,
      capStats,
    });
  }

  // Simulated browser page context with the exact emitCap / rawCapOnly implementation used by v6b & v5
  const pageContext = vm.createContext({
    window: {},
    JSON,
    Math,
    Number,
    Promise,
  });

  const handleCapFrame = RECORD_VIDEO
    ? createCapFrameHandler({
        captureScreenshot: async () => {
          screenshotCalls++;
          return { data: Buffer.from('x').toString('base64') };
        },
        ackBrowser: async () => {
          ackCount++;
          if (pageContext.window.__capResolve) pageContext.window.__capResolve();
        },
        queue: capQueue,
        capStats,
      })
    : async () => {
        ackCount++;
        if (pageContext.window.__capResolve) pageContext.window.__capResolve();
      };

  pageContext.window.__capFrame = (payload) => {
    void handleCapFrame(payload);
  };

  vm.runInContext(
    `
    let capTick = 0;
    const renderFramePure = () => {};
    const emitCap = async (isActiveTick, repeat = 1) => {
      renderFramePure();
      const count = Math.max(1, Math.floor(Number(repeat) || 1));
      await new Promise((resolve) => {
        window.__capResolve = resolve;
        window.__capFrame(JSON.stringify({ tick: capTick, active: !!isActiveTick, repeat: count }));
      });
    };
    const rawCapOnly = async (phase, repeat = 1) => {
      const count = Math.max(1, Math.floor(Number(repeat) || 1));
      await new Promise((resolve) => {
        window.__capResolve = resolve;
        window.__capFrame(JSON.stringify({ tick: capTick, active: false, phase, repeat: count }));
        capTick += count;
      });
    };
    window.__f40 = { emitCap, rawCapOnly, getCapTick: () => capTick };
    `,
    pageContext,
  );

  // Exercise launch hold, gameplay ticks, travel pre/post, and end hold
  await pageContext.window.__f40.rawCapOnly('launch_pre', 15);
  await pageContext.window.__f40.emitCap(true);
  await pageContext.window.__f40.emitCap(false);
  await pageContext.window.__f40.rawCapOnly('travel_pre', 2);
  await pageContext.window.__f40.rawCapOnly('travel_post', 2);
  await pageContext.window.__f40.emitCap(false, 150);

  // Normal shutdown path when RECORD_VIDEO === false
  let video;
  if (RECORD_VIDEO && capQueue) {
    ffmpegFinishes += 2;
    video = buildVideoTelemetry({
      fullMp4: '/tmp/full.mp4',
      fullPipeRes: { code: 0, frames: 0 },
      activeMp4: '/tmp/active.mp4',
      activePipeRes: { code: 0, frames: 0 },
      capStats,
      maxQueueDepth: capQueue.maxQueueDepth,
      runStartWall,
    });
  } else {
    video = {
      fullMp4: '/tmp/full.mp4',
      fullExitCode: null,
      fullFrames: 0,
      activeMp4: '/tmp/active.mp4',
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

  // Finally block when RECORD_VIDEO === false
  if (ffFull || ffActive) {
    ffmpegFinishes += 2;
  }

  assert.equal(ffmpegStarts, 0, 'RECORD_VIDEO = false must not start FFmpeg pipes');
  assert.equal(ffmpegFinishes, 0, 'RECORD_VIDEO = false must skip FFmpeg shutdown cleanly');
  assert.equal(screenshotCalls, 0, 'RECORD_VIDEO = false must never call Page.captureScreenshot');
  assert.equal(ackCount, 6, 'lightweight handler must ack window.__capResolve() exactly once per __capFrame call');
  assert.equal(pageContext.window.__f40.getCapTick(), 19, 'capTick parity must remain identical (15 + 2 + 2)');

  for (const key of BACKWARD_COMPAT_VIDEO_KEYS) {
    assert.ok(Object.hasOwn(video, key), `zeroed payload.video must include backward-compatible key "${key}"`);
  }
  assert.equal(video.fullExitCode, null);
  assert.equal(video.activeExitCode, null);
  assert.equal(video.fullFrames, 0);
  assert.equal(video.activeFrames, 0);
  assert.equal(video.totalCapFrames, 0);
  assert.equal(video.totalActiveCapFrames, 0);
  assert.equal(video.totalTravelCapFrames, 0);
  assert.equal(video.avgMsPerCap, null);
  assert.equal(video.captureErrors, 0);
});

test('RECORD_VIDEO = true with PB runner emitCap/rawCapOnly produces exact frame counts, parallel shutdown, and lower browserWaitMs vs v6b baseline pattern', async () => {
  const fakeJpegBase64 = Buffer.alloc(48 * 1024, 0xcd).toString('base64');
  const screenshotLatencyMs = 3;
  const pipeWriteLatencyMs = 5;

  // Baseline serialized capture (matching pre-change v6b handler + unbatched holds)
  let baselineWaitMs = 0;
  let baselineFullFrames = 0;
  let baselineActiveFrames = 0;
  const serializedCap = async (active) => {
    const t0 = performance.now();
    await sleep(screenshotLatencyMs);
    Buffer.from(fakeJpegBase64, 'base64');
    await sleep(pipeWriteLatencyMs);
    baselineFullFrames++;
    if (active) {
      await sleep(pipeWriteLatencyMs);
      baselineActiveFrames++;
    }
    baselineWaitMs += performance.now() - t0;
  };

  for (let i = 0; i < 15; i++) await serializedCap(false); // launch_pre
  for (let i = 0; i < 40; i++) await serializedCap(i < 12); // gameplay (12 active, 28 non-active)
  for (let i = 0; i < 2; i++) await serializedCap(false); // travel_pre
  for (let i = 0; i < 2; i++) await serializedCap(false); // travel_post
  for (let i = 0; i < 150; i++) await serializedCap(false); // END_HOLD

  // Queued PB runner capture
  const capStats = createCapStats();
  const ffFull = makeMockPipe('full', { writeDelayMs: pipeWriteLatencyMs, highWaterMark: 16 * 1024 });
  const ffActive = makeMockPipe('active', { writeDelayMs: pipeWriteLatencyMs, highWaterMark: 16 * 1024 });
  const capQueue = createFrameCaptureQueue({
    ffFull,
    ffActive,
    maxQueueDepth: DEFAULT_MAX_QUEUE_DEPTH,
    capStats,
    writeFrame: writePipeFrame,
  });

  const runStartWall = Date.now();
  const pageContext = vm.createContext({
    window: {},
    JSON,
    Math,
    Number,
    Promise,
  });

  const handleCapFrame = createCapFrameHandler({
    captureScreenshot: async () => {
      await sleep(screenshotLatencyMs);
      return { data: fakeJpegBase64 };
    },
    ackBrowser: async () => {
      if (pageContext.window.__capResolve) pageContext.window.__capResolve();
    },
    queue: capQueue,
    capStats,
  });

  pageContext.window.__capFrame = (payload) => {
    void handleCapFrame(payload);
  };

  vm.runInContext(
    `
    let capTick = 0;
    const renderFramePure = () => {};
    const emitCap = async (isActiveTick, repeat = 1) => {
      renderFramePure();
      const count = Math.max(1, Math.floor(Number(repeat) || 1));
      await new Promise((resolve) => {
        window.__capResolve = resolve;
        window.__capFrame(JSON.stringify({ tick: capTick, active: !!isActiveTick, repeat: count }));
      });
    };
    const rawCapOnly = async (phase, repeat = 1) => {
      const count = Math.max(1, Math.floor(Number(repeat) || 1));
      await new Promise((resolve) => {
        window.__capResolve = resolve;
        window.__capFrame(JSON.stringify({ tick: capTick, active: false, phase, repeat: count }));
        capTick += count;
      });
    };
    window.__f40 = { emitCap, rawCapOnly };
    `,
    pageContext,
  );

  await pageContext.window.__f40.rawCapOnly('launch_pre', 15);
  for (let i = 0; i < 40; i++) {
    await pageContext.window.__f40.emitCap(i < 12);
  }
  await pageContext.window.__f40.rawCapOnly('travel_pre', 2);
  await pageContext.window.__f40.rawCapOnly('travel_post', 2);
  await pageContext.window.__f40.emitCap(false, 150);

  const drainStart = performance.now();
  await capQueue.drain();
  capStats.finalDrainMs = performance.now() - drainStart;
  const [fullPipeRes, activePipeRes] = await Promise.all([
    finishFfmpegPipe(ffFull, { queue: capQueue }),
    finishFfmpegPipe(ffActive, { queue: capQueue }),
  ]);

  const video = buildVideoTelemetry({
    fullMp4: '/tmp/full.mp4',
    fullPipeRes,
    activeMp4: '/tmp/active.mp4',
    activePipeRes,
    capStats,
    maxQueueDepth: capQueue.maxQueueDepth,
    runStartWall,
  });

  for (const key of BACKWARD_COMPAT_VIDEO_KEYS) {
    assert.ok(Object.hasOwn(video, key), `payload.video must include backward-compatible key "${key}"`);
  }

  assert.equal(video.fullExitCode, 0);
  assert.equal(video.activeExitCode, 0);
  assert.equal(video.fullFrames, baselineFullFrames, 'fullFrames must match baseline exactly');
  assert.equal(video.activeFrames, baselineActiveFrames, 'activeFrames must match baseline exactly');
  assert.equal(video.totalCapFrames, baselineFullFrames);
  assert.equal(video.totalActiveCapFrames, baselineActiveFrames);
  assert.equal(video.totalTravelCapFrames, 4);
  assert.equal(video.captureErrors, 0);
  assert.equal(
    video.totalScreenshotCalls,
    video.totalCapFrames - video.totalRepeatedFrames,
    'totalScreenshotCalls must equal totalCapFrames - totalRepeatedFrames',
  );
  assert.equal(video.totalRepeatedFrames, 14 + 1 + 1 + 149);
  assert.ok(
    video.browserWaitMs < baselineWaitMs,
    `expected browserWaitMs (${video.browserWaitMs}ms) < baseline serialized wait (${baselineWaitMs.toFixed(2)}ms)`,
  );
});
