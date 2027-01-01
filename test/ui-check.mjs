// Headless UI check with Chrome/Edge via CDP (no dependencies).
// node test/ui-check.mjs [outDir]   env: PART=1|2|3|4|5 (run one part, all can run in parallel), DATA_DIR (optional real data, served at /data), BROWSER
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'sbc-ui'));
fs.mkdirSync(OUT, { recursive: true });
const BROWSER = process.env.BROWSER || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, cond, info) => { results.push({ name, ok: !!cond, info }); console.log(cond ? 'ok  ' : 'FAIL', name, info !== undefined ? JSON.stringify(info) : ''); };

// --- static server
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = u.startsWith('/data/') && process.env.DATA_DIR ? path.join(process.env.DATA_DIR, u.slice(6)) : path.join(ROOT, u);
  if (!f.startsWith(ROOT) && !(process.env.DATA_DIR && f.startsWith(path.resolve(process.env.DATA_DIR)))) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(f)] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type + '; charset=utf-8' });
    res.end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// --- browser
const PART = process.env.PART || '';
const port = 9400 + (Number(PART) || 0) * 150 + Math.floor(Math.random() * 150);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-prof-'));
const proc = spawn(BROWSER, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });
let wsUrl;
for (let i = 0; i < 50 && !wsUrl; i++) {
  await sleep(200);
  try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch {}
}
if (!wsUrl) throw new Error('browser did not start');
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '));
  if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
});
const send = (method, params = {}) => new Promise((r, j) => {
  const i = ++id;
  pending.set(i, (m) => (m.error ? j(new Error(method + ': ' + m.error.message)) : r(m.result)));
  ws.send(JSON.stringify({ id: i, method, params }));
});
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
};
const viewport = (w, h, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
const drag = async (x1, y1, x2, y2) => {
  await mouse('mouseMoved', x1, y1);
  await mouse('mousePressed', x1, y1);
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', x1 + ((x2 - x1) * i) / 8, y1 + ((y2 - y1) * i) / 8);
  await mouse('mouseReleased', x2, y2);
  await sleep(100);
};
const click = async (x, y) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await sleep(150); };
const ED = `document.querySelector('[data-sbc-editor]')?.shadowRoot`;
const CARD = `document.querySelector('schedule-bars-card').shadowRoot`;
const rectOf = (root, sel) => evalJs(`(() => { const e = ${root}.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
const ONE = `document.querySelector('schedule-bars-plan-card').shadowRoot`;
// change the plan sbc-demo2 like another device would do
const edit = (start, stop) => evalJs(`(async () => {
  const it = (await window.__hass.callWS({ type: 'scheduler' })).find((x) => x.schedule_id === 'bb22');
  const slots = it.timeslots.map((s, i) => (i === 0 ? { ...s, start: '${start}', stop: '${stop}' } : i === 1 ? { ...s, start: '${stop}' } : s));
  await window.__hass.callService('scheduler', 'edit', { entity_id: it.entity_id, timeslots: slots });
})()`);
const left = () => evalJs(`Math.round(parseFloat(${ONE}.querySelector('.tk .b').style.left) * 14.4)`);
const stored = () => evalJs(`(async () => { window.__delay = 0; return JSON.stringify((await window.__hass.callWS({ type: 'scheduler' })).filter((x) => x.tags.includes('sbc-demo2')).map((x) => [x.start_date ? 'skip' : '', ...x.timeslots.map((s) => s.start.slice(0, 5))].join(' ')).sort()); })()`);
const press = (root, i) => `[...${root}.querySelectorAll('.tk .b')][${i}].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`;
const colY = (r, min) => r.y + (min / 1440) * r.h;

await send('Page.enable');
await send('Runtime.enable');

async function open(query) {
  try { await evalJs('window.__oldPage = true'); } catch {}
  await send('Page.navigate', { url: `${base}/test/preview.html?${query}` });
  await sleep(300);
  for (let i = 0; i < 50; i++) {
    try { if (await evalJs(`!window.__oldPage && document.readyState === 'complete' && !!document.querySelector('schedule-bars-card')?.shadowRoot?.querySelector('ha-card, .plan, .empty')`)) break; } catch {}
    await sleep(100);
  }
  await sleep(300);
  await evalJs('window.confirm = () => true; window.alert = () => {};');
}

try {
  let calls, col, days;
  if (!PART || PART === '1') {
  // ---------- overview (demo data)
  await viewport(520, 900);
  await open('lang=de');
  const n = await evalJs(`${CARD}.querySelectorAll('.plan').length`);
  check('overview shows 4 demo plans', n === 4, n);
  const rows = await evalJs(`[...${CARD}.querySelectorAll('.plan')].map(p => [p.querySelector('.pn').textContent, [...p.querySelectorAll('.tl')].map(x=>x.textContent).join('/')])`);
  check('modes detected (Coffee week, Garden daily)', JSON.stringify(rows).includes('["Coffee","Mo–Fr/Sa–So"]') && JSON.stringify(rows).includes('["Garden","Täglich"]'), rows);
  await shot('01-overview');

  // ---------- toggle
  await evalJs(`${CARD}.querySelectorAll('.plan')[2].querySelector('input[data-tg]').click()`);
  await sleep(200);
  calls = await evalJs('window.__calls');
  check('toggle calls switch service', calls.some((c) => c.domain === 'switch'), calls.at(-1));

  // ---------- open editor on Coffee
  await evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='Coffee').querySelector('.pn').click()`);
  await sleep(300);
  check('editor opened', await evalJs(`!!${ED}`));
  await shot('02-editor');
  col = await rectOf(ED, '.col[data-col="0"]');
  check('two columns in week mode', (await evalJs(`${ED}.querySelectorAll('.col').length`)) === 2);

  // create bar 12:00 -> 14:00 by dragging
  await drag(col.x + col.w / 2, colY(col, 12 * 60 + 3), col.x + col.w / 2, colY(col, 14 * 60));
  days = await evalJs('window.__card._editor.plan.days');
  check('drag creates bar 12:00-14:00 on Mon..Fri', JSON.stringify(days[0]) === JSON.stringify([{ s: 360, e: 450 }, { s: 720, e: 840 }]) && JSON.stringify(days[4]) === JSON.stringify(days[0]), days[0]);
  check('weekend untouched', JSON.stringify(days[5]) === JSON.stringify([{ s: 480, e: 600 }]), days[5]);

  // move bar 12-14 by +1h
  await drag(col.x + col.w / 2, colY(col, 13 * 60), col.x + col.w / 2, colY(col, 14 * 60));
  days = await evalJs('window.__card._editor.plan.days');
  check('move bar to 13:00-15:00', days[0][1] && days[0][1].s === 780 && days[0][1].e === 900, days[0][1]);

  // resize bottom edge of first bar (06:00-07:30) to 08:00
  await drag(col.x + col.w / 2, colY(col, 450) - 2, col.x + col.w / 2, colY(col, 480));
  days = await evalJs('window.__card._editor.plan.days');
  check('resize end to 08:00', days[0][0].e === 480, days[0][0]);

  // cannot overlap: drag first bar end into the second bar
  await drag(col.x + col.w / 2, colY(col, 480) - 2, col.x + col.w / 2, colY(col, 1000));
  days = await evalJs('window.__card._editor.plan.days');
  check('resize is clamped at next bar', days[0][0].e === 780, days[0][0]);

  // click selects -> panel with times
  await click(col.x + col.w / 2, colY(col, 840));
  const pv = await evalJs(`[${ED}.getElementById('ps')?.value, ${ED}.getElementById('pe')?.value]`);
  check('tap opens panel with times', pv[0] === '13:00' && pv[1] === '15:00', pv);
  await sleep(600);
  await shot('03-selected');
  const pr = await evalJs(`(() => { const p=${ED}.querySelector('.panel').getBoundingClientRect(); const b=${ED}.querySelector('.body').getBoundingClientRect(); return [Math.round(p.bottom), Math.round(b.bottom)]; })()`);
  check('tap on a bar scrolls its details into view', pr[0] <= pr[1] + 1, pr);

  // panel time edit
  await evalJs(`(() => { const r=${ED}; r.getElementById('pe').value='16:30'; r.getElementById('pe').dispatchEvent(new Event('change')); })()`);
  days = await evalJs('window.__card._editor.plan.days');
  check('panel edit sets end 16:30', days[0][1].e === 990, days[0][1]);

  // turn the selected bar into a point with own actions
  await evalJs(`${ED}.querySelector('#pkind button[data-k="p"]').click()`);
  let b1 = await evalJs('window.__card._editor.plan.days[0][1]');
  check('bar -> point', b1.pt === true && b1.s === 780 && b1.e === 781, b1);
  check('point shows single time input', await evalJs(`!!${ED}.getElementById('ps') && !${ED}.getElementById('pe')`));
  await evalJs(`(() => { const c=${ED}.getElementById('pown'); c.checked=true; c.dispatchEvent(new Event('change')); })()`);
  await evalJs(`(() => { const i=${ED}.getElementById('padd'); i.value='cover.kitchen_blind'; i.dispatchEvent(new Event('input')); })()`);
  await evalJs(`(() => { const s=${ED}.querySelector('#pdevs select[data-s="1:start"]'); s.value='position'; s.dispatchEvent(new Event('change')); const v=${ED}.querySelector('#pdevs input[data-v="1:start"]'); v.value='30'; v.dispatchEvent(new Event('change')); })()`);
  b1 = await evalJs('window.__card._editor.plan.days[0][1]');
  check('point own actions: coffee on + blind 30', JSON.stringify(b1.custom && b1.custom.start) === JSON.stringify([{ service: 'switch.turn_on', entity_id: 'switch.coffee_machine', service_data: {} }, { service: 'cover.set_cover_position', entity_id: 'cover.kitchen_blind', service_data: { position: 30 } }]), b1.custom);
  check('own actions copied to Tue..Fri', JSON.stringify((await evalJs('window.__card._editor.plan.days[3][1]')).custom) === JSON.stringify(b1.custom));
  await shot('03b-point-own-actions');
  // back to range, own actions off
  await evalJs(`${ED}.querySelector('#pkind button[data-k="r"]').click()`);
  await evalJs(`(() => { const c=${ED}.getElementById('pown'); c.checked=false; c.dispatchEvent(new Event('change')); })()`);
  b1 = await evalJs('window.__card._editor.plan.days[0][1]');
  check('point -> range 1h, own actions removed', !b1.pt && b1.e === 840 && !b1.custom, b1);
  await evalJs(`(() => { const r=${ED}; r.getElementById('pe').value='16:30'; r.getElementById('pe').dispatchEvent(new Event('change')); })()`);

  // add device with datalist input
  await evalJs(`(() => { const i=${ED}.getElementById('add'); i.value='cover.kitchen_blind'; i.dispatchEvent(new Event('input')); })()`);
  let devs = await evalJs('window.__card._editor.plan.devices');
  check('device added with defaults', devs.length === 2 && devs[1].start?.type === 'open' && devs[1].end?.type === 'close', devs[1]);
  // change start action to position 60
  await evalJs(`(() => { const s=${ED}.querySelector('select[data-s="1:start"]'); s.value='position'; s.dispatchEvent(new Event('change')); const v=${ED}.querySelector('input[data-v="1:start"]'); v.value='60'; v.dispatchEvent(new Event('change')); })()`);
  devs = await evalJs('window.__card._editor.plan.devices');
  check('cover action position 60', devs[1].start.type === 'position' && String(devs[1].start.value) === '60', devs[1]);
  await shot('04-devices');

  // switch to daily (confirm auto-accepted)
  await evalJs(`${ED}.querySelector('#mode button[data-m="daily"]').click()`);
  await sleep(200);
  days = await evalJs('window.__card._editor.plan.days');
  check('mode daily copies Monday to all days', days.every((d) => JSON.stringify(d) === JSON.stringify(days[0])), days[6]);
  check('one column in daily mode', (await evalJs(`${ED}.querySelectorAll('.col').length`)) === 1);

  // save
  await evalJs(`window.__calls.length = 0; ${ED}.getElementById('save').click()`);
  await sleep(600);
  calls = await evalJs('window.__calls');
  check('save: edit first schedule, remove second', calls.filter((c) => c.service === 'edit').length === 1 && calls.filter((c) => c.service === 'remove').length === 1, calls.map((c) => c.service));
  const ed = calls.find((c) => c.service === 'edit');
  check('saved weekdays daily + position action', ed && JSON.stringify(ed.data.weekdays) === '["daily"]' && JSON.stringify(ed.data.timeslots).includes('"position":60'), ed && ed.data.timeslots);
  check('editor closed after save', !(await evalJs(`!!${ED}`)));
  const rows2 = await evalJs(`[...${CARD}.querySelectorAll('.plan')].map(p => [p.querySelector('.pn').textContent, [...p.querySelectorAll('.tl')].map(x=>x.textContent).join('/')])`);
  check('overview reloaded: Coffee now daily', JSON.stringify(rows2).includes('["Coffee","Täglich"]'), rows2);

  // ---------- new plan
  await evalJs(`${CARD}.getElementById('new').click()`);
  await sleep(300);
  col = await rectOf(ED, '.col[data-col="0"]');
  await evalJs(`${ED}.getElementById('save').click()`);
  check('validation: no bars', (await evalJs(`${ED}.getElementById('err').textContent`)).length > 0);
  await click(col.x + col.w / 2, colY(col, 9 * 60 + 5));
  days = await evalJs('window.__card._editor.plan.days');
  check('tap on empty creates 1h bar', days[0][0] && days[0][0].s === 540 && days[0][0].e === 600, days[0]);
  await evalJs(`window.__calls.length = 0; ${ED}.getElementById('save').click()`);
  await sleep(200);
  check('validation: no devices', (await evalJs(`${ED}.getElementById('err').textContent`)).includes('Gerät'));
  await evalJs(`(() => { const r=${ED}; r.getElementById('name').value='Neu'; r.getElementById('name').dispatchEvent(new Event('input')); const i=r.getElementById('add'); i.value='switch.garden_pump'; i.dispatchEvent(new Event('input')); r.getElementById('save').click(); })()`);
  await sleep(600);
  calls = await evalJs('window.__calls');
  const add = calls.find((c) => c.service === 'add');
  check('new plan: scheduler.add with tag + name', add && add.data.name === 'Neu' && add.data.tags[0].startsWith('sbc-'), add && add.data);

  // ---------- mobile + dark screenshots
  await viewport(390, 844, true);
  await open('lang=de&dark=1');
  await shot('05-overview-mobile-dark');
  await evalJs(`${CARD}.querySelector('.plan .pn').click()`);
  await sleep(300);
  await shot('06-editor-mobile-dark');
  const overflow = await evalJs(`(() => { const d=${ED}.querySelector('.dlg'); return d.scrollWidth - d.clientWidth; })()`);
  check('mobile editor has no horizontal overflow', overflow <= 1, overflow);

  // desktop editor with devices
  await viewport(1100, 900);
  await open('lang=de');
  await evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='Evening light').click()`);
  await sleep(300);
  await evalJs(`(${ED}).querySelector('.body').scrollTop = 1e4`);
  await shot('06b-editor-desktop-devices');
  await evalJs(`(${ED}).getElementById('cancel').click()`);
  await evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='Kitchen blind').click()`);
  await sleep(300);
  check('points plan opens', await evalJs(`(${ED}).querySelectorAll('.bar.pt').length`) === 3);
  await shot('06d-editor-desktop-points');
  await viewport(390, 844, true);
  await evalJs(`(${ED}).querySelector('.body').scrollTop = 1e4`);
  await sleep(200);
  await shot('06c-editor-mobile-devices');
  const rmOk = await evalJs(`[...${ED}.querySelectorAll('.devs .rm')].every((b, i) => Math.abs(b.getBoundingClientRect().top - ${ED}.querySelectorAll('.devs .dn')[i].getBoundingClientRect().top) < 12)`);
  check('mobile: remove button next to device name', rmOk);
  check('no icon without a drawing in the demo', !(await evalJs('window.__missingIcons')), await evalJs('window.__missingIcons'));

  // per-card filter: entities pattern + tags
  await viewport(520, 900);
  await open('lang=de&entities=cover.*');
  const fl = await evalJs(`[...${CARD}.querySelectorAll('.plan .pn')].map(x => x.textContent)`);
  check('entities=cover.* shows only blind plans', JSON.stringify(fl) === '["Evening light","Kitchen blind"]', fl);
  await evalJs(`${CARD}.getElementById('new').click()`);
  await sleep(300);
  await evalJs(`(${ED}).getElementById('add').scrollIntoView({ block: 'center' })`);
  const ai = await rectOf(ED, '#add');
  await click(ai.x + 20, ai.y + ai.h / 2);
  await sleep(700);
  const dl = await evalJs(`[...(${ED}).querySelectorAll('.sug [data-e]')].map(o => o.dataset.e)`);
  check('device picker limited to cover.*', JSON.stringify(dl) === '["cover.kitchen_blind"]', dl);
  // real tap on a suggestion adds the device (no datalist, works in mobile apps)
  const so = await rectOf(ED, '.sug [data-e]');
  await click(so.x + so.w / 2, so.y + so.h / 2);
  await sleep(200);
  const added = await evalJs(`[...(${ED}).querySelectorAll('.devs .dn small')].map(x => x.textContent)`);
  check('tap on suggestion adds device', JSON.stringify(added) === '["cover.kitchen_blind"]', added);
  await shot('09-picker');
  await viewport(390, 844, true);
  await open('lang=de');
  await evalJs(`(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => q.includes('coarse') ? { matches: true } : mm(q); })()`);
  await evalJs(`${CARD}.getElementById('new').click()`);
  await sleep(300);
  await evalJs(`(${ED}).querySelector('.body').scrollTop = 1e4`);
  await sleep(100);
  const mi = await rectOf(ED, '#add');
  await click(mi.x + 20, mi.y + mi.h / 2);
  await sleep(200);
  check('mobile: suggestion list shows all devices', (await evalJs(`(${ED}).querySelectorAll('.sug [data-e]').length`)) >= 4);
  await sleep(600);
  const vis = await evalJs(`(() => { const r=${ED}; const s=r.querySelector('.sug').getBoundingClientRect(); const b=r.querySelector('.body').getBoundingClientRect(); return [Math.round(s.top), Math.round(s.bottom), Math.round(b.top), Math.round(b.bottom)]; })()`);
  check('mobile: list scrolled fully into view', vis[0] >= vis[2] && vis[1] <= vis[3] + 1, vis);
  check('touch: first tap opens list without keyboard', (await evalJs(`(${ED}).getElementById('add').inputMode`)) === 'none');
  const mi2 = await rectOf(ED, '#add');
  await click(mi2.x + 20, mi2.y + mi2.h / 2);
  await sleep(300);
  const kb = await evalJs(`(() => { const r=${ED}; return [r.getElementById('add').inputMode, r.activeElement && r.activeElement.id, !r.querySelector('.sug').hidden]; })()`);
  check('touch: second tap opens keyboard, list stays', JSON.stringify(kb) === '["text","add",true]', kb);
  await evalJs(`(${ED}).querySelector('.body').scrollTop = 1e4`);
  await sleep(100);
  await shot('09b-picker-mobile');
  await viewport(520, 900);
  await open('lang=de&tags=Garten');
  check('tags=Garten: no plans yet', (await evalJs(`${CARD}.querySelectorAll('.plan').length`)) === 0);
  await evalJs(`${CARD}.getElementById('new').click()`);
  await sleep(300);
  col = await rectOf(ED, '.col[data-col="0"]');
  await click(col.x + col.w / 2, colY(col, 600));
  await evalJs(`(() => { const r=${ED}; const i=r.getElementById('add'); i.value='switch.garden_pump'; i.dispatchEvent(new Event('input')); window.__calls.length=0; r.getElementById('save').click(); })()`);
  await sleep(600);
  const ta = (await evalJs('window.__calls')).find((c) => c.service === 'add');
  check('new plan gets card tag', ta && ta.data.tags.includes('Garten'), ta && ta.data.tags);
  check('tags=Garten: new plan shown', (await evalJs(`${CARD}.querySelectorAll('.plan').length`)) === 1);

  // domains filter
  await open('lang=de&domains=cover');
  const fd = await evalJs(`[...${CARD}.querySelectorAll('.plan .pn')].map(x => x.textContent)`);
  check('domains=cover shows only blind plans', JSON.stringify(fd) === '["Evening light","Kitchen blind"]', fd);

  // visual config editor (ha-form stubbed)
  const ce = await evalJs(`(() => {
    if (!customElements.get('ha-form')) customElements.define('ha-form', class extends HTMLElement {});
    const el = customElements.get('schedule-bars-card').getConfigElement();
    document.body.appendChild(el);
    el.setConfig({ type: 'custom:schedule-bars-card', snap: 15 });
    el.hass = window.__card._hass;
    const f = el.querySelector('ha-form');
    let out = null;
    el.addEventListener('config-changed', (e) => { out = e.detail.config; });
    f.dispatchEvent(new CustomEvent('value-changed', { detail: { value: Object.assign({}, f.data, { title: 'Rollos', entities: ['switch.garden_pump'], domains: ['cover'], tags: [], snap: '30', show_add: true }) } }));
    const first = out;
    f.dispatchEvent(new CustomEvent('value-changed', { detail: { value: Object.assign({}, f.data, { tags: ['Garten', ''] }) } }));
    el.setConfig(out); // HA echoes the cleaned config back
    const keep = JSON.stringify(f.data.tags) + JSON.stringify(out.tags);
    el.remove();
    return { names: f.schema.map(s => s.name), label: f.computeLabel({ name: 'entities' }), out: first, keep };
  })()`);
  check('config editor schema', JSON.stringify(ce.names) === '["title","view","plan","entities","domains","tags",""]', ce.names);
  check('config editor labels', /^Nur diese/.test(ce.label), ce.label);
  check('config editor emits clean config', JSON.stringify(ce.out) === JSON.stringify({ type: 'custom:schedule-bars-card', title: 'Rollos', entities: ['switch.garden_pump'], domains: ['cover'], snap: 30 }), ce.out);

  check('config editor keeps new empty tag field', ce.keep === '["Garten",""]["Garten"]', ce.keep);

  }

  if (!PART || PART === '2') {
  // touch: swipe scrolls, tap creates 1 h, hold+drag creates a range
  await viewport(390, 560, true);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await open('lang=de');
  await evalJs(`${CARD}.getElementById('new').click()`);
  await sleep(300);
  const tp = (type, x, y) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const barsN = () => evalJs(`(${ED}).querySelectorAll('.col .bar').length`);
  let tc = await rectOf(ED, '.col[data-col="0"]');
  const sx = tc.x + tc.w / 2;
  const top0 = await evalJs(`(${ED}).querySelector('.body').scrollTop`);
  const sy = 470;
  await send('Input.synthesizeScrollGesture', { x: Math.round(sx), y: Math.round(sy), yDistance: -300, gestureSourceType: 'touch', speed: 1200 });
  await sleep(500);
  const top1 = await evalJs(`(${ED}).querySelector('.body').scrollTop`);
  check('touch: swipe creates no bar', (await barsN()) === 0);
  tc = await rectOf(ED, '.col[data-col="0"]');
  await tp('touchStart', sx, tc.y + 40); await sleep(60); await tp('touchEnd'); await sleep(300);
  const tapBars = await evalJs(`JSON.stringify((${ED}).querySelectorAll('.col .bar').length)`);
  check('touch: tap creates a bar', tapBars === '1', tapBars);
  tc = await rectOf(ED, '.col[data-col="0"]');
  await tp('touchStart', sx, tc.y + 150); await sleep(450);
  for (let i = 1; i <= 6; i++) { await tp('touchMove', sx, tc.y + 150 + i * 15); await sleep(16); }
  await tp('touchEnd'); await sleep(300);
  const top2 = await evalJs(`(${ED}).querySelector('.body').scrollTop`);
  const hb = await evalJs(`[...(${ED}).querySelectorAll('.col .bar span')].map(s => s.textContent)`);
  check('touch: hold+drag creates a range, no scroll', (await barsN()) === 2 && hb.some((x) => x.startsWith('10:30')) && top2 === top1, [hb, top1, top2]);
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });

  // compact view for one plan + skip menu
  await viewport(520, 900);
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await open('lang=de&view=compact&plan=sbc-demo2&skip=1');
  const cp = await evalJs(`[...${CARD}.querySelectorAll('.plan')].map(p => [p.querySelector('.pn').textContent, [...p.querySelectorAll('.tl')].map(x=>x.textContent).join('/'), !!p.querySelector('.ic'), !!p.querySelector('.tg')])`);
  check('compact: only Garden, one "Heute" row, skip + toggle', JSON.stringify(cp) === '[["Garden","Heute",true,true]]', cp);
  await evalJs(`${CARD}.querySelector('.ic').click()`);
  await sleep(100);
  check('skip menu opens (not the editor)', (await evalJs(`!!${CARD}.querySelector('.skm')`)) && !(await evalJs(`!!${ED}`)));
  await shot('10-compact-skip-menu');
  await evalJs(`window.__calls.length = 0; ${CARD}.querySelector('.skm button[data-sa="today"]').click()`);
  await sleep(600);
  const tmr = await evalJs(`(() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })()`);
  let sc = (await evalJs('window.__calls')).filter((c) => c.service === 'edit');
  check('skip today: start_date = tomorrow', sc.length === 1 && sc[0].data.start_date === tmr, sc.map((c) => c.data.start_date));
  const pst = await evalJs(`[${CARD}.querySelector('.ps').textContent, !!${CARD}.querySelector('.ic.on')]`);
  check('status shows skipped until tomorrow', pst[0].includes('ausgesetzt') && pst[0].includes('morgen') && pst[1], pst);
  await shot('11-compact-skipped');
  await evalJs(`${CARD}.querySelector('.ic').click()`);
  await sleep(100);
  await evalJs(`window.__calls.length = 0; ${CARD}.querySelector('.skm button[data-sa="resume"]').click()`);
  await sleep(600);
  sc = (await evalJs('window.__calls')).filter((c) => c.service === 'edit');
  check('resume: start_date cleared', sc.length === 1 && sc[0].data.start_date === null, sc.map((c) => c.data.start_date));
  await open('lang=de&view=compact&notoggle=1');
  check('compact all plans, no toggles', (await evalJs(`${CARD}.querySelectorAll('.plan.cp').length`)) === 4 && (await evalJs(`${CARD}.querySelectorAll('.tg').length`)) === 0);
  await shot('12-compact-all');

  // bar: skip once / off in the editor
  await open('lang=de&skip=1');
  await evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='Garden').querySelector('.pn').click()`);
  await sleep(300);
  col = await rectOf(ED, '.col[data-col="0"]');
  await click(col.x + col.w / 2, colY(col, 20 * 60 + 20));
  check('bar panel shows active/skip/off', (await evalJs(`${ED}.querySelectorAll('#pskip button').length`)) === 3);
  await evalJs(`${ED}.querySelector('#pskip button[data-x="once"]').click()`);
  let gb = await evalJs('window.__card._editor.plan.days.map(d => d[1].from)');
  check('skip once sets a date on all days of the column', gb.every((x) => x && x === gb[0] && x >= tmr), gb);
  check('skipped bar shown grey + note', await evalJs(`!!${ED}.querySelector('.bar.skipd') && ${ED}.querySelector('.note2').textContent.includes('wieder ab')`));
  await shot('13-editor-bar-skipped');
  await evalJs(`${ED}.querySelector('#pskip button[data-x="off"]').click()`);
  gb = await evalJs('window.__card._editor.plan.days[0][1].from');
  check('bar off = 2099-12-31', gb === '2099-12-31', gb);
  await evalJs(`window.__calls.length = 0; ${ED}.getElementById('save').click()`);
  await sleep(600);
  sc = await evalJs('window.__calls');
  const sa = sc.find((c) => c.service === 'add');
  check('save: bar goes into own schedule (tag sbc_bar, start 2099)', sc.some((c) => c.service === 'edit') && sa && sa.data.tags.includes('sbc_bar') && sa.data.start_date === '2099-12-31', sc.map((c) => [c.service, c.data.start_date, c.data.tags]));
  const gst = await evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='Garden').querySelectorAll('.b.skipd').length`);
  check('overview: Garden still one plan, off bar grey', (await evalJs(`${CARD}.querySelectorAll('.plan').length`)) === 4 && gst === 1, gst);

  // tap on a bar in the overview: skip once / active again
  {
  await open('lang=de&skip=1');
  const planQ = (n) => `[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent===${JSON.stringify(n)})`;
  const tapBar = async (n, i, dx = 0) => {
    const r = await evalJs(`(() => { const r = ${planQ(n)}.querySelectorAll('.b')[${i}].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await evalJs('window.__calls.length = 0');
    await click(r[0] + dx, r[1]);
    await sleep(500);
    return evalJs('window.__calls');
  };
  const barInfo = (n) => evalJs(`(() => { const p = ${planQ(n)}; return [[...p.querySelectorAll('.b')].map(b => b.classList.contains('skipd')), p.querySelector('.sn')?.textContent || '', !!${ED}]; })()`);
  let tc = await tapBar('Garden', 1);
  let bi = await barInfo('Garden');
  check('tap on a bar: only this bar grey + note, editor stays closed', JSON.stringify(bi[0]) === '[false,true]' && bi[1].includes('20:00–20:45 ausgesetzt') && !bi[2], bi);
  const ta = tc.find((c) => c.service === 'add');
  check('tap on a bar: own schedule, back on after the next run', ta && ta.data.tags.includes('sbc_bar') && ta.data.start_date >= tmr && ta.data.start_date < '2099', tc.map((c) => [c.service, c.data.start_date]));
  await shot('13b-overview-bar-skipped');
  tc = await tapBar('Garden', 1);
  bi = await barInfo('Garden');
  check('tap again: active, extra schedule removed', JSON.stringify(bi[0]) === '[false,false]' && !bi[1] && tc.some((c) => c.service === 'remove') && !bi[2], [bi, tc.map((c) => c.service)]);
  await tapBar('Kitchen blind', 1, 10);
  bi = await barInfo('Kitchen blind');
  check('tap next to a small point still hits it', JSON.stringify(bi[0]) === '[false,true,false]', bi);
  await tapBar('Coffee', 1);
  bi = await barInfo('Coffee');
  check('week view: only the weekend bar is skipped', JSON.stringify(bi[0]) === '[false,true]', bi);
  await evalJs(`(async () => {
    const it = (await window.__hass.callWS({ type: 'scheduler' })).find((x) => x.schedule_id === 'bb22'), n = new Date(), m = n.getHours() * 60 + n.getMinutes();
    const hm = (x) => String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0') + ':00';
    const start = hm(Math.max(0, m - 30)), stop = hm(Math.min(1439, m + 30));
    const act = (service) => [{ service, entity_id: 'switch.garden_pump', service_data: {} }];
    await window.__hass.callService('scheduler', 'edit', { entity_id: it.entity_id, timeslots: [{ start, stop, actions: act('switch.turn_on') }, { start: stop, actions: act('switch.turn_off') }] });
  })()`);
  await sleep(600);
  tc = await tapBar('Garden', 0);
  check('running bar: skipped until tomorrow and ended now', tc.some((c) => c.data.start_date === tmr) && tc.at(-1).domain === 'switch' && tc.at(-1).service === 'turn_off' && tc.at(-1).data.entity_id === 'switch.garden_pump', tc.map((c) => [c.domain, c.service, c.data.start_date]));
  tc = await tapBar('Evening light', 0);
  check('switched off plan: tap opens the editor', !tc.length && await evalJs(`!!${ED}`), tc);
  await open('lang=de');
  await tapBar('Garden', 1);
  check('without allow_skip: tap opens the editor', await evalJs(`!!${ED}`));
  await open('lang=de&skip=1&view=compact&plan=sbc-demo2');
  await tapBar('Garden', 1);
  bi = await barInfo('Garden');
  check('compact: tap skips the bar', JSON.stringify(bi[0]) === '[false,true]' && !bi[2], bi);
  await evalJs(`${planQ('Garden')}.querySelector('.pn').click()`);
  await sleep(200);
  check('tap on the name still opens the editor', await evalJs(`!!${ED}`));
  }

  // end action as hold slot, option per plan
  const openGarden = () => evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='Garden').querySelector('.pn').click()`);
  const gardenSave = async (toggle) => {
    await openGarden();
    await sleep(300);
    const was = await evalJs(`${ED}.getElementById('hold').checked`);
    if (toggle) await evalJs(`${ED}.getElementById('hold').click()`);
    await evalJs(`window.__calls.length = 0; ${ED}.getElementById('save').click()`);
    await sleep(600);
    const e = (await evalJs('window.__calls')).find((c) => c.service === 'edit');
    return { was, tags: e.data.tags, slots: e.data.timeslots.map((x) => x.start + (x.stop ? '-' + x.stop : '')).join(',') };
  };
  await open('lang=de');
  let gh = await gardenSave(false);
  check('hold: default on, off lasts until the next bar', gh.was && !gh.tags.includes('sbc_nohold') && gh.slots === '05:30:00-06:15:00,06:15:00-19:59:59,20:00:00-20:45:00,20:45:00-05:29:59', gh);
  check('hold: overview still shows 2 bars', (await evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='Garden').querySelectorAll('.b').length`)) === 2);
  await openGarden();
  await sleep(300);
  await evalJs(`${ED}.getElementById('hold').scrollIntoView({ block: 'center' })`);
  await shot('14-editor-hold');
  await evalJs(`${ED}.getElementById('cancel').click()`);
  gh = await gardenSave(true);
  check('hold: switched off -> tag + start-only slots', gh.was && gh.tags.includes('sbc_nohold') && gh.slots === '05:30:00-06:15:00,06:15:00,20:00:00-20:45:00,20:45:00', gh);
  gh = await gardenSave(true);
  check('hold: switched on again', !gh.was && !gh.tags.includes('sbc_nohold') && gh.slots.includes('20:45:00-05:29:59'), gh);
  // new plan on a single-device card: device prefilled
  await open('lang=de&entities=switch.garden_pump');
  await evalJs(`${CARD}.getElementById('new').click()`);
  await sleep(300);
  const pre = await evalJs('window.__card._editor.plan.devices.map(d => d.entity)');
  check('new plan: card device prefilled', JSON.stringify(pre) === '["switch.garden_pump"]', pre);
  await evalJs(`${ED}.getElementById('cancel').click()`);

  // config editor: plan choice lists existing plans
  const po = await evalJs(`(async () => {
    const el = customElements.get('schedule-bars-card').getConfigElement();
    document.body.appendChild(el);
    el.setConfig({ type: 'custom:schedule-bars-card' });
    el.hass = window.__card._hass;
    await new Promise(r => setTimeout(r, 200));
    const f = el.querySelector('ha-form');
    let out = null;
    el.addEventListener('config-changed', (e) => { out = e.detail.config; });
    f.dispatchEvent(new CustomEvent('value-changed', { detail: { value: Object.assign({}, f.data, { view: 'compact', plan: 'sbc-demo2', allow_skip: true, show_toggle: false, show_state: false }) } }));
    const opts = f.schema.find(s => s.name === 'plan').selector.select.options.map(o => o.label);
    el.remove();
    return { opts, out };
  })()`);
  check('config editor: plan options', JSON.stringify(po.opts) === '["Alle Pläne","Coffee","Evening light","Garden","Kitchen blind"]', po.opts);
  check('config editor: compact config', JSON.stringify(po.out) === JSON.stringify({ type: 'custom:schedule-bars-card', view: 'compact', plan: 'sbc-demo2', allow_skip: true, show_toggle: false, show_state: false }), po.out);

  // mini rules: overview, live value, new rule, edit with time window, switched off rule
  await open('lang=de&rule=1');
  const lastRow = () => evalJs(`(() => { const p = [...${CARD}.querySelectorAll('.plan')].at(-1); return [p.querySelector('.pn').textContent, p.querySelector('.ps').textContent, p.querySelector('.rl')?.textContent, p.querySelectorAll('.tk').length]; })()`);
  let rr = await lastRow();
  check('rule: shown last with value and thresholds', JSON.stringify(rr) === '["Frost protection","Greenhouse temperature","4,2 °CEin unter 3 °C · Aus über 5 °C",0]', rr);
  await evalJs(`window.__setState('sensor.greenhouse_temperature', '2.75')`);
  rr = await lastRow();
  check('rule: value follows the sensor', rr[2].startsWith('2,75 °C'), rr[2]);
  await evalJs(`window.__setState('sensor.greenhouse_temperature', 'unavailable')`);
  rr = await lastRow();
  check('rule: unavailable sensor', rr[2].startsWith('kein Wert'), rr[2]);
  await evalJs(`window.__setState('sensor.greenhouse_temperature', '4.2')`);
  await shot('15-rule-overview');

  await evalJs(`${CARD}.getElementById('new').click()`);
  await sleep(200);
  await evalJs(`${ED}.querySelector('#kind button[data-k="rule"]').click()`);
  check('rule: form replaces the grid', await evalJs(`!!${ED}.getElementById('rsens') && !${ED}.getElementById('grid') && !${ED}.getElementById('hold')`));
  const errOf = () => evalJs(`(() => { ${ED}.getElementById('save').click(); return ${ED}.getElementById('err').textContent; })()`);
  check('rule: sensor required', (await errOf()).includes('Sensor'));
  const rs = await rectOf(ED, '#rsens');
  await click(rs.x + 20, rs.y + rs.h / 2);
  const sl = await evalJs(`[...${ED}.querySelectorAll('.sug [data-e]')].filter(o => o.offsetParent).map(o => o.dataset.e)`);
  check('rule: only numeric sensors offered', JSON.stringify(sl) === '["sensor.greenhouse_temperature"]', sl);
  const sg = await rectOf(ED, '.sug [data-e]');
  await click(sg.x + 20, sg.y + sg.h / 2);
  check('rule: values required', (await errOf()).includes('Werte'));
  const setIn = (id, v, ev) => evalJs(`(() => { const i=${ED}.getElementById('${id}'); i.value='${v}'; i.dispatchEvent(new Event('${ev}')); })()`);
  await setIn('ron', '26.5', 'input');
  await setIn('roff', '24', 'input');
  let rlb = await evalJs(`[${ED}.getElementById('rlon').textContent, ${ED}.getElementById('rloff').textContent]`);
  check('rule: cooling direction', JSON.stringify(rlb) === '["Ein über","Aus unter"]', rlb);
  await setIn('ron', '-2.5', 'input');
  await setIn('roff', '1', 'input');
  rlb = await evalJs(`[${ED}.getElementById('rlon').textContent, ${ED}.getElementById('rloff').textContent]`);
  check('rule: heating direction', JSON.stringify(rlb) === '["Ein unter","Aus über"]', rlb);
  check('rule: device required', (await errOf()).includes('Gerät'));
  await setIn('add', 'script.watering', 'input');
  check('rule: scripts not offered', (await evalJs('window.__card._editor.plan.devices.length')) === 0);
  await setIn('add', 'switch.garden_pump', 'input');
  check('rule: error disappears after the next input', (await evalJs(`${ED}.getElementById('err').textContent`)) === '');
  await setIn('name', 'Kalt', 'input');
  await shot('16-rule-editor');
  // switching the kind keeps the input
  await evalJs(`${ED}.querySelector('#kind button[data-k="plan"]').click()`);
  check('rule: back to schedule shows the grid', await evalJs(`!!${ED}.querySelector('#grid .col') && !!${ED}.getElementById('hold')`));
  await evalJs(`${ED}.querySelector('#kind button[data-k="rule"]').click()`);
  await evalJs(`window.__calls.length = 0; ${ED}.getElementById('save').click()`);
  await sleep(600);
  let rc = await evalJs('window.__calls');
  const rcS = (c) => [c.service, c.data.tags && c.data.tags.at(-1), c.data.timeslots && c.data.timeslots.filter((x) => (x.conditions || []).length < 2).map((x) => x.start + '-' + x.stop + ' ' + (x.conditions ? x.conditions[0].match_type + ' ' + x.conditions[0].value : '')).join()];
  check('rule: saved as two schedules, off first', JSON.stringify(rc.map(rcS)) === '[["add","sbc_rule_off","00:00:00-00:00:00 above 1"],["add","sbc_rule_on","00:00:00-00:00:00 below -2.5"]]' && rc[0].data.tags[0] === rc[1].data.tags[0], rc.map(rcS));
  const openRule = async (name) => { await evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='${name}').querySelector('.pn').click()`); await sleep(200); };
  // switched off rule + time window: the added schedule must stay off
  await evalJs(`[...${CARD}.querySelectorAll('.plan')].find(p => p.querySelector('.pn').textContent==='Kalt').querySelector('input[data-tg]').click()`);
  await sleep(200);
  await openRule('Kalt');
  check('rule: no kind switch when editing', !(await evalJs(`!!${ED}.getElementById('kind')`)));
  await evalJs(`${ED}.getElementById('rwin').click()`);
  await setIn('rto', '05:30', 'change');
  await viewport(390, 844, true);
  await sleep(150);
  await shot('17-rule-editor-mobile');
  check('rule: mobile without overflow', (await evalJs(`(() => { const d=${ED}.querySelector('.body'); return d.scrollWidth - d.clientWidth; })()`)) <= 1);
  await viewport(520, 900);
  await evalJs(`window.__calls.length = 0; ${ED}.getElementById('save').click()`);
  await sleep(600);
  rc = await evalJs('window.__calls');
  check('rule: time window adds the end schedule', JSON.stringify(rc.slice(0, 3).map(rcS)) === '[["edit","sbc_rule_off","22:00:00-05:30:00 above 1"],["add","sbc_rule_end","05:30:00-21:59:59 "],["edit","sbc_rule_on","22:00:00-05:30:00 below -2.5"]]', rc.map(rcS));
  check('rule: added schedule of a switched off rule is switched off', rc[3] && rc[3].service === 'turn_off' && rc[3].data.entity_id.length === 1, rc[3]);
  // remove the window again, then delete
  await openRule('Kalt');
  await evalJs(`${ED}.getElementById('rwin').click(); window.__calls.length = 0; ${ED}.getElementById('save').click()`);
  await sleep(600);
  rc = await evalJs('window.__calls');
  check('rule: removing the window removes the end schedule', JSON.stringify(rc.map((c) => c.service)) === '["edit","edit","remove"]', rc.map(rcS));
  await openRule('Kalt');
  await evalJs(`window.__calls.length = 0; ${ED}.getElementById('del').click()`);
  await sleep(600);
  check('rule: delete removes both schedules', (await evalJs('window.__calls')).filter((c) => c.service === 'remove').length === 2);
  await open('lang=de&rule=1&plan=sbc-demo5&view=compact&skip=1');
  check('rule: own card without time axis, skippable', (await evalJs(`${CARD}.querySelectorAll('.plan').length === 1 && !${CARD}.querySelector('.axis') && !!${CARD}.querySelector('.ic')`)));
  await evalJs(`${CARD}.querySelector('.ic').click(); window.__calls.length = 0; ${CARD}.querySelector('.skm button[data-sa="today"]').click()`);
  await sleep(600);
  rc = await evalJs('window.__calls');
  check('rule: skip today', rc.length === 2 && rc.every((c) => c.service === 'edit' && c.data.start_date === tmr), rc.map((c) => c.data.start_date));

  }

  if (!PART || PART === '4') {
  // current state of the devices
  await viewport(520, 900);
  await open('lang=de&rule=1&one=sbc-demo4');
  const pd = (root) => evalJs(`Object.fromEntries([...${root}.querySelectorAll('.plan')].map((p) => [p.querySelector('.pn').textContent, p.querySelector('.pd')?.textContent]))`);
  const st1 = await pd(CARD);
  // show_state: false in both cards: only the device names, unless the plan is already named like the device
  await evalJs(`for (const sel of ['schedule-bars-card', 'schedule-bars-plan-card']) { const c = document.querySelector(sel); c.__cfg = c._config; c.setConfig({ ...c._config, show_state: false }); }`);
  const st0 = [await pd(CARD), await pd(ONE)];
  check('states hidden: names only, both cards', JSON.stringify(st0) === JSON.stringify([{ Coffee: 'Coffee machine', 'Evening light': 'Living room light · Kitchen blind', Garden: 'Garden pump', 'Kitchen blind': undefined, 'Frost protection': 'Garden pump' }, { 'Kitchen blind': undefined }]), st0);
  await evalJs(`for (const sel of ['schedule-bars-card', 'schedule-bars-plan-card']) { const c = document.querySelector(sel); c.setConfig(c.__cfg); }`);
  check('states: switch, light with brightness, cover with position, rule', JSON.stringify(st1) === JSON.stringify({ Coffee: 'Coffee machine: Aus', 'Evening light': 'Living room light: Ein, 70 % · Kitchen blind: Offen, 60 %', Garden: 'Garden pump: Aus', 'Kitchen blind': 'Jetzt: Offen, 60 %', 'Frost protection': 'Garden pump: Aus' }), st1);
  await shot('20-states');
  await evalJs(`window.__setState('cover.kitchen_blind', 'closed', { current_position: 0 }); window.__setState('switch.garden_pump', 'on'); window.__setState('light.living_room', 'unavailable')`);
  const st2 = await pd(CARD);
  check('states: follow the devices', st2.Garden === 'Garden pump: Ein' && st2['Evening light'] === 'Living room light: Nicht verfügbar · Kitchen blind: Geschlossen, 0 %', st2);
  check('states: also in the plan card', (await pd(ONE))['Kitchen blind'] === 'Jetzt: Geschlossen, 0 %', await pd(ONE));
  await evalJs(`window.__setState('cover.kitchen_blind', 'closed', { current_position: 5 })`);
  check('states: follow a position change alone', (await pd(ONE))['Kitchen blind'] === 'Jetzt: Geschlossen, 5 %');
  await evalJs(`window.__setState('climate.bathroom', 'heat_cool', { temperature: null, target_temp_low: 19, target_temp_high: 24 })`);
  check('states: heating with a range', (await evalJs(`window.__card._devText('climate.bathroom')`)) === 'heat_cool, Soll 19–24 °C');
  await evalJs(`window.__setState('climate.bathroom', 'heat', { temperature: 21.5 })`);
  const dt = await evalJs(`['climate.bathroom', 'script.watering', 'input_select.house_mode', 'switch.gone'].map((e) => window.__card._devText(e))`);
  check('states: heating with target, none for scripts and missing devices', JSON.stringify(dt) === '["Heizen, Soll 21,5 °C","","Away",""]', dt);
  await open('lang=en&one=sbc-demo4');
  check('states: English', (await pd(ONE))['Kitchen blind'] === 'Now: Open, 60 %', await pd(ONE));

  // second card: one plan, switch and skip only
  const tapOne = async (sel) => { const q = await rectOf(ONE, sel); await click(q.x + q.w / 2, q.y + q.h / 2); };
  await viewport(520, 900);
  await open('lang=de&view=compact&plan=sbc-demo2&skip=1&one=sbc-demo2');
  const o1 = await evalJs(`(() => { const r = ${ONE}; return [r.querySelectorAll('.plan').length, r.querySelector('.pn').textContent, [...r.querySelectorAll('.tl')].map((x) => x.textContent).join('/'), r.querySelectorAll('.b').length, r.querySelectorAll('.tg input').length, r.querySelectorAll('button, [role=button], .hdr').length]; })()`);
  check('plan card: one plan, today, only the switch', JSON.stringify(o1) === '[1,"Garden","Heute",2,1,0]', o1);
  await evalJs('window.__calls.length = 0');
  for (const sel of ['.pn', '.av', '.tk .b', '.tk']) await tapOne(sel);
  await sleep(300);
  check('plan card: tapping the plan changes and opens nothing', (await evalJs('window.__calls.length')) === 0 && !(await evalJs(`!!${ED}`)));
  await shot('18-plan-card');
  await tapOne('.tg');
  await sleep(300);
  const sw = await evalJs(`[window.__calls.map((c) => c.domain + '.' + c.service).join(), ${ONE}.querySelector('.plan').classList.contains('off'), ${CARD}.querySelector('.plan').classList.contains('off')]`);
  check('plan card: switch turns the plan off in both cards', JSON.stringify(sw) === '["switch.turn_off",true,true]', sw);
  await open('lang=de&view=compact&plan=sbc-demo2&skip=1&one=sbc-demo2&onenotoggle=1');
  check('plan card: view only without any control', (await evalJs(`${ONE}.querySelectorAll('button, input, [role=button]').length`)) === 0);
  const tb = await rectOf(CARD, '.tk .b');
  await click(tb.x + tb.w / 2, tb.y + tb.h / 2);
  await sleep(900);
  check('plan card: follows changes made in the big card', (await evalJs(`${ONE}.querySelectorAll('.b.skipd').length`)) === 1);
  await open('lang=de&view=compact&plan=sbc-demo2&one=sbc-demo2&oneskip=1');
  await tapOne('.tk .b');
  await sleep(900);
  const sk = await evalJs(`[${ONE}.querySelectorAll('.b.skipd').length, ${CARD}.querySelectorAll('.b.skipd').length]`);
  check('plan card: tap skips a bar if allowed', JSON.stringify(sk) === '[1,1]' && !(await evalJs(`!!${ED}`)), sk);
  await tapOne('.pn');
  await sleep(200);
  check('plan card: name never opens the editor', !(await evalJs(`!!${ED}`)));
  await tapOne('.ic');
  await evalJs(`${ONE}.querySelector('.skm button[data-sa="today"]').click()`);
  await sleep(900);
  check('plan card: skip today', (await evalJs(`${ONE}.querySelector('.ps').textContent`)).includes('ausgesetzt'), await evalJs(`${ONE}.querySelector('.ps').textContent`));
  // hidden or offline while the plan is changed elsewhere: no old plan may be shown or saved
  await open('lang=de&plan=sbc-demo1&one=sbc-demo2&oneskip=1');
  await evalJs(`window.__one = document.querySelector('schedule-bars-plan-card'); window.__n = window.__subs.length; window.__one.remove()`);
  await sleep(100);
  check('hidden card: unsubscribed', (await evalJs('window.__n - window.__subs.length')) === 1);
  await edit('10:00:00', '11:00:00');
  await sleep(600);
  await evalJs(`document.getElementById('wrap').appendChild(window.__one)`);
  await sleep(300);
  check('shown again: new plan', (await left()) === 600, await left());
  await evalJs(`[...${ONE}.querySelectorAll('.tk .b')][1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await sleep(900);
  const kept = await evalJs(`(async () => JSON.stringify((await window.__hass.callWS({ type: 'scheduler' })).filter((x) => x.tags.includes('sbc-demo2')).flatMap((x) => x.timeslots.map((s) => s.start))))()`);
  check('shown again: skipping keeps the change made elsewhere', kept.includes('10:00:00') && !kept.includes('05:30:00'), kept);
  // slow connection: tapped before the new plan has arrived
  const slow = async (root, query, action) => {
    await open(query);
    await evalJs(`window.__el = ${root}.host; window.__el.remove(); window.__calls.length = 0`);
    await edit('10:00:00', '11:00:00');
    await sleep(500);
    await evalJs(`window.__delay = 700; document.getElementById('wrap').appendChild(window.__el)`);
    await sleep(100);
    const old = await evalJs(`Math.round(parseFloat(${root}.querySelector('.tk .b').style.left) * 14.4)`);
    await evalJs(action);
    await sleep(2600);
    return [old, await stored(), await evalJs(`window.__calls.filter((c) => c.service !== 'edit' || c.data.timeslots.length !== 4).length + '/' + window.__calls.length`)];
  };
  const Q1 = 'lang=de&plan=sbc-demo1&one=sbc-demo2&oneskip=1';
  let slo = await slow(ONE, Q1, press(ONE, 1));
  check('slow: skipping another bar keeps the change', slo[0] === 330 && slo[1].includes('10:00') && slo[1].includes('skip') && !slo[1].includes('05:30'), slo);
  slo = await slow(ONE, Q1, press(ONE, 0));
  check('slow: a bar that was changed elsewhere is not touched', slo[0] === 330 && slo[1].includes('10:00') && !slo[1].includes('skip') && !slo[1].includes('05:30') && (await left()) === 600 && !(await evalJs(`!!${ONE}.querySelector('.busy')`)), slo);
  slo = await slow(ONE, Q1, `${ONE}.querySelector('.ic').click(); ${ONE}.querySelector('.skm button[data-sa="today"]').click()`);
  check('slow: skipping the plan keeps the change', slo[0] === 330 && slo[1].includes('10:00') && slo[1].includes('skip') && !slo[1].includes('05:30'), slo);
  slo = await slow(CARD, 'lang=de&view=compact&plan=sbc-demo2&skip=1', press(CARD, 1));
  check('slow: same in the big card', slo[0] === 330 && slo[1].includes('10:00') && slo[1].includes('skip') && !slo[1].includes('05:30'), slo);
  slo = await slow(CARD, 'lang=de&view=compact&plan=sbc-demo2', `${CARD}.querySelector('.pn').click()`);
  const edBars = await evalJs(`${ED} ? ${ED}.querySelector('.col').textContent : null`);
  check('slow: the editor opens with the new plan', slo[0] === 330 && !!edBars && edBars.includes('10:00') && !edBars.includes('05:30'), edBars);
  // a device changes between press and release
  await open('lang=de&plan=sbc-demo2&one=sbc-demo2');
  const sw2 = await rectOf(ONE, '.tg');
  const tgx = sw2.x + sw2.w / 2, tgy = sw2.y + sw2.h / 2;
  await mouse('mouseMoved', tgx, tgy);
  await mouse('mousePressed', tgx, tgy);
  await evalJs(`window.__setState('switch.garden_pump', 'on')`);
  await sleep(100);
  await mouse('mouseReleased', tgx, tgy);
  await sleep(300);
  const pr = await evalJs(`[window.__calls.map((c) => c.service).join(), ${ONE}.querySelector('.pd').textContent]`);
  check('press: click is kept while a device changes, state follows', JSON.stringify(pr) === '["turn_off","Garden pump: Ein"]', pr);
  await evalJs(`window.__row = ${ONE}.querySelector('.plan'); window.__setState('cover.kitchen_blind', 'open', { current_position: 11 })`);
  check('other plans do not rebuild the card', await evalJs(`window.__row === ${ONE}.querySelector('.plan')`));

  await open('lang=de&plan=sbc-demo1&one=sbc-demo2');
  await evalJs('window.__subs.length = 0');
  await edit('12:00:00', '13:00:00');
  await sleep(600);
  const before = await left();
  await evalJs(`window.__hass.connection.dispatchEvent(new Event('ready'))`);
  await sleep(300);
  check('reconnected: new plan', before === 330 && (await left()) === 720, [before, await left()]);

  await open('lang=de&one=sbc-demo1&oneview=week&onetitle=Kaffee');
  const o2 = await evalJs(`[${ONE}.querySelector('h1').textContent, [...${ONE}.querySelectorAll('.tl')].map((x) => x.textContent).join('/')]`);
  check('plan card: week view and title', JSON.stringify(o2) === '["Kaffee","Mo–Fr/Sa–So"]', o2);
  await open('lang=de&one=');
  check('plan card: asks for a plan', (await evalJs(`${ONE}.querySelector('.msg').textContent`)).startsWith('Wähle') && (await evalJs(`${ONE}.querySelectorAll('.plan').length`)) === 0);
  await open('lang=en&one=sbc-gone');
  check('plan card: deleted plan, English', (await evalJs(`${ONE}.querySelector('.msg').textContent`)) === 'This plan no longer exists.');
  await open('lang=de&dep=1&dark=1&plan=sbc-demo6&one=sbc-demo6&oneskip=1');
  check('plan card: state is shown', (await evalJs(`${ONE}.querySelector('.dp').textContent`)) === 'House mode: Away → Position 30 %');
  await viewport(390, 844, true);
  await sleep(150);
  await shot('19-plan-card-mobile-dark');
  await viewport(520, 900);
  await open('lang=de&rule=1&one=sbc-demo5');
  check('plan card: mini rule', (await evalJs(`${ONE}.querySelector('.rl b').textContent`)) === '4,2 °C');
  const oc = await evalJs(`(async () => {
    const el = customElements.get('schedule-bars-plan-card').getConfigElement();
    document.body.appendChild(el);
    el.setConfig({ type: 'custom:schedule-bars-plan-card', plan: '' });
    el.hass = window.__card._hass;
    await new Promise(r => setTimeout(r, 200));
    const f = el.querySelector('ha-form');
    const out = [];
    el.addEventListener('config-changed', (e) => out.push(e.detail.config));
    const send = (x) => f.dispatchEvent(new CustomEvent('value-changed', { detail: { value: Object.assign({}, f.data, x) } }));
    const names = f.schema.map((s) => f.computeLabel(s));
    const opts = f.schema[0].selector.select.options.map((o) => o.label);
    send({ plan: 'sbc-demo2' });
    send({ view: 'week', title: 'X', show_toggle: false, allow_skip: true });
    send({ show_state: false });
    el.remove();
    return { names, opts, out };
  })()`);
  check('plan card editor: fields and plans', JSON.stringify([oc.names, oc.opts]) === '[["Plan","Ansicht","Titel","Ein/Aus-Schalter anzeigen","Aussetzen erlauben","Aktuellen Status der Geräte anzeigen"],["Coffee","Evening light","Frost protection","Garden","Kitchen blind"]]', [oc.names, oc.opts]);
  check('plan card editor: only changed options are stored', JSON.stringify(oc.out) === JSON.stringify([{ type: 'custom:schedule-bars-plan-card', plan: 'sbc-demo2' }, { type: 'custom:schedule-bars-plan-card', title: 'X', view: 'week', plan: 'sbc-demo2', allow_skip: true, show_toggle: false }, { type: 'custom:schedule-bars-plan-card', title: 'X', view: 'week', plan: 'sbc-demo2', allow_skip: true, show_toggle: false, show_state: false }]), oc.out);
  check('plan card: listed in the card picker', await evalJs(`window.customCards.some((c) => c.type === 'schedule-bars-plan-card')`));

  // English
  await viewport(520, 900);
  await open('lang=en');
  check('english labels', (await evalJs(`${CARD}.textContent`)).includes('New plan'));

  }

  // ---------- restart, states of the scheduler
  if (!PART || PART === '5') {
  await viewport(520, 900);
  // Home Assistant restarted: connection is back before the scheduler
  const lefts = () => evalJs(`[${CARD}, ${ONE}].map((r) => r.querySelector('.msg') ? r.querySelector('.msg').textContent : Math.round(parseFloat(r.querySelector('.tk .b').style.left) * 14.4)).join()`);
  await open('lang=de&view=compact&plan=sbc-demo2&one=sbc-demo2');
  await evalJs(`window.__noSched = true; window.__subs.length = 0; window.__hass.connection.dispatchEvent(new Event('ready'))`);
  await sleep(300);
  await evalJs('window.__noSched = false');
  await edit('10:00:00', '11:00:00');
  await sleep(500);
  const miss = await lefts();
  await sleep(5000);
  check('restart: plans stay visible and are loaded again later', miss === '330,330' && (await lefts()) === '600,600', [miss, await lefts()]);
  await edit('12:00:00', '13:00:00');
  await sleep(700);
  check('restart: later changes arrive, one subscription per card', (await lefts()) === '720,720' && (await evalJs('window.__subs.length')) === 2, [await lefts(), await evalJs('window.__subs.length')]);
  await open('lang=de&view=compact&plan=sbc-demo2&one=sbc-demo2&nosched=1');
  const none = await lefts();
  await evalJs('window.__noSched = false');
  await sleep(5500);
  check('scheduler missing at the start: message, then the plans', none.includes('nicht gefunden') && (await lefts()) === '330,330' && (await evalJs('window.__subs.length')) === 2, [none, await lefts()]);

  // switch in a card that does not know yet that skipping has added a second schedule
  await open('lang=de&view=compact&plan=sbc-demo2&skip=1&one=sbc-demo2');
  await evalJs('window.__subs.length = 0');
  await evalJs(press(CARD, 1));
  await sleep(700);
  await evalJs(`window.__calls.length = 0; ${ONE}.querySelector('[data-tg]').click()`);
  await sleep(300);
  const swc = await evalJs('window.__calls');
  const parts = JSON.parse(await stored()).length;
  check('switch: turns off all schedules of the plan', parts === 2 && swc.length === 1 && swc[0].service === 'turn_off' && swc[0].data.entity_id.length === 2, [parts, swc]);

  // states of the scheduler other than on/off
  const act = [];
  for (const s of ['triggered', 'unknown', 'unavailable', 'completed']) {
    await open('lang=de&plan=sbc-demo2&skip=1&one=sbc-demo2&oneskip=1');
    await evalJs(`window.__setState('switch.schedule_garden', '${s}')`);
    act.push(await evalJs(`[${CARD}, ${ONE}].map((r) => r.querySelector('[data-tg]').checked && !!r.querySelector('[data-sk]') && !r.querySelector('.plan.off') && r.querySelector('.ps').textContent !== 'pausiert' && /^(Start|Ende) (heute|morgen)/.test(r.querySelector('.ps').textContent)).join()`));
    await evalJs(`${ONE}.querySelector('[data-tg]').click()`);
    await sleep(100);
    act.push(await evalJs(`window.__calls.map((c) => c.service).join() + ${ONE}.querySelector('[data-tg]').checked`));
  }
  check('active plan: triggered, unknown, unavailable, completed count as on', act.every((x, i) => x === (i % 2 ? 'turn_offfalse' : 'true,true')), act);
  await open('lang=de&plan=sbc-demo3');
  await evalJs(`window.__setState('switch.schedule_evening_light', 'unknown')`);
  check('disabled plan: stays off after a restart', await evalJs(`!${CARD}.querySelector('[data-tg]').checked`));
  const nx = await evalJs(`(() => { const p = JSON.parse(JSON.stringify(window.__card._plans.find((x) => x.tag === 'sbc-demo2'))); const it = p.schedules[0].item; const n = Date.now(); it.timestamps = [n - 20000, n + 3600000, n + 7200000, n + 9000000].map((x) => new Date(x).toISOString()); it.next_entries = [0, 1, 2, 3]; return window.__card._next(p); })()`);
  check('next change: not the one that has just happened', nx.startsWith('Ende '), nx);

  // scheduler not available: readable message, nothing is switched
  await open('lang=de&plan=sbc-demo2&skip=1');
  await evalJs(`window.__msg = []; window.alert = (m) => window.__msg.push(m); window.__noSched = true; ${CARD}.querySelector('[data-tg]').click()`);
  await sleep(200);
  const nr = await evalJs(`[window.__msg.join(), window.__calls.length, ${CARD}.querySelector('[data-tg]').checked]`);
  check('scheduler not available: message', nr[0].startsWith('Der Scheduler antwortet gerade nicht') && nr[1] === 0 && nr[2], nr);
  // every way a call can fail, in all places that show it
  const errs = { lost: '3', during: "{ type: 'result', success: false, error: { code: 3, message: 'Connection lost' } }", service: "{ code: 'not_found', message: 'Service scheduler.edit not found.' }", other: "{ code: 'invalid_format', message: 'Text from Home Assistant' }", empty: '{}' };
  const place = {
    toggle: `${CARD}.querySelector('[data-tg]').click()`,
    skip: `${CARD}.querySelector('.tk .b').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`,
    pause: `${CARD}.querySelector('[data-sk]').click(); ${CARD}.querySelector('[data-sa="today"]').click()`,
    edit: `${CARD}.querySelector('.pn').click()`,
    save: `window.__card.openEditor(window.__card._plans.find((p) => p.tag === 'sbc-demo2')); ${ED}.getElementById('save').click()`,
    remove: `window.__card.openEditor(window.__card._plans.find((p) => p.tag === 'sbc-demo2')); ${ED}.getElementById('del').click()`,
    load: 'window.__card._plans = null; window.__card._load()',
  };
  for (const lang of ['de', 'en']) {
    const bad = [];
    for (const [pn, action] of Object.entries(place)) {
      await open(`lang=${lang}&plan=sbc-demo2&skip=1`);
      for (const [en, err] of Object.entries(errs)) {
        const txt = await evalJs(`(async () => {
          let m = ''; window.alert = (x) => { m += x; }; window.confirm = () => true;
          const c = window.__card, fail = async () => { throw ${err}; };
          c.hass = { ...window.__hass, callWS: fail, callService: fail };
          ${action};
          await new Promise((r) => setTimeout(r, 30));
          const er = ${ED} && ${ED}.getElementById('err').textContent;
          const msg = c._error; c._error = null;
          if (c._editor) c._editor.close();
          c.hass = window.__hass; await c._load();
          return m || er || msg || '';
        })()`);
        const want = en === 'other' ? 'Text from Home Assistant' : lang === 'de' ? 'Der Scheduler antwortet gerade nicht. Bitte gleich noch einmal versuchen.' : 'The scheduler is not responding right now. Please try again in a moment.';
        if (txt !== want) bad.push([pn, en, txt]);
      }
    }
    check('errors are readable everywhere, ' + lang, !bad.length, bad);
  }
  // connection lost during save or delete: the call never arrives, or only its answer is lost. A second try must end like one without a break
  const items = (tag) => evalJs(`(async () => JSON.stringify((await window.__hass.callWS({ type: 'scheduler' })).filter((x) => (x.name || '') === '${tag}').map((x) => [x.weekdays.join(), x.start_date || '', x.timeslots.map((s) => s.start + '-' + (s.stop || '') + s.actions.map((a) => a.service)).join(), x.tags.length, x.tags.filter((t) => t.startsWith('sbc-')).length, window.__hass.states[x.entity_id].state]).sort()))()`);
  const mk = (f) => `window.__card.openEditor(window.__card._plans.find((p) => p.tag === '${f}'))`;
  const E = 'window.__card._editor';
  const jobs = {
    'new plan': ['Neu', `window.__card.openEditor(null); Object.assign(${E}.plan, { name: 'Neu', devices: [{ entity: 'switch.garden_pump', start: { type: 'on' }, end: { type: 'off' } }], days: Array.from({ length: 7 }, (_, d) => [{ s: 600 + (d > 4 ? 60 : 0), e: 720 }]) })`, 'save'],
    'new rule': ['Neu', `window.__card.openEditor(null); Object.assign(${E}.plan, { name: 'Neu', devices: [{ entity: 'switch.garden_pump', start: { type: 'on' }, end: { type: 'off' } }], rule: { sensor: 'sensor.greenhouse_temperature', on: '3', off: '5', from: null, to: null } })`, 'save'],
    'more schedules': ['Garden', `${mk('sbc-demo2')}; ${E}.plan.days[6] = [{ s: 600, e: 660 }]; ${E}.plan.days[5] = [{ s: 700, e: 760 }]`, 'save'],
    'fewer schedules': ['Coffee', `${mk('sbc-demo1')}; ${E}.plan.days = ${E}.plan.days.map(() => [{ s: 600, e: 660 }])`, 'save'],
    'switched off plan': ['Evening light', `${mk('sbc-demo3')}; ${E}.plan.days[6] = [{ s: 600, e: 660 }]; ${E}.plan.days[5] = [{ s: 700, e: 760 }]`, 'save'],
    delete: ['Coffee', mk('sbc-demo1'), 'del'],
  };
  const broken = [];
  let tries = 0;
  for (const [jn, [name, prep, btn]] of Object.entries(jobs)) {
    const run = async (at, late) => {
      await open('lang=de');
      return evalJs(`(async () => {
        const c = window.__card, h = window.__hass; let n = 0, lost = false;
        const call = (f) => async (...a) => {
          if (lost) throw 3;
          if (++n === ${at}) { if (${late}) await f(...a); lost = true; throw 3; }
          return f(...a);
        };
        c.hass = { ...h, get states() { return h.states; }, callWS: call(h.callWS), callService: call(h.callService) };
        ${prep};
        const click = () => { ${ED}.getElementById('${btn}').click(); return new Promise((r) => setTimeout(r, 40)); };
        await click();
        const msg = ${ED} ? ${ED}.getElementById('err').textContent : '';
        lost = false; n = 1000;
        if (c._editor) await click();
        return [msg, !!c._editor, n];
      })()`).then(async (r) => [...r, await items(name)]);
    };
    const want = (await run(0, false))[3];
    for (const late of [false, true]) {
      for (let at = 1; at < 12; at++) {
        const r = await run(at, late);
        tries++;
        if (r[1] || r[3] !== want) broken.push([jn, at, late, r, want]);
        if (!r[0] && at > 1) break; // all calls of this job were interrupted once
      }
    }
    if (btn === 'del' ? want !== '[]' : JSON.parse(want).length < 1) broken.push([jn, 'no interruption', want]);
    if (jn === 'switched off plan' && JSON.parse(want).some((x) => x[5] !== 'off')) broken.push([jn, want]);
  }
  check('connection lost during save or delete: second try completes it', !broken.length && tries > 40, [tries, broken.slice(0, 4)]);
  // a running bar is skipped, connection lost before its end action: the second try still sends it
  await open('lang=de&skip=1');
  const endAct = await evalJs(`(async () => {
    const c = window.__card, h = window.__hass, d = new Date(), m = d.getHours() * 60 + d.getMinutes();
    const s = Math.max(0, Math.min(m - 5, 1420)), e = Math.min(1440, s + 20);
    const p = c._plans.find((x) => x.tag === 'sbc-demo2');
    await c.savePlan({ ...p, days: p.days.map(() => [{ s, e }]) });
    const x = JSON.parse(JSON.stringify(c._plans.find((y) => y.tag === 'sbc-demo2')));
    x.days.forEach((b) => { b[0].from = '2099-12-31'; });
    window.__calls.length = 0;
    c.hass = { ...h, callService: async (dom, ...a) => { if (dom !== 'scheduler') throw 3; return h.callService(dom, ...a); } };
    let err = null; try { await c.savePlan(x); } catch (z) { err = z; }
    c.hass = h; const before = window.__calls.filter((z) => z.domain === 'switch').length;
    await c.savePlan(x);
    return [err, before, window.__calls.filter((z) => z.domain === 'switch').map((z) => z.service + z.data.entity_id).join()];
  })()`);
  check('running bar skipped, connection lost: end action is sent by the second try', endAct[0] === 3 && endAct[1] === 0 && endAct[2] === 'turn_offswitch.garden_pump', endAct);
  // the same with a moved clock: bar 11:50-12:10, tries at the given times. lost: which calls are lost in each try; next: another bar of the plan
  const late = (times, lost, next, once) => open('lang=de&skip=1').then(() => evalJs(`(async () => {
    const c = window.__card, h = window.__hass, Real = Date; let off = 0;
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } };
    const clock = (m) => { const d = new Real(); d.setHours(0, m, 20, 0); off = d - Real.now(); };
    clock(700);
    const days = (b) => Array.from({ length: 7 }, () => JSON.parse(JSON.stringify(b)));
    const p = c._plans.find((x) => x.tag === 'sbc-demo2'), next = ${JSON.stringify(next || [])};
    await c.savePlan({ ...p, days: days([{ s: 710, e: 730 }, ...next]) });
    const x = JSON.parse(JSON.stringify(c._plans.find((y) => y.tag === 'sbc-demo2')));
    const t = new Date(); t.setDate(t.getDate() + 1);
    const from = ${!!once} ? [t.getFullYear(), t.getMonth() + 1, t.getDate()].map((n) => String(n).padStart(2, '0')).join('-') : '2099-12-31';
    x.days.forEach((b) => { b[0].from = from; });
    const out = [], times = ${JSON.stringify(times)};
    for (let i = 0; i < times.length; i++) {
      clock(times[i]); window.__calls.length = 0;
      c.hass = i === times.length - 1 ? h : { ...h, callService: async (dom, ...a) => { if (dom === ${JSON.stringify(lost)}[i]) throw 3; return h.callService(dom, ...a); } };
      try { await c.savePlan(x); out.push('ok'); } catch (e) { out.push('lost'); }
      out.push(window.__calls.filter((z) => z.domain === 'switch').map((z) => z.service).join());
    }
    window.Date = Real;
    return out.join(' ');
  })()`));
  const lateGot = [await late([720, 750], ['switch']), await late([720, 1500], ['switch']), await late([720, 750], ['scheduler']), await late([700, 720, 750], ['scheduler', 'switch']), await late([720, 750], ['switch'], [{ s: 740, e: 800 }]),
    // skipped once, second try after midnight
    await late([720, 1500], ['switch'], null, true), await late([720, 1500, 1510], ['switch', 'switch'], null, true), await late([720, 1500], ['scheduler'], null, true), await late([720, 1500, 1510], ['scheduler', 'switch'], null, true)];
  const lateWant = ['lost  ok turn_off', 'lost  ok turn_off', 'lost  ok turn_off', 'lost  lost  ok turn_off', 'lost  ok ', 'lost  ok turn_off', 'lost  lost  ok turn_off', 'lost  ok turn_off', 'lost  lost  ok turn_off'];
  check('running bar skipped, second try after its end: end action still sent, not if another bar runs', lateGot.join('|') === lateWant.join('|'), lateGot);
  // the same with a plan that depends on a state: several schedules, the connection breaks after each of them
  const depLate = [];
  for (let k = 0; k < 8; k++) {
    await open('lang=de&skip=1&dep=1');
    const r = await evalJs(`(async () => {
      const c = window.__card, h = window.__hass, Real = Date; let off = 0, n = 0;
      window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } };
      const clock = (m) => { const d = new Real(); d.setHours(0, m, 20, 0); off = d - Real.now(); };
      clock(720);
      const x = JSON.parse(JSON.stringify(c._plans.find((y) => y.tag === 'sbc-demo6')));
      x.days.forEach((b) => { b[0].from = '2099-12-31'; });
      window.__calls.length = 0;
      c.hass = { ...h, callService: async (...a) => { if (n++ === ${k}) throw 3; return h.callService(...a); } };
      let lost = false; try { await c.savePlan(x); } catch (e) { lost = true; }
      const first = window.__calls.filter((z) => z.domain === 'cover').length;
      clock(1100); c.hass = h; await c.savePlan(x);
      window.Date = Real;
      return [lost, first, window.__calls.filter((z) => z.domain === 'cover').map((z) => z.service).join()];
    })()`);
    depLate.push(r);
    if (!r[0]) break;
  }
  check('running bar that depends on a state skipped, interrupted after every call: end action is always sent', depLate.length > 4 && !depLate[depLate.length - 1][0] && depLate.filter((r) => r[0]).every((r) => r[1] === 0 && r[2] === 'close_cover'), depLate);
  // switched off plan: deleted, answer lost, then saved again in the same editor
  await open('lang=de');
  const delSave = await evalJs(`(async () => {
    const c = window.__card, h = window.__hass;
    for (const s of c._plans.find((p) => p.tag === 'sbc-demo3').schedules) await h.callService('scheduler', 'edit', { entity_id: s.entity_id, tags: [...s.tags, 'mine'] });
    await c._load();
    c.openEditor(c._plans.find((p) => p.tag === 'sbc-demo3'));
    c.hass = { ...h, get states() { return h.states; }, callService: async (...a) => { await h.callService(...a); throw 3; } };
    const click = (id) => { ${ED}.getElementById(id).click(); return new Promise((r) => setTimeout(r, 40)); };
    for (let i = 0; i < 5 && (await h.callWS({ type: 'scheduler' })).some((x) => x.tags.includes('sbc-demo3')); i++) await click('del');
    const open = !!c._editor, left = (await h.callWS({ type: 'scheduler' })).filter((x) => x.tags.includes('sbc-demo3')).length;
    c.hass = h; await click('save');
    return [open, left, (await h.callWS({ type: 'scheduler' })).filter((x) => x.tags.includes('sbc-demo3')).map((x) => h.states[x.entity_id].state + x.tags.includes('mine'))];
  })()`);
  check('switched off plan deleted, answer lost, then saved: stays switched off, keeps own tags', delSave[0] && delSave[1] === 0 && delSave[2].length > 0 && delSave[2].every((s) => s === 'offtrue'), delSave);

  await open('lang=de&plan=sbc-demo2&skip=1');
  // plans are loaded again while a date is being picked
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await evalJs(`window.__noSched = false; ${CARD}.querySelector('[data-sk]').click(); window.__date = ${CARD}.querySelector('input[type=date]'); window.__date.focus()`);
  await evalJs('window.__subs.length = 0');
  await edit('10:00:00', '11:00:00');
  await evalJs(`window.__hass.connection.dispatchEvent(new Event('ready'))`);
  await sleep(300);
  const cl = () => evalJs(`Math.round(parseFloat(${CARD}.querySelector('.tk .b').style.left) * 14.4)`);
  const kd = [await evalJs(`window.__date === ${CARD}.querySelector('input[type=date]')`), await cl()];
  await evalJs('window.__date.blur()');
  await sleep(100);
  check('skip menu: date field is kept, the new plan follows', kd[0] && kd[1] === 330 && (await cl()) === 600, [kd, await cl()]);

  // ---------- one bar over midnight
  const nightSlots = (slots) => evalJs(`(async () => {
    const act = (x) => [{ service: 'switch.turn_' + x, entity_id: 'switch.garden_pump', service_data: {} }];
    await window.__hass.callService('scheduler', 'edit', { entity_id: 'switch.schedule_garden', timeslots: ${JSON.stringify(slots)}.map(([start, stop, x]) => ({ start, stop, actions: act(x) })) });
  })()`);
  const nightStored = () => evalJs(`(async () => (await window.__hass.callWS({ type: 'scheduler' })).filter((x) => x.tags.includes('sbc-demo2')).map((x) => [x.weekdays.join(), x.start_date || '', x.tags.filter((t) => t.startsWith('sbc_to_')).join(), ...x.timeslots.map((t) => t.start + '-' + t.stop + ' ' + t.actions[0].service.slice(12))].join(' | ')))()`);
  const pieces = (root, sel) => evalJs(`[...${root}.querySelectorAll('${sel}')].map((b) => [...b.classList].slice(1).join('.') + ' ' + [b.style.left || b.style.top, b.style.width || ''].map((x) => x && Math.round(parseFloat(x) * 14.4)).join('+'))`);
  await viewport(900, 1000);
  await open('lang=de&plan=sbc-demo2&skip=1');
  await nightSlots([['00:00:00', '06:00:00', 'on'], ['06:00:00', '20:59:59', 'off'], ['21:00:00', '00:00:00', 'on']]);
  await sleep(300);
  await evalJs(`${CARD}.querySelector('.pn').click()`);
  await sleep(300);
  col = await rectOf(ED, '.col[data-col="0"]');
  await click(col.x + col.w / 2, colY(col, 1350));
  await shot('30-night-join');
  const joinBtn = await evalJs(`${ED}.getElementById('pjoin')?.textContent`);
  await evalJs(`${ED}.getElementById('pjoin').click()`);
  await sleep(200);
  days = await evalJs('window.__card._editor.plan.days');
  check('night: two bars become one', joinBtn === 'Über Mitternacht verbinden' && days.every((d) => JSON.stringify(d) === '[{"s":1260,"e":1800}]'), [joinBtn, days[0]]);
  check('night: both pieces are visible and selected, no join button', JSON.stringify(await evalJs(`[...${ED}.querySelectorAll('.col .bar')].map((b) => b.classList.contains('sel') + (b.classList.contains('n2') ? 'n2' : 'n1')).sort()`)) === '["truen1","truen2"]' && await evalJs(`!${ED}.getElementById('pjoin') && ${ED}.getElementById('pe').value === '06:00'`));
  await shot('31-night-editor');
  // lower edge of the piece in the morning, new bars only after it
  col = await rectOf(ED, '.col[data-col="0"]');
  await drag(col.x + col.w / 2, colY(col, 360) - 2, col.x + col.w / 2, colY(col, 420));
  await drag(col.x + col.w / 2, colY(col, 180), col.x + col.w / 2, colY(col, 240));
  const d1 = await evalJs('JSON.stringify(window.__card._editor.plan.days[0])');
  await drag(col.x + col.w / 2, colY(col, 600), col.x + col.w / 2, colY(col, 300));
  const d2 = await evalJs('JSON.stringify(window.__card._editor.plan.days[3])');
  check('night: resize in the morning, move keeps the length', d1 === '[{"s":1320,"e":1920}]', d1);
  const nb = JSON.parse(d2); const nt = nb.find((b) => b.e > 1440);
  check('night: a new bar starts after the end of the night', nb.length === 2 && nt.e === 1920 && nb[0].s === 480, d2);
  await evalJs(`${ED}.querySelector('#x, .x, [data-close]')?.click()`);

  await open('lang=de&plan=sbc-demo2&skip=1');
  await nightSlots([['06:00:00', '20:59:59', 'off'], ['21:00:00', '06:00:00', 'on']]);
  await sleep(800);
  check('night: overview shows both pieces in one row', JSON.stringify(await pieces(CARD, '.tk .b')) === '["n1 1260+180","n2 0+360"]', await pieces(CARD, '.tk .b'));
  const tip = await evalJs(`${CARD}.querySelector('.tk .n2').title`);
  check('night: time as text', /21:00.06:00/.test(tip), tip);
  // 03:00: a tap on either piece skips the running night, a second tap takes it back
  await evalJs(`(() => { const Real = Date; const d = new Real(); d.setHours(3, 0, 20, 0); const off = d - Real.now(); window.__Real = Real;
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } }; window.__calls.length = 0; })()`);
  const iso = await evalJs(`(() => { const n = new Date(); return [n.getFullYear(), n.getMonth() + 1, n.getDate()].map((x) => String(x).padStart(2, '0')).join('-'); })()`);
  await evalJs(press(CARD, 0));
  await sleep(500);
  const offNow = await evalJs(`window.__calls.filter((c) => c.domain === 'switch' && c.service === 'turn_off').length`);
  const sk = [await nightStored(), await pieces(CARD, '.tk .b')];
  check('night: skipped at 3:00 = off now, this night only', offNow === 1 && sk[0].length === 1 && sk[0][0].includes(iso) && JSON.stringify(sk[1]) === '["n1 1260+180","n2.skipd 0+360"]', [offNow, sk]);
  await shot('32-night-skipped');
  await evalJs(press(CARD, 1));
  await sleep(500);
  check('night: second tap takes it back', !(await nightStored())[0].includes(iso) && JSON.stringify(await pieces(CARD, '.tk .b')) === '["n1 1260+180","n2 0+360"]', await nightStored());
  // the same with a bar on one day only: the card has to start the device itself
  await evalJs(`(async () => { const c = window.__card; const p = JSON.parse(JSON.stringify(c._plans.find((x) => x.tag === 'sbc-demo2'))); window.__daily = p;
    const q = JSON.parse(JSON.stringify(p)); const y = (new Date().getDay() + 5) % 7; q.days = q.days.map((d, i) => (i === y ? [{ s: 1260, e: 1800 }] : [])); window.__calls.length = 0; await c.savePlan(q); })()`);
  const sw = () => evalJs(`window.__calls.filter((c) => c.domain === 'switch').map((c) => c.service + ' ' + [].concat(c.data.entity_id).map((e) => (e.startsWith('switch.schedule') ? 'plan' : e)).filter((e, i, a) => a.indexOf(e) === i)).join()`);
  await sleep(300);
  check('night: unequal days, saved at 3:00 = on now', (await sw()) === 'turn_on switch.garden_pump', await sw());
  await evalJs('window.__calls.length = 0');
  await evalJs(press(CARD, 0)); await sleep(500);
  const un1 = await sw();
  await evalJs('window.__calls.length = 0');
  await evalJs(press(CARD, 0)); await sleep(500);
  check('night: unequal days, skipped and taken back at 3:00', un1 === 'turn_off switch.garden_pump' && (await sw()) === 'turn_on switch.garden_pump', [un1, await sw()]);
  await evalJs('window.__calls.length = 0');
  await evalJs(`${CARD}.querySelector('.tg input').click()`); await sleep(500);
  const un2 = await sw();
  await evalJs('window.__calls.length = 0');
  await evalJs(`${CARD}.querySelector('.tg input').click()`); await sleep(500);
  check('night: unequal days, plan switched off and on at 3:00', un2 === 'turn_off plan' && (await sw()) === 'turn_on plan,turn_on switch.garden_pump', [un2, await sw()]);
  await evalJs('window.Date = window.__Real');
  await open('lang=de&plan=sbc-demo2&skip=1');
  await nightSlots([['06:00:00', '20:59:59', 'off'], ['21:00:00', '06:00:00', 'on']]);
  await sleep(500);

  // not every day: entered with the time fields
  await evalJs(`${CARD}.querySelector('.pn').click()`);
  await sleep(300);
  await evalJs(`${ED}.querySelector('#mode button[data-m="week"]').click()`);
  await sleep(200);
  col = await rectOf(ED, '.col[data-col="1"]');
  await click(col.x + col.w / 2, colY(col, 1350));
  await evalJs(`${ED}.getElementById('pdel').click()`);
  await sleep(200);
  check('night: week, the last night lasts until Saturday', (await evalJs(`[...${ED}.querySelectorAll('.col')].map((c) => c.querySelectorAll('.n1').length + '/' + c.querySelectorAll('.n2').length).join()`)) === '1/1,0/1');
  await shot('33-night-week');
  col = await rectOf(ED, '.col[data-col="0"]');
  await click(col.x + col.w / 2, colY(col, 1350));
  await evalJs(`(() => { const f = ${ED}.getElementById('pe'); f.value = '05:30'; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  await evalJs(`${ED}.getElementById('save').click()`);
  await sleep(600);
  const nw = (await nightStored()).sort();
  check('night: week stored with the end on the next day', JSON.stringify(nw) === JSON.stringify(['mon |  | sbc_to_0530 | 21:00:00-00:00:00 on', 'sat |  |  | 05:30:00-23:59:59 off', 'tue,wed,thu,fri |  | sbc_to_0530 | 05:30:00-20:59:59 off | 21:00:00-00:00:00 on']), nw);
  await sleep(200);
  check('night: week in the overview', JSON.stringify(await pieces(CARD, '.tk .b')) === '["n1 1260+180","n2 0+330","n2 0+330"]', await pieces(CARD, '.tk .b'));
  await shot('34-night-week-overview');
  await open('lang=de&plan=sbc-demo2&view=compact');
  await nightSlots([['06:00:00', '20:59:59', 'off'], ['21:00:00', '06:00:00', 'on']]);
  await sleep(800);
  check('night: compact', JSON.stringify(await pieces(CARD, '.tk .b')) === '["n1 1260+180","n2 0+360"]', await pieces(CARD, '.tk .b'));
  await shot('35-night-compact');
  }

  // ---------- start actions depend on a state
  if (!PART || PART === '3') {
    const sn = () => evalJs(`${CARD}.querySelector('.dp').textContent`);
    const openDep = async () => { await evalJs(`${CARD}.querySelector('.plan .pn').click()`); await sleep(300); };
    const cases = () => evalJs(`[...${ED}.querySelectorAll('.dcase')].map((c) => [c.querySelector('b').textContent, c.classList.contains('cur'), ...[...c.querySelectorAll('.act')].map((a) => a.querySelector('select').value + (a.querySelector('input') ? ' ' + a.querySelector('input').value : ''))].join('|'))`);
    const set = (sel, v) => evalJs(`(() => { const e = ${ED}.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const dc = (c) => { const s = (c.data.timeslots || [])[0] || {}; return [c.service, (c.data.tags || []).includes('sbc_dep') ? 'dep' : '', (s.conditions || []).map((x) => x.match_type + ' ' + x.value).join('+'), s.actions ? s.actions[0].service_data.position ?? '' : ''].join('|'); };
    const save = async () => { await evalJs(`window.__calls.length = 0; ${ED}.getElementById('save').click()`); await sleep(600); return evalJs('window.__calls'); };
    await viewport(520, 900);
    await open('lang=de&dep=1&plan=sbc-demo6&skip=1');
    check('dep: overview shows state and action', (await sn()) === 'House mode: Away → Position 30 %', await sn());
    await evalJs("window.__setState('input_select.house_mode', 'Holiday')");
    check('dep: state without action', (await sn()) === 'House mode: Holiday → keine Aktion', await sn());
    await evalJs("window.__setState('input_select.house_mode', 'Home')");
    check('dep: overview follows the state', (await sn()) === 'House mode: Home → Position 80 %', await sn());
    await shot('30-dep-overview');
    await openDep();
    check('dep: editor shows all states', JSON.stringify(await cases()) === '["Home|true|position 80","Away|false|position 30","Holiday|false|"]', await cases());
    await evalJs(`${ED}.getElementById('devices').scrollIntoView()`);
    await shot('31-dep-editor');
    await evalJs(`window.__conf = 0; window.confirm = () => { window.__conf++; return true; }; ${ED}.getElementById('cancel').click()`);
    check('dep: unchanged plan closes without question', (await evalJs('window.__conf')) === 0 && !(await evalJs(`!!${ED}`)));
    await openDep();
    await set('[data-s="c2_0:start"]', 'position');
    await set('[data-v="c2_0:start"]', '100');
    let c = await save();
    check('dep: save adds a schedule for the new state', JSON.stringify(c.map(dc)) === '["edit||is Home+not Home|","edit|dep|is Home|80","edit|dep|is Away|30","add|dep|is Holiday|100"]', c.map(dc));
    const tapDep = async () => { const q = await rectOf(CARD, '.tk .b'); await click(q.x + q.w / 2, q.y + q.h / 2); };
    await evalJs('window.__calls.length = 0');
    await tapDep();
    await sleep(700);
    c = (await evalJs('window.__calls')).filter((x) => x.service === 'edit');
    check('dep: tap skips the bar in all states', c.length === 4 && c.every((x) => x.data.start_date) && (await evalJs(`${CARD}.querySelectorAll('.b.skipd').length`)) === 1, c.map((x) => x.data.start_date));
    await tapDep();
    await sleep(700);
    check('dep: tap again restores it', await evalJs(`${CARD}.querySelectorAll('.b.skipd').length === 0 && ${CARD}.querySelectorAll('.b').length === 1`));
    await openDep();
    await evalJs(`${ED}.querySelector('[data-cx="2"]').click()`);
    check('dep: removed state becomes selectable, otherwise is offered', (await cases())[2] === 'Sonst (alle anderen Werte)|false|' && await evalJs(`!!${ED}.getElementById('depsel')`), await cases());
    await set('[data-s="o_0:start"]', 'open');
    c = await save();
    check('dep: otherwise is stored', c.length === 4 && dc(c[3]) === 'edit|dep|not Home+not Away|', c.map(dc));
    await openDep();
    await evalJs(`${ED}.getElementById('depon').click()`);
    c = await save();
    check('dep: switched off = one normal schedule', JSON.stringify(c.map((x) => x.service)) === '["edit","remove","remove","remove"]' && c[0].data.tags.length === 1 && c[0].data.timeslots.length === 2, c.map(dc));
    check('dep: no text without dependency', await evalJs(`!${CARD}.querySelector('.dp')`));

    // existing plan: pick a person, add a zone as own value
    await open('lang=de&plan=sbc-demo1');
    await openDep();
    await evalJs(`${ED}.getElementById('depon').click(); ${ED}.getElementById('save').click()`);
    check('dep: state is required', (await evalJs(`${ED}.getElementById('err').textContent`)).includes('Status'));
    await evalJs(`${ED}.getElementById('dep').scrollIntoView()`);
    const r = await rectOf(ED, '#dep input:not([type=checkbox])');
    await click(r.x + 20, r.y + r.h / 2);
    if (!(await evalJs(`${ED}.getElementById('dep').textContent`)).includes('person.alex')) await click(r.x + 20, r.y + r.h / 2);
    const list = await evalJs(`${ED}.getElementById('dep').textContent`);
    check('dep: picker offers states, no numbers', list.includes('person.alex') && list.includes('input_select.house_mode') && !list.includes('sensor.greenhouse_temperature') && !list.includes('switch.schedule_'), list.slice(0, 300));
    await shot('32-dep-pick');
    const it = await evalJs(`(() => { const e = [...${ED}.querySelectorAll('#dep *')].filter((x) => x.textContent.includes('person.alex')).pop(); const q = e.getBoundingClientRect(); return { x: q.x + 10, y: q.y + q.height / 2 }; })()`);
    await click(it.x, it.y);
    check('dep: person offers home / away / otherwise', JSON.stringify(await cases()) === '["home|true|on","not_home|false|on","Sonst (alle anderen Werte)|false|"]', await cases());
    await set('[data-s="c1_0:start"]', '');
    await set('#depval', 'Work');
    await evalJs(`${ED}.getElementById('depplus').click()`);
    check('dep: own value added', (await cases())[2] === 'Work|false|on', await cases());
    await viewport(390, 844, true);
    await sleep(150);
    await evalJs(`${ED}.getElementById('dep').scrollIntoView()`);
    await shot('33-dep-editor-mobile');
    check('dep: mobile without overflow', (await evalJs(`(() => { const d=${ED}.querySelector('.body'); return d.scrollWidth - d.clientWidth; })()`)) <= 1);
    await viewport(520, 900);
    c = await save();
    check('dep: only used states are stored, per day group', c.filter((x) => (x.data.tags || []).includes('sbc_dep')).length === 4 && !JSON.stringify(c).includes('not_home') && (await evalJs(`${CARD}.querySelectorAll('.b').length`)) === 2, c.map(dc));

    // the end action depends on the state too
    const err = () => evalJs(`${ED}.getElementById('err').textContent`);
    const flip = async (id) => { await evalJs(`${ED}.getElementById('${id}').click()`); await sleep(100); };
    const acts = (c) => c.map((x) => c.indexOf(x) + ':' + x.service + ((x.data.tags || []).includes('sbc_dep') ? ' dep ' : ' ') + (x.data.timeslots || []).map((s) => s.start.slice(0, 5) + '-' + (s.stop || '').slice(0, 8) + ' ' + (s.conditions || []).map((q) => q.match_type + ' ' + q.value).join('+') + '=' + (s.actions[0].service_data.position ?? s.actions[0].service)).join(', '));
    await open('lang=de&dep=1&plan=sbc-demo6&skip=1');
    await openDep();
    check('dep end: switch is off for a start-only plan', await evalJs(`${ED}.getElementById('depon').checked && !${ED}.getElementById('depend').checked`));
    await flip('depend');
    let cs = await cases();
    check('dep end: end action per state, taken from "At end"', cs.length === 3 && cs.every((x) => x.split('|').length === 4), cs);
    await set('[data-s="c0_0:end"]', 'position');
    await set('[data-v="c0_0:end"]', '5');
    await set('[data-s="c1_0:end"]', 'position');
    await set('[data-v="c1_0:end"]', '15');
    await set('[data-s="c2_0:end"]', '');
    await evalJs(`${ED}.getElementById('dep').scrollIntoView()`);
    await shot('35-dep-end-editor');
    await viewport(390, 844, true);
    await sleep(150);
    await evalJs(`${ED}.getElementById('dep').scrollIntoView()`);
    await shot('36-dep-end-mobile');
    check('dep end: mobile without overflow', (await evalJs(`(() => { const d=${ED}.querySelector('.body'); return d.scrollWidth - d.clientWidth; })()`)) <= 1);
    await viewport(520, 900);
    c = await save();
    const both = acts(c);
    const forState = (v) => both.filter((x) => x.includes(' dep ') && x.includes('is ' + v + '='));
    check('dep end: start and end stored per state', forState('Home').length === 1 && forState('Home')[0].includes('=80') && forState('Home')[0].includes('=5') && forState('Away')[0].includes('=30') && forState('Away')[0].includes('=15') && !forState('Holiday').length, both);
    check('dep end: nothing runs without a state', c.filter((x) => x.service !== 'remove').every((x) => x.data.timeslots.every((s) => (s.conditions || []).length)), both);
    await evalJs("window.__setState('input_select.house_mode', 'Away')");
    check('dep end: overview shows start and end', (await sn()) === 'House mode: Away → Start: Position 30 % · Ende: Position 15 %', await sn());
    await shot('37-dep-end-overview');
    await openDep();
    cs = await cases();
    check('dep end: read back', JSON.stringify(cs.map((x) => x.split('|').slice(2))) === '[["position 80","position 5"],["position 30","position 15"],["",""]]', cs);
    await evalJs(`window.__conf = 0; window.confirm = () => { window.__conf++; return true; }; ${ED}.getElementById('cancel').click()`);
    check('dep end: unchanged plan closes without question', (await evalJs('window.__conf')) === 0 && !(await evalJs(`!!${ED}`)));
    await openDep();
    await flip('depon');
    c = await save();
    const only = acts(c);
    check('dep end: only the end depends', only.some((x) => x.includes(' dep ') && x.includes('=15')) && !only.some((x) => x.includes(' dep ') && x.includes('=30')), only);
    await openDep();
    check('dep end: only the end, read back', await evalJs(`!${ED}.getElementById('depon').checked && ${ED}.getElementById('depend').checked`) && (await cases()).every((x) => x.split('|').length === 3), await cases());
    await evalJs(`${ED}.getElementById('dep').scrollIntoView()`);
    await shot('38-dep-end-only');
    await set('[data-s="c0_0:end"]', '');
    await set('[data-s="c1_0:end"]', '');
    await evalJs(`${ED}.getElementById('save').click()`);
    check('dep end: an action is required', (await err()).includes('Beim Ende'), await err());
    await set('[data-s="c0_0:end"]', 'close');
    await flip('depend');
    c = await save();
    check('dep end: both off = one normal schedule', c.filter((x) => x.service !== 'remove').length === 1 && c[0].data.tags.length === 1 && (await evalJs(`!${CARD}.querySelector('.dp')`)), acts(c));

    // English, picture for the README
    await viewport(520, 760);
    await open('lang=en&dep=1&plan=sbc-demo6');
    check('dep: english text', (await sn()) === 'House mode: Away → position 30 %' || (await sn()) === 'House mode: Away → Position 30 %', await sn());
    await openDep();
    await evalJs(`${ED}.getElementById('devices').previousElementSibling.scrollIntoView()`);
    await shot('34-dep-english');
  }

  // ---------- real data (optional)
  if (process.env.DATA_DIR) {
    await viewport(520, 900);
    await open('lang=de&data=1');
    const real = await evalJs(`[...${CARD}.querySelectorAll('.plan')].map(p => p.querySelector('.pn').textContent + ' | ' + p.querySelector('.ps').textContent)`);
    check('real data rendered', real.length > 0, real);
    await shot('07-real-overview');
    await evalJs(`${CARD}.querySelector('.plan .pn').click()`);
    await sleep(300);
    await shot('08-real-editor');
  }
  check('no JS errors', errors.length === 0, errors);
} catch (e) {
  check('run', false, String(e && e.stack || e));
} finally {
  ws.close();
  proc.kill();
  server.close();
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed, screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
