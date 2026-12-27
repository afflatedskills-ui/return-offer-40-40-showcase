// Extracted winning 0-error controller data & Phase 100 ledger targets for 8 Side Jobs + 7 Timed Runs (PROD fork).
// Includes Phase 98-99 PBs: twin-peaks-drift (15.750s, p98_tp_full45_it345) & ferry-dash (16.883s, fd98_s20_inv_g65).
import fs from 'node:fs';

const chairsOpt = JSON.parse(fs.readFileSync('/tmp/chairs_real_optctrl_p68.json', 'utf8'));
const lombB25 = JSON.parse(fs.readFileSync('/tmp/tp_lombard_drift_opt_b25.json', 'utf8')).lombardTrial.candidates.find((c) => c.name === 'b25_lomb_pure_mC_0bump');
if (!lombB25?.cfg) {
  throw new Error('Missing b25_lomb_pure_mC_0bump in /tmp/tp_lombard_drift_opt_b25.json');
}
const chairsWinner = chairsOpt.candidates.find((c) => c.label === 'p68_optctrl_m25');
if (!chairsWinner?.closed_loop?.targetSide_1m?.length) {
  throw new Error('Missing p68_optctrl_m25 in /tmp/chairs_real_optctrl_p68.json');
}

const exit703 = JSON.parse(fs.readFileSync('/tmp/exit_p69_703_best.json', 'utf8'));
if (!exit703?.angs?.length) {
  throw new Error('Missing angs in /tmp/exit_p69_703_best.json');
}

const tp95Json = JSON.parse(fs.readFileSync('/tmp/opt_twinpeaks_p95.json', 'utf8'));
const tp67Json = JSON.parse(fs.readFileSync('/tmp/tp_g0g4_ferry_p67.json', 'utf8'));
const s1811 = tp95Json.top6.find((c) => c.id === 'p95_tp_rs2_s1811');
const tpCtrl = tp67Json.twinPeaksDrift.top5.find((c) => c.id === 'p67_tp_1_r2_raw_geom_iters');
if (!s1811?.pg?.length || !tpCtrl?.pg?.length) {
  throw new Error('Missing twin-peaks-drift p98_tp_full45_it345 base candidates');
}

const clone = (o) => JSON.parse(JSON.stringify(o));
const makeKnotGraft = (base, ctrlRef, minF = 720) => {
  const kf = clone(base.knotFrames || []);
  const kd = clone(base.knotDeltas || []);
  for (let i = 0; i < kf.length; i++) {
    if (kf[i] >= minF && ctrlRef.knotFrames && ctrlRef.knotDeltas) {
      const ckf = ctrlRef.knotFrames, ckd = ctrlRef.knotDeltas;
      let val = 0;
      if (kf[i] <= ckf[0]) val = ckd[0];
      else if (kf[i] >= ckf[ckf.length - 1]) val = ckd[ckd.length - 1];
      else {
        for (let j = 0; j < ckf.length - 1; j++) {
          if (kf[i] >= ckf[j] && kf[i] <= ckf[j + 1]) {
            val = ckd[j] + (ckd[j + 1] - ckd[j]) * (kf[i] - ckf[j]) / (ckf[j + 1] - ckf[j]);
            break;
          }
        }
      }
      kd[i] = +val.toFixed(4);
    }
  }
  return { knotFrames: kf, knotDeltas: kd };
};

const tpPg = clone(s1811.pg);
for (let i = 4; i <= 5; i++) tpPg[i] = clone(tpCtrl.pg[i]);
const tpPinDs = clone(s1811.pinDs);
const tpLatShifts = clone(s1811.latShifts);
tpLatShifts[4] = tpCtrl.latShifts[4];
tpLatShifts[5] = tpCtrl.latShifts[5];
tpPinDs[4] = tpCtrl.pinDs[4];
tpPinDs[5] = tpCtrl.pinDs[5];
const { knotFrames: tpKnotFrames, knotDeltas: tpKnotDeltas } = makeKnotGraft(s1811, tpCtrl, 720);

const fdJson = JSON.parse(fs.readFileSync('/tmp/opt_ferrydash_p98_fixed.json', 'utf8'));
const fdWinner = fdJson.candidates.find((c) => c.name === 'fd98_s20_inv_g65');
if (!fdWinner?.ss?.length) {
  throw new Error('Missing fd98_s20_inv_g65 in /tmp/opt_ferrydash_p98_fixed.json');
}
const lombSuperI4 = JSON.parse(fs.readFileSync('/tmp/superopt_lombard_iter4_deep.json', 'utf8'));
if (!lombSuperI4?.winnerTape?.steer?.length) {
  throw new Error('Missing winnerTape in /tmp/superopt_lombard_iter4_deep.json');
}
const tpSuperB29 = JSON.parse(fs.readFileSync('/tmp/superopt_twinpeaks_b29.json', 'utf8'));
if (!tpSuperB29?.winnerCfg?.pg?.length) {
  throw new Error('Missing winnerCfg in /tmp/superopt_twinpeaks_b29.json');
}

