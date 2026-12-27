# Depth-3 Bridge — Second Chrome Profile (`afflatedskills@gmail.com`)

## Verified Environment (`2026-12-28`)
- **Profile Path:** `/home/username/.config/google-chrome-canary-single` (`--profile-directory=Default`)
- **Local State Email:** `afflatedskills@gmail.com` *(note spelling: `afflatedskills`, Gaia name: `Garret Wymous`, Gaia ID: `109032121863741017249`)*
- **Active CDP Port:** `9229` (`http://127.0.0.1:9229`, MCP profile alias `single` / `canary-single` / `9229`)
- **Browser Version:** `Chrome/162.0.8242.0` (Node `v26.15.1` native `fetch` + `WebSocket`, zero npm deps)
- **Signed-In Surface Verified:** `https://gemini.google.com/app` — `Google Account: Garret Wymous (afflatedskills@gmail.com) Pro`
  - Active mode picker observed: `Neon` (`button "Open mode picker, currently Neon"`)
  - Available toggles observed: `Chat` (default pressed), `Task`
  - Editor observed: `textbox "Enter a prompt for Gemini"` (`multiline`)
- **Forbidden Port:** **`9224`** — strictly reserved for `showcase_40_full` recording (`/tmp/rog_showcase_40_9224`). `depth3_bridge.mjs` hard-refuses Port `9224`.
- **Other Active Ports (Do Not Confuse):**
  - `127.0.0.1:9222` (`dev` profile) — `wmfbwf@gmail.com` (Wan Muhammad Faiz Bin Wan Faizal)
  - `[::1]:9222` (IPv6) — stale headless `/tmp/chrome-qa-profile`

## Non-Intrusive Connectivity Test Result (`2026-12-28`)
- Method: `Target.createTarget({ url: "about:blank", background: true })` → `Runtime.evaluate` → `Target.closeTarget`
- Result: `ok: true`, `pingMs: 42`, `evalValue: "complete | about:blank | hidden"` (proves zero focus stealing), `cleanClose: true`, existing `https://gemini.google.com/app` tab untouched.

## How a Depth-2 Subagent Dispatches a Depth-3 Task (Zero Focus Stealing, No API Key)
1. **Ping / Health Check:**
   ```bash
   node /home/username/return-offer-live-telemetry/master_orchestrator/depth3_bridge.mjs --mode ping
   ```
2. **Inspect Open Pages:**
   ```bash
   node /home/username/return-offer-live-telemetry/master_orchestrator/depth3_bridge.mjs --mode inspect
   ```
3. **Dispatch a Depth-3 Task (New Background Tab, Enforced Task Mode):**
   ```bash
   node /home/username/return-offer-live-telemetry/master_orchestrator/depth3_bridge.mjs \
     --mode dispatch \
     --new-tab \
     --surface task \
     --prompt "Your Depth-3 task brief here (explicitly attach @LinuxMachine if needed)."
   ```
   - **`--surface task` is MANDATORY & DEFAULT** for Depth-3 dispatches: `depth3_bridge.mjs` explicitly clicks the `Task` segmented button (`GEM-SEGMENTED-BUTTON` → `aria-pressed="true"` / `.gem-segmented-button-selected`) and **verifies it is active in the DOM before inserting or submitting the prompt** (`taskModeSelected: true`). It hard-refuses `--surface chat` unless `--allow-chat` is explicitly passed.
   - `--new-tab` uses `Target.createTarget({ url: "https://gemini.google.com/app", background: true })` so OS focus is never stolen and no existing conversation is overwritten.
   - `--keep-open` leaves the background tab alive (e.g., if caller wants to manually inspect or wait externally for Depth-4 subagents). Without `--keep-open`, the bridge waits for the model response to stabilize, captures the full text + timing, closes the tab, waits **300 ms** before polling `Target.getTargets`, and reports `cleanClose: true`.
   - `--timeout-ms <ms>` sets response wait timeout (default `180000`).
   - `--no-wait` skips waiting for the response body (fire-and-forget).

## Guardrails & Caveats
- **Never** pass `--port 9224`.
- **Never** rely on Google AI Studio API keys here; dispatch uses the signed-in Gemini Web UI (`Pro` account).
- **Always** remind Depth-3 prompts to explicitly include `@LinuxMachine` if they need local filesystem/shell execution, and specify **Gemini Neon** (verify the mode picker reads `Neon` — see `ITER8_ITER9_QUARANTINE.md`).
- **300 ms `cleanClose` poll fix (`2026-12-28`):** Both `--mode ping` and `--mode dispatch` wait `300 ms` after `Target.closeTarget` before checking `Target.getTargets` so Chrome finishes tearing down the tab before verifying `cleanClose: true` (`pingMs: 41`, `cleanClose: true`).
- **Task mode enforcement (`2026-12-28`):** `https://gemini.google.com/app` defaults to **Chat** on `afflatedskills@gmail.com` (Port `9229`). `depth3_bridge.mjs` now defaults to `--surface task`, selects and verifies the `Task` segmented button in DOM (`aria-pressed="true"` / `gem-segmented-button-selected`) before submit, and refuses to submit in Chat mode without `--allow-chat`.
