// Extracted winning 0-error controller data & ledger targets for Acts I–II (Story #1–#13).
import fs from 'node:fs';

const thermalOpt = JSON.parse(fs.readFileSync('/tmp/thermal_opt_b27.json', 'utf8'));
const alignP83 = JSON.parse(fs.readFileSync('/tmp/bptt_align_sweep_p83.json', 'utf8'));
const wbP90 = JSON.parse(fs.readFileSync('/tmp/bptt_whiteboard_p90.json', 'utf8'));
const wbWinner = wbP90.candidates.find((c) => c.name === 'wb90_bptt_219f_r3');
if (!wbWinner?.yaw_view?.length) {
  throw new Error('Missing wb90_bptt_219f_r3 in /tmp/bptt_whiteboard_p90.json');
}

const thermalAngles = thermalOpt.best.legs.map((l) => l.angles);
const alignWinner = alignP83.alignment.verified_66f_candidates.find((c) => c.label === 'align83_bptt_66f_c1');
if (!alignWinner?.angs?.length) {
  throw new Error('Missing align83_bptt_66f_c1 in /tmp/bptt_align_sweep_p83.json');
}

export const ACTS12_ORDER = [
  { num: 1, id: 'localhost', expectedSec: 38.383, source: 'batch36 (i5_lh_wp0_flip_rp300_rn035_rl15 verified 2x at 38,383.3 ms, -83.3ms vs b27)' },
  { num: 2, id: 'whiteboard', expectedSec: 3.983, source: 'phase91_wave1_whiteboard_bptt.mjs (wb90_bptt_219f_r3)' },
  { num: 3, id: 'thermal', expectedSec: 11.183, source: 'batch28 (t_b27_bptt_671f verified 2x)' },
  { num: 4, id: 'labels', expectedSec: 4.783, source: 'phase33_wave3_renewal_labels_ss.mjs (proactive_E)' },
  { num: 5, id: 'driver', expectedSec: 15.383, source: 'phase55_wave2_driver_mgfix.mjs (inv_m05_bc20_ag30)' },
  { num: 6, id: 'alignment', expectedSec: 15.650, source: 'phase83_wave2_alignment_bptt66.mjs (align83_bptt_66f_c1)' },
  { num: 7, id: 'found', expectedSec: 10.467, source: 'batch33 (i2_curve_2205_r196_td230 verified 2x at 10,466.7 ms)' },
  { num: 8, id: 'podcast', expectedSec: 21.300, source: 'batch34 (exact_lookX_snap tol=0.001: reh 193->158f/-583ms wall, live 21.300/21.367/20.867s vs 21.767/22.000s)' },
  { num: 9, id: 'pitch', expectedSec: 2.667, source: 'phase37_wave4b_pitch_proE.mjs (proE_approach)' },
  { num: 10, id: 'firsthire', expectedSec: 10.850, source: 'batch23 (fh_m50_dz01 verified 2x)' },
  { num: 11, id: 'publicbeta', expectedSec: 0.483, source: 'phase39_wave1_publicbeta_lookX_snap.mjs (snap_1f_075)' },
  { num: 12, id: 'boardbudget', expectedSec: 14.167, source: 'phase38_wave4_boardbudget_micro.mjs (proR190_m12495_edge)' },
  { num: 13, id: 'incidentreview', expectedSec: 3.117, source: 'phase6_quick_wins.mjs (direct live rollback)' },
];

export const ACTS12_CONFIGS = {
  localhost: {
    name: 'b36_i5_lh_wp0_flip_rp300_rn035_rl15',
    chaseMode: 'chord_to_intercept',
    chaseTarget: { x: -2013.069, z: -5435.199, s: 133.76, across: 1.83 },
    chaseFallbackDist: 3.0,
    redPush: 3.0,
    redNear: 0.35,
    redLook: 15.0,
    flipRedSide: true,
    obsR: 0.40,
    cartR: 1.02,
    probeD1: 2.0,
    probeD2: 4.0,
    returnProactiveERadius: 5.5,
    waypoints: [
      { x: -1862.5, z: -5383.0, r: 4.0, label: 'P3_mid_chord_r40' },
      { x: -1849.0, z: -5373.9, r: 3.0, label: 'P3_exit_z39' },
      { x: -1822.0, z: -5373.5, r: 3.2, label: 'P4_mid_clear_micro' },
      { x: -1815.2, z: -5375.5, r: 2.5, label: 'P4_fin_tangent' },
    ],
  },
  whiteboard: {
    name: 'wb90_bptt_219f_r3',
    mode: 'bptt',
    yawView: wbWinner.yaw_view,
    lead: 5.0,
    preLead: 8.0,
    gapThr: 99,
    alwaysE: true,
    predCatch: true,
  },
  thermal: {
    name: 't_b27_bptt_671f',
    type: 'open_loop_angles',
    masks: [3, 2, 0],
    angles: thermalAngles,
    eDist: 0,
    jDist: 1.25,
    useCourseClock: true,
  },
  labels: {
    name: 'proactive_E',
    alwaysE: true,
    tx: [
      { x: 3433, z: -5421.2 },
      { x: 3443.8, z: -5421.2 },
      { x: 3455, z: -5421.2 },
    ],
  },
  driver: {
    name: 'inv_m05_bc20_ag30',
    k: 18,
    m0: 0.05,
    m1: 0.05,
    brakeClamp: 0.20,
    accelGain: 3.0,
  },
  alignment: {
    name: 'align83_bptt_66f_c1_rb3_sw020_cf065',
    topology: alignWinner.topology,
    expectedCableF: alignWinner.cableF,
    angs: alignWinner.angs,
    stopW: 0.20,
    creepFwd: 0.65,
    sp1: 0.40,
    sp2: 0.42,
    rbFrames: 3,
    useInvPg1: true,
    photoT: 0.30,
    wTol: 0.08,
    rad: 0.53,
    holdPhotoE: true,
    z0a: [0.04, -2.24],
    z0b: [-0.24, -3.85],
    sw: [[-0.96, -2.76], [0.0, -1.45], [1.75, -3.3]],
  },
  found: {
    name: 'i2_curve_2205_r196_td230',
    mode: 'curve',
    buf: 0.20,
    deg: 220.5,
    r: 1.96,
    turnDist: 2.3,
    attachRef: { x: 2712.6101, z: 43.9806 },
  },
  podcast: {
    name: 'podcast_iter4_exact_lookX_snap_tol001',
    proE: true,
    aisleDist: 1.90,
    exactLookXSnap: true,
    tol: 0.001,
    zw: { Grinder: -1.92, Miles: -1.04, Toni: 1.04 },
  },
  pitch: {
    name: 'proE_approach',
    mode: 'proE_approach',
  },
  firsthire: {
    name: 'fh_m50_dz01',
    waitF: 7.05,
    waitS: -2.20,
    dodgeS: -0.95,
    muteS: -0.50,
    dz: 0.01,
  },
  publicbeta: {
    name: 'snap_1f_075',
    sameFrame: true,
    off: 0.75,
    holdE: false,
  },
  boardbudget: {
    name: 'proR190_m12495_edge',
    w0Order: [2, 1, 0],
    ringM: 1.2495,
    h1: 1,
    w1First: 0,
    h2: 2,
    w2Serve: 0,
    proR: 1.90,
    edgeCreep: true,
  },
  incidentreview: {
    name: 'direct_live_rollback',
  },
};
