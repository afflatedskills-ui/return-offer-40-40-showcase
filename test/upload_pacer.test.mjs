import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PACER_CONFIG,
  parseRetryAfterMs,
  parseRateLimitHeaders,
  createUploadPacer,
  installFetchObserver,
  createPaceUpload,
  buildPagePacerBootstrap,
} from '../prod/upload_pacer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function makeClock(startMs = 1_700_000_000_000) {
  let current = startMs;
  const sleeps = [];
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
      current += ms;
    },
    sleeps,
  };
}

function makeResponse(status, headerObj = null) {
  const headers = headerObj ? new Headers(headerObj) : new Headers();
  return { status, ok: status >= 200 && status < 300, headers };
}

test('parseRetryAfterMs parses delay-seconds and HTTP-date formats', () => {
  const nowMs = Date.parse('Mon, 28 Dec 2026 10:00:00 GMT');

  // Delay-seconds
  assert.equal(parseRetryAfterMs('3', nowMs), 3000);
  assert.equal(parseRetryAfterMs(' 1.5 ', nowMs), 1500);
  assert.equal(parseRetryAfterMs('0', nowMs), 0);

  // HTTP-date (future and past)
  assert.equal(parseRetryAfterMs('Mon, 28 Dec 2026 10:00:05 GMT', nowMs), 5000);
  assert.equal(parseRetryAfterMs('Mon, 28 Dec 2026 09:59:55 GMT', nowMs), 0);

  // Invalid / missing
  assert.equal(parseRetryAfterMs(null, nowMs), null);
  assert.equal(parseRetryAfterMs('', nowMs), null);
  assert.equal(parseRetryAfterMs('-2', nowMs), null);
  assert.equal(parseRetryAfterMs('not-a-date', nowMs), null);
});

test('parseRateLimitHeaders handles standard headers and CORS-hidden fallback', () => {
  const nowMs = 1_798_403_200_000;

  // Unix epoch seconds X-RateLimit-Reset
  const p1 = parseRateLimitHeaders(
    new Headers({
      'Retry-After': '4',
      'X-RateLimit-Remaining': '0',
      'X-RateLimit-Reset': String(Math.floor(nowMs / 1000) + 6),
    }),
    nowMs,
  );
  assert.equal(p1.retryAfterMs, 4000);
  assert.equal(p1.remaining, 0);
  assert.equal(p1.resetMs, 6000);
  assert.equal(p1.hasRateLimitHeaders, true);

  // Unix epoch milliseconds X-RateLimit-Reset
  const p2 = parseRateLimitHeaders(
    { 'X-RateLimit-Remaining': '2', 'X-RateLimit-Reset': String(nowMs + 2500) },
    nowMs,
  );
  assert.equal(p2.remaining, 2);
  assert.equal(p2.resetMs, 2500);
  assert.equal(p2.hasRateLimitHeaders, true);

  // Relative seconds RateLimit-Reset fallback
  const p3 = parseRateLimitHeaders({ 'RateLimit-Reset': '2.5' }, nowMs);
  assert.equal(p3.resetMs, 2500);
  assert.equal(p3.hasRateLimitHeaders, true);

  // CORS hides headers -> empty Headers object
  const pCors = parseRateLimitHeaders(new Headers(), nowMs);
  assert.equal(pCors.retryAfterMs, null);
  assert.equal(pCors.remaining, null);
  assert.equal(pCors.resetMs, null);
  assert.equal(pCors.hasRateLimitHeaders, false);
});

test('token release timing adds zero wait when elapsed >= intervalMs and paces bursts', async () => {
  const clock = makeClock();
  const pacer = createUploadPacer(
    { initialIntervalMs: 1200, minIntervalMs: 500, maxIntervalMs: 10000, burstCapacity: 1 },
    { now: clock.now, sleep: clock.sleep },
  );

  // First flush: immediate (bucket starts full)
  const r1 = await pacer.waitForTurn();
  assert.equal(r1.waitedMs, 0);
  assert.equal(clock.sleeps.length, 0);

  // Simulate showcase 30fps capture taking 7500ms between chunks (> 1200ms)
  clock.advance(7500);
  const r2 = await pacer.waitForTurn();
  assert.equal(r2.waitedMs, 0);
  assert.equal(clock.sleeps.length, 0);

  // Simulate burst arriving 300ms later -> must wait remaining 900ms
  clock.advance(300);
  const r3 = await pacer.waitForTurn();
  assert.equal(r3.waitedMs, 900);
  assert.deepEqual(clock.sleeps, [900]);

  const stats = pacer.getStats();
  assert.equal(stats.totalReleases, 3);
  assert.equal(stats.waitCount, 1);
  assert.equal(stats.totalWaitMs, 900);
});

