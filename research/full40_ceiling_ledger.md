# Wave 44 Track A — Full 40-Mission Phase/Slack Audit (`full40_v5` vs Standalone PBs & Theoretical Floors)

- **Date:** `2026-12-29` | **Source:** `full_40_v5_results.json` (**`402702 ms`** / `24162f`, `errors=0`) | **WR:** `402084 ms` (`Δ = +618 ms` / `+37.08f`)
- **Mode:** Strictly offline (`nice -n 15 ionice -c 3`; Ports `9224`/`9229`, `prod/`, `full40_*` untouched)

## 1. Exact Slack Totals (All 40 Missions)
- **`sum(v5_f - campaign_floor_f)` (theoretical incl. click/quantization residuals):** **`12f` (`200.00 ms`)** → projected **`undefined ms`**
- **`sum(v5_f - strict_floor_f)` (concrete PB leaks + offline Take 3 est. only):** **`3f` (`50.00 ms`)** → projected **`402652 ms`**
- **`sum(v5_f - pb_f)` (raw standalone PB diff, incl. `err=0` campaign locks):** **`74f`** (`3f` concrete/est. + `66f` `#18 runwayweather` + `4f` `#08 podcast` + `1f` `#12 boardbudget` unbanked + `1f` `#26 burrito` Take 3 est.)
- **WR Gap After Banking ALL `12f` Audited Slack:** **`+418 ms` (`+25.08f`)** still unexplained vs WR `402,084 ms`.

## 2. All Non-Zero Gaps (`>= 1f` vs PB or Theoretical Floor)
| # | Mission | `10.2s` Window? | `v5_f` | `pb_f` | `v5 - pb` | `cf_f` | `v5 - cf` | Category | Ref | Notes |
|---:|---|:---:|---:|---:|---:|---:|---:|---|---|---|
| 25 | `attendance` | YES | 765 | 765 | +0f | 759 | +6f | `THEORETICAL_RESID` | batch2 | oL (228f) + 3x177f gate cycles = 759f; +6f click/read residual vs v5=765f |
| 01 | `localhost` |  | 2296 | 2295 | +1f | 2295 | +1f | `LEAK_VS_PB` | wave35, wave40b, I-006/007/045/048 | full40_v5=2296f vs wave35 best=2295f (+1f leak); vaulting closed |
| 06 | `alignment` |  | 926 | 925 | +1f | 925 | +1f | `LEAK_VS_PB` | wave35, I-010/011 | full40_v5=926f vs wave35 V8-verified 925f (+1f leak) |
| 12 | `boardbudget` |  | 842 | 841 | +1f | 841 | +1f | `UNBANKED_OFFLINE` | wave37 | Offline plan 26+204+283+328=841f (-1f vs v5=842f); pending 1-shot live check |
| 26 | `burrito` | YES | 418 | 417 | +1f | 417 | +1f | `LEAK_VS_PB` | I-004, wave36 | v5=418f (Take 3 banked -32f vs v3=450f); wave36 est=417f (+1f residual) |
| 33 | `coffeerun` | YES | 514 | 514 | +0f | 513 | +1f | `QUANT_RESID` | I-040, batch3 | Exact Euclidean sprint floor 514f; batch3 flags -1f quantization bound (513f) |
| 34 | `deck-drop` | YES | 493 | 493 | +0f | 492 | +1f | `QUANT_RESID` | I-019, batch3 | acc=1 held 100%; 0f..-1f micro-steering residual bound (492f) |
| 18 | `runwayweather` |  | 1227 | 1161 | +66f | 1227 | +0f | `CAMPAIGN_LOCK_ERR0` | I-014, I-051, trackB | buyer=true -> time=-2.0 (+66f/+1100ms vs standalone 1161f); net campaign-optimal |
| 08 | `podcast` |  | 1282 | 1278 | +4f | 1282 | +0f | `CAMPAIGN_LOCK_ERR0` | I-017, I-050, trackB | Campaign locks qw[0]=1282f at err=0; standalone RNG qw[1]=1278f (+4f non-eliminable) |

