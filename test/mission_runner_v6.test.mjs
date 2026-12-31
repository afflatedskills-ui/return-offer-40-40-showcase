import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildMissionInvocation } from '../prod/mission_runner.mjs';
import {
  runMissionV6,
  buildV6MissionRunnerRegistration,
} from '../v6b/mission_runner_v6.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

// Baseline measurements from CDP Mission Runner Payload Audit (HEAD e7cb737):
// v6b: 98,273 static bytes * 40 = 3,930,920 bytes
// v5:  96,915 static bytes * 40 = 3,876,600 bytes
const BASELINE_V6B_STATIC_PER_MISSION_BYTES = 98273;
const BASELINE_V6B_40_MISSION_BYTES = BASELINE_V6B_STATIC_PER_MISSION_BYTES * 40;
const BASELINE_V5_STATIC_PER_MISSION_BYTES = 96915;
const BASELINE_V5_40_MISSION_BYTES = BASELINE_V5_STATIC_PER_MISSION_BYTES * 40;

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

const EXPECTED_V6_RETURN_KEYS = [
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
  'tpSplits',
];

function createBrowserSandbox({
  id,
  isStory = true,
  initialMuted = false,
  sprintBuyer = null,
  activeMs = 4200,
  tpSplits = null,
  missionFactory = null,
  onStepAssign = null,
} = {}) {
  const calls = {
    finishMaxF: [],
    mutedDuringMission: [],
    stepOpeningCount: 0,
    stepAssignCount: 0,
    stepAssignArgs: [],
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
    driving: { active: null },
    career: {
      next: { id: isStory ? id : 'returnoffer' },
      sideJobsLeft: isStory ? 15 : 14,
      startAttempt: () => ({ activeMs: 0, errors: 0 }),
    },
    campaign: {
      uploaded: Promise.resolve(),
      notice: null,
      status: {
        id: 'camp-v6-test-1',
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
    __TP38_SPLITS__: tpSplits,
    __f40: {
      g,
      UK: 1 / 60,
      clamp: (x, a, b) => Math.max(a, Math.min(b, x)),
      K: (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
      wrap: (a) => Math.atan2(Math.sin(a), Math.cos(a)),
      yawTo: (a, b) => Math.atan2(b.x - a.x, -(b.z - a.z)),
      invSteer: () => 0,
      invPG: (side, fwd) => [side, fwd],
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
      stepAssign: async (m, held = [], press = [], pad = {}, lookX = 0) => {
        calls.stepAssignCount++;
        calls.mutedDuringMission.push(g.sound.muted);
        calls.stepAssignArgs.push({
          frame: calls.stepAssignCount,
          held: [...held],
          press: [...press],
          pad: { ...pad },
          lookX,
        });
        if (onStepAssign) {
          onStepAssign(m, calls.stepAssignCount, { held, press, pad, lookX });
        } else if (!assignDone) {
          assignDone = true;
          m.status = 'done';
        }
      },
      travelClean: async (missionId) => {
        calls.travelCleanIds.push(missionId);
        activeMission = missionFactory
          ? missionFactory(missionId, activeMs)
          : {
              id: missionId,
              status: 'done',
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

test('buildV6MissionRunnerRegistration validates variant, rejects missing window.__f40, and registers runMission once', () => {
  assert.equal(typeof runMissionV6, 'function');

  for (const invalid of ['prod', 'v6', 'v4', '', null, 123, {}]) {
    assert.throws(
      () => buildV6MissionRunnerRegistration(invalid),
      /Invalid v6 mission runner variant/,
      `Expected invalid variant ${JSON.stringify(invalid)} to fail fast before browser evaluation`,
    );
  }

  const missingSandbox = { window: {}, Error };
  assert.throws(
    () => vm.runInNewContext(buildV6MissionRunnerRegistration('v6b'), missingSandbox),
    /window\.__f40 runtime helpers must be initialized/,
  );

  for (const variant of ['v6b', 'v5']) {
    const { sandbox, windowObj } = createBrowserSandbox({ id: 'whiteboard' });
    const registered = vm.runInNewContext(buildV6MissionRunnerRegistration(variant), sandbox);
    assert.equal(registered, true);
    assert.equal(typeof windowObj.__f40.runMission, 'function');
    assert.equal(windowObj.__f40.runMission.constructor.name, 'AsyncFunction');
  }
});

test('registered window.__f40.runMission preserves 21-key return shape (including tpSplits) and mission-specific behaviors', async () => {
  // 1. localhost opening execution
  {
    const { sandbox, calls } = createBrowserSandbox({ id: 'localhost', isStory: true, activeMs: 22950 });
    vm.runInNewContext(buildV6MissionRunnerRegistration('v6b'), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('localhost', 'story_1_13', { chaseMode: 'direct' }),
      sandbox,
    );
    assert.equal(res.id, 'localhost');
    assert.equal(res.st, 'done');
    assert.equal(res.activeMs, 22950);
    assert.equal(res.persisted, true);
    assert.equal(res.recordedActiveMs, 22950);
    assert.equal(res.exitedNatively, true);
    assert.ok(calls.stepOpeningCount >= 1);
  }

  // 2. standard assignment (whiteboard) -> exact 21 keys including tpSplits + default 3600 exit frame limit
  {
    const { sandbox, calls } = createBrowserSandbox({ id: 'whiteboard', isStory: true, activeMs: 3983 });
    vm.runInNewContext(buildV6MissionRunnerRegistration('v6b'), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('whiteboard', 'story_1_13', { yaw_view: [] }),
      sandbox,
    );
    assert.deepEqual(Object.keys(res), EXPECTED_V6_RETURN_KEYS);
    assert.equal(Object.keys(res).length, 21);
    assert.equal(res.id, 'whiteboard');
    assert.equal(res.st, 'done');
    assert.equal(res.activeMs, 3983);
    assert.equal(res.persisted, true);
    assert.equal(res.burritoTelem, undefined);
    assert.equal(res.tpSplits, undefined);
    assert.equal(res.diag, null);
    assert.deepEqual(calls.finishMaxF, [3600]);
  }

  // 3. twin-peaks-drift -> populates and returns tpSplits via window.__TP38_SPLITS__
  {
    const { sandbox } = createBrowserSandbox({
      id: 'twin-peaks-drift',
      isStory: false,
      activeMs: 18500,
    });
    vm.runInNewContext(buildV6MissionRunnerRegistration('v6b'), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('twin-peaks-drift', 'timed_run', {
        mode: 'w36_tape',
        tape: [{ steer: 0, throttle: 1, space: false }],
      }),
      sandbox,
    );
    assert.deepEqual(Object.keys(res), EXPECTED_V6_RETURN_KEYS);
    assert.ok(Array.isArray(res.tpSplits) && res.tpSplits.length >= 1, 'twin-peaks-drift must return tpSplits array');
    assert.equal(res.tpSplits[0].status, 'done');
    assert.equal(res.persisted, true);
  }

  // 4. runwayweather -> preserves diag.sprintBuyer
  {
    const { sandbox } = createBrowserSandbox({
      id: 'runwayweather',
      isStory: true,
      sprintBuyer: true,
      activeMs: 9100,
    });
    vm.runInNewContext(buildV6MissionRunnerRegistration('v6b'), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('runwayweather', 'story_14_25', {}),
      sandbox,
    );
    assert.deepEqual({ ...res.diag }, { sprintBuyer: true });
    assert.equal(res.persisted, true);
  }

  // 5. burrito -> mutes audio during execution and restores prevMuted afterward, returns burritoTelem
  {
    const { sandbox, g, calls } = createBrowserSandbox({
      id: 'burrito',
      isStory: false,
      initialMuted: false,
      activeMs: 11200,
    });
    vm.runInNewContext(buildV6MissionRunnerRegistration('v5'), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('burrito', 'side_job', {}),
      sandbox,
    );
    assert.equal(calls.mutedDuringMission.includes(true), true, 'burrito must mute g.sound during execution');
    assert.equal(g.sound.muted, false, 'burrito must restore g.sound.muted after execution');
    assert.deepEqual({ ...res.burritoTelem }, {
      cyclesUsed: 0,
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

  // 6. returnoffer -> preserves 4500 exit frame limit
  {
    const { sandbox, calls } = createBrowserSandbox({
      id: 'returnoffer',
      isStory: true,
      activeMs: 12000,
    });
    vm.runInNewContext(buildV6MissionRunnerRegistration('v5'), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('returnoffer', 'story_14_25', {}),
      sandbox,
    );
    assert.deepEqual(calls.finishMaxF, [4500]);
    assert.equal(res.persisted, true);
  }
});

test('paidpilot diverges between v6b (Wave 49/52 ppCfg pump-match) and v5 (continuous-match)', async () => {
  async function runPaidpilotScenario(variant) {
    const totalFrames = 95;
    const { sandbox, calls } = createBrowserSandbox({
      id: 'paidpilot',
      isStory: true,
      activeMs: 12550,
      missionFactory: (missionId, activeMs) => ({
        id: missionId,
        status: 'running',
        phase: 'intercept',
        matching: true,
        direction: 1,
        kimX: 20,
        nearKim: true,
        job: { yaw: 0, x: 4937.875, z: -2396.375 },
        contact: { position: { x: 4937.875, z: -2396.375 } },
        kim: { position: { x: 4937.875, z: -2416.375 } },
        route: { queue: [], signs: { visible: false } },
        attempt: { activeMs, errors: 0 },
      }),
      onStepAssign: (m, frame) => {
        if (frame >= totalFrames) {
          m.status = 'done';
        }
      },
    });

    sandbox.window.__f40.g.runner.position = { x: 4937.875, y: 0, z: -2415.375 };

    vm.runInNewContext(buildV6MissionRunnerRegistration(variant), sandbox);
    const res = await vm.runInNewContext(
      buildMissionInvocation('paidpilot', 'story_14_25', {
        preTurnS: 0.3,
        preBrakeF: 6,
        startS: 1.0,
        matchS: 1.05,
        signSpd: 1.2,
        sVal: -0.5,
      }),
      sandbox,
    );
    return { res, stepAssignArgs: calls.stepAssignArgs };
  }

  const v6bRun = await runPaidpilotScenario('v6b');
  const v5Run = await runPaidpilotScenario('v5');

  assert.equal(v6bRun.res.st, 'done');
  assert.equal(v5Run.res.st, 'done');

  // v6b: pump starts at matchK = 82 (period 9, relD 1, fwdRel 0.85)
  // Frame 82 releases KeyE and sets forward = 0.85; frame 83 re-presses KeyE; frame 91 releases again
  const v6bFrame81 = v6bRun.stepAssignArgs[80];
  const v6bFrame82 = v6bRun.stepAssignArgs[81];
  const v6bFrame83 = v6bRun.stepAssignArgs[82];
  const v6bFrame91 = v6bRun.stepAssignArgs[90];

  assert.deepEqual(v6bFrame81.held, ['KeyE']);
  assert.deepEqual(v6bFrame81.press, []);
  assert.deepEqual(v6bFrame82.held, [], 'v6b must release KeyE on pump release frame 82');
  assert.deepEqual(v6bFrame82.press, [], 'v6b must not press KeyE on pump release frame 82');
  assert.equal(v6bFrame82.pad.forward, 0.85, 'v6b must apply ppCfg.pump.fwdRel (0.85) on release frame');
  assert.deepEqual(v6bFrame83.held, ['KeyE'], 'v6b must re-hold KeyE after pump release');
  assert.deepEqual(v6bFrame83.press, ['KeyE'], 'v6b must re-press KeyE on frame immediately after pump release');
  assert.deepEqual(v6bFrame91.held, [], 'v6b must repeat pump release every 9 frames (frame 91)');

  // v5: continuous match never releases KeyE and never re-presses KeyE during matching
  for (const idx of [80, 81, 82, 90]) {
    const step = v5Run.stepAssignArgs[idx];
    assert.deepEqual(step.held, ['KeyE'], `v5 must continuously hold KeyE at frame ${idx + 1}`);
    assert.deepEqual(step.press, [], `v5 must not re-press KeyE at frame ${idx + 1}`);
  }
  assert.notEqual(
    v5Run.stepAssignArgs[81].pad.forward,
    0.85,
    'v5 must compute forward speed from caller cfg.signSpd rather than v6b pump fwdRel',
  );
});

test('runMissionV6 source preserves Unicode right single quotation mark escape (U+2019)', () => {
  for (const variant of ['v6b', 'v5']) {
    const regSource = buildV6MissionRunnerRegistration(variant);
    const match = regSource.match(/'Yesterday\\u2019s lunch'/);
    assert.ok(match, `${variant} registration source must preserve Yesterday\\u2019s lunch escape`);
    const evaluated = vm.runInNewContext(match[0]);
    assert.equal(evaluated, 'Yesterday\u2019s lunch');
    assert.equal(evaluated.charCodeAt('Yesterday'.length), 0x2019);
  }
});

test('payload measurement confirms O(M) scaling and >97% reduction vs v6b (3.93 MB) and v5 (3.88 MB) baselines', () => {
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

  for (const [variant, baseline40] of [
    ['v6b', BASELINE_V6B_40_MISSION_BYTES],
    ['v5', BASELINE_V5_40_MISSION_BYTES],
  ]) {
    const registrationExpr = buildV6MissionRunnerRegistration(variant);
    const registrationBytes = Buffer.byteLength(registrationExpr, 'utf8');
    const total40Bytes = registrationBytes + sum40InvocationsBytes;
    const reductionPct = ((baseline40 - total40Bytes) / baseline40) * 100;

    const total10 = registrationBytes + invocationBytesList.slice(0, 10).reduce((a, b) => a + b, 0);
    const total20 = registrationBytes + invocationBytesList.slice(0, 20).reduce((a, b) => a + b, 0);
    const marginalPerMission10to20 = (total20 - total10) / 10;
    const marginalPerMission20to40 = (total40Bytes - total20) / 20;

    console.log(`[CDP PAYLOAD VERIFICATION ${variant}]`, JSON.stringify({
      baseline40Bytes: baseline40,
      registrationBytes,
      maxPerMissionInvocationBytes: maxInvocationBytes,
      sum40InvocationsBytes,
      total40MissionsBytes: total40Bytes,
      compilationsPerSession: 1,
      reductionPct: +reductionPct.toFixed(2),
      marginalBytesPerMission: +marginalPerMission20to40.toFixed(1),
    }));

    assert.ok(maxInvocationBytes < 4096, `${variant}: each invocation must be < 4,096 bytes, got ${maxInvocationBytes}`);
    assert.ok(total40Bytes < 120000, `${variant}: total 40-mission payload must be < 120,000 bytes, got ${total40Bytes}`);
    assert.ok(reductionPct > 97, `${variant}: expected >97% transfer reduction, got ${reductionPct.toFixed(2)}%`);
    assert.ok(
      Math.abs(marginalPerMission20to40 - marginalPerMission10to20) < 64 && marginalPerMission20to40 < 512,
      `${variant}: expected linear O(M) marginal bytes per mission, got ${marginalPerMission10to20} vs ${marginalPerMission20to40}`,
    );
  }
});

test('REGRESSION: v6b and v5 register window.__f40.runMission once outside ALL_EVENTS and never re-embed mission handlers', () => {
  const runners = [
    {
      name: 'v6b/run_full_40_v6b_9224.mjs',
      variant: 'v6b',
      v6ImportRe: /import\s*\{\s*buildV6MissionRunnerRegistration\s*\}\s*from\s*'\.\/mission_runner_v6\.mjs';/,
    },
    {
      name: 'v5/run_full_40_v5_9224.mjs',
      variant: 'v5',
      v6ImportRe: /import\s*\{\s*buildV6MissionRunnerRegistration\s*\}\s*from\s*'\.\.\/v6b\/mission_runner_v6\.mjs';/,
    },
  ];

  for (const { name, variant, v6ImportRe } of runners) {
    const src = fs.readFileSync(path.join(REPO_ROOT, name), 'utf8');

    assert.match(src, v6ImportRe, `${name} must import buildV6MissionRunnerRegistration`);
    assert.match(
      src,
      /import\s*\{\s*buildMissionInvocation\s*\}\s*from\s*'\.\.\/prod\/mission_runner\.mjs';/,
      `${name} must import buildMissionInvocation from ../prod/mission_runner.mjs`,
    );

    const regCall = `prod.evaluate(buildV6MissionRunnerRegistration('${variant}')`;
    const regMatches = src.match(new RegExp(regCall.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || [];
    assert.equal(regMatches.length, 1, `${name} must register ${variant} runMission exactly once`);

    const initIdx = src.indexOf('const initRuntime = await prod.evaluate(');
    const regIdx = src.indexOf(regCall);
    const loopIdx = src.indexOf('for (const item of ALL_EVENTS)');
    assert.ok(
      initIdx > 0 && regIdx > initIdx && regIdx < loopIdx,
      `${name} must register runMission after initRuntime and outside ALL_EVENTS loop`,
    );

    const loopTail = src.slice(loopIdx);
    const finalSnapIdx = loopTail.indexOf('const finalSnap = await prod.evaluate(');
    assert.ok(finalSnapIdx > 0, `${name} must retain finalSnap after ALL_EVENTS loop`);
    const loopBody = loopTail.slice(0, finalSnapIdx);

    assert.match(
      loopBody,
      /buildMissionInvocation\(\s*item\.id\s*,\s*item\.category\s*,\s*item\.cfg\s*\)/,
      `${name} must invoke buildMissionInvocation(item.id, item.category, item.cfg) inside ALL_EVENTS`,
    );

    // Preserve resumedState skip path, capStats counters, and adaptive cooldown
    assert.ok(loopBody.includes('resumedDoneSet.has(item.id)'), `${name} must preserve resumedState skip path`);
    assert.ok(loopBody.includes('capStats.missionCapFrames = 0;'), `${name} must preserve capStats counters`);
    assert.ok(loopBody.includes('window.__f40.uploadPacer.waitForCooldown()'), `${name} must preserve uploadPacer cooldown`);

    // Regression guard: fail if mission dispatch source is re-embedded in the loop
    for (const forbidden of [
      '// ===== #1 localhost',
      "id === 'paidpilot'",
      "id === 'burrito'",
      "id === 'runwayweather'",
      "id === 'returnoffer'",
      '__BURRITO_TELEM__',
      '__TP38_SPLITS__',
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
});