test('AIMD backoff multiplies interval on 429, honors larger Retry-After, and recovers on consecutive 200s', async () => {
  const clock = makeClock();
  const pacer = createUploadPacer(
    {
      initialIntervalMs: 1000,
      minIntervalMs: 500,
      maxIntervalMs: 4000,
      maxRetryAfterMs: 15000,
      backoffFactor: 2.0,
      additiveDecreaseMs: 250,
      successesPerDecrease: 3,
      defaultRetryAfterMs: 1500,
    },
    { now: clock.now, sleep: clock.sleep },
  );

  // 429 with larger Retry-After (5s > 2s grown interval)
  const b1 = pacer.observeResponse(makeResponse(429, { 'Retry-After': '5' }));
  assert.equal(b1.action, 'backoff');
  assert.equal(b1.intervalMs, 2000);
  assert.equal(b1.delayMs, 5000);

  const turn1 = await pacer.waitForTurn();
  assert.equal(turn1.waitedMs, 5000);

  // Another 429 with CORS-missing headers -> interval caps at maxIntervalMs (4000)
  const b2 = pacer.observeResponse(makeResponse(429));
  assert.equal(b2.intervalMs, 4000);
  assert.equal(b2.delayMs, 4000);
  assert.equal(b2.parsed.hasRateLimitHeaders, false);

  // Another 429 -> stays bounded at maxIntervalMs (4000)
  const b3 = pacer.observeResponse(makeResponse(429));
  assert.equal(b3.intervalMs, 4000);

  // Consecutive 200s reduce interval additively by 250ms every 3 successes
  pacer.observeResponse(makeResponse(200));
  pacer.observeResponse(makeResponse(200));
  assert.equal(pacer.getStats().finalIntervalMs, 4000);
  pacer.observeResponse(makeResponse(200));
  assert.equal(pacer.getStats().finalIntervalMs, 3750);

  // Many 200s recover down to minIntervalMs floor (500) and never below
  for (let i = 0; i < 60; i++) {
    pacer.observeResponse(makeResponse(200));
  }
  assert.equal(pacer.getStats().finalIntervalMs, 500);
  assert.equal(pacer.getStats().observed429Count, 3);
  assert.equal(pacer.getStats().headerObservations, 1);
  assert.equal(pacer.getStats().fallbackObservations, 65);
});

test('proactive cooldown honors X-RateLimit-Remaining: 0 on HTTP 200', async () => {
  const clock = makeClock();
  const pacer = createUploadPacer(
    { initialIntervalMs: 1000, minIntervalMs: 500, maxIntervalMs: 10000 },
    { now: clock.now, sleep: clock.sleep },
  );

  const obs = pacer.observeResponse(
    makeResponse(200, {
      'X-RateLimit-Remaining': '0',
      'X-RateLimit-Reset': '3.5',
    }),
  );
  assert.equal(obs.action, 'proactive_cooldown');
  assert.equal(obs.delayMs, 3500);

  const turn = await pacer.waitForTurn();
  assert.equal(turn.waitedMs, 3500);
});

