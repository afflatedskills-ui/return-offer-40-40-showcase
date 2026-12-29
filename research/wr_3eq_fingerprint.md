# Wave 44 Track D — Exact 3-Equation (dTime, dScore, dBonus) WR Fingerprint

- **Date:** `2026-12-28` | **Bundle:** `/tmp/prod_bundle_B3pz2Eo1.js` (`@1589217..1589800`) | **Mode:** Strictly Offline

## 1. Exact Bundle Formulas & full40_v5 Zero-Error Verification
```js
var _A = 1e4, vA = 1e4, yA = 1e5, bA = yA * vA, wA = 39 * bA; // bA=1e9, wA=39e9
function xA({activeMs:e, errors:t}, n) { return Math.round(n * 3e4 / (3e4 + e + t * _A)); }
function SA(e) { return Math.max(1, xA(e, bA)); }
function CA(e) { return xA(e, yA); }
function DA(e) { /* score=sum(SA), bonus=Math.round(sum(CA)*e.length/100), activeMs=sum(ms) */ }
function TA(e, t) { /* if 15 side jobs completed: score += 39e9 */ }
```
- **Exact verification against full40_v5 decodedProof (integer rawProgress activeMs):**
  - score: **69,909,155,345** (err = **0**)
  - bonus: **1,236,366** (rawBonusSum = **3,090,915**, err = **0**)
  - activeMs: **402,702** (err = **0**)

## 2. What dBonus = +458 Proves
- **Zero choice/grade/mission-specific bonus exists in TA()/DA().** bonus is strictly Math.round(0.4 * sum(CA(activeMs_i, errors_i))) for N = 40.
- Since CA ≈ SA / 10,000, dBonus is a pure rounding-quantized shadow of dScore:
  - 0.4 * (dScore / 10,000) = 0.4 * 1,146.8779 = **458.75** vs observed **dBonus = +458** (dRawBonusSum ∈ {1144, 1145, 1146}).
- **Implication:** dBonus = +458 is **NOT** a hidden choice bonus, sub-score, or route multiplier; it agrees to < 1 rounding unit with a pure time-saving delta under the **exact same formula**.

## 3. Mathematical Proof Killing #18 runwayweather (-66f, buyer=false) for WR
- If WR used buyer=false on #18 (-1100 ms, +13,254,569 pts), the remaining -482 ms would have to be **slower** while losing only 1,785,790 pts (**3704.96 pts/ms**).
- **CONTRADICTION:** The **minimum** possible |dSA/dt| across ALL 40 missions is **6437.24 pts/ms** (#01 localhost, 38267 ms). Therefore **WR definitely did NOT use #18 buyer=false**.

## 4. Exact Remaining Unexplained Fingerprint (After All 12f Audited Slack)
- Banking ALL 12f (200 ms, +3,300,859 pts) leaves:
  - **remaining_dMs = 418 ms (25.08f)**
  - **remaining_dScore = +8,167,920 pts**
  - **remaining_avgPtsPerMs = 19540.48 pts/ms** → **characteristic t_ms = 9182.6 ms (551.0f)**

## 5. Single-Mission & Exact 2-Mission Diophantine Solutions (df_i + df_j = 37f)
- **Closest single-mission (df ∈ {36,37,38}):**
  - #31 exit (-37f): dMs=617 (err=-1), dS=11,459,445 (err=-9,334), dRawB=1146, bonusOk=true
  - #7 found (-37f): dMs=617 (err=-1), dS=11,478,288 (err=9,509), dRawB=1148, bonusOk=false
  - #10 firsthire (-38f): dMs=633 (err=15), dS=11,559,079 (err=90,300), dRawB=1156, bonusOk=false
  - #3 thermal (-38f): dMs=633 (err=15), dS=11,371,458 (err=-97,321), dRawB=1137, bonusOk=false
  - #10 firsthire (-37f): dMs=617 (err=-1), dS=11,262,426 (err=-206,353), dRawB=1127, bonusOk=false
  - #31 exit (-38f): dMs=633 (err=15), dS=11,761,328 (err=292,549), dRawB=1176, bonusOk=false
- **Exact 2-mission hits (df1+df2=37f, errMs=0, |errS|<=2000, bonusOk=true):** **0**

## UNVERIFIED / GAPS:
- Because dScore and dBonus are nearly collinear (dBonus ≈ 4e-5 * dScore), the 3-equation system is underdetermined over all 40 missions; it proves the weighted-average duration (~10.2 s overall, 9.18 s after banking our 12f audited slack) and rules out #18 buyer=false, but cannot uniquely identify a single multi-mission vector without WR's per-mission splits.
- 37f = 616.67 ms (617 ms), 1 ms below dMs = 618 ms — consistent with per-mission Math.round(activeMs) rounding across 40 missions.
