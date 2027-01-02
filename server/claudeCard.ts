/**
 * Halo's card, as a page that Claude shows in a closed-off frame inside the chat. It can't fetch anything, so all
 * of it is here. It talks to Claude's app in the published way (MCP Apps, 2026-01-26), and only ever through it.
 */
const STYLE = `
  :root { color-scheme: light; --page: #fff; --ink: #0c0c0e; --dim: #5b5b63; --quiet: #e5e5ea; --danger: #c01b1b; --focus: #c2410c; }
  :root.dark { color-scheme: dark; --page: #1a1a1d; --ink: #fff; --dim: #b4b4bc; --quiet: #3a3a40; --danger: #ff9a92; --focus: #fb8332; }
  html { background: var(--page); -webkit-text-size-adjust: 100%; }
  body { margin: 0; color: var(--ink); font: 16px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
  main { padding: 18px; overflow-wrap: anywhere; }
  .from { margin: 0 0 6px; color: var(--dim); font-size: 13px; font-weight: 600; }
  h1 { margin: 0 0 8px; font-size: 20px; line-height: 1.25; letter-spacing: -.014em; }
  p { margin: 0 0 4px; }
  #said:not(:empty), #problem:not(:empty) { margin-top: 12px; font-weight: 600; }
  #problem { color: var(--danger); }
  .buttons { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
  button { flex: 1 1 130px; min-height: 48px; padding: 0 18px; border: 0; border-radius: 999px; font: inherit; font-weight: 600; cursor: pointer; background: var(--quiet); color: var(--ink); touch-action: manipulation; }
  button.main { background: #ea580c; color: #000; }
  button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  button:disabled { opacity: .5; cursor: default; }
  [hidden] { display: none; }`;

const SCRIPT = `
  const at = (id) => document.getElementById(id);
  const answers = new Map();
  let next = 1, id, key, title = '', canTell = false;
  const send = (message) => parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  const ask = (method, params) => new Promise((ok, no) => { answers.set(next, { ok, no }); send({ id: next++, method, params }); });
  const look = (context) => { if (context && context.theme) document.documentElement.classList.toggle('dark', context.theme === 'dark'); };

  function show(c) {
    title = c.title;
    at('title').textContent = c.title;
    at('lines').replaceChildren(...c.lines.map((line) => { const p = document.createElement('p'); p.textContent = line; return p; }));
    at('said').textContent = c.said;
    const waiting = c.state === 'waiting';
    at('problem').textContent = waiting && !key ? 'This Claude app didn’t pass on the card’s hidden code, so its buttons can’t work.' : '';
    at('confirm').textContent = c.confirm || ''; at('leave').textContent = c.leave || '';
    at('confirm').disabled = at('leave').disabled = false;
    at('buttons').hidden = !waiting || !key;
    at('retry').hidden = true;
  }
  /** Calls Halo through Claude's app. Halo's own refusals are shown as they are. */
  async function halo(name, args) {
    const r = await ask('tools/call', { name, arguments: args });
    if (r.isError) { const said = new Error(r.content[0].text); said.fromHalo = true; throw said; }
    return r.structuredContent;
  }
  async function open() {
    try { show(await halo('openCard', { card: id })); }
    catch (e) { at('problem').textContent = e.fromHalo ? e.message : at('problem').textContent || 'Halo didn’t answer.'; at('retry').hidden = false; }
  }
  async function press(confirm) {
    at('confirm').disabled = at('leave').disabled = true;
    at('problem').textContent = '';
    let c;
    try { c = await halo('settleCard', { card: id, key, confirm }); }
    catch (e) {
      at('problem').textContent = e.fromHalo ? e.message : 'Halo didn’t answer, so this may or may not be saved.';
      at('buttons').hidden = true;
      at('retry').hidden = false;
      return;
    }
    show(c);
    const pressed = c.state === 'confirmed' ? 'The person pressed Confirm on' : c.state === 'left' ? 'The person left as it is:' : 'Nothing was saved from';
    if (canTell) ask('ui/update-model-context', { content: [{ type: 'text', text: pressed + ' the Halo card "' + title + '". Halo says: ' + c.said }] }).catch(() => {});
  }

  addEventListener('message', ({ source, data }) => {
    if (source !== parent || !data || data.jsonrpc !== '2.0') return;
    if (data.method === 'ui/notifications/tool-result') {
      id = ((data.params || {}).structuredContent || {}).card;
      key = ((data.params || {})._meta || {})['halo/key'];
      if (id) open(); else at('problem').textContent = 'Halo couldn’t make this card. Ask Claude to try again.';
    } else if (data.method === 'ui/notifications/host-context-changed') look(data.params);
    else if (data.method && data.id !== undefined) send({ id: data.id, result: {} });
    else if (answers.has(data.id)) { const { ok, no } = answers.get(data.id); answers.delete(data.id); if (data.error) no(new Error(data.error.message)); else ok(data.result); }
  });
  at('confirm').onclick = () => press(true);
  at('leave').onclick = () => press(false);
  at('again').onclick = open;
  new ResizeObserver(() => send({ method: 'ui/notifications/size-changed', params: { height: Math.ceil(at('card').getBoundingClientRect().height) } })).observe(at('card'));
  ask('ui/initialize', { appInfo: { name: 'Halo card', version: '1.0.0' }, appCapabilities: {}, protocolVersion: '2026-01-26' }).then((r) => {
    look(r.hostContext);
    canTell = !!(r.hostCapabilities || {}).updateModelContext;
    send({ method: 'ui/notifications/initialized' });
  });`;

export const CARD_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Halo card</title><style>${STYLE}</style></head>
<body><main id="card"><p class="from">Halo</p><h1 id="title">Opening...</h1><div id="lines"></div><p id="said" role="status"></p><p id="problem" role="alert"></p>
<div id="buttons" class="buttons" hidden><button id="confirm" class="main" type="button"></button><button id="leave" type="button"></button></div>
<div id="retry" class="buttons" hidden><button id="again" type="button">Check again</button></div></main><script>${SCRIPT}</script></body></html>`;