test('installFetchObserver preserves /api/fundraises 30s timeout and passively observes /api/campaigns/', async () => {
  const clock = makeClock();
  const pacer = createUploadPacer(DEFAULT_PACER_CONFIG, { now: clock.now, sleep: clock.sleep });

  const seenCalls = [];
  const mockWindow = {
    fetch: async (input, init) => {
      seenCalls.push({ input, init });
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.includes('/api/campaigns/fail')) {
        throw new Error('network_down');
      }
      if (url.includes('/api/campaigns/abc')) {
        return makeResponse(429, { 'Retry-After': '2' });
      }
      return makeResponse(200);
    },
  };

  assert.equal(installFetchObserver(mockWindow, pacer), true);
  // Idempotent re-install does not double-wrap
  assert.equal(installFetchObserver(mockWindow, pacer), false);
  assert.equal(mockWindow.__fundraiseTimeoutPatched, true);

  // /api/fundraises gets 30s AbortSignal.timeout override without being counted as campaign upload
  await mockWindow.fetch('https://www.returnoffergame.com/api/fundraises', { method: 'POST' });
  assert.ok(seenCalls[0].init.signal instanceof AbortSignal);
  assert.equal(pacer.getStats().observedResponses, 0);

  // POST /api/campaigns (creation, no trailing slash) is ignored
  await mockWindow.fetch('https://www.returnoffergame.com/api/campaigns', { method: 'POST' });
  assert.equal(pacer.getStats().observedResponses, 0);

  // POST /api/campaigns/abc is passively observed without mutating the Response
  const res = await mockWindow.fetch('https://www.returnoffergame.com/api/campaigns/abc', { method: 'POST' });
  assert.equal(res.status, 429);
  await Promise.resolve(); // flush observer microtask
  assert.equal(pacer.getStats().observedResponses, 1);
  assert.equal(pacer.getStats().observed429Count, 1);

  // Rejections propagate untouched to caller
  await assert.rejects(
    () => mockWindow.fetch('https://www.returnoffergame.com/api/campaigns/fail', { method: 'POST' }),
    /network_down/,
  );
});

test('REGRESSION: paceUpload never allows back-to-back flushes inside the active cooldown window', async () => {
  const clock = makeClock();
  const pacer = createUploadPacer(
    { initialIntervalMs: 1200, minIntervalMs: 500, maxIntervalMs: 10000, backoffFactor: 2.0 },
    { now: clock.now, sleep: clock.sleep },
  );

  const campaign = {
    recording: true,
    frames: new Array(179).fill(0),
    uploaded: Promise.resolve(),
  };

  // Shared paceUpload used by both stepAssign and stepOpening
  const paceUpload = createPaceUpload(() => campaign, pacer);

  const flushTimestamps = [];
  const simulateFlush = async () => {
    await paceUpload();
    flushTimestamps.push(clock.now());
  };

  // Flush 1 (via stepOpening) at t=0
  await simulateFlush();

  // Attempt back-to-back flush 2 (via stepAssign) only 50ms later
  clock.advance(50);
  await simulateFlush();
  assert.ok(
    flushTimestamps[1] - flushTimestamps[0] >= 1200,
    `Back-to-back flush violated cooldown: delta=${flushTimestamps[1] - flushTimestamps[0]}ms < 1200ms`,
  );

  // Server responds 429 with Retry-After: 3 -> active cooldown window is now 3000ms
  pacer.observeResponse(makeResponse(429, { 'Retry-After': '3' }));

  // Attempt flush 3 only 100ms after 429
  clock.advance(100);
  await simulateFlush();
  assert.ok(
    flushTimestamps[2] - flushTimestamps[1] >= 3000,
    `Post-429 flush violated cooldown: delta=${flushTimestamps[2] - flushTimestamps[1]}ms < 3000ms`,
  );

  // Non-flush frame (frames.length < 179) should not wait or consume tokens
  const beforeNonFlush = clock.now();
  campaign.frames = new Array(100).fill(0);
  await paceUpload();
  assert.equal(clock.now(), beforeNonFlush);
  assert.equal(pacer.getStats().totalReleases, 3);
});

test('buildPagePacerBootstrap executes cleanly inside a browser-like VM context', async () => {
  const sandbox = {
    window: {},
    AbortSignal,
    Headers,
    Date,
    Math,
    Number,
    Object,
    String,
    Promise,
    setTimeout,
  };
  sandbox.window.fetch = async () => makeResponse(200);

  const bootstrapCode = buildPagePacerBootstrap({ initialIntervalMs: 1200 });
  const runtime = vm.runInNewContext(bootstrapCode, sandbox);

  assert.equal(typeof runtime.createUploadPacer, 'function');
  assert.equal(typeof runtime.installFetchObserver, 'function');
  assert.equal(typeof runtime.createPaceUpload, 'function');

  const clock = makeClock();
  const pacer = runtime.createUploadPacer(runtime.DEFAULT_PACER_CONFIG, {
    now: clock.now,
    sleep: clock.sleep,
  });
  runtime.installFetchObserver(sandbox.window, pacer, runtime.DEFAULT_PACER_CONFIG);

  await sandbox.window.fetch('https://www.returnoffergame.com/api/campaigns/test123', { method: 'POST' });
  await Promise.resolve();
  assert.equal(pacer.getStats().observed200Count, 1);
});

