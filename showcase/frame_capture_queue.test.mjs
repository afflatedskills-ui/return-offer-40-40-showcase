import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { performance } from 'node:perf_hooks';

import {
  DEFAULT_MAX_QUEUE_DEPTH,
  buildVideoTelemetry,
  createCapFrameHandler,
  createCapStats,
  createFrameCaptureQueue,
  finishFfmpegPipe,
  writePipeFrame,
} from './frame_capture_queue.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeMockPipe(label, { writeDelayMs = 0, highWaterMark = 16 * 1024, failOnFrame = null } = {}) {
  const chunks = [];
  let stdinEnded = false;
  let endCalledBeforeFrames = null;
  const proc = new EventEmitter();
  proc.exitCode = null;
  proc.signalCode = null;

  const stdin = new Writable({
    highWaterMark,
    write(chunk, _enc, cb) {
      const idx = chunks.length + 1;
      const finish = () => {
        if (failOnFrame !== null && idx === failOnFrame) {
          cb(new Error(`Simulated EPIPE on ${label} frame #${idx}`));
          return;
        }
        chunks.push(Buffer.from(chunk));
        cb();
      };
      if (writeDelayMs > 0) {
        setTimeout(finish, writeDelayMs);
      } else {
        finish();
      }
    },
    final(cb) {
      stdinEnded = true;
      endCalledBeforeFrames = chunks.length;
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
    isEnded: () => stdinEnded,
    endCalledAtFrames: () => endCalledBeforeFrames,
  };

  stdin.on('error', (err) => {
    pipe.lastError = err;
  });

  return pipe;
}

test('acknowledges browser before slow pipe writes when below capacity and pauses at capacity', async () => {
  const capStats = createCapStats();
  const pendingWrites = [];
  const ackEvents = [];

  const ffFull = { label: 'full', frames: 0 };
  const ffActive = { label: 'active', frames: 0 };

  const queue = createFrameCaptureQueue({
    ffFull,
    ffActive,
    maxQueueDepth: 3,
    capStats,
    writeFrame: (pipe, buf) => new Promise((resolve) => {
      pendingWrites.push({
        pipe: pipe.label,
        payload: buf.toString('utf8'),
        resolve: () => {
          pipe.frames++;
          resolve();
        },
      });
    }),
  });

  let shotIdx = 0;
  const handleCapFrame = createCapFrameHandler({
    captureScreenshot: async () => ({
      data: Buffer.from(`frame-${++shotIdx}`).toString('base64'),
    }),
    ackBrowser: async () => {
      ackEvents.push(shotIdx);
    },
    queue,
    capStats,
  });

  // Frames 1, 2, 3 fit within maxQueueDepth = 3 and must ack immediately before any write completes.
  await handleCapFrame(JSON.stringify({ tick: 2, active: false }));
  await handleCapFrame(JSON.stringify({ tick: 4, active: false }));
  await handleCapFrame(JSON.stringify({ tick: 6, active: false }));

  assert.deepEqual(ackEvents, [1, 2, 3], 'browser must be acked for first 3 frames before slow writes complete');
  assert.equal(ffFull.frames, 0, 'no slow pipe write has completed yet');
  assert.equal(queue.getPendingCount(), 3);
  assert.equal(capStats.totalBackpressureWaits, 0);

  // Frame 4 hits capacity (3) and must pause before acking browser.
  let frame4Acked = false;
  const frame4Promise = handleCapFrame(JSON.stringify({ tick: 8, active: false })).then(() => {
    frame4Acked = true;
  });

  await sleep(15);
  assert.equal(frame4Acked, false, 'frame 4 must pause when queue is at maxQueueDepth');
  assert.equal(ackEvents.length, 3);
  assert.equal(capStats.totalBackpressureWaits, 1);
  assert.equal(capStats.maxQueueDepth, 3);

  // Release frame 1 write -> frees 1 slot -> frame 4 enqueues and acks browser.
  assert.equal(pendingWrites.length, 1, 'single consumer processes only frame 1 at a time');
  pendingWrites.shift().resolve();
  await frame4Promise;

  assert.equal(frame4Acked, true, 'frame 4 acks immediately once space frees up');
  assert.deepEqual(ackEvents, [1, 2, 3, 4]);
  assert.equal(capStats.maxQueueDepth, 3, 'queue depth never exceeds maxQueueDepth');

  // Drain remaining 3 frames
  const drainPromise = queue.drain();
  while (ffFull.frames < 4) {
    if (pendingWrites.length > 0) {
      pendingWrites.shift().resolve();
    }
    await sleep(2);
  }
  await drainPromise;

  assert.equal(ffFull.frames, 4);
  assert.equal(capStats.captureErrors, 0);
  assert.equal(capStats.totalCapFrames, 4);
  assert.ok(capStats.totalBackpressureMs > 0);
});

test('writes ffFull and ffActive concurrently in strict FIFO order including repeat static holds', async () => {
  const capStats = createCapStats();
  const ffFull = { label: 'full', frames: 0, written: [] };
  const ffActive = { label: 'active', frames: 0, written: [] };

  let activeConcurrentWrites = 0;
  let maxConcurrentWrites = 0;

  const queue = createFrameCaptureQueue({
    ffFull,
    ffActive,
    maxQueueDepth: DEFAULT_MAX_QUEUE_DEPTH,
    capStats,
    writeFrame: async (pipe, buf) => {
      activeConcurrentWrites++;
      if (activeConcurrentWrites > maxConcurrentWrites) {
        maxConcurrentWrites = activeConcurrentWrites;
      }
      // Introduce asymmetric latency so out-of-order bugs would surface immediately.
      await sleep(pipe.label === 'full' ? 4 : 2);
      pipe.written.push(buf.toString('utf8'));
      pipe.frames++;
      activeConcurrentWrites--;
    },
  });

  let shotCounter = 0;
  const handleCapFrame = createCapFrameHandler({
    captureScreenshot: async () => ({
      data: Buffer.from(`shot-${++shotCounter}`).toString('base64'),
    }),
    ackBrowser: async () => {},
    queue,
    capStats,
  });

  // Launch hold: 15 frames from 1 screenshot
  await handleCapFrame(JSON.stringify({ tick: 0, active: false, phase: 'launch_pre', repeat: 15 }));
  // Mixed gameplay: active, inactive, active
  await handleCapFrame(JSON.stringify({ tick: 16, active: true }));
  await handleCapFrame(JSON.stringify({ tick: 18, active: false }));
  await handleCapFrame(JSON.stringify({ tick: 20, active: true }));
  // Travel pre (2), travel (1), travel post (2)
  await handleCapFrame(JSON.stringify({ tick: 21, active: false, phase: 'travel_pre', repeat: 2 }));
  await handleCapFrame(JSON.stringify({ tick: 2, active: false, phase: 'travel' }));
  await handleCapFrame(JSON.stringify({ tick: 23, active: false, phase: 'travel_post', repeat: 2 }));
  // Active gameplay again
  await handleCapFrame(JSON.stringify({ tick: 26, active: true }));
  // End hold: 150 frames from 1 screenshot
  await handleCapFrame(JSON.stringify({ tick: 26, active: false, repeat: 150 }));

  await queue.drain();

  // Verify concurrent dual-pipe writes actually overlapped
  assert.equal(maxConcurrentWrites, 2, 'ffFull and ffActive must write concurrently via Promise.all');

  // Verify exact counts
  assert.equal(shotCounter, 9, 'static holds must only capture 1 screenshot each');
  assert.equal(capStats.totalScreenshotCalls, 9);
  assert.equal(capStats.totalCapFrames, 15 + 3 + 5 + 1 + 150);
  assert.equal(capStats.totalRepeatedFrames, (15 - 1) + (2 - 1) + (2 - 1) + (150 - 1));
  assert.equal(capStats.totalActiveCapFrames, 3);
  assert.equal(capStats.totalTravelCapFrames, 5);
  assert.equal(ffFull.frames, 174);
  assert.equal(ffActive.frames, 3);

  // Verify strict FIFO ordering on ffFull
  const expectedFull = [
    ...Array(15).fill('shot-1'),
    'shot-2',
    'shot-3',
    'shot-4',
    ...Array(2).fill('shot-5'),
    'shot-6',
    ...Array(2).fill('shot-7'),
    'shot-8',
    ...Array(150).fill('shot-9'),
  ];
  assert.deepEqual(ffFull.written, expectedFull);

  // Verify strict FIFO ordering on ffActive
  assert.deepEqual(ffActive.written, ['shot-2', 'shot-4', 'shot-8']);
  assert.equal(capStats.captureErrors, 0);
});

test('finishFfmpegPipe waits for all queued frames to flush before closing stdin on both pipes', async () => {
  const capStats = createCapStats();
  // Small highWaterMark (32 bytes) forces real stream backpressure & drain events.
  const ffFull = makeMockPipe('full', { writeDelayMs: 5, highWaterMark: 32 });
  const ffActive = makeMockPipe('active', { writeDelayMs: 5, highWaterMark: 32 });

  const queue = createFrameCaptureQueue({
    ffFull,
    ffActive,
    maxQueueDepth: 48,
    capStats,
    writeFrame: writePipeFrame,
  });

  const payload64Bytes = Buffer.alloc(64, 0x41);
  for (let i = 0; i < 10; i++) {
    const tag = Buffer.from(`F${String(i).padStart(2, '0')}:`);
    const frameBuf = Buffer.concat([tag, payload64Bytes]);
    await queue.enqueue({
      base64Data: frameBuf.toString('base64'),
      active: i % 2 === 0,
      phase: null,
      repeatCount: 1,
    });
  }

  // Immediately trigger shutdown while queue still has pending items!
  assert.ok(queue.getPendingCount() > 0, 'queue should still have buffered frames at shutdown start');
  const [fullRes, activeRes] = await Promise.all([
    finishFfmpegPipe(ffFull, { queue }),
    finishFfmpegPipe(ffActive, { queue }),
  ]);

  assert.equal(fullRes.code, 0);
  assert.equal(activeRes.code, 0);
  assert.equal(fullRes.frames, 10);
  assert.equal(activeRes.frames, 5);
  assert.equal(ffFull.chunks.length, 10);
  assert.equal(ffActive.chunks.length, 5);
  assert.equal(ffFull.endCalledAtFrames(), 10, 'stdin.end() must not finish before all 10 full frames flush');
  assert.equal(ffActive.endCalledAtFrames(), 5, 'stdin.end() must not finish before all 5 active frames flush');

  // Confirm exact FIFO byte order
  for (let i = 0; i < 10; i++) {
    assert.equal(ffFull.chunks[i].subarray(0, 4).toString('utf8'), `F${String(i).padStart(2, '0')}:`);
  }
  for (let k = 0; k < 5; k++) {
    assert.equal(ffActive.chunks[k].subarray(0, 4).toString('utf8'), `F${String(k * 2).padStart(2, '0')}:`);
  }
});

test('propagates pipe and screenshot errors to capStats.captureErrors without hanging browser ack or drain', async () => {
  const capStats = createCapStats();
  const recordedErrors = [];
  const acks = [];

  const ffFull = makeMockPipe('full', { writeDelayMs: 2, highWaterMark: 16, failOnFrame: 2 });
  const ffActive = makeMockPipe('active', { writeDelayMs: 2, highWaterMark: 16 });

  const queue = createFrameCaptureQueue({
    ffFull,
    ffActive,
    maxQueueDepth: 2,
    capStats,
    writeFrame: writePipeFrame,
    onError: (err) => recordedErrors.push(err),
  });

  let callNum = 0;
  const handleCapFrame = createCapFrameHandler({
    captureScreenshot: async () => {
      callNum++;
      if (callNum === 3) {
        throw new Error('CDP captureScreenshot failed');
      }
      return { data: Buffer.alloc(64, callNum).toString('base64') };
    },
    ackBrowser: async () => {
      acks.push(callNum);
    },
    queue,
    capStats,
    onError: (err) => recordedErrors.push(err),
  });

  await handleCapFrame(JSON.stringify({ tick: 2, active: true }));
  await handleCapFrame(JSON.stringify({ tick: 4, active: true }));
  await handleCapFrame(JSON.stringify({ tick: 6, active: false }));
  await handleCapFrame(JSON.stringify({ tick: 8, active: false }));

  await queue.drain();

  assert.deepEqual(acks, [1, 2, 3, 4], 'browser ack must never hang even when screenshot or pipe fails');
  assert.ok(capStats.captureErrors >= 2, `expected >= 2 captureErrors (screenshot + pipe), got ${capStats.captureErrors}`);
  assert.ok(recordedErrors.some((e) => e.message.includes('CDP captureScreenshot failed')));
  assert.ok(recordedErrors.some((e) => e.message.includes('Simulated EPIPE') || e.message.includes('closed')));
});

test('synthetic before-and-after benchmark shows lower avgMsPerCap and total browser capture wait', async () => {
  // Simulate a representative slice of the showcase workload:
  // - 15 launch_pre hold frames
  // - 60 gameplay frames (24 active, 36 non-active)
  // - 2 travel_pre + 4 travel + 2 travel_post frames
  // - 150 END_HOLD frames
  // Total = 233 frames (24 active, 8 travel)
  const fakeJpegBase64 = Buffer.alloc(96 * 1024, 0xab).toString('base64');
  const screenshotLatencyMs = 4;
  const pipeWriteLatencyMs = 6;

  // --- BEFORE (Baseline: sequential decode + sequential dual-pipe write before ack + unbatched holds) ---
  const baselineStart = performance.now();
  let baselineCapMs = 0;
  let baselineFullFrames = 0;
  let baselineActiveFrames = 0;

  const runSequentialCap = async ({ active }) => {
    const t0 = performance.now();
    await sleep(screenshotLatencyMs);
    const buf = Buffer.from(fakeJpegBase64, 'base64');
    await sleep(pipeWriteLatencyMs);
    baselineFullFrames++;
    if (active) {
      await sleep(pipeWriteLatencyMs);
      baselineActiveFrames++;
    }
    baselineCapMs += performance.now() - t0;
    return buf.length;
  };

  for (let i = 0; i < 15; i++) await runSequentialCap({ active: false });
  for (let i = 0; i < 60; i++) await runSequentialCap({ active: i < 24 });
  for (let i = 0; i < 8; i++) await runSequentialCap({ active: false });
  for (let i = 0; i < 150; i++) await runSequentialCap({ active: false });
  const baselineWallMs = performance.now() - baselineStart;
  const baselineAvgMsPerCap = baselineCapMs / baselineFullFrames;

  // --- AFTER (Decoupled ack + bounded queue + parallel dual-pipe writes + repeat static holds) ---
  const afterStart = performance.now();
  const capStats = createCapStats();
  const ffFull = { label: 'full', frames: 0 };
  const ffActive = { label: 'active', frames: 0 };

  const queue = createFrameCaptureQueue({
    ffFull,
    ffActive,
    maxQueueDepth: DEFAULT_MAX_QUEUE_DEPTH,
    capStats,
    writeFrame: async (pipe) => {
      await sleep(pipeWriteLatencyMs);
      pipe.frames++;
    },
  });

  const handleCapFrame = createCapFrameHandler({
    captureScreenshot: async () => {
      await sleep(screenshotLatencyMs);
      return { data: fakeJpegBase64 };
    },
    ackBrowser: async () => {},
    queue,
    capStats,
  });

  await handleCapFrame(JSON.stringify({ tick: 0, active: false, phase: 'launch_pre', repeat: 15 }));
  for (let i = 0; i < 60; i++) {
    await handleCapFrame(JSON.stringify({ tick: 16 + i * 2, active: i < 24 }));
  }
  await handleCapFrame(JSON.stringify({ tick: 136, active: false, phase: 'travel_pre', repeat: 2 }));
  for (let i = 0; i < 4; i++) {
    await handleCapFrame(JSON.stringify({ tick: (i + 1) * 2, active: false, phase: 'travel' }));
  }
  await handleCapFrame(JSON.stringify({ tick: 138, active: false, phase: 'travel_post', repeat: 2 }));
  await handleCapFrame(JSON.stringify({ tick: 138, active: false, repeat: 150 }));

  const drainStart = performance.now();
  await queue.drain();
  capStats.finalDrainMs = performance.now() - drainStart;
  const afterWallMs = performance.now() - afterStart;

  const video = buildVideoTelemetry({
    fullMp4: '/tmp/full.mp4',
    fullPipeRes: { code: 0, frames: ffFull.frames },
    activeMp4: '/tmp/active.mp4',
    activePipeRes: { code: 0, frames: ffActive.frames },
    capStats,
    maxQueueDepth: queue.maxQueueDepth,
    runStartWall: Date.now() - Math.round(afterWallMs),
  });

  console.log('[SYNTHETIC BENCHMARK]', JSON.stringify({
    baseline: {
      frames: baselineFullFrames,
      activeFrames: baselineActiveFrames,
      totalCapMs: +baselineCapMs.toFixed(2),
      avgMsPerCap: +baselineAvgMsPerCap.toFixed(2),
      wallMs: +baselineWallMs.toFixed(2),
    },
    after: {
      frames: video.fullFrames,
      activeFrames: video.activeFrames,
      screenshotCalls: video.totalScreenshotCalls,
      repeatedFrames: video.totalRepeatedFrames,
      browserWaitMs: video.browserWaitMs,
      avgMsPerCap: video.avgMsPerCap,
      queuePeakDepth: video.queuePeakDepth,
      queueBackpressureWaits: video.queueBackpressureWaits,
      queueFinalDrainMs: video.queueFinalDrainMs,
      wallMs: +afterWallMs.toFixed(2),
    },
  }));

  assert.equal(video.fullFrames, baselineFullFrames, 'exact full frame count must match');
  assert.equal(video.activeFrames, baselineActiveFrames, 'exact active frame count must match');
  assert.equal(video.captureErrors, 0);
  assert.ok(video.avgMsPerCap < baselineAvgMsPerCap, `expected avgMsPerCap (${video.avgMsPerCap}) < baseline (${baselineAvgMsPerCap.toFixed(2)})`);
  assert.ok(video.browserWaitMs < baselineCapMs, `expected browserWaitMs (${video.browserWaitMs}) < baseline (${baselineCapMs.toFixed(2)})`);
  assert.ok(afterWallMs < baselineWallMs, `expected total wall time (${afterWallMs.toFixed(1)}ms) < baseline (${baselineWallMs.toFixed(1)}ms)`);
});
