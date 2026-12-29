import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  runMission,
  buildMissionRunnerRegistration,
  buildMissionInvocation,
} from '../prod/mission_runner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const BASELINE_PER_MISSION_BYTES = 82778;
const BASELINE_40_MISSION_BYTES = BASELINE_PER_MISSION_BYTES * 40; // 3,311,120 bytes

const ALL_40_MISSIONS = [
  { id: 'localhost', category: 'story_1_13' },
  { id: 'whiteboard', category: 'story_1_13' },
  { id: 'thermal', category: 'story_1_13' },
  { id: 'labels', category: 'story_1_13' },
  { id: 'driver', category: 'story_1_13' },
  { id: 'alignment', category: 'story_1_13' },
  { id: 'found', category: 'story_1_13' },
  { id: 'podcast', category: 'story_1_13' },
  { id: 'pitch', category: 'story_1_13' },
  { id: 'firsthire', category: 'story_1_13' },
  { id: 'publicbeta', category: 'story_1_13' },
  { id: 'boardbudget', category: 'story_1_13' },
  { id: 'incidentreview', category: 'story_1_13' },
  { id: 'renewal', category: 'story_14_25' },
  { id: 'paidpilot', category: 'story_14_25' },
  { id: 'keynote', category: 'story_14_25' },
  { id: 'pressflyby', category: 'story_14_25' },
  { id: 'runwayweather', category: 'story_14_25' },
  { id: 'compliance', category: 'story_14_25' },
  { id: 'demofloor', category: 'story_14_25' },
  { id: 'roadshow', category: 'story_14_25' },
  { id: 'enterprise', category: 'story_14_25' },
  { id: 'seriesa', category: 'story_14_25' },
  { id: 'attendance', category: 'story_14_25' },
  { id: 'burrito', category: 'side_job' },
  { id: 'inbox', category: 'side_job' },
  { id: 'laundry', category: 'side_job' },
  { id: 'routine', category: 'side_job' },
  { id: 'coffee', category: 'side_job' },
  { id: 'parking', category: 'side_job' },
  { id: 'badge', category: 'side_job' },
  { id: 'scooter', category: 'side_job' },
  { id: 'snacks', category: 'side_job' },
  { id: 'printer', category: 'side_job' },
  { id: 'embarcadero-sprint', category: 'timed_run' },
  { id: 'lombard-trial', category: 'timed_run' },
  { id: 'presidio-climb', category: 'timed_run' },
  { id: 'twin-peaks-drift', category: 'timed_run' },
  { id: 'marina-slalom', category: 'timed_run' },
  { id: 'returnoffer', category: 'story_14_25' },
];

const EXPECTED_RETURN_KEYS = [
  'id',
  'st',
  'activeMs',
  'sec',
  'err',
  'frames',
  'postDoneF',
  'exitedNatively',
  'nextBefore',
  'nextAfter',
  'sideLeftBefore',
  'sideLeftAfter',
  'persisted',
  'recordedActiveMs',
  'recordedSec',
  'recordedErr',
  'campSt',
  'campNotice',
  'diag',
  'burritoTelem',
];

