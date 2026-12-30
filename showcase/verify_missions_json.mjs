#!/usr/bin/env node
/**
 * Verifies docs/missions.json (v6b current record), docs/missions-v5.json
 * (v5 archive), and docs/missions-v1.json (v1.0 archive) payload sizes,
 * minification, schema hygiene, and runtime equivalence with docs/index.html,
 * docs/archive/v5-402702.html, and docs/archive/v1-404201.html across all 40 missions.
 *
 * Usage:
 *   node showcase/verify_missions_json.mjs
 *   node showcase/verify_missions_json.mjs --compare-ref origin/main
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

function loadHtmlHelpers(htmlPath, fnNames) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, `Expected inline <script> block in ${htmlPath}`);
  const scriptBody = scriptMatch[1];

  const extractHelper = (name) => {
    const singleLine = scriptBody.match(new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{[^\\n]*\\}`));
    if (singleLine) return singleLine[0];
    const multiLine = scriptBody.match(new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\s*\\}`, 'm'));
    assert.ok(multiLine, `Expected function ${name}() in ${htmlPath}`);
    return multiLine[0];
  };

  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(fnNames.map(extractHelper).join('\n'), sandbox);
  return sandbox;
}

function resolveV6bMissionView(m, helpers) {
  const cfgName = helpers.missionConfigName(m);
  const replayCmd = helpers.missionReplayCmd(m);
  const [tagCls, tagLabel] = helpers.tagClass(m);
  const searchText = `${m.num} ${m.id} ${m.name} ${cfgName} ${m.sourceFile} ${m.kindLabel}`.toLowerCase();
  const cardCfgTitle = `${cfgName} (${m.sourceFile})`;
  const cardCfgText = `cfg: ${cfgName}`;
  const d1Html =
    m.deltaVsV1Ms < 0
      ? `<span class="delta-good">${m.deltaVsV1Ms} ms vs v1</span>`
      : m.deltaVsV1Ms === 0
        ? '<span class="delta-eq">0 ms vs v1</span>'
        : `<span class="delta-slow">+${m.deltaVsV1Ms} ms vs v1</span>`;
  const d5Badge = m.deltaVsV5Ms < 0 ? ` <span class="delta-good">(${m.deltaVsV5Ms} vs v5)</span>` : '';
  const modalMeta = {
    active: helpers.fmtMs(m.activeMs),
    frames: `${m.activeCapturedFrames} @ 30fps`,
    vsV5: `${m.deltaVsV5Ms} ms`,
    vsV1: `${m.deltaVsV1Ms} ms`,
    errors: String(m.errors),
    config: cfgName,
  };
  return {
    num: m.num,
    id: m.id,
    name: m.name,
    isStory: m.isStory,
    category: m.category,
    tagCls,
    tagLabel,
    searchText,
    cardCfgTitle,
    cardCfgText,
    cardFoot: `${m.durationSec.toFixed(2)}s · ${m.clipSizeMB.toFixed(2)} MB`,
    deltaHtml: `${d1Html}${d5Badge}`,
    modalMeta,
    replayCmd,
    clip: m.clip,
  };
}

function resolveV5Row(m, helpers) {
  const searchText = `${m.num} ${m.id} ${m.name} ${m.category} ${m.kindLabel}`.toLowerCase();
  const cls = m.deltaMs < 0 ? 'improved' : '';
  const dCls = m.deltaMs < 0 ? 'd-good' : 'd-eq';
  const dTxt =
    m.deltaMs < 0
      ? `${m.deltaMs} ms (${m.deltaFrames}f)`
      : m.deltaMs === 0
        ? '0 ms (0f)'
        : `+${m.deltaMs} ms (+${m.deltaFrames}f)`;
  return {
    num: String(m.num).padStart(2, '0'),
    id: m.id,
    name: m.name,
    isStory: m.isStory,
    searchText,
    tagHtml: helpers.tagHtml(m),
    activeMs: helpers.fmtMs(m.activeMs),
    activeFrames60: `${m.activeFrames60}f`,
    v1ActiveMs: helpers.fmtMs(m.v1ActiveMs),
    cls,
    dCls,
    dTxt,
    status: `${m.errors === 0 ? '0 err' : `${m.errors} err`} · ${m.persisted ? 'persisted' : 'unpersisted'}`,
  };
}

function resolveV1MissionView(m, helpers) {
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

const compareIdx = process.argv.indexOf('--compare-ref');
const compareRef = compareIdx !== -1 ? process.argv[compareIdx + 1] : null;

// --- 1. Verify v6b docs/missions.json against docs/index.html ---
{
  const v6bHtmlPath = path.join(repoRoot, 'docs', 'index.html');
  const v6bJsonPath = path.join(repoRoot, 'docs', 'missions.json');
  const helpers = loadHtmlHelpers(v6bHtmlPath, ['fmtMs', 'missionConfigName', 'missionReplayCmd', 'tagClass']);

  const rawBuf = fs.readFileSync(v6bJsonPath);
  const rawStr = rawBuf.toString('utf8');
  const gzBuf = zlib.gzipSync(rawBuf);
  const data = JSON.parse(rawStr);

  assert.equal(rawStr, JSON.stringify(data), 'docs/missions.json must be minified with no extra whitespace');
  assert.deepEqual(
    Object.keys(data),
    [
      'repoUrl',
      'releaseTag',
      'webActiveVideoReleaseUrl',
      'activeVideoReleaseUrl',
      'fullVideoReleaseUrl',
      'showcaseRun',
      'previousV5Run',
      'missions',
    ],
    'docs/missions.json must only contain the top-level keys used by docs/index.html',
  );
  assert.deepEqual(Object.keys(data.showcaseRun), ['viewerLink'], 'showcaseRun must contain only viewerLink');
  assert.deepEqual(Object.keys(data.previousV5Run), ['viewerLink'], 'previousV5Run must contain only viewerLink');
  assert.equal(data.missions.length, 40, 'Expected exactly 40 missions in docs/missions.json');

  const expectedKeys = [
    'num',
    'id',
    'name',
    'category',
    'isStory',
    'kindLabel',
    'sourceFile',
    'activeMs',
    'deltaVsV5Ms',
    'deltaVsV1Ms',
    'errors',
    'activeCapturedFrames',
    'durationSec',
    'clip',
    'clipSizeMB',
  ];
  const forbiddenKeys = ['v5ActiveMs', 'v1ActiveMs', 'persisted', 'frames', 'configName', 'replayCmd'];
  const seenIds = new Set();

  for (const m of data.missions) {
    seenIds.add(m.id);
    assert.deepEqual(Object.keys(m), expectedKeys, `Unexpected key set in docs/missions.json for ${m.id}`);
    for (const key of forbiddenKeys) {
      assert.equal(Object.hasOwn(m, key), false, `Mission ${m.id} should not contain unused or derivable key "${key}"`);
    }

    const view = resolveV6bMissionView(m, helpers);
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

  for (const hyphenId of ['deck-drop', 'zero-disengagement']) {
    assert.ok(seenIds.has(hyphenId), `Expected hyphenated mission ID "${hyphenId}" to be present`);
    const mission = data.missions.find((m) => m.id === hyphenId);
    assert.equal(
      helpers.missionReplayCmd(mission),
      `node harness_v2/run_mission_v2_9224.mjs --mission ${hyphenId} --tape <path/to/${hyphenId}_tape.json> --tag showcase_replay`,
    );
  }

  const customMission = {
    id: 'custom-test',
    name: 'base_name',
    configName: 'override_config_name',
    replayCmd: 'node custom_runner.mjs --mission custom-test',
  };
  assert.equal(helpers.missionConfigName(customMission), 'override_config_name', 'Explicit configName override must be preserved');
  assert.equal(helpers.missionReplayCmd(customMission), 'node custom_runner.mjs --mission custom-test', 'Explicit replayCmd override must be preserved');

  if (compareRef) {
    const baselineRaw = execFileSync('git', ['show', `${compareRef}:docs/missions.json`], { cwd: repoRoot });
    const baselineGz = zlib.gzipSync(baselineRaw);
    const baselineData = JSON.parse(baselineRaw.toString('utf8'));

    assert.equal(data.repoUrl, baselineData.repoUrl);
    assert.equal(data.releaseTag, baselineData.releaseTag);
    assert.equal(data.webActiveVideoReleaseUrl, baselineData.webActiveVideoReleaseUrl);
    assert.equal(data.activeVideoReleaseUrl, baselineData.activeVideoReleaseUrl);
    assert.equal(data.fullVideoReleaseUrl, baselineData.fullVideoReleaseUrl);
    assert.equal(data.showcaseRun.viewerLink, baselineData.showcaseRun.viewerLink);
    assert.equal(data.previousV5Run.viewerLink, baselineData.previousV5Run.viewerLink);
    assert.equal(data.missions.length, baselineData.missions.length);

    for (let i = 0; i < data.missions.length; i++) {
      assert.deepEqual(
        resolveV6bMissionView(data.missions[i], helpers),
        resolveV6bMissionView(baselineData.missions[i], helpers),
        `v6b runtime view mismatch for mission #${i + 1} (${data.missions[i].id})`,
      );
    }

    const rawSaved = baselineRaw.length - rawBuf.length;
    const gzSaved = baselineGz.length - gzBuf.length;
    console.log(`[v6b docs/missions.json] Baseline (${compareRef}): 40/40 missions byte-for-byte identical.`);
    console.log(`  Raw size:  ${baselineRaw.length} -> ${rawBuf.length} bytes (-${rawSaved} bytes, -${((rawSaved / baselineRaw.length) * 100).toFixed(1)}%)`);
    console.log(`  Gzip size: ${baselineGz.length} -> ${gzBuf.length} bytes (-${gzSaved} bytes, -${((gzSaved / baselineGz.length) * 100).toFixed(1)}%)`);
  } else {
    console.log(`Verified docs/missions.json: ${rawBuf.length} bytes raw, ${gzBuf.length} bytes gzip, 40/40 missions valid.`);
  }
}

// --- 2. Verify v5 archive docs/missions-v5.json against docs/archive/v5-402702.html ---
{
  const v5HtmlPath = path.join(repoRoot, 'docs', 'archive', 'v5-402702.html');
  const v5JsonPath = path.join(repoRoot, 'docs', 'missions-v5.json');
  const helpers = loadHtmlHelpers(v5HtmlPath, ['fmtMs', 'tagHtml']);

  const rawBuf = fs.readFileSync(v5JsonPath);
  const rawStr = rawBuf.toString('utf8');
  const gzBuf = zlib.gzipSync(rawBuf);
  const data = JSON.parse(rawStr);

  assert.equal(rawStr, JSON.stringify(data), 'docs/missions-v5.json must be minified with no extra whitespace');
  assert.deepEqual(Object.keys(data), ['missions'], 'docs/missions-v5.json must only contain the missions array used by docs/archive/v5-402702.html');
  assert.equal(data.missions.length, 40, 'Expected exactly 40 missions in docs/missions-v5.json');

  const expectedKeys = [
    'num',
    'id',
    'name',
    'category',
    'isStory',
    'kindLabel',
    'activeMs',
    'activeFrames60',
    'v1ActiveMs',
    'deltaMs',
    'deltaFrames',
    'errors',
    'persisted',
  ];
  const forbiddenKeys = ['sourceFile', 'configName', 'frames', 'v1ActiveFrames60', 'v1Clip'];

  for (const m of data.missions) {
    assert.deepEqual(Object.keys(m), expectedKeys, `Unexpected key set in docs/missions-v5.json for ${m.id}`);
    for (const key of forbiddenKeys) {
      assert.equal(Object.hasOwn(m, key), false, `Mission ${m.id} should not contain unused key "${key}"`);
    }
    const row = resolveV5Row(m, helpers);
    assert.ok(row.searchText.includes(m.id.toLowerCase()), `v5 search text missing id for ${m.id}`);
  }

  if (compareRef) {
    const baselineRaw = execFileSync('git', ['show', `${compareRef}:docs/missions-v5.json`], { cwd: repoRoot });
    const baselineGz = zlib.gzipSync(baselineRaw);
    const baselineData = JSON.parse(baselineRaw.toString('utf8'));
    assert.equal(data.missions.length, baselineData.missions.length);
    for (let i = 0; i < data.missions.length; i++) {
      assert.deepEqual(
        resolveV5Row(data.missions[i], helpers),
        resolveV5Row(baselineData.missions[i], helpers),
        `v5 runtime row mismatch for mission #${i + 1} (${data.missions[i].id})`,
      );
    }
    const rawSaved = baselineRaw.length - rawBuf.length;
    const gzSaved = baselineGz.length - gzBuf.length;
    console.log(`[v5 docs/missions-v5.json] Baseline (${compareRef}): 40/40 rows byte-for-byte identical.`);
    console.log(`  Raw size:  ${baselineRaw.length} -> ${rawBuf.length} bytes (-${rawSaved} bytes, -${((rawSaved / baselineRaw.length) * 100).toFixed(1)}%)`);
    console.log(`  Gzip size: ${baselineGz.length} -> ${gzBuf.length} bytes (-${gzSaved} bytes, -${((gzSaved / baselineGz.length) * 100).toFixed(1)}%)`);
  } else {
    console.log(`Verified docs/missions-v5.json: ${rawBuf.length} bytes raw, ${gzBuf.length} bytes gzip, 40/40 missions valid.`);
  }
}

// --- 3. Verify v1.0 archive docs/missions-v1.json against docs/archive/v1-404201.html ---
{
  const v1HtmlPath = path.join(repoRoot, 'docs', 'archive', 'v1-404201.html');
  const v1JsonPath = path.join(repoRoot, 'docs', 'missions-v1.json');
  const helpers = loadHtmlHelpers(v1HtmlPath, ['fmtMs', 'missionConfigName', 'missionReplayCmd', 'tagClass']);

  const rawBuf = fs.readFileSync(v1JsonPath);
  const rawStr = rawBuf.toString('utf8');
  const gzBuf = zlib.gzipSync(rawBuf);
  const data = JSON.parse(rawStr);

  assert.equal(rawStr, JSON.stringify(data), 'docs/missions-v1.json must be minified with no extra whitespace');
  assert.deepEqual(Object.keys(data.showcaseRun), ['viewerLink'], 'showcaseRun must contain only viewerLink');
  assert.deepEqual(Object.keys(data.bankedProdRun), ['viewerLink'], 'bankedProdRun must contain only viewerLink');
  assert.equal(data.missions.length, 40, 'Expected exactly 40 missions in docs/missions-v1.json');

  const forbiddenKeys = ['configKeys', 'prodActiveMs', 'frames'];
  const seenIds = new Set();

  for (const m of data.missions) {
    seenIds.add(m.id);
    for (const key of forbiddenKeys) {
      assert.equal(Object.hasOwn(m, key), false, `Mission ${m.id} should not contain unused key "${key}"`);
    }
    assert.equal(Object.hasOwn(m, 'configName'), false, `Mission ${m.id} has redundant configName`);
    assert.equal(Object.hasOwn(m, 'replayCmd'), false, `Mission ${m.id} has redundant replayCmd`);

    const view = resolveV1MissionView(m, helpers);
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

  for (const hyphenId of ['deck-drop', 'zero-disengagement']) {
    assert.ok(seenIds.has(hyphenId), `Expected hyphenated mission ID "${hyphenId}" to be present`);
    const mission = data.missions.find((m) => m.id === hyphenId);
    assert.equal(
      helpers.missionReplayCmd(mission),
      `node harness_v2/run_mission_v2_9224.mjs --mission ${hyphenId} --tape <path/to/${hyphenId}_tape.json> --tag showcase_replay`,
    );
  }

  const customMission = {
    id: 'custom-test',
    name: 'base_name',
    configName: 'override_config_name',
    replayCmd: 'node custom_runner.mjs --mission custom-test',
  };
  assert.equal(helpers.missionConfigName(customMission), 'override_config_name', 'Explicit configName override must be preserved');
  assert.equal(helpers.missionReplayCmd(customMission), 'node custom_runner.mjs --mission custom-test', 'Explicit replayCmd override must be preserved');

  if (compareRef) {
    const baselineRaw = execFileSync('git', ['show', `${compareRef}:docs/missions-v1.json`], { cwd: repoRoot });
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
      assert.deepEqual(
        resolveV1MissionView(data.missions[i], helpers),
        resolveV1MissionView(baselineData.missions[i], helpers),
        `v1 runtime view mismatch for mission #${i + 1} (${data.missions[i].id})`,
      );
    }

    const rawSaved = baselineRaw.length - rawBuf.length;
    const gzSaved = baselineGz.length - gzBuf.length;
    console.log(`[v1 docs/missions-v1.json] Baseline (${compareRef}): 40/40 missions byte-for-byte identical.`);
    console.log(`  Raw size:  ${baselineRaw.length} -> ${rawBuf.length} bytes (-${rawSaved} bytes, -${((rawSaved / baselineRaw.length) * 100).toFixed(1)}%)`);
    console.log(`  Gzip size: ${baselineGz.length} -> ${gzBuf.length} bytes (-${gzSaved} bytes, -${((gzSaved / baselineGz.length) * 100).toFixed(1)}%)`);
  } else {
    console.log(`Verified docs/missions-v1.json: ${rawBuf.length} bytes raw, ${gzBuf.length} bytes gzip, 40/40 missions valid.`);
  }
}
