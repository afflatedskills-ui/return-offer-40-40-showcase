#!/usr/bin/env node
/**
 * depth3_bridge.mjs — Zero-focus-stealing CDP bridge to Second Chrome Profile
 *
 * Target Profile: /home/username/.config/google-chrome-canary-single (Default)
 * Account:        Garret Wymous (afflatedskills@gmail.com) Pro
 * CDP Port:       9229 (http://127.0.0.1:9229)
 *
 * SAFETY: Strictly refuses Port 9224 (reserved for showcase_40_full recording).
 * Uses Node native fetch + WebSocket (Node >= 22; tested on Node v26.15.1).
 * No API key required — uses the already signed-in Gemini Web UI.
 *
 * Usage:
 *   node depth3_bridge.mjs --mode ping
 *   node depth3_bridge.mjs --mode inspect
 *   node depth3_bridge.mjs --mode dispatch --prompt "..." [--surface task|chat] [--allow-chat] [--keep-open] [--new-tab] [--timeout-ms 180000]
 */

const FORBIDDEN_PORTS = new Set(['9224']);
const DEFAULT_PORT = process.env.DEPTH3_CDP_PORT || '9229';
const GEMINI_APP_URL = 'https://gemini.google.com/app';

function parseArgs(argv) {
  const args = { mode: 'ping', port: DEFAULT_PORT, surface: 'task', allowChat: false, keepOpen: false, newTab: false, prompt: '', timeoutMs: 180000, waitResponse: true };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode' && argv[i + 1]) args.mode = argv[++i];
    else if (a === '--port' && argv[i + 1]) args.port = argv[++i];
    else if (a === '--prompt' && argv[i + 1]) args.prompt = argv[++i];
    else if (a === '--surface' && argv[i + 1]) args.surface = argv[++i].toLowerCase();
    else if (a === '--allow-chat') args.allowChat = true;
    else if (a === '--keep-open') args.keepOpen = true;
    else if (a === '--new-tab') args.newTab = true;
    else if (a === '--timeout-ms' && argv[i + 1]) args.timeoutMs = Number(argv[++i]);
    else if (a === '--no-wait') args.waitResponse = false;
    else throw new Error(`Unknown or incomplete arg: ${a}`);
  }
  if (FORBIDDEN_PORTS.has(String(args.port))) {
    throw new Error(`REFUSED: Port ${args.port} is strictly forbidden (reserved for showcase_40_full).`);
  }
  if (args.mode === 'dispatch' && args.surface !== 'task' && !args.allowChat) {
    throw new Error(`REFUSED: Depth-3 dispatch requires --surface task (default). Pass --allow-chat only if you intentionally want Chat mode.`);
  }
  return args;
}

async function connectBrowserCDP(port) {
  const baseUrl = `http://127.0.0.1:${port}`;
  const ver = await (await fetch(`${baseUrl}/json/version`)).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  };
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  return { baseUrl, ver, ws, send };
}

async function waitForPageReady(send, sessionId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const r = await send(
      'Runtime.evaluate',
      {
        expression: `({
          ready: document.readyState,
          url: location.href,
          hasEditor: !!document.querySelector('[contenteditable="true"], textarea'),
          visibility: document.visibilityState
        })`,
        returnByValue: true
      },
      sessionId
    );
    const v = r?.result?.value;
    if (v && v.ready === 'complete' && v.hasEditor) return v;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Timed out waiting for Gemini editor to become ready.');
}

