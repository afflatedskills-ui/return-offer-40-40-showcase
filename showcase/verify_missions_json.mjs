#!/usr/bin/env node
/**
 * Verifies docs/missions.json payload size, minification, schema hygiene,
 * and runtime equivalence with docs/index.html helpers across all 40 missions.
 *
 * Usage:
 *   node showcase/verify_missions_json.mjs
 *   node showcase/verify_missions_json.mjs --compare-ref main
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const htmlPath = path.join(repoRoot, 'docs', 'index.html');
const jsonPath = path.join(repoRoot, 'docs', 'missions.json');

function loadHtmlHelpers(html) {
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Expected inline <script> block in docs/index.html');
  const scriptBody = scriptMatch[1];

  const extractFn = (name) => {
    const re = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\s*\\}`, 'm');
    const m = scriptBody.match(re);
    assert.ok(m, `Expected function ${name}() in docs/index.html`);
    return m[0];
  };

  // Single-line helpers like fmtMs and missionConfigName may close on the same line.
  const extractHelper = (name) => {
    const singleLine = scriptBody.match(new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{[^\\n]*\\}`));
    if (singleLine) return singleLine[0];
    return extractFn(name);
  };

  const sandbox = {};
  vm.createContext(sandbox);
  const code = [
    extractHelper('fmtMs'),
    extractHelper('missionConfigName'),
    extractHelper('missionReplayCmd'),
    extractHelper('tagClass'),
  ].join('\n');
  vm.runInContext(code, sandbox);
  return sandbox;
}

function resolveMissionView(m, helpers) {
  const cfgName = helpers.missionConfigName(m);
  const replayCmd = helpers.missionReplayCmd(m);
  const [tagCls, tagLabel] = helpers.tagClass(m);
  const searchText = `${m.num} ${m.id} ${m.name} ${cfgName} ${m.sourceFile} ${m.kindLabel}`.toLowerCase();
  const cardCfgTitle = `${cfgName} (${m.sourceFile})`;
  const cardCfgText = `cfg: ${cfgName}`;
  const modalMeta = {
    active: helpers.fmtMs(m.activeMs),
    frames: `${m.activeCapturedFrames} @ 30fps`,
    errors: String(m.errors),
    config: cfgName,
    source: m.sourceFile,
  };
  return {
    num: m.num,
    id: m.id,
    name: m.name,
    tagCls,
    tagLabel,
    searchText,
    cardCfgTitle,
    cardCfgText,
    modalMeta,
    replayCmd,
    clip: m.clip,
  };
}

const html = fs.readFileSync(htmlPath, 'utf8');
const helpers = loadHtmlHelpers(html);

const rawBuf = fs.readFileSync(jsonPath);
const rawStr = rawBuf.toString('utf8');
const gzBuf = zlib.gzipSync(rawBuf);
const data = JSON.parse(rawStr);

// 1. Minification check
assert.equal(rawStr, JSON.stringify(data), 'docs/missions.json must be minified with no extra whitespace');

// 2. Summary object hygiene
assert.deepEqual(Object.keys(data.showcaseRun), ['viewerLink'], 'showcaseRun must contain only viewerLink');
assert.deepEqual(Object.keys(data.bankedProdRun), ['viewerLink'], 'bankedProdRun must contain only viewerLink');

// 3. Mission array checks
assert.equal(data.missions.length, 40, 'Expected exactly 40 missions');
const forbiddenKeys = ['configKeys', 'prodActiveMs', 'frames'];
const seenIds = new Set();

for (const m of data.missions) {
  seenIds.add(m.id);
  for (const key of forbiddenKeys) {
    assert.equal(Object.hasOwn(m, key), false, `Mission ${m.id} should not contain unused key "${key}"`);
  }
  assert.equal(Object.hasOwn(m, 'configName'), false, `Mission ${m.id} has redundant configName`);
  assert.equal(Object.hasOwn(m, 'replayCmd'), false, `Mission ${m.id} has redundant replayCmd`);

  const view = resolveMissionView(m, helpers);
  assert.equal(view.modalMeta.config, m.name, `Resolved configName mismatch for ${m.id}`);
  assert.equal(
    view.replayCmd,
    `node harness_v2/run_mission_v2_9224.mjs --mission ${m.id} --tape <path/to/${m.id}_tape.json> --tag showcase_replay`,
    `Resolved replayCmd mismatch for ${m.id}`,
  );
  assert.ok(view.searchText.includes(m.name.toLowerCase()), `Search text missing config/name for ${m.id}`);
  assert.equal(view.cardCfgText, `cfg: ${m.name}`);
  assert.equal(view.cardCfgTitle, `${m.name} (${m.sourceFile})`);
}

// 4. Hyphenated mission IDs check
for (const hyphenId of ['deck-drop', 'zero-disengagement']) {
  assert.ok(seenIds.has(hyphenId), `Expected hyphenated mission ID "${hyphenId}" to be present`);
  const mission = data.missions.find((m) => m.id === hyphenId);
  assert.equal(
    helpers.missionReplayCmd(mission),
    `node harness_v2/run_mission_v2_9224.mjs --mission ${hyphenId} --tape <path/to/${hyphenId}_tape.json> --tag showcase_replay`,
  );
}

// 5. Explicit override preservation edge cases
const customMission = {
  id: 'custom-test',
  name: 'base_name',
  configName: 'override_config_name',
  replayCmd: 'node custom_runner.mjs --mission custom-test',
};
assert.equal(helpers.missionConfigName(customMission), 'override_config_name', 'Explicit configName override must be preserved');
assert.equal(helpers.missionReplayCmd(customMission), 'node custom_runner.mjs --mission custom-test', 'Explicit replayCmd override must be preserved');

// 6. Optional baseline comparison against a git ref
const compareIdx = process.argv.indexOf('--compare-ref');
if (compareIdx !== -1 && process.argv[compareIdx + 1]) {
  const ref = process.argv[compareIdx + 1];
  const baselineRaw = execFileSync('git', ['show', `${ref}:docs/missions.json`], { cwd: repoRoot });
  const baselineGz = zlib.gzipSync(baselineRaw);
  const baselineData = JSON.parse(baselineRaw.toString('utf8'));

  assert.equal(data.repoUrl, baselineData.repoUrl);
  assert.equal(data.releaseTag, baselineData.releaseTag);
  assert.equal(data.fullVideoReleaseUrl, baselineData.fullVideoReleaseUrl);
  assert.equal(data.activeVideoReleaseUrl, baselineData.activeVideoReleaseUrl);
  assert.equal(data.showcaseRun.viewerLink, baselineData.showcaseRun.viewerLink);
  assert.equal(data.bankedProdRun.viewerLink, baselineData.bankedProdRun.viewerLink);
  assert.equal(data.missions.length, baselineData.missions.length);

  for (let i = 0; i < data.missions.length; i++) {
    const beforeView = resolveMissionView(baselineData.missions[i], helpers);
    const afterView = resolveMissionView(data.missions[i], helpers);
    assert.deepEqual(afterView, beforeView, `Runtime view mismatch for mission #${i + 1} (${data.missions[i].id})`);
  }

  const rawSaved = baselineRaw.length - rawBuf.length;
  const gzSaved = baselineGz.length - gzBuf.length;
  console.log(`Baseline (${ref}) comparison: 40/40 missions byte-for-byte identical in resolved UI/CLI outputs.`);
  console.log(`Raw size:  ${baselineRaw.length} -> ${rawBuf.length} bytes (-${rawSaved} bytes, -${((rawSaved / baselineRaw.length) * 100).toFixed(1)}%)`);
  console.log(`Gzip size: ${baselineGz.length} -> ${gzBuf.length} bytes (-${gzSaved} bytes, -${((gzSaved / baselineGz.length) * 100).toFixed(1)}%)`);
} else {
  console.log(`Verified docs/missions.json: ${rawBuf.length} bytes raw, ${gzBuf.length} bytes gzip, 40/40 missions valid.`);
}