function createBrowserSandbox({
  id,
  isStory = true,
  initialMuted = false,
  sprintBuyer = null,
  activeMs = 4200,
} = {}) {
  const calls = {
    finishMaxF: [],
    mutedDuringMission: [],
    stepOpeningCount: 0,
    stepAssignCount: 0,
    travelCleanIds: [],
  };

  let openingDone = false;
  let assignDone = false;
  let activeMission = null;

  const g = {
    busy: false,
    active: null,
    inOpening: false,
    started: false,
    firstJob: { id: 'localhost' },
    sound: { muted: initialMuted },
    runner: {
      position: { x: 0, y: 0, z: 0 },
      yawView: 0,
    },
    career: {
      next: { id: isStory ? id : 'returnoffer' },
      sideJobsLeft: isStory ? 15 : 14,
      startAttempt: () => ({ activeMs: 0, errors: 0 }),
    },
    campaign: {
      uploaded: Promise.resolve(),
      notice: null,
      status: {
        id: 'camp-test-1',
        phase: 'active',
        sequence: 7,
        completed: ['localhost'],
        side: { runs: isStory ? {} : { [id]: { activeMs, errors: 0 } } },
        performance: { score: 12345 },
      },
    },
    opening: {
      stage: 'chase',
      nearTrunk: true,
      trunk: { x: 0, z: 0 },
      drop: { x: 0, z: 0 },
      attempt: { activeMs, errors: 0 },
      restart() {
        this.stage = 'chase';
      },
      start() {},
    },
    beginMission() {},
  };

  const snap = () => ({
    nextId: isStory ? 'next_story' : 'returnoffer',
    sideJobsLeft: isStory ? 15 : 13,
    storyRuns: isStory ? { [id]: { activeMs, errors: 0 } } : {},
    sideRuns: isStory ? {} : { [id]: { activeMs, errors: 0 } },
    lsStoryRunKeys: isStory ? [id] : [],
    lsSideRunKeys: isStory ? [] : [id],
  });

  const windowObj = {
    requestAnimationFrame: () => 0,
    __f40: {
      g,
      UK: 1 / 60,
      clamp: (x, a, b) => Math.max(a, Math.min(b, x)),
      K: (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
      wrap: (a) => Math.atan2(Math.sin(a), Math.cos(a)),
      yawTo: (a, b) => Math.atan2(b.x - a.x, -(b.z - a.z)),
      invSteer: () => 0,
      invPG: () => [0, 0],
      invPg1: () => 0,
      snap,
      fastRAF: () => 0,
      stopFastRAF: () => {},
      walkTo: async () => ({ lookX: 0, pad: {} }),
      stepOpening: async () => {
        calls.stepOpeningCount++;
        if (!openingDone) {
          openingDone = true;
          g.opening.stage = 'done';
        } else {
          g.inOpening = false;
        }
      },
      stepAssign: async (m) => {
        calls.stepAssignCount++;
        calls.mutedDuringMission.push(g.sound.muted);
        if (!assignDone) {
          assignDone = true;
          m.status = 'done';
        }
      },
      travelClean: async (missionId) => {
        calls.travelCleanIds.push(missionId);
        activeMission = {
          id: missionId,
          status: 'done', // immediately done so generic branch completes cleanly
          job: { yaw: 0, x: 0, z: 0 },
          attempt: { activeMs, errors: 0 },
          sprint: sprintBuyer !== null ? { buyer: sprintBuyer } : undefined,
        };
        g.active = activeMission;
        return activeMission;
      },
      finishAssignmentNative: async (m, maxF) => {
        calls.finishMaxF.push(maxF);
        calls.mutedDuringMission.push(g.sound.muted);
        g.active = null;
        return { postDoneF: 12, exitedNatively: true };
      },
    },
  };

  const sandbox = {
    window: windowObj,
    Math,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Set,
    Map,
    JSON,
    Promise,
    Error,
    console,
  };

  return { sandbox, windowObj, g, calls };
}

test('buildMissionRunnerRegistration throws if window.__f40 is missing and registers runMission once when present', () => {
  const missingSandbox = { window: {}, Error };
  assert.throws(
    () => vm.runInNewContext(buildMissionRunnerRegistration(), missingSandbox),
    /window\.__f40 runtime helpers must be initialized/,
  );

  const { sandbox, windowObj } = createBrowserSandbox({ id: 'whiteboard' });
  const registered = vm.runInNewContext(buildMissionRunnerRegistration(), sandbox);
  assert.equal(registered, true);
  assert.equal(typeof windowObj.__f40.runMission, 'function');
  assert.equal(windowObj.__f40.runMission.constructor.name, 'AsyncFunction');
});

test('registered window.__f40.runMission preserves return shape and mission-specific behaviors across VM calls', async () => {
  // 1. localhost opening execution
  {
    const { sandbox, calls } = createBrowserSandbox({ id: 'localhost', isStory: true, activeMs: 38383 });
    vm.runInNewContext(buildMissionRunnerRegistration(), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('localhost', 'story_1_13', { chaseMode: 'direct' }),
      sandbox,
    );
    assert.equal(res.id, 'localhost');
    assert.equal(res.st, 'done');
    assert.equal(res.activeMs, 38383);
    assert.equal(res.persisted, true);
    assert.equal(res.recordedActiveMs, 38383);
    assert.equal(res.exitedNatively, true);
    assert.ok(calls.stepOpeningCount >= 1);
  }

  // 2. standard assignment (whiteboard) -> exact 20 keys + default 3600 exit frame limit
  {
    const { sandbox, calls } = createBrowserSandbox({ id: 'whiteboard', isStory: true, activeMs: 3983 });
    vm.runInNewContext(buildMissionRunnerRegistration(), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('whiteboard', 'story_1_13', { yaw_view: [] }),
      sandbox,
    );
    assert.deepEqual(Object.keys(res), EXPECTED_RETURN_KEYS);
    assert.equal(res.id, 'whiteboard');
    assert.equal(res.st, 'done');
    assert.equal(res.activeMs, 3983);
    assert.equal(res.persisted, true);
    assert.equal(res.burritoTelem, undefined);
    assert.equal(res.diag, null);
    assert.deepEqual(calls.finishMaxF, [3600]);
  }

  // 3. runwayweather -> preserves diag.sprintBuyer
  {
    const { sandbox } = createBrowserSandbox({
      id: 'runwayweather',
      isStory: true,
      sprintBuyer: true,
      activeMs: 9100,
    });
    vm.runInNewContext(buildMissionRunnerRegistration(), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('runwayweather', 'story_14_25', {}),
      sandbox,
    );
    assert.deepEqual({ ...res.diag }, { sprintBuyer: true });
    assert.equal(res.persisted, true);
  }

  // 4. burrito -> mutes audio during execution and restores prevMuted afterward, returns burritoTelem
  {
    const { sandbox, g, calls } = createBrowserSandbox({
      id: 'burrito',
      isStory: false,
      initialMuted: false,
      activeMs: 11200,
    });
    vm.runInNewContext(buildMissionRunnerRegistration(), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('burrito', 'side_job', {}),
      sandbox,
    );
    assert.equal(calls.mutedDuringMission.includes(true), true, 'burrito must mute g.sound during execution');
    assert.equal(g.sound.muted, false, 'burrito must restore g.sound.muted after execution');
    assert.deepEqual({ ...res.burritoTelem }, {
      briefFrames: 0,
      scanCount: 0,
      escapeCount: 0,
      warnFrames: 0,
      brakeFrames: 0,
      scanFrames: 0,
      scanMinSpd: null,
      scanMaxSpd: null,
    });
    assert.equal(res.persisted, true);
  }

  // 5. returnoffer -> preserves 4500 exit frame limit
  {
    const { sandbox, calls } = createBrowserSandbox({
      id: 'returnoffer',
      isStory: true,
      activeMs: 12000,
    });
    vm.runInNewContext(buildMissionRunnerRegistration(), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('returnoffer', 'story_14_25', {}),
      sandbox,
    );
    assert.deepEqual(calls.finishMaxF, [4500]);
    assert.equal(res.persisted, true);
  }
});

test('runMission source preserves Unicode right single quotation mark escape (U+2019)', () => {
  const regSource = buildMissionRunnerRegistration();
  const match = regSource.match(/'Yesterday\\u2019s lunch'/);
  assert.ok(match, 'registration source must preserve Yesterday\\u2019s lunch escape');
  const evaluated = vm.runInNewContext(match[0]);
  assert.equal(evaluated, 'Yesterday\u2019s lunch');
  assert.equal(evaluated.charCodeAt('Yesterday'.length), 0x2019);
});

test('payload measurement confirms O(M) scaling and >97% reduction vs 3,311,120-byte baseline', () => {
  const registrationExpr = buildMissionRunnerRegistration();
  const registrationBytes = Buffer.byteLength(registrationExpr, 'utf8');

  // Representative configs sized to match real controller entries
  const invocationBytesList = ALL_40_MISSIONS.map((m, idx) => {
    const cfg = {
      name: `cfg_${m.id}_${idx}`,
      waypoints: [
        { x: -100 + idx, z: -200 - idx, r: 1.5 },
        { x: -120 + idx, z: -240 - idx, r: 1.5 },
      ],
      lookXSnap: 0.001,
    };
    const expr = buildMissionInvocation(m.id, m.category, cfg);
    return Buffer.byteLength(expr, 'utf8');
  });

  const maxInvocationBytes = Math.max(...invocationBytesList);
  const sum40InvocationsBytes = invocationBytesList.reduce((a, b) => a + b, 0);
  const total40Bytes = registrationBytes + sum40InvocationsBytes;
  const reductionPct = ((BASELINE_40_MISSION_BYTES - total40Bytes) / BASELINE_40_MISSION_BYTES) * 100;

  // Verify O(M) marginal scaling: adding 20 missions only adds 20 small invocations, never re-sending the ~77 KiB handler
  const total10 = registrationBytes + invocationBytesList.slice(0, 10).reduce((a, b) => a + b, 0);
  const total20 = registrationBytes + invocationBytesList.slice(0, 20).reduce((a, b) => a + b, 0);
  const marginalPerMission10to20 = (total20 - total10) / 10;
  const marginalPerMission20to40 = (total40Bytes - total20) / 20;

  console.log('[CDP PAYLOAD VERIFICATION]', JSON.stringify({
    baseline: {
      perMissionBytes: BASELINE_PER_MISSION_BYTES,
      total40MissionsBytes: BASELINE_40_MISSION_BYTES,
      compilationsPerSession: 40,
    },
    after: {
      registrationBytes,
      maxPerMissionInvocationBytes: maxInvocationBytes,
      sum40InvocationsBytes,
      total40MissionsBytes: total40Bytes,
      compilationsPerSession: 1,
      reductionPct: +reductionPct.toFixed(2),
      marginalBytesPerMission: +marginalPerMission20to40.toFixed(1),
    },
  }));

  assert.ok(maxInvocationBytes < 4096, `Each per-mission invocation must be < 4,096 bytes, got ${maxInvocationBytes}`);
  assert.ok(total40Bytes < 120000, `Total 40-mission payload must be < 120,000 bytes, got ${total40Bytes}`);
  assert.ok(reductionPct > 97, `Expected >97% transfer reduction, got ${reductionPct.toFixed(2)}%`);
  assert.ok(
    Math.abs(marginalPerMission20to40 - marginalPerMission10to20) < 64 && marginalPerMission20to40 < 512,
    `Expected linear O(M) marginal bytes per mission, got ${marginalPerMission10to20} vs ${marginalPerMission20to40}`,
  );
});

test('REGRESSION: both runners register window.__f40.runMission once outside ALL_EVENTS and never re-embed mission dispatch', () => {
  const runners = [
    { name: 'prod/prod_full_40_run_9224.mjs', importRe: /from '\.\/mission_runner\.mjs'/ },
    { name: 'showcase/run_full_40_showcase_9224.mjs', importRe: /from '\.\.\/prod\/mission_runner\.mjs'/ },
  ];

  for (const { name, importRe } of runners) {
    const src = fs.readFileSync(path.join(REPO_ROOT, name), 'utf8');

    assert.match(src, importRe, `${name} must import shared mission_runner.mjs`);

    // Registration must happen exactly once, after initRuntime and before ALL_EVENTS loop
    const regMatches = src.match(/prod\.evaluate\(buildMissionRunnerRegistration\(\)/g) || [];
    assert.equal(regMatches.length, 1, `${name} must register runMission exactly once`);

    const initIdx = src.indexOf('const initRuntime = await prod.evaluate(');
    const regIdx = src.indexOf('prod.evaluate(buildMissionRunnerRegistration()');
    const loopIdx = src.indexOf('for (const item of ALL_EVENTS)');
    assert.ok(initIdx > 0 && regIdx > initIdx && regIdx < loopIdx, `${name} must register runMission after initRuntime and outside ALL_EVENTS loop`);

    // Extract the ALL_EVENTS loop body
    const loopTail = src.slice(loopIdx);
    const finalSnapIdx = loopTail.indexOf('const finalSnap = await prod.evaluate(');
    assert.ok(finalSnapIdx > 0, `${name} must retain finalSnap after ALL_EVENTS loop`);
    const loopBody = loopTail.slice(0, finalSnapIdx);

    // Must invoke buildMissionInvocation(item.id, item.category, item.cfg) inside ALL_EVENTS
    assert.match(
      loopBody,
      /buildMissionInvocation\(\s*item\.id\s*,\s*item\.category\s*,\s*item\.cfg\s*\)/,
      `${name} must invoke buildMissionInvocation(item.id, item.category, item.cfg) inside ALL_EVENTS`,
    );

    // Regression guard: fail if the 40-mission dispatch source is re-embedded in the loop
    for (const forbidden of [
      '// ===== #1 localhost',
      "id === 'burrito'",
      "id === 'runwayweather'",
      "id === 'returnoffer'",
      '__BURRITO_TELEM__',
    ]) {
      assert.equal(
        loopBody.includes(forbidden),
        false,
        `REGRESSION in ${name}: mission dispatch marker ${JSON.stringify(forbidden)} must not be embedded inside ALL_EVENTS loop`,
      );
    }

    assert.ok(
      Buffer.byteLength(loopBody, 'utf8') < 4096,
      `REGRESSION in ${name}: ALL_EVENTS loop body grew to ${Buffer.byteLength(loopBody, 'utf8')} bytes (>= 4,096)`,
    );
  }

  // Guardrail: harness evaluate() signatures must remain unchanged
  for (const harnessPath of ['prod/prod_harness_9224.mjs', 'showcase/showcase_harness_9224.mjs']) {
    const hSrc = fs.readFileSync(path.join(REPO_ROOT, harnessPath), 'utf8');
    assert.match(
      hSrc,
      /export async function evaluate\(session, expression, timeoutMs = 60000\)/,
      `${harnessPath} evaluate signature must remain unchanged`,
    );
  }

  // Guardrail: showcase frame capture helpers on window.__f40 must remain intact
  const showcaseSrc = fs.readFileSync(path.join(REPO_ROOT, 'showcase/run_full_40_showcase_9224.mjs'), 'utf8');
  for (const helper of ['renderFramePure', 'emitCap', 'rawCapOnly', 'getLastTravelCap']) {
    assert.ok(showcaseSrc.includes(helper), `showcase runner must preserve ${helper} on window.__f40`);
  }
});