test('both runners use shared upload_pacer module without mutating g.campaign or physics/capture cadence', () => {
  const prodSrc = fs.readFileSync(path.join(REPO_ROOT, 'prod/prod_full_40_run_9224.mjs'), 'utf8');
  const showcaseSrc = fs.readFileSync(path.join(REPO_ROOT, 'showcase/run_full_40_showcase_9224.mjs'), 'utf8');

  for (const [name, src] of [
    ['prod/prod_full_40_run_9224.mjs', prodSrc],
    ['showcase/run_full_40_showcase_9224.mjs', showcaseSrc],
  ]) {
    assert.match(src, /upload_pacer\.mjs/, `${name} must import shared upload_pacer.mjs`);
    assert.match(src, /buildPagePacerBootstrap\(\)/, `${name} must inject shared pacer bootstrap`);
    assert.match(src, /createPaceUpload\(\(\) => g\.campaign, uploadPacer\)/, `${name} must wire createPaceUpload`);
    assert.match(
      src,
      /window\.__f40\s*=\s*\{[\s\S]*?\buploadPacer\b[\s\S]*?\};/,
      `${name} must expose uploadPacer on window.__f40`,
    );
    assert.match(
      src,
      /prod\.evaluate\([\s\S]*?window\.__f40\?\.uploadPacer\?\.waitForCooldown\?\.\(\)[\s\S]*?,\s*45000\s*\)/,
      `${name} must call window.__f40?.uploadPacer?.waitForCooldown?.() post-mission with 45000ms timeout`,
    );
    assert.doesNotMatch(
      src,
      /setTimeout\s*\(\s*r\s*,\s*2500\s*\)/,
      `${name} must not contain hardcoded 2500ms post-mission sleep`,
    );
    assert.match(src, /uploadPacer: finalCamp\?\.uploadPacer \?\? null/, `${name} must record uploadPacer telemetry in results JSON`);
    assert.match(src, /const UK = 1 \/ 60;/, `${name} must preserve deterministic UK = 1 / 60`);
    // Guardrail: never stub or mutate g.campaign methods/frames
    assert.doesNotMatch(src, /g\.campaign\.(flush|upload|push|send|clear)\s*=/, `${name} must not mutate g.campaign methods`);
  }

  // Showcase must preserve 30fps capture cadence
  assert.match(showcaseSrc, /if \(capTick % 2 === 0\) await emitCap\(isActiveTick\);/);
});

test('before-and-after empirical replay confirms >90% reduction in 429s and <15s retry wait', async () => {
  // Server rate-limit model calibrated to prod/prod_run_results_WR.json:
  // Token bucket with burst=5 and 1 token / 3000ms refill, CORS hides rate-limit headers.
  // Native client retries 429 after 1450ms (matches empirical 1.45s avg retry wait).
  function createServerLimiter(clock, burst = 5, refillMs = 3000) {
    let tokens = burst;
    let lastMs = clock.now();
    return {
      request() {
        const t = clock.now();
        if (t > lastMs) {
          tokens = Math.min(burst, tokens + (t - lastMs) / refillMs);
          lastMs = t;
        }
        if (tokens >= 1) {
          tokens -= 1;
          return makeResponse(200); // CORS hides headers
        }
        return makeResponse(429); // CORS hides headers
      },
    };
  }

  async function runWorkload({ paced, chunkComputeMs, totalChunks }) {
    const clock = makeClock();
    const server = createServerLimiter(clock, 5, 3000);
    const pacer = paced
      ? createUploadPacer(DEFAULT_PACER_CONFIG, { now: clock.now, sleep: clock.sleep })
      : null;

    let count429 = 0;
    let retryWaitMs = 0;

    for (let i = 0; i < totalChunks; i++) {
      // Simulate 180 frames of gameplay computation (or capture)
      clock.advance(chunkComputeMs);
      if (pacer) {
        await pacer.waitForTurn();
      }
      // Native g.campaign flush with internal retry loop on 429
      while (true) {
        const res = server.request();
        if (pacer) pacer.observeResponse(res);
        if (res.status === 200) break;
        count429++;
        retryWaitMs += 1450;
        clock.advance(1450);
      }
    }

    return {
      count429,
      retryWaitSec: +(retryWaitMs / 1000).toFixed(2),
      pacerStats: pacer ? pacer.getStats() : null,
    };
  }

  // Production workload: 466 chunks, fast headless compute (~600ms per 180 frames)
  const prodBaseline = await runWorkload({ paced: false, chunkComputeMs: 600, totalChunks: 466 });
  const prodPaced = await runWorkload({ paced: true, chunkComputeMs: 600, totalChunks: 466 });

  assert.ok(prodBaseline.count429 > 200, `Expected high baseline 429s, got ${prodBaseline.count429}`);
  const reductionRatio = (prodBaseline.count429 - prodPaced.count429) / prodBaseline.count429;
  assert.ok(
    reductionRatio > 0.9,
    `Expected >90% 429 reduction, got ${(reductionRatio * 100).toFixed(1)}% (baseline=${prodBaseline.count429}, paced=${prodPaced.count429})`,
  );
  assert.ok(
    prodPaced.retryWaitSec < 15,
    `Expected paced retry wait < 15s, got ${prodPaced.retryWaitSec}s`,
  );

  // Showcase workload: 439 chunks, 30fps capture (~7500ms per 180 frames) -> zero unnecessary wait
  const showcasePaced = await runWorkload({ paced: true, chunkComputeMs: 7500, totalChunks: 439 });
  assert.equal(showcasePaced.count429, 0);
  assert.equal(showcasePaced.pacerStats.totalWaitMs, 0);
});

