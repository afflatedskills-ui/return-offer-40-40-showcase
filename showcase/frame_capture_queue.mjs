import { performance } from 'node:perf_hooks';

export const DEFAULT_MAX_QUEUE_DEPTH = 48;

export function createCapStats() {
  return {
    totalCapFrames: 0,
    totalActiveCapFrames: 0,
    totalTravelCapFrames: 0,
    totalCapMs: 0,
    missionCapFrames: 0,
    missionActiveCapFrames: 0,
    missionTravelCapFrames: 0,
    missionCapMs: 0,
    captureErrors: 0,
    totalScreenshotCalls: 0,
    totalRepeatedFrames: 0,
    totalBackpressureWaits: 0,
    totalBackpressureMs: 0,
    maxQueueDepth: 0,
    queueWrittenFullFrames: 0,
    queueWrittenActiveFrames: 0,
    queueDecodeMs: 0,
    queueWriteMs: 0,
    finalDrainMs: 0,
  };
}

export function normalizeRepeatCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.floor(n);
}

export async function writePipeFrame(pipe, buf) {
  if (!pipe || !pipe.proc || !pipe.proc.stdin) {
    throw new Error(`FFmpeg pipe "${pipe?.label ?? 'unknown'}" is not initialized`);
  }
  const stdin = pipe.proc.stdin;
  if (pipe.lastError) {
    throw pipe.lastError;
  }
  if (stdin.destroyed || stdin.writableEnded) {
    throw new Error(`FFmpeg pipe "${pipe.label}" stdin is closed`);
  }

  let canContinue;
  try {
    canContinue = stdin.write(buf);
  } catch (err) {
    pipe.lastError = err;
    throw err;
  }

  if (!canContinue) {
    await new Promise((resolve, reject) => {
      const cleanup = () => {
        stdin.off('drain', onDrain);
        stdin.off('error', onError);
        stdin.off('close', onClose);
      };
      const onDrain = () => {
        cleanup();
        resolve();
      };
      const onError = (err) => {
        cleanup();
        pipe.lastError = err;
        reject(err);
      };
      const onClose = () => {
        cleanup();
        const err = pipe.lastError || new Error(`FFmpeg pipe "${pipe.label}" closed before drain`);
        pipe.lastError = err;
        reject(err);
      };
      stdin.once('drain', onDrain);
      stdin.once('error', onError);
      stdin.once('close', onClose);
    });
  }

  pipe.frames++;
}

export async function finishFfmpegPipe(pipe, { queue = null } = {}) {
  if (!pipe) return { code: null, frames: 0 };
  if (queue) {
    await queue.drain();
  }
  const stdin = pipe.proc?.stdin;
  if (stdin && !stdin.destroyed && !stdin.writableEnded) {
    try {
      stdin.end();
    } catch (err) {
      pipe.lastError = pipe.lastError || err;
    }
  }
  const code = await new Promise((resolve) => {
    if (pipe.proc.exitCode !== null) return resolve(pipe.proc.exitCode);
    if (pipe.proc.signalCode !== null) return resolve(-1);
    pipe.proc.once('close', (c) => resolve(c));
  });
  if (code !== 0) {
    console.error(`[ffmpeg:${pipe.label}:stderr]`, (pipe.stderrTail || []).join(''));
  }
  return { code, frames: pipe.frames, outPath: pipe.outPath };
}

export function createFrameCaptureQueue({
  ffFull,
  ffActive = null,
  maxQueueDepth = DEFAULT_MAX_QUEUE_DEPTH,
  capStats = createCapStats(),
  writeFrame = writePipeFrame,
  onError = null,
} = {}) {
  const limit = Math.max(1, Math.floor(Number(maxQueueDepth) || DEFAULT_MAX_QUEUE_DEPTH));
  const queue = [];
  const spaceWaiters = [];
  const drainWaiters = [];

  let consuming = false;
  let inFlight = false;
  let lastError = null;

  const getPendingCount = () => queue.length + (inFlight ? 1 : 0);

  const notifySpaceWaiters = () => {
    while (spaceWaiters.length > 0 && getPendingCount() < limit) {
      const resolve = spaceWaiters.shift();
      resolve();
    }
  };

  const notifyDrainWaiters = () => {
    if (queue.length === 0 && !inFlight && !consuming) {
      while (drainWaiters.length > 0) {
        const resolve = drainWaiters.shift();
        resolve();
      }
    }
  };

  const processItem = async (item) => {
    const repeatCount = normalizeRepeatCount(item.repeatCount);
    const decodeStart = performance.now();
    const buf = Buffer.from(item.base64Data, 'base64');
    capStats.queueDecodeMs += performance.now() - decodeStart;

    const writeStart = performance.now();
    try {
      for (let i = 0; i < repeatCount; i++) {
        if (item.active && ffActive) {
          await Promise.all([
            writeFrame(ffFull, buf),
            writeFrame(ffActive, buf),
          ]);
          capStats.queueWrittenFullFrames++;
          capStats.queueWrittenActiveFrames++;
        } else {
          await writeFrame(ffFull, buf);
          capStats.queueWrittenFullFrames++;
        }
      }
    } catch (err) {
      lastError = err;
      capStats.captureErrors++;
      if (onError) {
        onError(err, item);
      } else {
        console.error('[capFrame:queue:error]', err?.message || err);
      }
    } finally {
      capStats.queueWriteMs += performance.now() - writeStart;
    }
  };

  const consume = async () => {
    if (consuming) return;
    consuming = true;
    try {
      while (queue.length > 0) {
        const item = queue.shift();
        inFlight = true;
        try {
          await processItem(item);
        } finally {
          inFlight = false;
          notifySpaceWaiters();
        }
      }
    } finally {
      consuming = false;
      notifySpaceWaiters();
      if (queue.length > 0) {
        void consume();
      } else {
        notifyDrainWaiters();
      }
    }
  };

  const enqueue = async (item) => {
    if (getPendingCount() >= limit) {
      const waitStart = performance.now();
      capStats.totalBackpressureWaits++;
      while (getPendingCount() >= limit) {
        await new Promise((resolve) => {
          spaceWaiters.push(resolve);
        });
      }
      capStats.totalBackpressureMs += performance.now() - waitStart;
    }

    queue.push({
      base64Data: item.base64Data,
      active: !!item.active,
      phase: item.phase ?? null,
      repeatCount: normalizeRepeatCount(item.repeatCount ?? item.repeat),
    });

    const depth = getPendingCount();
    if (depth > capStats.maxQueueDepth) {
      capStats.maxQueueDepth = depth;
    }

    void consume();
  };

  const drain = async () => {
    if (queue.length === 0 && !inFlight && !consuming) {
      return;
    }
    await new Promise((resolve) => {
      drainWaiters.push(resolve);
    });
  };

  return {
    maxQueueDepth: limit,
    enqueue,
    drain,
    getPendingCount,
    getQueuedCount: () => queue.length,
    isProcessing: () => inFlight || consuming,
    getLastError: () => lastError,
  };
}