export const GIGS_ORDER = [
  // 8 Side Jobs
  { num: 25, id: 'attendance', kind: 'Job', expectedSec: 12.750, source: 'phase5_batch12.mjs (Badges choice=0)' },
  { num: 26, id: 'burrito', kind: 'Job', expectedSec: 1.467, source: 'phase10_wave1_routine_wb.mjs (chord_f1)' },
  { num: 27, id: 'chairs', kind: 'Job', expectedSec: 16.917, source: 'phase69_wave1_chairs_optctrl.mjs (p68_optctrl_m25)' },
  { num: 28, id: 'tip', kind: 'Job', expectedSec: 1.233, source: 'phase3_tas.mjs (ctrl_m_hit)' },
  { num: 29, id: 'routine', kind: 'Job', expectedSec: 15.783, source: 'batch26 (routine_b26_exact_qp_opt verified 2x)' },
  { num: 30, id: 'dinner', kind: 'Job', expectedSec: 0.483, source: 'phase52_wave2_dinner.mjs (proE_always)' },
  { num: 31, id: 'exit', kind: 'Job', expectedSec: 10.517, source: 'phase70_wave3_exit_703.mjs (exit69_703_best)' },
  { num: 32, id: 'theft', kind: 'Job', expectedSec: 8.083, source: 'phase34_wave1_proactiveE_batch1.mjs (proactive_E)' },
  // 7 Timed Runs
  { num: 33, id: 'coffeerun', kind: 'Timed run', expectedSec: 8.567, source: 'phase35_wave3_routine_coffeerun_proE.mjs (proE_always)' },
  { num: 34, id: 'deck-drop', kind: 'Timed run', expectedSec: 8.217, source: 'phase56_wave1_deckdrop_invsteer.mjs (dd56_g08_dz002_inv)' },
  { num: 35, id: 'scooter-slalom', kind: 'Timed run', expectedSec: 5.783, source: 'phase22_wave3a_bis_scooter.mjs (pull_0.90)' },
  { num: 36, id: 'lombard-trial', kind: 'Timed run', expectedSec: 8.150, source: 'batch34 in-engine superopt v2 (8.150s 489f tape verified 2x)' },
  { num: 37, id: 'zero-disengagement', kind: 'Timed run', expectedSec: 13.583, source: 'batch6 (zd_center_inv_g40)' },
  { num: 38, id: 'twin-peaks-drift', kind: 'Timed run', expectedSec: 15.733, source: 'batch29 in-engine superopt (15.733s 944f verified 2x)' },
  { num: 39, id: 'ferry-dash', kind: 'Timed run', expectedSec: 16.883, source: 'phase99_wave2_ferrydash_roadsafe.mjs (fd98_s20_inv_g65)' },
];

export const GIGS_CONFIGS = {
  attendance: { name: 'badges_c0' },
  burrito: {
    name: 'b30_wb011_sh064_r325',
    reach: 3.25,
    warnBrakeCd: 0.11,
    exactZeroBrake: true,
    scanHoldSpd: 0.64,
    useSmoothedSpeedGuard: true,
    sprintRev: true,
    fixBounceCoast: true,
  },
  chairs: {
    name: 'p68_optctrl_m25',
    gainK: chairsWinner.closed_loop.gains.gainK,
    kd: chairsWinner.closed_loop.gains.kd,
    lookAhead: chairsWinner.closed_loop.gains.lookAhead,
    targetSide_1m: chairsWinner.closed_loop.targetSide_1m,
    invPg: true,
  },
  tip: { name: 'ctrl_m_hit' },
  routine: {
    name: 'routine_b26_exact_qp_opt',
    holdE: true,
    arriveAlwaysE: true,
    climbLook: 1,
    pk: [1.4, -0.3],
    dk: [-2.4, -1.55],
    wl: [-2.65, -1.65],
    wpSwitchR: { pickup: 0.9, desk: 0.35, wall: 0.35 },
  },
  dinner: { name: 'proE_always' },
  exit: {
    name: 'exit69_703_best',
    angs: exit703.angs,
    aimAfterActiveF: 9999,
  },
  theft: { name: 'proactive_E', proE: true },
  coffeerun: { name: 'proE_always', alwaysE: true },
  'deck-drop': { name: 'dd56_g08_dz002_inv', k: 0.8, dz: 0.002, damp: 0.0 },
  'scooter-slalom': { name: 'pull_0.90', r: 0.90 },
  'lombard-trial': {
    name: 'b34_superopt_tape_8150',
    tape: lombSuperI4.winnerTape,
  },
  'zero-disengagement': { name: 'zd_center_inv_g40', edge: 0, gain: 4.0, kd: 0.05, inv: true },
  'twin-peaks-drift': {
    ...tpSuperB29.winnerCfg,
    name: 'b29_superopt_tp_15733',
  },
  'ferry-dash': {
    name: fdWinner.name,
    ss: fdWinner.ss,
    gain: fdWinner.gain,
    kd: fdWinner.kd || 0,
    inv: !!fdWinner.inv,
  },
};
