// Shared adaptive rate-limit pacer for /api/campaigns/<id> 180-frame chunk uploads.
// Used by both prod/prod_full_40_run_9224.mjs and showcase/run_full_40_showcase_9224.mjs
// via buildPagePacerBootstrap(), and directly importable in Node.js for unit/regression tests.

export const DEFAULT_PACER_CONFIG = Object.freeze({
  initialIntervalMs: 1200,
  minIntervalMs: 500,
  maxIntervalMs: 10000,
  maxRetryAfterMs: 30000,
  backoffFactor: 1.6,
  additiveDecreaseMs: 50,
  successesPerDecrease: 8,
  burstCapacity: 1,
  defaultRetryAfterMs: 1500,
  campaignPathFragment: '/api/campaigns/',
  fundraisePathFragment: '/api/fundraises',
  fundraiseTimeoutMs: 30000,
});

export function readHeaderValue(headers, name) {
  if (!headers || !name) return null;
  try {
    if (typeof headers.get === 'function') {
      const v = headers.get(name);
      return v == null ? null : String(v);
    }
    if (typeof headers === 'object') {
      const target = String(name).toLowerCase();
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === target) {
          const v = headers[key];
          return v == null ? null : String(v);
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function parseRetryAfterMs(headerValue, nowMs = Date.now()) {
  if (headerValue == null) return null;
  const trimmed = String(headerValue).trim();
  if (!trimmed) return null;

  // RFC 9110 delay-seconds (integer or decimal, non-negative)
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0 && !trimmed.startsWith('+')) {
      return Math.round(seconds * 1000);
    }
    return null;
  }

  // RFC 9110 HTTP-date format
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.max(0, Math.round(parsedDate - nowMs));
  }

  return null;
}

export function parseRateLimitHeaders(headers, nowMs = Date.now()) {
  const rawRetryAfter = readHeaderValue(headers, 'retry-after');
  const rawRemaining =
    readHeaderValue(headers, 'x-ratelimit-remaining') ??
    readHeaderValue(headers, 'ratelimit-remaining');
  const rawReset =
    readHeaderValue(headers, 'x-ratelimit-reset') ??
    readHeaderValue(headers, 'ratelimit-reset');

  const retryAfterMs = parseRetryAfterMs(rawRetryAfter, nowMs);

  let remaining = null;
  if (rawRemaining != null) {
    const trimmed = rawRemaining.trim();
    if (trimmed !== '' && /^-?\d+(?:\.\d+)?$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed >= 0) {
        remaining = Math.floor(parsed);
      }
    }
  }

  let resetMs = null;
  if (rawReset != null) {
    const trimmed = rawReset.trim();
    if (trimmed !== '' && /^\d+(?:\.\d+)?$/.test(trimmed)) {
      const val = Number(trimmed);
      if (Number.isFinite(val) && val >= 0) {
        if (val >= 1e12) {
          // Unix epoch in milliseconds
          resetMs = Math.max(0, Math.round(val - nowMs));
        } else if (val >= 1e9) {
          // Unix epoch in seconds
          resetMs = Math.max(0, Math.round(val * 1000 - nowMs));
        } else {
          // Relative delta in seconds
          resetMs = Math.max(0, Math.round(val * 1000));
        }
      }
    } else if (trimmed !== '') {
      const parsedDate = Date.parse(trimmed);
      if (Number.isFinite(parsedDate)) {
        resetMs = Math.max(0, Math.round(parsedDate - nowMs));
      }
    }
  }

  const hasRateLimitHeaders =
    retryAfterMs !== null || remaining !== null || resetMs !== null;

  return {
    retryAfterMs,
    remaining,
    resetMs,
    hasRateLimitHeaders,
  };
}

