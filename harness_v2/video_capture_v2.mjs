// Companion module for Harness V2: 1:1 frame-locked WebGL + HUD video capture & ffmpeg encoding.
// Uses static ffmpeg with libass (drawtext is NOT compiled into this binary).
// SAFETY: Read-only on game physics; snapshots/restores display-mutated fields around g.display().

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const FFMPEG_BIN = '/home/username/.local/opt/minimax-design/resources/ffmpeg/ffmpeg';
export const DEFAULT_FPS = 60;
export const DEFAULT_WIDTH = 1280;
export const DEFAULT_HEIGHT = 720;

export async function checkWebGLParity(session) {
  return session.evaluate(`(() => {
    const g = globalThis[Symbol.for('rog-game')]?.();
    if (!g) return { error: 'no rog-game' };
    const gl = g.view.gl.getContext();
    const dom = g.view.gl.domElement;
    return {
      w: dom?.width ?? null,
      h: dom?.height ?? null,
      clientW: dom?.clientWidth ?? null,
      clientH: dom?.clientHeight ?? null,
      dpr: window.devicePixelRatio ?? null,
      floatRT: !!gl.getExtension('EXT_color_buffer_float'),
      clipControl: !!gl.getExtension('EXT_clip_control'),
      adapt: !!g.view?.uniforms?.adapt?.value,
      shadowSize: g.view?.sun?.shadow?.mapSize?.x ?? null,
    };
  })()`);
}

export async function renderFrameSafe(session) {
  return session.evaluate(`(() => {
    const V2 = window.__EXP_V2;
    if (V2 && typeof V2.renderFrame === 'function') {
      V2.renderFrame();
      const gl = V2.g?.view?.gl?.getContext?.();
      if (gl && typeof gl.finish === 'function') gl.finish();
      return { rendered: true, via: 'V2.renderFrame' };
    }
    const g = globalThis[Symbol.for('rog-game')]?.();
    if (!g) return { rendered: false, error: 'no rog-game' };
    const UK = 1 / 60;
    const r = g.runner;
    const i = g.driving;
    const c = g.controls;
    const he = i?.active;
    const ge = g.inOpening ? g.opening.camera(g.view.camera) : g.active?.camera(g.view.camera);
    g.view.uniforms.focus.value = ge ? g.view.camera.focus : 0;
    let be = r.firstPerson && !ge && !g.locked && !g.viewer;
    if (!ge) {
      if (he) i.camera(g.view.camera, UK, he);
      else if (g.railway?.aboard) g.railway.camera(g.view.camera, UK);
      else be = r.camera(g.view.camera, UK, be);
    }
    g.view.uniforms.speed.value = Math.max(0, (Math.abs(he?.speed ?? 0) - 9) / 32);
    g.world?.update(r.position, g.time);
    g.marina?.update(r.position, g.time);
    if (be && he) i.cockpit.render(g.view, he, g.time);
    else if (be) g.view.render(g.railway?.aboard ? g.railway.passenger : r.model);
    else g.view.render();
    const savedStunt = i?.stuntLanding;
    const savedControls = {
      choosing: c?.choosing,
      tape: c?.tape,
      useAct: c?.useAct,
      dialogue: c?.dialogue,
      actionOnly: c?.actionOnly,
    };
    try {
      g.display(UK, be, !!ge);
    } finally {
      if (i) i.stuntLanding = savedStunt;
      if (c) {
        c.choosing = savedControls.choosing;
        c.tape = savedControls.tape;
        c.useAct = savedControls.useAct;
        c.dialogue = savedControls.dialogue;
        c.actionOnly = savedControls.actionOnly;
      }
    }
    const gl = g.view?.gl?.getContext?.();
    if (gl && typeof gl.finish === 'function') gl.finish();
    return { rendered: true, via: 'fallback_display' };
  })()`);
}