export function createCapFrameHandler({
  captureScreenshot,
  ackBrowser,
  queue,
  capStats,
  onError = null,
}) {
  return async (payload) => {
    const t0 = performance.now();
    try {
      let meta = { tick: 0, active: false, repeat: 1 };
      try {
        meta = JSON.parse(payload || '{}');
      } catch {}

      const repeatCount = normalizeRepeatCount(meta.repeat ?? meta.repeatCount ?? 1);
      const active = !!meta.active;
      const phase = meta.phase ?? null;

      const shot = await captureScreenshot();
      if (!shot || typeof shot.data !== 'string') {
        throw new Error('Page.captureScreenshot returned empty data');
      }
      capStats.totalScreenshotCalls++;

      await queue.enqueue({
        base64Data: shot.data,
        active,
        phase,
        repeatCount,
      });

      const dt = performance.now() - t0;
      capStats.totalCapFrames += repeatCount;
      capStats.totalRepeatedFrames += repeatCount - 1;
      capStats.totalCapMs += dt;
      capStats.missionCapFrames += repeatCount;
      capStats.missionCapMs += dt;

      if (phase === 'travel' || phase === 'travel_pre' || phase === 'travel_post') {
        capStats.totalTravelCapFrames += repeatCount;
        capStats.missionTravelCapFrames += repeatCount;
      }
      if (active) {
        capStats.totalActiveCapFrames += repeatCount;
        capStats.missionActiveCapFrames += repeatCount;
      }
    } catch (err) {
      capStats.captureErrors++;
      if (onError) {
        onError(err);
      } else {
        console.error('[capFrame:error]', err?.message || err);
      }
    } finally {
      await ackBrowser();
    }
  };
}

export function buildVideoTelemetry({
  fullMp4,
  fullPipeRes,
  activeMp4,
  activePipeRes,
  capStats,
  maxQueueDepth,
  runStartWall,
  now = Date.now(),
}) {
  return {
    fullMp4,
    fullExitCode: fullPipeRes.code,
    fullFrames: fullPipeRes.frames,
    activeMp4,
    activeExitCode: activePipeRes.code,
    activeFrames: activePipeRes.frames,
    totalCapFrames: capStats.totalCapFrames,
    totalActiveCapFrames: capStats.totalActiveCapFrames,
    totalTravelCapFrames: capStats.totalTravelCapFrames,
    avgMsPerCap: capStats.totalCapFrames > 0 ? +(capStats.totalCapMs / capStats.totalCapFrames).toFixed(2) : null,
    browserWaitMs: +capStats.totalCapMs.toFixed(2),
    totalScreenshotCalls: capStats.totalScreenshotCalls,
    totalRepeatedFrames: capStats.totalRepeatedFrames,
    avgMsPerScreenshot: capStats.totalScreenshotCalls > 0 ? +(capStats.totalCapMs / capStats.totalScreenshotCalls).toFixed(2) : null,
    queueMaxDepth: maxQueueDepth,
    queuePeakDepth: capStats.maxQueueDepth,
    queueBackpressureWaits: capStats.totalBackpressureWaits,
    queueBackpressureMs: +capStats.totalBackpressureMs.toFixed(2),
    queueDecodeMs: +capStats.queueDecodeMs.toFixed(2),
    queueWriteMs: +capStats.queueWriteMs.toFixed(2),
    queueFinalDrainMs: +capStats.finalDrainMs.toFixed(2),
    captureErrors: capStats.captureErrors,
    totalElapsedMin: +((now - runStartWall) / 60000).toFixed(2),
  };
}