## 3. Complete 40-Mission Ceiling Ledger
| # | Mission | Type | `v5_ms` | `v5_f` | `pb_f` | `cf_f` | `v5-cf` | `sf_f` | `v5-sf` | Status | Ref |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| 01 | `localhost` | undefined | 38266.67 | 2296 | 2295 | 2295 | 1f | 2295 | 1f | `LEAK_VS_PB` | wave35, wave40b, I-006/007/045/048 |
| 02 | `whiteboard` | undefined | 3983.33 | 239 | 239 | 239 | 0f | 239 | 0f | `CEILING_REACHED` | I-042, I-050 |
| 03 | `thermal` | undefined | 11183.33 | 671 | 671 | 671 | 0f | 671 | 0f | `CEILING_REACHED` | I-016, I-026, batch2 |
| 04 | `labels` | undefined | 4783.33 | 287 | 287 | 287 | 0f | 287 | 0f | `CEILING_REACHED` | I-030, batch3 |
| 05 | `driver` | undefined | 15366.67 | 922 | 922 | 922 | 0f | 922 | 0f | `CEILING_REACHED` | I-008, wave37 |
| 06 | `alignment` | undefined | 15433.33 | 926 | 925 | 925 | 1f | 925 | 1f | `LEAK_VS_PB` | wave35, I-010/011 |
| 07 | `found` | undefined | 10466.67 | 628 | 628 | 628 | 0f | 628 | 0f | `CEILING_REACHED` | I-043, batch2 |
| 08 | `podcast` | undefined | 21366.67 | 1282 | 1278 | 1282 | 0f | 1282 | 0f | `CAMPAIGN_LOCK_ERR0` | I-017, I-050, trackB |
| 09 | `pitch` | undefined | 2666.67 | 160 | 160 | 160 | 0f | 160 | 0f | `CEILING_REACHED` | I-041 |
| 10 | `firsthire` | undefined | 10850.00 | 651 | 651 | 651 | 0f | 651 | 0f | `CEILING_REACHED` | I-033, batch2 |
| 11 | `publicbeta` | undefined | 483.33 | 29 | 29 | 29 | 0f | 29 | 0f | `CEILING_REACHED` | wave42 |
| 12 | `boardbudget` | undefined | 14033.33 | 842 | 841 | 841 | 1f | 842 | 0f | `UNBANKED_OFFLINE` | wave37 |
| 13 | `incidentreview` | undefined | 3116.67 | 187 | 187 | 187 | 0f | 187 | 0f | `CEILING_REACHED` | I-018, wave42 |
| 14 | `morningafter` | undefined | 1166.67 | 70 | 70 | 70 | 0f | 70 | 0f | `CEILING_REACHED` | wave35/v3 |
| 15 | `paidpilot` | undefined | 12600.00 | 756 | 756 | 756 | 0f | 756 | 0f | `CEILING_REACHED` | I-022, I-035 |
| 16 | `renewal` | undefined | 4500.00 | 270 | 270 | 270 | 0f | 270 | 0f | `CEILING_REACHED` | I-028, I-051 |
| 17 | `notafeature` | undefined | 4416.67 | 265 | 265 | 265 | 0f | 265 | 0f | `CEILING_REACHED` | I-029, I-051 |
| 18 | `runwayweather` | undefined | 20450.00 | 1227 | 1161 | 1227 | 0f | 1227 | 0f | `CAMPAIGN_LOCK_ERR0` | I-014, I-051, trackB |
| 19 | `secondshift` | undefined | 2650.00 | 159 | 159 | 159 | 0f | 159 | 0f | `CEILING_REACHED` | I-036, wave42 |
| 20 | `showyourwork` | undefined | 516.67 | 31 | 31 | 31 | 0f | 31 | 0f | `CEILING_REACHED` | wave42 |
| 21 | `seriesaroom` | undefined | 6666.67 | 400 | 400 | 400 | 0f | 400 | 0f | `CEILING_REACHED` | I-021, batch3 |
| 22 | `acquihirerumor` | undefined | 9066.67 | 544 | 544 | 544 | 0f | 544 | 0f | `CEILING_REACHED` | I-005, batch3 |
| 23 | `thekeynote` | undefined | 25650.00 | 1539 | 1539 | 1539 | 0f | 1539 | 0f | `CEILING_REACHED` | I-013, I-037, wave37 |
| 24 | `termsheetwar` | undefined | 4316.67 | 259 | 259 | 259 | 0f | 259 | 0f | `CEILING_REACHED` | wave35/v3, wave42 |
| 25 | `attendance` | undefined | 12750.00 | 765 | 765 | 759 | 6f | 765 | 0f | `THEORETICAL_RESID` | batch2 |
| 26 | `burrito` | undefined | 6966.67 | 418 | 417 | 417 | 1f | 417 | 1f | `LEAK_VS_PB` | I-004, wave36 |
| 27 | `chairs` | undefined | 16916.67 | 1015 | 1015 | 1015 | 0f | 1015 | 0f | `CEILING_REACHED` | I-009, I-034, wave37 |
| 28 | `tip` | undefined | 1233.33 | 74 | 74 | 74 | 0f | 74 | 0f | `CEILING_REACHED` | I-003 |
| 29 | `routine` | undefined | 15766.67 | 946 | 946 | 946 | 0f | 946 | 0f | `CEILING_REACHED` | I-039, wave37 |
| 30 | `dinner` | undefined | 483.33 | 29 | 29 | 29 | 0f | 29 | 0f | `CEILING_REACHED` | wave42_live |
| 31 | `exit` | undefined | 10500.00 | 630 | 630 | 630 | 0f | 630 | 0f | `CEILING_REACHED` | I-032, wave42_live |
| 32 | `theft` | undefined | 8083.33 | 485 | 485 | 485 | 0f | 485 | 0f | `CEILING_REACHED` | I-031, wave42_live |
| 33 | `coffeerun` | undefined | 8566.67 | 514 | 514 | 513 | 1f | 514 | 0f | `QUANT_RESID` | I-040, batch3 |
| 34 | `deck-drop` | undefined | 8216.67 | 493 | 493 | 492 | 1f | 493 | 0f | `QUANT_RESID` | I-019, batch3 |
| 35 | `scooter-slalom` | undefined | 5783.33 | 347 | 347 | 347 | 0f | 347 | 0f | `CEILING_REACHED` | I-020, batch3 |
| 36 | `lombard-trial` | undefined | 7866.67 | 472 | 472 | 472 | 0f | 472 | 0f | `CEILING_REACHED` | wave39, wave42 |
| 37 | `zero-disengagement` | undefined | 13583.33 | 815 | 815 | 815 | 0f | 815 | 0f | `CEILING_REACHED` | I-019, wave37 |
| 38 | `twin-peaks-drift` | undefined | 15700.00 | 942 | 942 | 942 | 0f | 942 | 0f | `CEILING_REACHED` | I-044, wave36/42/43 |
| 39 | `ferry-dash` | undefined | 16883.33 | 1013 | 1013 | 1013 | 0f | 1013 | 0f | `CEILING_REACHED` | I-012, I-038, wave39/43 |
| 40 | `returnoffer` | undefined | 9400.00 | 564 | 564 | 564 | 0f | 564 | 0f | `CEILING_REACHED` | I-015, I-051, batch3 |

## `UNVERIFIED / GAPS:`
- `#25 attendance` `+6f` (`765f` live vs `759f` `oL + 3×177f` timer sum) has not been frame-by-frame live-audited to separate irreducible click/read latency from compressible slack.
- `#12 boardbudget` `841f` (`-1f` vs `v5=842f`) is offline-verified only (`wave37/12_boardbudget_w37_best.json`); pending 1-shot live Port `9224` verification.
- `#26 burrito` `417f` (`-1f` vs `v5=418f`) is an analytical Take 3 estimate (`wave36/26_burrito_w36_best.json`); live `full40_v5` banked `418f` (`-32f` vs `v3`).
- Even if ALL `12f` (`200.00 ms`) of theoretical slack were banked, `+418 ms` (`+25.08f`) remains unexplained vs WR `402,084 ms`.