export async function captureFrameJpeg(session, framesDir, frameIndex, { quality = 92, renderFirst = true } = {}) {
  // M-009 guard: always flush a live 3D WebGL frame before Page.captureScreenshot unless caller already rendered.
  if (renderFirst) {
    await renderFrameSafe(session);
  }
  const res = await session.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality,
    fromSurface: true,
  }, 30000);
  const name = `f_${String(frameIndex).padStart(5, '0')}.jpg`;
  const outPath = path.join(framesDir, name);
  fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'));
  return outPath;
}

export async function checkWebGLCanvasHash(session) {
  // Samples a small 8x8 grid inside the upper 75% of the WebGL canvas (excluding the bottom HUD strip).
  return session.evaluate(`(() => {
    const g = globalThis[Symbol.for('rog-game')]?.();
    const gl = g?.view?.gl?.getContext?.();
    if (!gl) return { error: 'no webgl context' };
    const w = gl.drawingBufferWidth || 0;
    const h = gl.drawingBufferHeight || 0;
    if (!w || !h) return { error: 'empty drawing buffer', w, h };
    const px = new Uint8Array(4);
    let hash = 2166136261 >>> 0;
    for (let gy = 0; gy < 8; gy++) {
      const y = Math.floor(h * (0.30 + gy * 0.08));
      for (let gx = 0; gx < 8; gx++) {
        const x = Math.floor(w * (0.10 + gx * 0.11));
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        for (let k = 0; k < 4; k++) {
          hash ^= px[k];
          hash = Math.imul(hash, 16777619) >>> 0;
        }
      }
    }
    return { w, h, hash: hash.toString(16).padStart(8, '0') };
  })()`);
}

function fmtAssTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s - h * 3600 - m * 60;
  const cs = Math.floor(rem * 100 + 1e-6);
  const whole = Math.floor(cs / 100);
  const frac = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(frac).padStart(2, '0')}`;
}

export function generateHudAss(rows, outAssPath, { fps = DEFAULT_FPS, width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT, actOffsetMs = null } = {}) {
  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: HUD,DejaVu Sans Mono,19,&H00FFFFFF,&H000000FF,&H00000000,&H99000000,1,0,0,0,100,100,0,0,3,2,0,2,14,14,12,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  // Align F:0001 accurately with frame 1's activeMs (removes pre-phase 1-frame offset such as 33.33ms -> 16.67ms).
  const frameMs = 1000 / fps;
  const baseActOffset = typeof actOffsetMs === 'number'
    ? actOffsetMs
    : (rows.length > 0 && typeof rows[0].activeMs === 'number' && (rows[0].f ?? 1) === 1
      ? rows[0].activeMs - frameMs
      : 0);

  const events = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const t0 = fmtAssTime(i / fps);
    const t1 = fmtAssTime((i + 1) / fps);
    const fStr = String(r.f ?? (i + 1)).padStart(4, '0');
    const ph = r.ph ?? r.phase ?? '-';
    const act = typeof r.activeMs === 'number'
      ? (r.activeMs - baseActOffset).toFixed(2)
      : String(r.activeMs ?? '-');
    const isDriving = r.car != null || r.driving === true;
    const inp = r.in || {};
    const accNum = typeof inp.accelerate === 'number' ? inp.accelerate : 0;
    const brkNum = typeof inp.brake === 'number' ? inp.brake : 0;
    const sideNum = typeof inp.side === 'number' ? inp.side : 0;
    const fwdNum = typeof inp.forward === 'number' ? inp.forward : 0;
    const hasHeld = Array.isArray(inp.held) && inp.held.length > 0;
    const padParts = [];
    if (accNum > 0.05) padParts.push('RT');
    if (brkNum > 0.05) padParts.push('LT');
    if (sideNum < -0.05) padParts.push('L');
    else if (sideNum > 0.05) padParts.push('R');
    if (fwdNum > 0.05) padParts.push('FWD');
    else if (fwdNum < -0.05) padParts.push('REV');
    if (inp.space) padParts.push('SPC');
    if (inp.sprint) padParts.push('SPR');
    let inputTag;
    if (hasHeld && padParts.length) {
      inputTag = `held:${inp.held.join('+')}+pad:${padParts.join('+')}`;
    } else if (hasHeld) {
      inputTag = `held:${inp.held.join('+')}`;
    } else if (padParts.length) {
      inputTag = `pad:${padParts.join('+')}`;
    } else {
      inputTag = 'held:none(analog)';
    }

    let line;
    if (isDriving) {
      const carSpd = r.car && typeof r.car.speed === 'number'
        ? r.car.speed.toFixed(2)
        : (typeof r.spd === 'number' ? r.spd.toFixed(2) : '-');
      const offRoad = r.offRoad === true ? '1' : (r.offRoad === false ? '0' : (r.car?.offRoad ? '1' : '0'));
      const side = typeof inp.side === 'number' ? inp.side.toFixed(3) : '0.000';
      const acc = typeof inp.accelerate === 'number' ? inp.accelerate.toFixed(2) : '0.00';
      const brk = typeof inp.brake === 'number' ? inp.brake.toFixed(2) : '0.00';
      line = `F:${fStr} | ph:${ph} | act:${act}ms | spd:${carSpd} | offRoad:${offRoad} | side:${side} | acc:${acc} | brk:${brk} | ${inputTag}`;
    } else {
      const runnerSpd = typeof r.spd === 'number'
        ? r.spd.toFixed(2)
        : (typeof r.vx === 'number' && typeof r.vz === 'number'
          ? Math.hypot(r.vx, r.vz).toFixed(2)
          : '-');
      const yaw = typeof r.yaw === 'number' ? r.yaw.toFixed(3) : '-';
      line = `F:${fStr} | ph:${ph} | act:${act}ms | spd:${runnerSpd} | yaw:${yaw} | ${inputTag}`;
    }
    events.push(`Dialogue: 0,${t0},${t1},HUD,,0,0,0,,${line}`);
  }

  fs.mkdirSync(path.dirname(outAssPath), { recursive: true });
  fs.writeFileSync(outAssPath, header.concat(events).join('\n') + '\n', 'utf8');
  return outAssPath;
}

export function encodeVideoPair({
  framesDir,
  assPath,
  rawOutPath,
  hudOutPath,
  fps = DEFAULT_FPS,
  ffmpegBin = FFMPEG_BIN,
  pattern = 'f_%05d.jpg',
}) {
  const inputPattern = path.join(framesDir, pattern);
  fs.mkdirSync(path.dirname(rawOutPath), { recursive: true });
  fs.mkdirSync(path.dirname(hudOutPath), { recursive: true });

  const rawArgs = [
    '-y',
    '-framerate', String(fps),
    '-start_number', '1',
    '-i', inputPattern,
    '-c:v', 'libx264',
    '-preset', 'fast',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    rawOutPath,
  ];
  const rawRes = spawnSync(ffmpegBin, rawArgs, { encoding: 'utf8' });
  if (rawRes.status !== 0) {
    throw new Error(`ffmpeg raw encode failed (exit ${rawRes.status}): ${rawRes.stderr?.slice(-800)}`);
  }

  // Escape colon/backslash/quote in ass path for libass filter
  const escAss = assPath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const hudArgs = [
    '-y',
    '-framerate', String(fps),
    '-start_number', '1',
    '-i', inputPattern,
    '-vf', `ass='${escAss}'`,
    '-c:v', 'libx264',
    '-preset', 'fast',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    hudOutPath,
  ];
  const hudRes = spawnSync(ffmpegBin, hudArgs, { encoding: 'utf8' });
  if (hudRes.status !== 0) {
    throw new Error(`ffmpeg hud encode failed (exit ${hudRes.status}): ${hudRes.stderr?.slice(-800)}`);
  }

  const rawStat = fs.statSync(rawOutPath);
  const hudStat = fs.statSync(hudOutPath);
  return {
    rawOutPath,
    rawBytes: rawStat.size,
    hudOutPath,
    hudBytes: hudStat.size,
    ffmpegBin,
  };
}