test('waitForCooldown returns immediately when no cooldown is active and waits exact remaining cooldown without consuming tokens', async () => {
  const clock = makeClock();
  const pacer = createUploadPacer(
    { initialIntervalMs: 1200, minIntervalMs: 500, maxIntervalMs: 10000, burstCapacity: 1 },
    { now: clock.now, sleep: clock.sleep },
  );

  // No active cooldown -> returns immediately with 0ms wait and keeps full token
  const idle = await pacer.waitForCooldown();
  assert.equal(idle.waitedMs, 0);
  assert.equal(clock.sleeps.length, 0);
  assert.equal(pacer.getState().tokens, 1);
  assert.equal(pacer.getStats().totalReleases, 0);
  assert.equal(pacer.getStats().waitCount, 0);

  // After HTTP 429 with Retry-After: 3, advance 500ms -> waitForCooldown waits remaining 2500ms
  pacer.observeResponse(makeResponse(429, { 'Retry-After': '3' }));
  clock.advance(500);
  const after429 = await pacer.waitForCooldown();
  assert.equal(after429.waitedMs, 2500);
  assert.deepEqual(clock.sleeps, [2500]);
  assert.equal(pacer.getStats().totalReleases, 0);
  assert.equal(pacer.getStats().waitCount, 1);
  assert.equal(pacer.getStats().totalWaitMs, 2500);

  // Token was NOT consumed by waitForCooldown, so next waitForTurn proceeds immediately
  const turnAfter429 = await pacer.waitForTurn();
  assert.equal(turnAfter429.waitedMs, 0);
  assert.equal(pacer.getStats().totalReleases, 1);

  // Proactive cooldown via HTTP 200 X-RateLimit-Remaining: 0 & Reset: 2s
  pacer.observeResponse(
    makeResponse(200, {
      'X-RateLimit-Remaining': '0',
      'X-RateLimit-Reset': '2',
    }),
  );
  clock.advance(250);
  const afterProactive = await pacer.waitForCooldown();
  assert.equal(afterProactive.waitedMs, 1750);
  assert.deepEqual(clock.sleeps, [2500, 1750]);
  assert.equal(pacer.getStats().totalReleases, 1);

  // Calling waitForCooldown again immediately after cooldown expires adds 0ms wait
  const repeatIdle = await pacer.waitForCooldown();
  assert.equal(repeatIdle.waitedMs, 0);
  assert.equal(clock.sleeps.length, 2);

  // Subsequent waitForTurn still has its refilled token and proceeds with 0ms wait
  const turnAfterProactive = await pacer.waitForTurn();
  assert.equal(turnAfterProactive.waitedMs, 0);
  assert.equal(pacer.getStats().totalReleases, 2);
});