async function waitForGeminiResponse(send, sessionId, timeoutMs = 180000) {
  const start = Date.now();
  let lastText = '';
  let stableMs = 0;
  let sawGenerating = false;
  const pollMs = 1000;

  while (Date.now() - start < timeoutMs) {
    const r = await send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          const stopBtn = [...document.querySelectorAll('button')].find(b => {
            const a = (b.getAttribute('aria-label') || '').toLowerCase();
            return a.includes('stop') && !b.disabled;
          });
          const respNodes = [...document.querySelectorAll('model-response, message-content, .model-response-text, [data-message-author-role="model"]')];
          const text = respNodes.length > 0 ? (respNodes[respNodes.length - 1].innerText || '').trim() : '';
          return {
            generating: !!stopBtn,
            respCount: respNodes.length,
            text,
            textLen: text.length,
            url: location.href
          };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const v = r?.result?.value;
    if (v) {
      if (v.generating) sawGenerating = true;
      if (v.textLen > 0) {
        if (v.text === lastText && !v.generating) {
          stableMs += pollMs;
          if (stableMs >= 3000) {
            return { ok: true, response: v.text, elapsedMs: Date.now() - start, url: v.url, sawGenerating };
          }
        } else {
          lastText = v.text;
          stableMs = 0;
        }
      }
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return { ok: false, timedOut: true, response: lastText, elapsedMs: Date.now() - start, sawGenerating };
}

async function selectAndVerifySurface(send, sessionId, surface, timeoutMs = 8000) {
  const label = surface === 'task' ? 'Task' : 'Chat';
  const start = Date.now();
  let clicked = false;
  while (Date.now() - start < timeoutMs) {
    const r = await send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          const btns = [...document.querySelectorAll('button')];
          const target = btns.find(b => b.textContent?.trim() === ${JSON.stringify(label)});
          if (!target) return { found: false, selected: false };
          const parentSelected = target.parentElement?.classList?.contains('gem-segmented-button-selected') || false;
          const pressed = target.getAttribute('aria-pressed') === 'true' || target.getAttribute('aria-selected') === 'true' || parentSelected;
          return { found: true, selected: pressed, ariaPressed: target.getAttribute('aria-pressed'), parentSelected };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const v = r?.result?.value;
    if (v?.found && v?.selected) {
      return { ok: true, surface: label, clicked, verified: true, ariaPressed: v.ariaPressed, parentSelected: v.parentSelected };
    }
    if (v?.found && !clicked) {
      await send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const btns = [...document.querySelectorAll('button')];
            const target = btns.find(b => b.textContent?.trim() === ${JSON.stringify(label)});
            if (target) target.click();
          })()`,
          returnByValue: true
        },
        sessionId
      );
      clicked = true;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { ok: false, surface: label, clicked, verified: false };
}

async function main() {
  const args = parseArgs(process.argv);
  const { ver, ws, send } = await connectBrowserCDP(args.port);

  try {
    if (args.mode === 'ping') {
      const before = (await send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page').map((t) => t.url);
      const t0 = Date.now();
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', background: true });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const evalRes = await send(
        'Runtime.evaluate',
        { expression: 'document.readyState + " | " + location.href + " | " + document.visibilityState', returnByValue: true },
        sessionId
      );
      const pingMs = Date.now() - t0;
      await send('Target.closeTarget', { targetId });
      await new Promise((r) => setTimeout(r, 300));
      const after = (await send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page').map((t) => t.url);
      console.log(
        JSON.stringify(
          {
            ok: true,
            mode: 'ping',
            port: args.port,
            browser: ver.Browser,
            pingMs,
            evalValue: evalRes.result.value,
            beforePages: before,
            afterPages: after,
            cleanClose: before.length === after.length
          },
          null,
          2
        )
      );
      return;
    }

    if (args.mode === 'inspect') {
      const pages = (await send('Target.getTargets')).targetInfos
        .filter((t) => t.type === 'page')
        .map(({ targetId, title, url }) => ({ targetId, title, url }));
      console.log(JSON.stringify({ ok: true, mode: 'inspect', port: args.port, browser: ver.Browser, pages }, null, 2));
      return;
    }

    if (args.mode === 'dispatch') {
      if (!args.prompt) throw new Error('--prompt is required for --mode dispatch');
      let targetId;
      let created = false;
      const t0 = Date.now();
      const beforePages = (await send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page');
      const beforeIds = beforePages.map((t) => t.targetId);
      const existing = beforePages.filter((t) => t.url.startsWith('https://gemini.google.com/app'));
      if (args.newTab || existing.length === 0) {
        const res = await send('Target.createTarget', { url: GEMINI_APP_URL, background: true });
        targetId = res.targetId;
        created = true;
      } else {
        targetId = existing[0].targetId;
      }

      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const readyInfo = await waitForPageReady(send, sessionId);

      // Select and verify Task (or Chat) surface BEFORE inserting/submitting prompt
      const surfaceResult = await selectAndVerifySurface(send, sessionId, args.surface);
      const taskModeSelected = args.surface === 'task' && surfaceResult.ok && surfaceResult.verified;
      if (args.surface === 'task' && !taskModeSelected) {
        if (created && !args.keepOpen) {
          await send('Target.closeTarget', { targetId });
          await new Promise((r) => setTimeout(r, 300));
        }
        throw new Error(`REFUSED: Failed to verify Task mode is active in DOM before submit: ${JSON.stringify(surfaceResult)}`);
      }
      await new Promise((r) => setTimeout(r, 250));

      // Focus editor inside the background tab (does NOT steal OS window focus)
      const insertRes = await send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const ed = document.querySelector('[contenteditable="true"], textarea');
            if (!ed) return { ok: false, reason: 'no editor' };
            ed.focus();
            if (ed.tagName === 'TEXTAREA') {
              ed.value = ${JSON.stringify(args.prompt)};
              ed.dispatchEvent(new Event('input', { bubbles: true }));
            } else {
              document.execCommand('selectAll', false, null);
              document.execCommand('insertText', false, ${JSON.stringify(args.prompt)});
            }
            return { ok: true, length: (ed.innerText || ed.value || '').length };
          })()`,
          returnByValue: true
        },
        sessionId
      );

      // Click Send button or press Enter via Input.dispatchKeyEvent
      const sentRes = await send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const btn = [...document.querySelectorAll('button')].find(b => {
              const a = (b.getAttribute('aria-label') || '').toLowerCase();
              return a.includes('send') && !b.disabled;
            });
            if (btn) { btn.click(); return { ok: true, method: 'button', label: btn.getAttribute('aria-label') }; }
            return { ok: false, method: 'fallback-enter' };
          })()`,
          returnByValue: true
        },
        sessionId
      );

      if (!sentRes?.result?.value?.ok) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }, sessionId);
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }, sessionId);
      }

      await new Promise((r) => setTimeout(r, 1200));
      let responseInfo = null;
      if (args.waitResponse) {
        responseInfo = await waitForGeminiResponse(send, sessionId, args.timeoutMs);
      }
      const finalUrl = (await send('Runtime.evaluate', { expression: 'location.href', returnByValue: true }, sessionId))?.result?.value;

      let cleanClose = null;
      let afterCount = null;
      if (created && !args.keepOpen) {
        await send('Target.closeTarget', { targetId });
        await new Promise((r) => setTimeout(r, 300));
        const afterPages = (await send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page');
        afterCount = afterPages.length;
        const afterIds = afterPages.map((t) => t.targetId);
        cleanClose = !afterIds.includes(targetId) && afterIds.length === beforeIds.length;
      }

      console.log(
        JSON.stringify(
          {
            ok: responseInfo ? responseInfo.ok : true,
            mode: 'dispatch',
            port: args.port,
            targetId,
            created,
            keptOpen: !created || args.keepOpen,
            taskModeSelected,
            surfaceResult,
            beforeCount: beforeIds.length,
            afterCount,
            cleanClose,
            totalMs: Date.now() - t0,
            readyInfo,
            insertRes: insertRes?.result?.value,
            sentRes: sentRes?.result?.value,
            finalUrl,
            responseInfo
          },
          null,
          2
        )
      );
      return;
    }

    throw new Error(`Unsupported --mode: ${args.mode}`);
  } finally {
    ws.close();
  }
}

main().catch((err) => {
  console.error('depth3_bridge error:', err.message);
  process.exit(1);
});