export function createUploadPacer(config = {}, deps = {}) {
  const clampVal = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const cfg = {
    initialIntervalMs: config.initialIntervalMs ?? 1200,
    minIntervalMs: config.minIntervalMs ?? 500,
    maxIntervalMs: config.maxIntervalMs ?? 10000,
    maxRetryAfterMs: config.maxRetryAfterMs ?? 30000,
    backoffFactor: config.backoffFactor ?? 1.6,
    additiveDecreaseMs: config.additiveDecreaseMs ?? 50,
    successesPerDecrease: config.successesPerDecrease ?? 8,
    burstCapacity: Math.max(1, config.burstCapacity ?? 1),
    defaultRetryAfterMs: config.defaultRetryAfterMs ?? 1500,
  };
  cfg.minIntervalMs = Math.max(0, cfg.minIntervalMs);
  cfg.maxIntervalMs = Math.max(cfg.minIntervalMs, cfg.maxIntervalMs);
  cfg.maxRetryAfterMs = Math.max(cfg.maxIntervalMs, cfg.maxRetryAfterMs);
  cfg.initialIntervalMs = clampVal(
    cfg.initialIntervalMs,
    cfg.minIntervalMs,
    cfg.maxIntervalMs,
  );

  const now = typeof deps.now === 'function' ? deps.now : () => Date.now();
  const sleep =
    typeof deps.sleep === 'function'
      ? deps.sleep
      : (ms) => new Promise((r) => setTimeout(r, ms));
  const parseHeaders =
    typeof deps.parseRateLimitHeaders === 'function'
      ? deps.parseRateLimitHeaders
      : parseRateLimitHeaders;

  let intervalMs = cfg.initialIntervalMs;
  let tokens = cfg.burstCapacity;
  let lastRefillMs = now();
  let nextAllowedAt = 0;
  let lastReleaseMs = 0;
  let consecutiveSuccesses = 0;
  let pendingRetryAfter429 = false;

  // Telemetry counters
  let totalWaitMs = 0;
  let waitCount = 0;
  let maxWaitMs = 0;
  let totalReleases = 0;
  let observedResponses = 0;
  let observed200Count = 0;
  let observed429Count = 0;
  let headerObservations = 0;
  let fallbackObservations = 0;
  let maxRetryAfterObservedMs = 0;

  function refill(t) {
    if (t > lastRefillMs) {
      const elapsed = t - lastRefillMs;
      if (intervalMs > 0) {
        tokens = Math.min(cfg.burstCapacity, tokens + elapsed / intervalMs);
      } else {
        tokens = cfg.burstCapacity;
      }
      lastRefillMs = t;
    }
  }

  function observeResponse(response) {
    const t = now();
    refill(t);

    const status = Number(response?.status ?? 0);
    const parsed = parseHeaders(response?.headers, t);
    observedResponses++;
    if (parsed.hasRateLimitHeaders) {
      headerObservations++;
    } else {
      fallbackObservations++;
    }
    if (parsed.retryAfterMs !== null && parsed.retryAfterMs > maxRetryAfterObservedMs) {
      maxRetryAfterObservedMs = parsed.retryAfterMs;
    }

    if (status === 429) {
      observed429Count++;
      consecutiveSuccesses = 0;
      pendingRetryAfter429 = true;

      const grown = Math.round(intervalMs * cfg.backoffFactor);
      intervalMs = clampVal(
        Math.max(grown, intervalMs + 1),
        cfg.minIntervalMs,
        cfg.maxIntervalMs,
      );

      const headerDelayMs = Math.max(
        parsed.retryAfterMs ?? 0,
        parsed.resetMs ?? 0,
      );
      const fallbackDelayMs = Math.max(intervalMs, cfg.defaultRetryAfterMs);
      const rawDelayMs = Math.max(headerDelayMs, fallbackDelayMs);
      const boundedDelayMs = clampVal(rawDelayMs, 0, cfg.maxRetryAfterMs);

      nextAllowedAt = Math.max(nextAllowedAt, t + boundedDelayMs);
      tokens = 0;
      lastRefillMs = t;
      return { status, action: 'backoff', intervalMs, delayMs: boundedDelayMs, parsed };
    }

    if (status >= 200 && status < 300) {
      observed200Count++;

      // If this 200 was a retry after a 429, reset bucket at completion time
      // so the next chunk waits a full interval instead of colliding immediately.
      if (pendingRetryAfter429) {
        pendingRetryAfter429 = false;
        tokens = 0;
        lastRefillMs = t;
      }

      if (parsed.remaining === 0 && parsed.resetMs !== null && parsed.resetMs > 0) {
        const proactiveWaitMs = clampVal(parsed.resetMs, 0, cfg.maxRetryAfterMs);
        nextAllowedAt = Math.max(nextAllowedAt, t + proactiveWaitMs);
        tokens = 0;
        lastRefillMs = t;
        consecutiveSuccesses = 0;
        return {
          status,
          action: 'proactive_cooldown',
          intervalMs,
          delayMs: proactiveWaitMs,
          parsed,
        };
      }

      consecutiveSuccesses++;
      if (consecutiveSuccesses >= cfg.successesPerDecrease) {
        consecutiveSuccesses = 0;
        const headerFloor =
          parsed.remaining !== null &&
          parsed.remaining > 0 &&
          parsed.resetMs !== null &&
          parsed.resetMs > 0
            ? Math.ceil(parsed.resetMs / (parsed.remaining + 1))
            : cfg.minIntervalMs;
        const floor = clampVal(headerFloor, cfg.minIntervalMs, cfg.maxIntervalMs);
        intervalMs = Math.max(floor, intervalMs - cfg.additiveDecreaseMs);
      }
      return { status, action: 'ok', intervalMs, delayMs: 0, parsed };
    }

    consecutiveSuccesses = 0;
    return { status, action: 'other', intervalMs, delayMs: 0, parsed };
  }

  async function waitForTurn() {
    let waitedThisCall = 0;

    while (true) {
      const t = now();
      refill(t);

      const tokenWaitMs =
        tokens >= 1 ? 0 : Math.ceil((1 - tokens) * intervalMs);
      const cooldownWaitMs = nextAllowedAt > t ? Math.ceil(nextAllowedAt - t) : 0;
      const waitMs = Math.max(tokenWaitMs, cooldownWaitMs);

      if (waitMs <= 0) {
        tokens = Math.max(0, tokens - 1);
        lastReleaseMs = t;
        totalReleases++;
        if (waitedThisCall > 0) {
          waitCount++;
          if (waitedThisCall > maxWaitMs) maxWaitMs = waitedThisCall;
        }
        return {
          waitedMs: waitedThisCall,
          intervalMs,
          releasedAt: t,
          nextAllowedAt,
        };
      }

      const beforeSleep = t;
      await sleep(waitMs);
      const afterSleep = now();
      const actualDelta = Math.max(0, afterSleep - beforeSleep);
      const creditedWait = actualDelta > 0 ? actualDelta : waitMs;
      waitedThisCall += creditedWait;
      totalWaitMs += creditedWait;

      // Guard against non-advancing mock clocks in tests
      if (afterSleep <= beforeSleep) {
        tokens = Math.max(0, tokens - 1);
        lastReleaseMs = afterSleep;
        totalReleases++;
        waitCount++;
        if (waitedThisCall > maxWaitMs) maxWaitMs = waitedThisCall;
        return {
          waitedMs: waitedThisCall,
          intervalMs,
          releasedAt: afterSleep,
          nextAllowedAt,
        };
      }
    }
  }

  async function waitForCooldown() {
    let waitedThisCall = 0;

    while (true) {
      const t = now();
      refill(t);

      const cooldownWaitMs = nextAllowedAt > t ? Math.ceil(nextAllowedAt - t) : 0;

      if (cooldownWaitMs <= 0) {
        if (waitedThisCall > 0) {
          waitCount++;
          if (waitedThisCall > maxWaitMs) maxWaitMs = waitedThisCall;
        }
        return {
          waitedMs: waitedThisCall,
          intervalMs,
          releasedAt: t,
          nextAllowedAt,
        };
      }

      const beforeSleep = t;
      await sleep(cooldownWaitMs);
      const afterSleep = now();
      const actualDelta = Math.max(0, afterSleep - beforeSleep);
      const creditedWait = actualDelta > 0 ? actualDelta : cooldownWaitMs;
      waitedThisCall += creditedWait;
      totalWaitMs += creditedWait;

      // Guard against non-advancing mock clocks in tests
      if (afterSleep <= beforeSleep) {
        waitCount++;
        if (waitedThisCall > maxWaitMs) maxWaitMs = waitedThisCall;
        return {
          waitedMs: waitedThisCall,
          intervalMs,
          releasedAt: afterSleep,
          nextAllowedAt,
        };
      }
    }
  }

  function getState() {
    const t = now();
    refill(t);
    return {
      intervalMs,
      tokens,
      nextAllowedAt,
      lastReleaseMs,
      consecutiveSuccesses,
      pendingRetryAfter429,
    };
  }

  function getStats() {
    return {
      totalWaitMs: Math.round(totalWaitMs),
      waitCount,
      maxWaitMs: Math.round(maxWaitMs),
      totalReleases,
      initialIntervalMs: cfg.initialIntervalMs,
      finalIntervalMs: intervalMs,
      minIntervalMs: cfg.minIntervalMs,
      maxIntervalMs: cfg.maxIntervalMs,
      observedResponses,
      observed200Count,
      observed429Count,
      headerObservations,
      fallbackObservations,
      maxRetryAfterMs: Math.round(maxRetryAfterObservedMs),
    };
  }

  return {
    observeResponse,
    waitForTurn,
    waitForCooldown,
    getState,
    getStats,
  };
}