test('buildPagePacerBootstrap exposes waitForCooldown in browser-like VM context', async () => {
  const sandbox = {
    window: {},
    AbortSignal,
    Headers,
    Date,
    Math,
    Number,
    Object,
    String,
    Promise,
    setTimeout,
  };
  sandbox.window.fetch = async () => makeResponse(429, { 'Retry-After': '2' });

  const runtime = vm.runInNewContext(buildPagePacerBootstrap(), sandbox);
  const clock = makeClock();
  const pacer = runtime.createUploadPacer(runtime.DEFAULT_PACER_CONFIG, {
    now: clock.now,
    sleep: clock.sleep,
  });
  assert.equal(typeof pacer.waitForCooldown, 'function');

  runtime.installFetchObserver(sandbox.window, pacer, runtime.DEFAULT_PACER_CONFIG);
  await sandbox.window.fetch('https://www.returnoffergame.com/api/campaigns/test429', { method: 'POST' });
  await Promise.resolve();

  const cd = await pacer.waitForCooldown();
  assert.equal(cd.waitedMs, 2000);
  assert.equal(pacer.getStats().totalReleases, 0);
});

test('REGRESSION: v6b and v5 wire shared upload_pacer, adaptive waitForCooldown, and remove hardcoded 2500ms sleeps', () => {
  const v6bSrc = fs.readFileSync(path.join(REPO_ROOT, 'v6b/run_full_40_v6b_9224.mjs'), 'utf8');
  const v5Src = fs.readFileSync(path.join(REPO_ROOT, 'v5/run_full_40_v5_9224.mjs'), 'utf8');

  for (const [name, src] of [
    ['v6b/run_full_40_v6b_9224.mjs', v6bSrc],
    ['v5/run_full_40_v5_9224.mjs', v5Src],
  ]) {
    assert.match(
      src,
      /import\s*\{\s*buildPagePacerBootstrap\s*\}\s*from\s*'\.\.\/prod\/upload_pacer\.mjs';/,
      `${name} must import buildPagePacerBootstrap from ../prod/upload_pacer.mjs`,
    );
    assert.match(src, /buildPagePacerBootstrap\(\)/, `${name} must inject shared pacer bootstrap`);
    assert.match(
      src,
      /pacerRuntime\.installFetchObserver\(window,\s*uploadPacer,\s*pacerRuntime\.DEFAULT_PACER_CONFIG\)/,
      `${name} must install fetch observer`,
    );
    assert.match(
      src,
      /createPaceUpload\(\(\) => g\.campaign,\s*uploadPacer\)/,
      `${name} must wire createPaceUpload`,
    );
    assert.match(
      src,
      /window\.__f40\s*=\s*\{[\s\S]*?\buploadPacer\b[\s\S]*?\};/,
      `${name} must expose uploadPacer on window.__f40`,
    );
    assert.match(
      src,
      /window\.__f40\.uploadPacer\.waitForCooldown\(\)/,
      `${name} must call window.__f40.uploadPacer.waitForCooldown() post-mission`,
    );
    assert.doesNotMatch(
      src,
      /setTimeout\s*\(\s*r\s*,\s*2500\s*\)/,
      `${name} must not contain hardcoded 2500ms post-mission sleep`,
    );
    assert.match(
      src,
      /uploadPacer:\s*window\.__f40\?\.uploadPacer\?\.getStats\?\.\(\)\s*\?\?\s*null/,
      `${name} must collect uploadPacer stats in finalCamp`,
    );
    assert.match(
      src,
      /uploadPacer:\s*finalCamp\?\.uploadPacer\s*\?\?\s*null/,
      `${name} must record uploadPacer telemetry in results JSON`,
    );
    // Guardrails: preserve deterministic physics step, 30fps capture cadence, and untouched g.campaign
    assert.match(src, /const UK = 1 \/ 60;/, `${name} must preserve deterministic UK = 1 / 60`);
    assert.match(
      src,
      /if \(capTick % 2 === 0\) await emitCap\(isActiveTick\);/,
      `${name} must preserve 30fps capture cadence`,
    );
    assert.doesNotMatch(
      src,
      /g\.campaign\.(flush|upload|push|send|clear)\s*=/,
      `${name} must not mutate g.campaign methods`,
    );
  }
});
