# Return Offer — 40/40 Speedrun Showcase & 1-to-1 Replication Package

Verified full-game **40/40** completion (**25 Story + 15 Side Jobs / Timed Runs**) of **Return Offer** (`returnoffergame.com`) with **0 errors**, **exact native campaign persistence**, and a **frame-accurate 30 fps uncut video archive**.

- **Interactive Showcase (GitHub Pages):** https://afflatedskills-ui.github.io/return-offer-40-40-showcase/
- **Full Videos (GitHub Release `v1.0-showcase`):** https://github.com/afflatedskills-ui/return-offer-40-40-showcase/releases/tag/v1.0-showcase
  - `return_offer_full_40_showcase_30fps.mp4` (`915 MiB` — 45,708 frames, 25m 23.6s uncut full run with all `g.travel` transitions)
  - `return_offer_active_gameplay_30fps.mp4` (`485 MiB` — 12,133 frames, 6m 44.4s active gameplay cut)
  - All 40 individual per-mission clips (`docs/clips/01_localhost.mp4` … `docs/clips/40_returnoffer.mp4`, **58.27 MiB total**, frame-exact H.264 `+faststart`)

---

## Verified Banked Results

| Run | Active Time | Story (25) | Side (15) | Errors | Score | Bonus | Verified Proof |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Uncut 40/40 Showcase** (`showcase/showcase_40_results.json`) | **`404,201 ms`** (`6m 44.201s`) | `254,118 ms` | `150,083 ms` | **`0`** | **`69,880,451,248`** | `1,235,218` | [View Score Proof](https://score-viewer-production.up.railway.app/score/d97fe5888c8bf5ac6b9424ebe445181c?proof=eyJ2IjoxLCJpZCI6ImQ5N2ZlNTg4OGM4YmY1YWM2Yjk0MjRlYmU0NDUxODFjIiwic2NvcmUiOjY5ODgwNDUxMjQ4LCJib251cyI6MTIzNTIxOCwiYWN0aXZlTXMiOjQwNDIwMSwiZXJyb3JzIjowLCJtaXNzaW9ucyI6MjUsImZpbmlzaGVkQXQiOjE3OTg0MDMyMzkwNTJ9.ya8_wZcHHKo3iXgMkZed6r2x763YpgWxFwyXkCfLAGjkWBTFBeaF-JOn97QvAECa8jnO_FBXyMuHtGvQoHYcAw) |
| **Banked Prod PB** (`prod/prod_run_results_WR.json`) | **`405,286 ms`** (`6m 45.286s`) | `254,503 ms` | `150,783 ms` | **`0`** | **`69,862,329,211`** | `1,234,493` | [View Score Proof](https://score-viewer-production.up.railway.app/score/f6a910c2252bfbaaa8ab1c65eac59fe0?proof=eyJ2IjoxLCJpZCI6ImY2YTkxMGMyMjUyYmZiYWFhOGFiMWM2NWVhYzU5ZmUwIiwic2NvcmUiOjY5ODYyMzI5MjExLCJib251cyI6MTIzNDQ5MywiYWN0aXZlTXMiOjQwNTI4NiwiZXJyb3JzIjowLCJtaXNzaW9ucyI6MjUsImZpbmlzaGVkQXQiOjE3OTgzMDcxODEzNTJ9.T6wq528TtNfTW5n6FYtr56fekxx89EnLOTc0WT-7vrv0fqWHYjmnFhAcoGLL8zd4gCQU95Aek2lDyHWdemtUCA) |

> **Campaign ID (Showcase):** `c7659d2417ab54a78e7cba3e6d8b6b86` (`sequence: 439`, `completed: 25`, `sideCount: 15`)
> **Campaign ID (Banked Prod PB):** `84b4d7fc7a03406bef938b2593f2bcda` (`sequence: 466`, `completed: 25`, `sideCount: 15`)

---

## Repository Layout

```text
.
├── prod/
│   ├── prod_full_40_run_9224.mjs        # Production 40/40 single-session runner
│   ├── prod_harness_9224.mjs            # Headless Chrome Canary CDP harness (port 9224)
│   ├── prod_run_results_WR.json         # Banked 405,286 ms PB telemetry & proof
│   └── controllers/
│       ├── acts12_data.mjs              # Story missions #1–#13 configs & order
│       ├── acts35_data.mjs              # Story missions #14–#25 + returnoffer configs
│       └── gigs_data.mjs                # 15 Side Jobs & Timed Runs configs
├── showcase/
│   ├── run_full_40_showcase_9224.mjs    # Full 40/40 video capture runner (dual MP4 pipe)
│   ├── showcase_harness_9224.mjs        # Showcase CDP harness
│   └── showcase_40_results.json         # 404,201 ms uncut showcase telemetry & frame counts
├── harness_v2/
│   ├── run_mission_v2_9224.mjs          # Reusable single-mission V2 runner (float64 I/O)
│   └── video_capture_v2.mjs             # Frame-accurate FFmpeg pipe capture helper
├── workflow/
│   ├── ITERATION_JOURNAL.md             # Full iteration history & decisions
│   ├── IMPOSSIBILITY_LEDGER.md          # Proven lower bounds & hard engine constraints
│   ├── MISTAKE_LEDGER.md                # Avoided traps & harness bugs
│   ├── depth3_bridge.mjs                # Subagent orchestration bridge
│   └── depth3_bridge.md                 # Bridge usage documentation
└── docs/
    ├── index.html                       # Dark-mode static showcase (GitHub Pages)
    ├── missions.json                    # Structured 40-mission index & replay metadata
    └── clips/                           # 40 individual H.264 +faststart clips (58.27 MiB)
```

---

## 1-to-1 Replication Guide

### Prerequisites
- **Node.js** `>= 20` (ESM `.mjs` modules, native `fetch` & `WebSocket` / CDP)
- **Google Chrome Canary** (default path in harness: `/usr/bin/google-chrome-canary`)
- **FFmpeg** (only required when recording video MP4s)
- Dedicated remote-debugging port (default `9224`, user data dir `/tmp/rog_exp_probe_9224`)

> **Note on hardcoded local paths:** Several runner scripts reference local filesystem paths (`RESULTS_PATH`, `FFMPEG_BIN`, `OUT_DIR`, and `file:///home/username/...` controller imports in `showcase/run_full_40_showcase_9224.mjs`). Update those constants to match your machine before running.

### 1. Run the Full 40/40 Production Run (Headless)
```bash
node prod/prod_full_40_run_9224.mjs
```
This launches a fresh Chrome Canary instance on port `9224`, executes Story #1–#24, all 15 Side Jobs / Timed Runs, and finishes with `returnoffer` (#40) in a single campaign session, verifying persistence and printing the official `score-viewer` proof link.

### 2. Run the Full 40/40 Run with Dual 30 fps Video Recording
```bash
node showcase/run_full_40_showcase_9224.mjs
```
Writes two H.264 (`yuv420p`, `+faststart`) MP4 outputs simultaneously:
- `return_offer_full_40_showcase_30fps.mp4` (uncut, includes all `g.travel` transitions)
- `return_offer_active_gameplay_30fps.mp4` (active mission gameplay frames only)

### 3. Replay a Single Mission with Harness V2
```bash
node harness_v2/run_mission_v2_9224.mjs \
  --mission <mission_id> \
  --tape <path/to/tape.json> \
  --tag my_test \
  --out ./out_dir
```
Useful flags: `--fresh`, `--gpu`, `--fast-raf`.

### 4. Modify Controller Configs & Iterate
1. Edit the target mission entry inside:
   - `prod/controllers/acts12_data.mjs` (missions 1–13)
   - `prod/controllers/acts35_data.mjs` (missions 14–24 & 40)
   - `prod/controllers/gigs_data.mjs` (missions 25–39)
2. Validate isolated changes with `harness_v2/run_mission_v2_9224.mjs` before touching a full 40/40 run.
3. Follow the **Master Orchestrator** discipline in `workflow/`:
   - Log every hypothesis and verified delta in `ITERATION_JOURNAL.md`
   - Record hard mathematical/engine ceilings in `IMPOSSIBILITY_LEDGER.md`
   - Record failed assumptions or harness pitfalls in `MISTAKE_LEDGER.md`

---

## Clip Alignment Note
Every individual clip in `docs/clips/` was sliced from `return_offer_active_gameplay_30fps.mp4` using the exact cumulative `activeCapturedFrames` recorded in `showcase/showcase_40_results.json`.
- Sum of per-mission `activeCapturedFrames`: **`12,133`**
- `video.activeFrames`: **`12,133`** (`0` missing/extra frames across all 40 missions)
- Encoding: `libx264`, `-preset fast`, `-crf 28`, `-maxrate 1500k`, `-pix_fmt yuv420p`, `-movflags +faststart`, no audio (`-an`).
