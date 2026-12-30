import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_WRITE_CONCURRENCY,
  captureFrameJpeg,
  createFrameWriteQueue,
  encodeVideoPair,
  generateHudAss,
} from './video_capture_v2.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODULE_PATH = path.join(__dirname, 'video_capture_v2.mjs');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function hasSystemFfmpegAndFfprobe() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test('video_capture_v2.mjs contains zero sync fs/spawn calls and preserves M-009 WebGL render guards', () => {
  const src = fs.readFileSync(MODULE_PATH, 'utf8');

  assert.doesNotMatch(src, /\bwriteFileSync\b/, 'must not call writeFileSync');
  assert.doesNotMatch(src, /\bmkdirSync\b/, 'must not call mkdirSync');
  assert.doesNotMatch(src, /\bstatSync\b/, 'must not call statSync');
  assert.doesNotMatch(src, /\bspawnSync\b/, 'must not call spawnSync');

  assert.match(src, /export\s+async\s+function\s+renderFrameSafe\s*\(/);
  assert.match(src, /renderFirst\s*=\s*true/);
  assert.match(src, /export\s+async\s+function\s+checkWebGLCanvasHash\s*\(/);
  assert.match(src, /export\s+async\s+function\s+generateHudAss\s*\(/);
  assert.match(src, /export\s+async\s+function\s+encodeVideoPair\s*\(/);
  assert.equal(DEFAULT_WRITE_CONCURRENCY, 8);
});

test('captureFrameJpeg resolves asynchronously, preserves renderFirst=true default, and writes exact JPEG bytes', async () => {
  const tmpDir = makeTempDir('vc2-capture-basic-');
  try {
    const payload = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    let evalCalls = 0;
    let sendCalls = 0;
    const session = {
      async evaluate() {
        evalCalls += 1;
        return { rendered: true };
      },
      async send(method, params) {
        sendCalls += 1;
        assert.equal(method, 'Page.captureScreenshot');
        assert.equal(params.format, 'jpeg');
        assert.equal(params.quality, 92);
        assert.equal(params.fromSurface, true);
        return { data: payload.toString('base64') };
      },
    };

    const p1 = captureFrameJpeg(session, tmpDir, 1);
    assert.equal(typeof p1.then, 'function', 'captureFrameJpeg must return a Promise');
    const out1 = await p1;
    assert.equal(out1, path.join(tmpDir, 'f_00001.jpg'));
    assert.equal(evalCalls, 1, 'renderFirst=true must invoke renderFrameSafe by default');
    assert.equal(sendCalls, 1);
    assert.deepEqual(fs.readFileSync(out1), payload);

    const out2 = await captureFrameJpeg(session, tmpDir, 2, { renderFirst: false });
    assert.equal(out2, path.join(tmpDir, 'f_00002.jpg'));
    assert.equal(evalCalls, 1, 'renderFirst=false must skip renderFrameSafe');
    assert.equal(sendCalls, 2);
    assert.deepEqual(fs.readFileSync(out2), payload);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createFrameWriteQueue enforces bounded concurrency, overlaps capture with writes, and flushes all frames', async () => {
  assert.throws(() => createFrameWriteQueue({ maxConcurrency: 0 }), RangeError);
  assert.throws(() => createFrameWriteQueue({ maxConcurrency: -2 }), RangeError);
  assert.throws(() => createFrameWriteQueue({ maxConcurrency: 1.5 }), RangeError);

  const tmpDir = makeTempDir('vc2-queue-bound-');
  const origWriteFile = fs.promises.writeFile;
  let currentWrites = 0;
  let peakWrites = 0;
  const maxConcurrency = 3;
  const totalFrames = 24;

  // Instrument fs.promises.writeFile with a small async delay to observe concurrency & overlap
  fs.promises.writeFile = async (filePath, data, ...rest) => {
    currentWrites += 1;
    if (currentWrites > peakWrites) peakWrites = currentWrites;
    await new Promise((r) => setTimeout(r, 8));
    try {
      return await origWriteFile(filePath, data, ...rest);
    } finally {
      currentWrites -= 1;
    }
  };

  try {
    const queue = createFrameWriteQueue({ maxConcurrency });
    assert.equal(queue.maxConcurrency, maxConcurrency);

    let timerTicks = 0;
    const timer = setInterval(() => { timerTicks += 1; }, 4);

    let shotIdx = 0;
    const session = {
      async evaluate() { return { rendered: true }; },
      async send() {
        shotIdx += 1;
        return { data: Buffer.from(`frame-${shotIdx}`).toString('base64') };
      },
    };

    try {
      for (let i = 1; i <= totalFrames; i++) {
        const outPath = await captureFrameJpeg(session, tmpDir, i, {
          renderFirst: false,
          writeQueue: queue,
        });
        assert.equal(outPath, path.join(tmpDir, `f_${String(i).padStart(5, '0')}.jpg`));
        assert.ok(
          queue.inFlight <= maxConcurrency,
          `inFlight (${queue.inFlight}) exceeded maxConcurrency (${maxConcurrency})`,
        );
      }
      await queue.flush();
    } finally {
      clearInterval(timer);
    }

    assert.equal(queue.inFlight, 0, 'inFlight must be 0 after flush()');
    assert.equal(queue.error, null);
    assert.ok(peakWrites <= maxConcurrency, `peak concurrent writes ${peakWrites} exceeded ${maxConcurrency}`);
    assert.ok(peakWrites >= 2, `expected overlapped concurrent writes >= 2, observed ${peakWrites}`);
    assert.ok(timerTicks > 0, `expected event loop timers to tick during async capture, got ${timerTicks}`);

    for (let i = 1; i <= totalFrames; i++) {
      const fPath = path.join(tmpDir, `f_${String(i).padStart(5, '0')}.jpg`);
      assert.equal(fs.readFileSync(fPath, 'utf8'), `frame-${i}`);
    }
  } finally {
    fs.promises.writeFile = origWriteFile;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('captureFrameJpeg and createFrameWriteQueue fail fast on frame write error', async () => {
  const tmpDir = makeTempDir('vc2-write-err-');
  try {
    // Collide f_00001.jpg with a directory so writeFile fails with EISDIR
    fs.mkdirSync(path.join(tmpDir, 'f_00001.jpg'));
    const session = {
      async evaluate() { return { rendered: true }; },
      async send() { return { data: Buffer.from('jpeg-bytes').toString('base64') }; },
    };

    // Direct call without writeQueue rejects immediately
    await assert.rejects(
      () => captureFrameJpeg(session, tmpDir, 1, { renderFirst: false }),
      (err) => err && (err.code === 'EISDIR' || err instanceof Error),
    );

    // With writeQueue, flush() rejects with the write error and subsequent enqueue() fails fast
    const queue = createFrameWriteQueue({ maxConcurrency: 2 });
    await captureFrameJpeg(session, tmpDir, 1, { renderFirst: false, writeQueue: queue });
    await assert.rejects(
      () => queue.flush(),
      (err) => err && err.code === 'EISDIR',
    );
    assert.equal(queue.error?.code, 'EISDIR');
    await assert.rejects(
      () => captureFrameJpeg(session, tmpDir, 2, { renderFirst: false, writeQueue: queue }),
      (err) => err && err.code === 'EISDIR',
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('generateHudAss writes ASS asynchronously with exact header, styles, and Dialogue lines', async () => {
  const tmpDir = makeTempDir('vc2-ass-');
  try {
    const outAssPath = path.join(tmpDir, 'nested', 'hud.ass');
    const rows = [
      {
        f: 1,
        ph: 'drive',
        activeMs: 33.333333333333336,
        car: { speed: 15.25, offRoad: false },
        in: { accelerate: 1, brake: 0, side: -0.25, forward: 0, held: ['KeyW'] },
      },
      {
        f: 2,
        ph: 'walk',
        activeMs: 50,
        vx: 3,
        vz: 4,
        yaw: 1.2345,
        in: { forward: 1, sprint: true },
      },
    ];

    const p = generateHudAss(rows, outAssPath, { fps: 60, width: 1280, height: 720 });
    assert.equal(typeof p.then, 'function', 'generateHudAss must return a Promise');
    const returned = await p;
    assert.equal(returned, outAssPath);

    const content = fs.readFileSync(outAssPath, 'utf8');
    const lines = content.split('\n');
    assert.equal(lines[0], '[Script Info]');
    assert.equal(lines[2], 'PlayResX: 1280');
    assert.equal(lines[3], 'PlayResY: 720');
    assert.ok(lines.includes('Style: HUD,DejaVu Sans Mono,19,&H00FFFFFF,&H000000FF,&H00000000,&H99000000,1,0,0,0,100,100,0,0,3,2,0,2,14,14,12,1'));
    assert.equal(
      lines[12],
      'Dialogue: 0,0:00:00.00,0:00:00.01,HUD,,0,0,0,,F:0001 | ph:drive | act:16.67ms | spd:15.25 | offRoad:0 | side:-0.250 | acc:1.00 | brk:0.00 | held:KeyW+pad:RT+L',
    );
    assert.equal(
      lines[13],
      'Dialogue: 0,0:00:00.01,0:00:00.03,HUD,,0,0,0,,F:0002 | ph:walk | act:33.33ms | spd:5.00 | yaw:1.234 | pad:FWD+SPR',
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('encodeVideoPair spawns ffmpeg once with single-pass filter_complex split=2 + ass and preserves flags & return shape', async () => {
  const tmpDir = makeTempDir('vc2-encode-mock-');
  try {
    const logPath = path.join(tmpDir, 'invocations.jsonl');
    const mockBin = path.join(tmpDir, 'mock-ffmpeg.mjs');
    fs.writeFileSync(
      mockBin,
      `#!/usr/bin/env node
import fs from 'node:fs';
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logPath)}, JSON.stringify(args) + '\\n');
// Write dummy raw and hud outputs at the two output positions
const mapIndices = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '-map') mapIndices.push(i);
}
if (mapIndices.length === 2) {
  const rawOut = args[mapIndices[1] - 1];
  const hudOut = args[args.length - 1];
  fs.writeFileSync(rawOut, Buffer.alloc(1234, 0xaa));
  fs.writeFileSync(hudOut, Buffer.alloc(2345, 0xbb));
}
`,
      { mode: 0o755 },
    );

    const framesDir = path.join(tmpDir, 'frames');
    const assPath = path.join(tmpDir, "hud:clip's 1.ass");
    const rawOutPath = path.join(tmpDir, 'out', 'raw.mp4');
    const hudOutPath = path.join(tmpDir, 'out', 'hud.mp4');

    const res = await encodeVideoPair({
      framesDir,
      assPath,
      rawOutPath,
      hudOutPath,
      fps: 60,
      ffmpegBin: mockBin,
    });

    const invocations = fs.readFileSync(logPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(invocations.length, 1, 'encodeVideoPair must spawn ffmpeg exactly once');

    const args = invocations[0];
    const fcIdx = args.indexOf('-filter_complex');
    assert.ok(fcIdx > -1, 'must pass -filter_complex');
    const fc = args[fcIdx + 1];
    assert.ok(fc.includes('split=2'), 'filter_complex must use split=2');
    const expectedEsc = assPath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
    assert.ok(fc.includes(`ass='${expectedEsc}'`), `expected escaped ass filter in "${fc}"`);

    // Verify both outputs have the exact required libx264 flags
    const expectedCodecSlice = ['-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
    const rawMapIdx = args.indexOf('[raw]');
    const hudMapIdx = args.indexOf('[hud]');
    assert.ok(rawMapIdx > -1 && hudMapIdx > rawMapIdx);
    assert.deepEqual(args.slice(rawMapIdx + 1, rawMapIdx + 1 + expectedCodecSlice.length), expectedCodecSlice);
    assert.equal(args[rawMapIdx + 1 + expectedCodecSlice.length], rawOutPath);
    assert.deepEqual(args.slice(hudMapIdx + 1, hudMapIdx + 1 + expectedCodecSlice.length), expectedCodecSlice);
    assert.equal(args[hudMapIdx + 1 + expectedCodecSlice.length], hudOutPath);

    assert.deepEqual(res, {
      rawOutPath,
      rawBytes: 1234,
      hudOutPath,
      hudBytes: 2345,
      ffmpegBin: mockBin,
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('encodeVideoPair rejects with last 800 chars of stderr on non-zero exit and propagates ENOENT', async () => {
  const tmpDir = makeTempDir('vc2-encode-err-');
  try {
    const failBin = path.join(tmpDir, 'fail-ffmpeg.mjs');
    fs.writeFileSync(
      failBin,
      `#!/usr/bin/env node
process.stderr.write('NOISE_PREFIX_' + 'x'.repeat(1200) + 'TAIL_MARKER_800');
process.exit(23);
`,
      { mode: 0o755 },
    );

    await assert.rejects(
      () => encodeVideoPair({
        framesDir: tmpDir,
        assPath: path.join(tmpDir, 'hud.ass'),
        rawOutPath: path.join(tmpDir, 'raw.mp4'),
        hudOutPath: path.join(tmpDir, 'hud.mp4'),
        ffmpegBin: failBin,
      }),
      (err) => {
        assert.match(err.message, /exit 23/);
        assert.ok(err.message.includes('TAIL_MARKER_800'), 'must include stderr tail');
        assert.ok(!err.message.includes('NOISE_PREFIX_'), 'must truncate stderr to last 800 chars');
        return true;
      },
    );

    await assert.rejects(
      () => encodeVideoPair({
        framesDir: tmpDir,
        assPath: path.join(tmpDir, 'hud.ass'),
        rawOutPath: path.join(tmpDir, 'raw.mp4'),
        hudOutPath: path.join(tmpDir, 'hud.mp4'),
        ffmpegBin: path.join(tmpDir, 'does-not-exist-ffmpeg'),
      }),
      (err) => err && err.code === 'ENOENT',
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('encodeVideoPair produces valid h264 yuv420p 60fps MP4s in one pass verified by ffprobe', {
  skip: !hasSystemFfmpegAndFfprobe(),
}, async () => {
  const tmpDir = makeTempDir('vc2-encode-real-');
  try {
    const framesDir = path.join(tmpDir, 'frames');
    fs.mkdirSync(framesDir, { recursive: true });
    const frameCount = 30;
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=60',
      '-frames:v', String(frameCount),
      '-q:v', '4',
      path.join(framesDir, 'f_%05d.jpg'),
    ]);

    const rows = Array.from({ length: frameCount }, (_, i) => ({
      f: i + 1,
      ph: 'drive',
      activeMs: (i + 1) * (1000 / 60),
      car: { speed: 12.5, offRoad: false },
      in: { accelerate: 1, brake: 0, side: 0, held: ['KeyW'] },
    }));
    // Include spaces and a colon in the ASS path to verify libass filter escaping
    const assPath = path.join(tmpDir, 'hud:sub file.ass');
    await generateHudAss(rows, assPath, { fps: 60, width: 640, height: 360 });

    const rawOutPath = path.join(tmpDir, 'out', 'raw.mp4');
    const hudOutPath = path.join(tmpDir, 'out', 'hud.mp4');

    let timerTicks = 0;
    const timer = setInterval(() => { timerTicks += 1; }, 10);
    let res;
    try {
      res = await encodeVideoPair({
        framesDir,
        assPath,
        rawOutPath,
        hudOutPath,
        fps: 60,
        ffmpegBin: 'ffmpeg',
      });
    } finally {
      clearInterval(timer);
    }

    assert.ok(timerTicks > 0, `expected event loop timers to tick during async ffmpeg encode, got ${timerTicks}`);
    assert.ok(res.rawBytes > 0);
    assert.ok(res.hudBytes > 0);
    assert.equal(res.rawOutPath, rawOutPath);
    assert.equal(res.hudOutPath, hudOutPath);
    assert.equal(res.ffmpegBin, 'ffmpeg');

    for (const file of [rawOutPath, hudOutPath]) {
      const probed = JSON.parse(execFileSync('ffprobe', [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-count_frames',
        '-show_entries', 'stream=codec_name,pix_fmt,r_frame_rate,nb_read_frames,width,height',
        '-of', 'json',
        file,
      ], { encoding: 'utf8' })).streams[0];

      assert.equal(probed.codec_name, 'h264');
      assert.equal(probed.pix_fmt, 'yuv420p');
      assert.equal(probed.r_frame_rate, '60/1');
      assert.equal(probed.nb_read_frames, String(frameCount));
      assert.equal(probed.width, 640);
      assert.equal(probed.height, 360);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
