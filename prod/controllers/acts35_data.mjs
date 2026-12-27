// Extracted winning 0-error controller data & Phase 80 ledger targets for Acts III–V (Story #14–#25).
import fs from 'node:fs';

const nfP84 = JSON.parse(fs.readFileSync('/tmp/bptt_p84_targets.json', 'utf8'));
const nfWinner = nfP84.notafeature_239f.find((c) => c.name === 'nf84_bptt_239f_hm1');
if (!nfWinner?.controls_raw_invpg?.length) {
  throw new Error('Missing nf84_bptt_239f_hm1 in /tmp/bptt_p84_targets.json');
}

const ssData = JSON.parse(fs.readFileSync('/tmp/secondshift_bptt_p78.json', 'utf8'));
if (!ssData?.angles?.length) {
  throw new Error('Missing angles in /tmp/secondshift_bptt_p78.json');
}

const acquiOpt = JSON.parse(fs.readFileSync('/tmp/exit_acqui_optctrl_p65.json', 'utf8'));
const acquiWinner = acquiOpt.acquihirerumor.candidates.find((c) => c.name === 'acqui65_optctrl_544');
if (!acquiWinner?.angs?.length) {
  throw new Error('Missing acqui65_optctrl_544 in /tmp/exit_acqui_optctrl_p65.json');
}

const tswOpt = JSON.parse(fs.readFileSync('/tmp/termsheetwar_opt_wr.json', 'utf8'));
if (!tswOpt?.angs?.length) {
  throw new Error('Missing angs in /tmp/termsheetwar_opt_wr.json');
}

export const ACTS35_ORDER = [
  { num: 14, id: 'morningafter', expectedSec: 1.217, source: 'phase62_wave1b_morningafter_polish.mjs (p62b_oS_north)' },
  { num: 15, id: 'paidpilot', expectedSec: 12.600, source: 'batch32 (iter1_s84_c225 verified 2x at 12,600.0 ms)' },
  { num: 16, id: 'renewal', expectedSec: 4.517, source: 'phase37_wave3_renewal_pb_proE.mjs (proE_offer_always)' },
  { num: 17, id: 'notafeature', expectedSec: 4.417, source: 'phase84_wave2_notafeature_239f.mjs (nf84_bptt_239f_hm1)' },
  { num: 18, id: 'runwayweather', expectedSec: 19.350, source: 'phase6_runway.mjs (buyer=false [4.59,6.29,2.39])' },
  { num: 19, id: 'secondshift', expectedSec: 2.650, source: 'phase80_wave1_secondshift_bptt.mjs (ss80_bptt_159f_liveE)' },
  { num: 20, id: 'showyourwork', expectedSec: 0.517, source: 'phase52_wave1_showyourwork.mjs (rewind_samef_E)' },
  { num: 21, id: 'seriesaroom', expectedSec: 6.667, source: 'phase51_wave2_seriesaroom.mjs (sar_k10_th782)' },
  { num: 22, id: 'acquihirerumor', expectedSec: 9.067, source: 'phase67_wave1_acquihirerumor_optctrl.mjs (acqui65_optctrl_544)' },
  { num: 23, id: 'thekeynote', expectedSec: 25.667, source: 'phase60_wave1_thekeynote_detour_cut.mjs (p60_detour_fp07_sw19_fl00_cut_pred)' },
  { num: 24, id: 'termsheetwar', expectedSec: 4.483, source: 'batch5 (/tmp/termsheetwar_opt_wr.json)' },
  { num: 25, id: 'returnoffer', expectedSec: 9.400, source: 'phase26_wave2_returnoffer.mjs (fix_dance_t0)' },
];

export const ACTS35_CONFIGS = {
  morningafter: {
    name: 'p62b_oS_north',
    pts: [[-0.23, 4.228], [4.043, 0.30], [7.965, -1.052]],
    maxRange: 5.4,
  },
  paidpilot: {
    name: 'iter1_s84_c225',
    mode: 'pre_brake',
    preTurnS: 0.30,
    preBrakeF: 6,
    startS: 1.05,
    matchS: 1.08,
    signSpd: 2.525,
    sVal: -0.84,
    dodgeS: 21.0,
    dodgeL: -0.30,
    dodgeStartS: 32.0,
    useInvPG: true,
  },
  renewal: {
    name: 'proE_offer_always',
    revF: 22,
    proWalk: false,
    proOffer: true,
    proR: 0,
    coastBelow: 1.35,
  },
  notafeature: {
    name: 'nf84_bptt_239f_hm1',
    controls: nfWinner.controls_raw_invpg,
  },
  runwayweather: {
    name: 'flex_cloud_459_629_239',
    buyer: false,
    burstAt: [4.59, 6.29, 2.39],
  },
  secondshift: {
    name: 'ss80_bptt_159f_liveE',
    angs: ssData.angles,
    mode: 'liveE',
    proR: 1.9,
  },
  showyourwork: {
    name: 'rewind_samef_E',
    walkProE: 1.8,
    rewindDay: 18,
    swipeKeyE: false,
    rewindKeyE: true,
  },
  seriesaroom: {
    name: 'sar_k10_th782',
    mode: 'exact',
    k0: 10,
    th: 0.782,
  },
  acquihirerumor: {
    name: 'acqui65_optctrl_544',
    angs: acquiWinner.angs,
  },
  thekeynote: {
    name: 'p60_detour_fp07_sw19_fl00_cut_pred',
    detour: { f_pre: 0.7, s_pre: 1.0, switch_frame: 19, f_mid: 0.0, s_mid: 1.0, f_live: 0.0, s_live: 1.0 },
    cut: { predictive_next_frame: true, threshold: 3.5 },
  },
  termsheetwar: {
    name: 'termsheetwar_opt_wr',
    angs: tswOpt.angs,
    ext: true,
    pap: true,
    cls: true,
    dRad: 1.05,
    bidD: 0.6,
  },
  returnoffer: {
    name: 'fix_dance_t0',
    lead: 0.0,
    lat: 1.7,
    beatLook: 1 / 60,
    trunkLook: 1 / 60,
  },
};