export function installFetchObserver(targetWindow, pacer, options = {}) {
  const campaignFragment = options.campaignPathFragment ?? '/api/campaigns/';
  const fundraiseFragment = options.fundraisePathFragment ?? '/api/fundraises';
  const fundraiseTimeoutMs = options.fundraiseTimeoutMs ?? 30000;

  targetWindow.__uploadPacer = pacer;

  if (targetWindow.__uploadPacerFetchPatched) {
    return false;
  }

  targetWindow.__uploadPacerFetchPatched = true;
  targetWindow.__fundraiseTimeoutPatched = true;

  const origFetch = targetWindow.fetch.bind(targetWindow);
  targetWindow.fetch = function (input, init) {
    const url =
      typeof input === 'string'
        ? input
        : input?.url || (typeof input?.href === 'string' ? input.href : String(input || ''));

    const isFundraise =
      url.includes(fundraiseFragment) && init && typeof init === 'object';
    const nextInit = isFundraise
      ? { ...init, signal: AbortSignal.timeout(fundraiseTimeoutMs) }
      : init;

    const promise = origFetch(input, nextInit);

    if (url.includes(campaignFragment) && promise && typeof promise.then === 'function') {
      promise.then(
        (res) => {
          try {
            targetWindow.__uploadPacer?.observeResponse?.(res);
          } catch {}
        },
        () => {
          // Do not swallow caller rejection; prevent unhandled rejection on observer branch.
        },
      );
    }

    return promise;
  };

  return true;
}

export function createPaceUpload(getCampaign, pacer, flushThreshold = 179) {
  return async function paceUpload() {
    const campaign = typeof getCampaign === 'function' ? getCampaign() : getCampaign;
    if (campaign?.recording && campaign.frames?.length >= flushThreshold) {
      await campaign.uploaded;
      await pacer.waitForTurn();
    }
  };
}

export function buildPagePacerBootstrap(config = {}) {
  const merged = { ...DEFAULT_PACER_CONFIG, ...config };
  return `(() => {
    if (window.__uploadPacerRuntime) return window.__uploadPacerRuntime;
    const DEFAULT_PACER_CONFIG = ${JSON.stringify(merged)};
    ${readHeaderValue.toString()}
    ${parseRetryAfterMs.toString()}
    ${parseRateLimitHeaders.toString()}
    ${createUploadPacer.toString()}
    ${installFetchObserver.toString()}
    ${createPaceUpload.toString()}
    window.__uploadPacerRuntime = {
      DEFAULT_PACER_CONFIG,
      readHeaderValue,
      parseRetryAfterMs,
      parseRateLimitHeaders,
      createUploadPacer,
      installFetchObserver,
      createPaceUpload,
    };
    return window.__uploadPacerRuntime;
  })()`;
}
