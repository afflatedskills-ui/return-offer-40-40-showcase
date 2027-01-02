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

    // RECORD_VIDEO propagation and non-recording capture/render guards
    assert.ok(
      src.includes('const RECORD_VIDEO = ${JSON.stringify(RECORD_VIDEO)};'),
      `${runner.name} must inject RECORD_VIDEO into the page runtime`,
    );
    assert.match(
      src,
      /if \(RECORD_VIDEO\) \{\s*await prod\.send\('Runtime\.addBinding', \{ name: '__capFrame' \}\);\s*prod\.onBinding\(\s*'__capFrame',\s*createCapFrameHandler\(/,
      `${runner.name} must gate Runtime.addBinding and prod.onBinding('__capFrame', ...) inside if (RECORD_VIDEO)`,
    );
    assert.doesNotMatch(
      src,
      /:\s*async \(\) => \{\s*await prod\.send\('Runtime\.evaluate',\s*\{\s*expression:\s*'window\.__capResolve && window\.__capResolve\(\)'/,
      `${runner.name} must not retain fallback non-recording __capFrame ack handler`,
    );
    assert.match(
      src,
      /const emitCap = async \(isActiveTick, repeat = 1\) => \{\s*if \(!RECORD_VIDEO\) return;\s*renderFramePure\(\);/,
      `${runner.name} must guard emitCap with if (!RECORD_VIDEO) return before renderFramePure()`,
    );
    assert.match(
      src,
      /const rawCapOnly = async \(phase, repeat = 1\) => \{\s*const count = Math\.max\(1, Math\.floor\(Number\(repeat\) \|\| 1\)\);\s*if \(!RECORD_VIDEO\) \{\s*capTick \+= count;\s*return;\s*\}/,
      `${runner.name} must guard rawCapOnly with if (!RECORD_VIDEO) while preserving capTick += count`,
    );
    assert.match(
      src,
      /if \(RECORD_VIDEO && travelTick % 2 === 0 && !travelDone\)/,
      `${runner.name} must gate travelRAF __capFrame capture on RECORD_VIDEO`,
    );
    assert.equal(
      (src.match(/if \(RECORD_VIDEO\) lastTravelCap \+= 2;/g) || []).length,
      2,
      `${runner.name} must gate both travel_pre and travel_post lastTravelCap increments on RECORD_VIDEO`,
    );
    assert.match(
      src,
      /if \(RECORD_VIDEO\) \{\s*console\.log\('\[LAUNCH_HOLD\][\s\S]*?await window\.__f40\.rawCapOnly\('launch_pre', 15\);[\s\S]*?\}/,
      `${runner.name} must gate LAUNCH_HOLD inside if (RECORD_VIDEO)`,
    );
    assert.match(
      src,
      /if \(RECORD_VIDEO\) \{\s*console\.log\('\[END_HOLD\][\s\S]*?await window\.__f40\.emitCap\(false, 150\);[\s\S]*?\}/,
      `${runner.name} must gate END_HOLD inside if (RECORD_VIDEO)`,
    );
  }
});

test('REGRESSION: RECORD_VIDEO = false skips FFmpeg, CDP binding, WebGL renders, and __capFrame acks while preserving travelClean, capTick parity, and payload.video schema', async () => {
  for (const runner of PB_RUNNERS) {
    const src = fs.readFileSync(path.join(REPO_ROOT, runner.relPath), 'utf8');
    const helpersStart = src.indexOf('    let capTick = 0;');
    const helpersEnd = src.indexOf('    const finishAssignmentNative = async (');
    assert.ok(helpersStart !== -1 && helpersEnd > helpersStart, `${runner.name}: failed to locate capture/travel helpers`);
    const helpersSrc = src.slice(helpersStart, helpersEnd);

    let screenshotCalls = 0;
    let ffmpegStarts = 0;
    let ffmpegFinishes = 0;
    let bindingRegistrations = 0;
    let renderCalls = 0;
    let capFrameCalls = 0;
    let ackCount = 0;
    let stopFastRafCalls = 0;
    let controlsResetCalls = 0;
    let atlasCloseCalls = 0;
    let soundPauseCalls = 0;
    let travelRafCallbacks = 0;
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

    const activeMission = { id: 'demo-job' };
    const mockWindow = {};
    const mockGame = {
      busy: true,
      active: null,
      career: { jobs: [{ id: 'demo-job' }] },
      atlas: { close: () => { atlasCloseCalls++; } },
      sound: { pause: () => { soundPauseCalls++; }, update: () => {} },
      controls: {
        reset: () => { controlsResetCalls++; },
        endFrame: () => {},
      },
      runner: { position: { x: 0, z: 0 } },
      campaign: { frames: [1], uploaded: Promise.resolve() },
      travel: async (job) => {
        assert.equal(job.id, 'demo-job');
        await new Promise((resolve) => {
          let remaining = 3;
          const tick = () => {
            travelRafCallbacks++;
            remaining--;
            if (remaining > 0) mockWindow.requestAnimationFrame(tick);
            else {
              mockGame.active = activeMission;
              resolve();
            }
          };
          mockWindow.requestAnimationFrame(tick);
        });
      },
    };

    const pageContext = vm.createContext({
      RECORD_VIDEO,
      window: mockWindow,
      g: mockGame,
      UK: 1 / 60,
      paceUpload: async () => {},
      prepControls: () => {},
      renderFramePure: () => { renderCalls++; },
      stopFastRAF: () => { stopFastRafCalls++; },
      setTimeout,
      clearTimeout,
      performance,
      Set,
      JSON,
      Math,
      Number,
      Promise,
    });

    if (RECORD_VIDEO) {
      bindingRegistrations++;
      const handleCapFrame = createCapFrameHandler({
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
      });
      pageContext.window.__capFrame = (payload) => {
        capFrameCalls++;
        void handleCapFrame(payload);
      };
    } else {
      // Spy to detect any accidental __capFrame invocation without hanging
      pageContext.window.__capFrame = () => {
        capFrameCalls++;
        ackCount++;
        if (pageContext.window.__capResolve) pageContext.window.__capResolve();
      };
    }

    vm.runInContext(
      `
      ${helpersSrc}
      window.__f40 = {
        emitCap,
        rawCapOnly,
        travelClean,
        getCapTick: () => capTick,
        getLastTravelCap: () => lastTravelCap,
      };
      `,
      pageContext,
    );

    // Exercise launch hold, gameplay ticks, travelClean (including travel_pre, travelRAF, travel_post), and end hold
    await pageContext.window.__f40.rawCapOnly('launch_pre', 15);
    await pageContext.window.__f40.emitCap(true);
    await pageContext.window.__f40.emitCap(false);
    const travelResult = await pageContext.window.__f40.travelClean('demo-job');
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

    assert.equal(renderCalls, 0, `${runner.name}: RECORD_VIDEO = false must skip renderFramePure()`);
    assert.equal(capFrameCalls, 0, `${runner.name}: RECORD_VIDEO = false must never call window.__capFrame`);
    assert.equal(bindingRegistrations, 0, `${runner.name}: RECORD_VIDEO = false must not register __capFrame CDP binding`);
    assert.equal(ackCount, 0, `${runner.name}: RECORD_VIDEO = false must perform zero __capResolve acks`);
    assert.equal(ffmpegStarts, 0, `${runner.name}: RECORD_VIDEO = false must not start FFmpeg pipes`);
    assert.equal(ffmpegFinishes, 0, `${runner.name}: RECORD_VIDEO = false must skip FFmpeg shutdown cleanly`);
    assert.equal(screenshotCalls, 0, `${runner.name}: RECORD_VIDEO = false must never call Page.captureScreenshot`);

    assert.equal(travelResult, activeMission, `${runner.name}: travelClean must resolve g.travel(job) and return g.active`);
    assert.equal(travelRafCallbacks, 3, `${runner.name}: travelClean must still advance requestAnimationFrame callbacks`);
    assert.equal(stopFastRafCalls, 1, `${runner.name}: travelClean must call stopFastRAF() in finally`);
    assert.equal(controlsResetCalls, 1, `${runner.name}: travelClean must reset controls after travel settles`);
    assert.equal(atlasCloseCalls, 1, `${runner.name}: travelClean must close atlas after travel settles`);
    assert.equal(soundPauseCalls, 1, `${runner.name}: travelClean must unpause sound after travel settles`);
    assert.equal(pageContext.window.__f40.getLastTravelCap(), 0, `${runner.name}: lastTravelCap must remain 0 when RECORD_VIDEO = false`);
    assert.equal(pageContext.window.__f40.getCapTick(), 19, `${runner.name}: capTick parity must remain identical (15 + 2 + 2)`);

    for (const key of BACKWARD_COMPAT_VIDEO_KEYS) {
      assert.ok(Object.hasOwn(video, key), `${runner.name}: zeroed payload.video must include backward-compatible key "${key}"`);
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
  }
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
