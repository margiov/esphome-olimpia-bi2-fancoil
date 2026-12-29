// Fan coil page served by the ESP: state from /events (SSE), commands via POST.
const MODES = [['OFF', 'Off'], ['HEAT', 'Heat'], ['COOL', 'Cool'], ['AUTO', 'Auto']];
const FAN_LEVELS = [['Auto', 'Auto'], ['Night', 'Night'], ['Low', 'Low'], ['High', 'High']];
const PARAM = ['Minimum setpoint', 'Maximum setpoint', 'Hysteresis 204', 'Hysteresis 205', 'Minimum fan speed cooling', 'Minimum fan speed heating',
  'Maximum auto fan speed cooling', 'Maximum auto fan speed heating', 'Night fan speed', 'Maximum fan speed', 'Minimum heating water temperature', 'Maximum cooling water temperature'];
const DIAG = [['binary_sensor/Remote control active', 'Remote control'], ['binary_sensor/Valve EV1', 'Valve EV1'], ['binary_sensor/Valve EV2', 'Valve EV2'],
  ['sensor/Requested fan speed', 'Requested fan speed'], ['sensor/Alarm code', 'Alarm code'],
  ['sensor/Fan coil Modbus errors', 'Modbus errors'], ['sensor/WiFi signal', 'Wi-Fi signal'], ['text_sensor/ESPHome version', 'Firmware version']];
const CLIMATE = 'climate/Climate', FAN = 'select/Fan', MANUAL = 'number/Manual room temperature', AUTO_OFF = 'switch/Auto-off without temperature';

document.documentElement.lang = 'en';
const meta = document.createElement('meta');
meta.name = 'viewport'; meta.content = 'width=device-width,initial-scale=1';
document.head.append(meta);

const seg = (id, items) => `<div class="seg" id="${id}" role="group">${items.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="false">${t}</button>`).join('')}</div>`;
const fact = (id, t) => `<div><dt>${t}</dt><dd id="${id}">–</dd></div>`;
document.body.insertAdjacentHTML('beforeend', `<main>
<header><h1 id="devname">Fan coil</h1><span class="link bad" id="link" role="status">Connecting…</span></header>
<section class="hero" id="hero">
 <div class="dial"><svg id="dial" viewBox="0 0 300 300" tabindex="0" role="slider" aria-label="Target temperature">
  <path class="trk"/><path class="val"/><line class="tick"/><circle class="knob" r="13"/></svg>
  <div class="mid"><small>Target</small><div class="big"><span id="set">–</span><sup>°C</sup></div><small id="amb"></small></div></div>
 <div class="step"><button type="button" id="minus" aria-label="Lower by half a degree">−</button><button type="button" id="plus" aria-label="Raise by half a degree">+</button></div>
 <p class="say" id="say" role="status"></p>
</section>
<div class="col">
 <section><h2>Mode</h2>${seg('modes', MODES)}<h2 style="margin-top:20px">Fan</h2>${seg('fan', FAN_LEVELS)}</section>
 <section><dl class="facts">${fact('water', 'Water')}${fact('rpm', 'Fan')}${fact('valve', 'Valve')}${fact('probes', 'Probes')}</dl></section>
 <section><h2>Room temperature</h2><p class="note" id="source"></p>
  <form id="fman" novalidate><label>Manual value (°C)<input id="man" type="text" inputmode="decimal" autocomplete="off" placeholder="E.g. 20.5"></label>
  <button>Save</button><button type="button" id="clear" hidden>Remove</button><p class="msg" id="mmsg" role="status"></p></form>
  <label class="chk"><input id="autooff" type="checkbox" disabled> Turn off after 20 minutes without a temperature</label></section>
</div>
<details><summary>Parameters and diagnostics</summary><table><tbody id="tab"></tbody></table></details>
<details id="network"><summary>Wi-Fi network</summary><p class="msg" id="nmsg" role="status"></p><table><tbody id="ntab"></tbody></table>
 <form id="fip" autocomplete="off" novalidate><h2>IP address</h2><div class="seg two" id="mode" role="group"><button type="button" data-v="dhcp">Automatic (DHCP)</button><button type="button" data-v="static">Static</button></div>
  <div id="fields"><p class="note">Choose a free address outside the router’s DHCP range. After the restart, open the page at the new address within 3 minutes to confirm it, otherwise the ESP goes back to the current one.</p>
  <label>IP address<input id="i_ip" inputmode="decimal"></label><label>Netmask<input id="i_mask" inputmode="decimal"></label><label>Gateway<input id="i_gw" inputmode="decimal"></label><label>DNS<input id="i_dns" inputmode="decimal"></label></div>
  <p class="msg" id="imsg" role="status"></p><button id="iok">Apply</button></form>
 <form id="fwifi" autocomplete="off" novalidate><h2>Change network</h2>
  <p class="note">2.4 GHz networks only. The ESP restarts and tries the new network: if it cannot connect, it goes back to the current one after about a minute and a half. The IP address returns to automatic.</p>
  <label>Network name<input id="ssid" type="text" maxlength="32" autocapitalize="none" spellcheck="false"></label>
  <label>Password<input id="psk" type="password" maxlength="64" autocomplete="new-password"></label>
  <label class="chk"><input id="show" type="checkbox"> Show password</label>
  <p class="msg" id="wmsg" role="status"></p>
  <button id="nok">Test and save</button><button type="button" id="nfw" hidden>Use the firmware network</button>
  <p class="note">The password is sent to the ESP unencrypted: only change it from a network you trust.</p></form>
 <h2 class="gap">Fallback network</h2><p class="note">If the home Wi-Fi is unreachable, the ESP creates this network. Connect to it and open http://192.168.4.1 to find this same page.</p><table><tbody id="aptab"></tbody></table>
 <form id="fap" autocomplete="off" novalidate><label>New password<input id="appsk" type="password" maxlength="63" autocomplete="new-password"></label>
  <label class="chk"><input id="apshow" type="checkbox"> Show password</label>
  <p class="msg" id="amsg" role="status"></p><button>Save password</button><button type="button" id="apfw" hidden>Use the firmware password</button>
  <p class="note">8 to 63 characters. Write it down: this page cannot show the saved one.</p></form>
 <h2 class="gap">Test the fallback network</h2><p class="note">The ESP simulates a missing Wi-Fi for 6 minutes. Its own network appears after about a minute and a half: connect from your phone and open http://192.168.4.1. It then returns to the home Wi-Fi by itself.</p>
 <p class="msg" id="tmsg" role="status"></p><button type="button" id="tap">Start test</button></details>
<details id="device"><summary>Device</summary><table><tbody id="dtab"></tbody></table><p class="note gap">Restarting the ESP takes a few seconds and keeps the fan coil settings.</p>
 <p class="msg" id="dmsg" role="status"></p><button type="button" id="restart">Restart the ESP</button></details>
<footer class="note" id="version"></footer>
</main>`);

const $ = i => document.getElementById(i), E = {};
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const fmt = (n, d = 1) => n == null ? '–' : n.toFixed(d);
const val = k => E[k] ? num(E[k].value) : null;
const st = k => E[k] ? E[k].state : null;
let lastSeen = 0, draft = null, draftEnd = 0, timer = 0, notice = '', dragging = false;

// ---- dial: 270 degrees, from min to max
const svg = $('dial'), R = 124, A0 = 135, SPAN = 270;
const pt = (f, r = R) => { const a = (A0 + f * SPAN) * Math.PI / 180; return [150 + r * Math.cos(a), 150 + r * Math.sin(a)]; };
const arc = (a, b) => `M${pt(a)}A${R} ${R} 0 ${(b - a) * SPAN > 180 ? 1 : 0} 1 ${pt(b)}`;
svg.querySelector('.trk').setAttribute('d', arc(0, 1));
const limits = () => { const c = E[CLIMATE] || {}; return [num(c.min_temp) ?? 15, num(c.max_temp) ?? 30]; };
const fraction = t => { const [a, b] = limits(); return Math.min(1, Math.max(0, (t - a) / (b - a))); };
const target = () => draft ?? num(E[CLIMATE]?.target_temperature);

async function send(id, action, verb = 'set') {
  const [d, ...n] = id.split('/');
  try {
    const r = await fetch(`/${d}/${encodeURIComponent(n.join('/'))}/${verb}${action ? '?' + action : ''}`, { method: 'POST' });
    if (!r.ok) throw 0;
    notice = '';
    return true;
  } catch { notice = 'Command failed. Try again.'; draft = null; render(); return false; }
}
function setTarget(t) {
  const [a, b] = limits();
  draft = Math.min(b, Math.max(a, Math.round(t * 2) / 2));
  draftEnd = Date.now() + 5000;
  clearTimeout(timer);
  timer = setTimeout(() => send(CLIMATE, 'target_temperature=' + draft), 600);
  render();
}
const nudge = d => { const t = target(); if (t != null) setTarget(t + d); };
$('minus').onclick = () => nudge(-.5);
$('plus').onclick = () => nudge(.5);
function fromPoint(e) {
  const q = svg.getBoundingClientRect(), x = e.clientX - q.left - q.width / 2, y = e.clientY - q.top - q.height / 2;
  let g = (Math.atan2(y, x) * 180 / Math.PI - A0 + 720) % 360;
  if (g > SPAN) g = g > SPAN + (360 - SPAN) / 2 ? 0 : SPAN;
  const [a, b] = limits();
  setTarget(a + g / SPAN * (b - a));
}
svg.onpointerdown = e => {
  const q = svg.getBoundingClientRect(), d = Math.hypot(e.clientX - q.left - q.width / 2, e.clientY - q.top - q.height / 2) / q.width * 300;
  if (d < 95 || target() == null) return;   // ring only
  dragging = true; svg.setPointerCapture(e.pointerId); fromPoint(e);
};
svg.onpointermove = e => { if (dragging) fromPoint(e); };
svg.onpointerup = svg.onpointercancel = () => { dragging = false; };
svg.onkeydown = e => {
  const d = { ArrowUp: .5, ArrowRight: .5, ArrowDown: -.5, ArrowLeft: -.5 }[e.key];
  if (d) { e.preventDefault(); nudge(d); }
};

$('modes').onclick = e => { const v = e.target.dataset.v; if (v) send(CLIMATE, 'mode=' + v); };
$('fan').onclick = e => { const v = e.target.dataset.v; if (v) send(FAN, 'option=' + encodeURIComponent(v)); };
const msg = (t, bad) => { $('mmsg').textContent = t; $('mmsg').className = 'msg' + (bad ? ' bad' : ''); };
$('fman').onsubmit = async e => {
  e.preventDefault();
  const t = Number($('man').value.trim().replace(',', '.') || NaN);
  if (!(t >= 5 && t <= 35)) return msg('Enter a value between 5 and 35.', true);
  const v = Math.round(t * 2) / 2;
  if (await send(MANUAL, 'value=' + v)) { $('man').value = ''; msg(`Saved: ${fmt(v)} °C`); } else msg(notice, true);
};
$('clear').onclick = async () => { if (await send(MANUAL, 'value=0')) msg('Manual value removed.'); else msg(notice, true); };
$('autooff').onchange = async e => {
  const on = e.target.checked;
  if (await send(AUTO_OFF, '', on ? 'turn_on' : 'turn_off')) msg(on ? 'Auto-off enabled.' : 'Auto-off disabled.'); else msg(notice, true);
};

function statusText(mode) {
  const c = E[CLIMATE], water = val('sensor/Water temperature'), rpm = val('sensor/Fan speed');
  const min = val('sensor/Minimum heating water temperature'), max = val('sensor/Maximum cooling water temperature');
  if (notice) return [notice, true];
  if (!c) return ['', false];
  if (E['binary_sensor/Probe alarm']?.value === true) return ['The fan coil reports a faulty probe.', true];
  if (mode === 'OFF') return E['binary_sensor/Turned off without temperature']?.value === true ? ['Turned off: no room temperature for 20 minutes', true] : ['Off', false];
  if (c.action === 'HEATING') return !rpm && water != null && min != null && water < min
    ? [`Water at ${fmt(water, 0)} °C: the fan starts above ${fmt(min, 0)} °C`, false] : ['Heating', false];
  if (c.action === 'COOLING') return !rpm && water != null && max != null && water > max
    ? [`Water at ${fmt(water, 0)} °C: the fan starts below ${fmt(max, 0)} °C`, false] : ['Cooling', false];
  return ['Idle', false];
}
function render() {
  const c = E[CLIMATE] || {}, mode = c.mode || 'OFF', t = target(), amb = num(c.current_temperature);
  if (draft != null && (num(c.target_temperature) === draft || Date.now() > draftEnd) && !dragging) draft = null;
  document.documentElement.dataset.mode = mode;
  $('hero').classList.toggle('off', mode === 'OFF');
  $('set').textContent = fmt(t);
  $('amb').textContent = amb == null ? '' : `Room ${fmt(amb)} °C`;
  if (t != null) {
    const f = fraction(t), [x, y] = pt(f), k = svg.querySelector('.knob');
    svg.querySelector('.val').setAttribute('d', f > .002 ? arc(0, f) : '');
    k.setAttribute('cx', x); k.setAttribute('cy', y);
    const [a, b] = limits();
    for (const [n, v] of [['valuemin', a], ['valuemax', b], ['valuenow', t], ['valuetext', fmt(t) + ' degrees']]) svg.setAttribute('aria-' + n, v);
  }
  if (amb != null) {
    const l = svg.querySelector('.tick'), [x1, y1] = pt(fraction(amb), 102), [x2, y2] = pt(fraction(amb), 110);
    for (const [n, v] of [['x1', x1], ['y1', y1], ['x2', x2], ['y2', y2]]) l.setAttribute(n, v);
  }
  const [s, bad] = statusText(mode);
  if ($('say').textContent !== s) $('say').textContent = s;
  $('say').className = 'say' + (bad ? ' bad' : '');
  for (const b of $('modes').children) b.setAttribute('aria-pressed', !!E[CLIMATE] && b.dataset.v === mode);
  for (const b of $('fan').children) b.setAttribute('aria-pressed', b.dataset.v === st(FAN));
  $('water').textContent = E['sensor/Water temperature'] ? fmt(val('sensor/Water temperature')) + ' °C' : '–';
  const rpm = val('sensor/Fan speed');
  $('rpm').textContent = rpm == null ? '–' : rpm ? rpm + ' rpm' : 'Stopped';
  const v = [st('binary_sensor/Valve EV1'), st('binary_sensor/Valve EV2')];
  $('valve').textContent = v.includes('ON') ? 'Open' : v.includes('OFF') ? 'Closed' : '–';
  const al = E['binary_sensor/Probe alarm'];
  $('probes').textContent = !al ? '–' : al.value ? 'Faulty' : 'OK';
  const m = val(MANUAL), hasManual = m != null && m >= 5, o = st('text_sensor/Room temperature source');
  $('source').textContent = (o === 'Home Assistant' ? 'Comes from the sensor through Home Assistant.' : o === 'Manual' ? 'Using the manual value: Home Assistant is unavailable.'
    : o === 'Default' ? 'No temperature received yet: using 20 °C.' : o ? 'Home Assistant is unavailable: using the last received value.' : '') + (hasManual ? ` Manual fallback value: ${fmt(m)} °C.` : ' The manual value is only used if Home Assistant is unavailable.');
  $('clear').hidden = !hasManual;
  $('version').textContent = st('text_sensor/Firmware version') ? 'Firmware ' + st('text_sensor/Firmware version') : '';
  $('autooff').disabled = !E[AUTO_OFF];
  $('autooff').checked = st(AUTO_OFF) === 'ON';
  const rows = [...DIAG, ...PARAM.map(n => ['sensor/' + n, n.replace(' 204', ' (register 204)').replace(' 205', ' (register 205)')])];
  $('tab').replaceChildren(...rows.filter(([k]) => E[k]).map(([k, n]) => {
    const r = document.createElement('tr'), a = r.insertCell(), b = r.insertCell();
    a.textContent = n;
    let x = String(st(k));
    if (k.includes('Valve')) x = x === 'ON' ? 'Open' : 'Closed';
    else if (k.startsWith('binary')) x = x === 'ON' ? 'Active' : 'Inactive';
    else if (k.startsWith('text')) x = x.split(' ')[0];
    b.textContent = x;
    return r;
  }));
}

// ---- Wi-Fi network
let pending = false, ipMode = null, bootTime = 0;
const write = (id, t, bad) => { $(id).textContent = t; $(id).className = 'msg' + (bad ? ' bad' : ''); };
const nmsg = (t, bad) => write('nmsg', t, bad), wmsg = (t, bad) => write('wmsg', t, bad), imsg = (t, bad) => write('imsg', t, bad);
const fillTable = (id, rows) => $(id).replaceChildren(...rows.map(([a, b]) => { const t = document.createElement('tr'); t.insertCell().textContent = a; t.insertCell().textContent = b; return t; }));
const post = body => fetch('/network', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body });
function showIpMode(m) {
  ipMode = m;
  for (const b of $('mode').children) b.setAttribute('aria-pressed', b.dataset.v === m);
  $('fields').hidden = m !== 'static';
}
async function readNetwork() {
  let r;
  try { r = await (await fetch('/network.json', { cache: 'no-store' })).json(); } catch { return; }
  if (!r.ssid && !r.host) return;
  const rows = [['Network', r.ssid || 'Not connected'], ['IP address', `${r.ip} (${r.static ? 'static' : 'DHCP'})`], ['Netmask', r.mask], ['Gateway', r.gw], ['DNS', r.dns], ['MAC', r.mac], ['Hostname', r.host],
    ['Credentials', r.firmware ? 'From the firmware' : 'From this page']];
  fillTable('ntab', rows);
  fillTable('aptab', [['Name', r.ap], ['Address', '192.168.4.1'], ['Password', r.ap_fw ? 'ap_password in secrets.yaml' : 'Set from this page'], ['Status', r.ap_up ? 'Active' : 'Inactive']]);
  $('apfw').hidden = r.ap_fw;
  if (ipMode == null) {
    showIpMode(r.static ? 'static' : 'dhcp');
    for (const k of ['ip', 'mask', 'gw', 'dns']) $('i_' + k).value = r[k];
  }
  if (r.trial && r.static && r.up) post('confirm=1').catch(() => {});   // page reached: the static IP works
  $('nfw').hidden = r.firmware;
  $('nok').disabled = $('nfw').disabled = $('iok').disabled = r.trial;
  $('tap').disabled = r.trial || r.simulating > 0;
  if (r.simulating) { pending = false; nmsg(`Fallback network working. The test ends in ${Math.ceil(r.simulating / 60)} min; restart the ESP to end it sooner.`); }
  else if (pending && r.result > 2) { pending = false; nmsg(r.result === 3 ? 'Test finished: the fallback network came up.' : 'Test finished: the fallback network did not come up.', r.result === 4); }
  else if (r.trial) { pending = true; nmsg('Testing the new settings…'); }
  else if (pending && r.result && r.result < 3) { pending = false; nmsg(r.result === 1 ? 'New settings confirmed.' : 'The new settings did not work: the previous ones are in use.', r.result === 2); }
  else if (!pending && r.result === 2 && !$('nmsg').textContent) nmsg('The last change failed: the previous settings are in use.', true);
}
async function changeNetwork(body, question, err = wmsg, ip = null) {
  if (!confirm(question)) return;
  try {
    const r = await post(body);
    if (!r.ok) return err(r.status === 409 ? 'A test is already running.' : 'The ESP rejected the data: check the values.', true);
  } catch { return err('Command failed. Try again.', true); }
  reconnect();
  $('psk').value = ''; pending = true; err('');
  $('network').scrollIntoView();
  if (ip && ip !== location.hostname) {
    nmsg(`The ESP is restarting. In 20 seconds this page opens http://${ip} to confirm: you will be asked for username and password again.`);
    setTimeout(() => { location.href = `http://${ip}/`; }, 20000);
  } else if (ip) nmsg('The ESP is restarting: keep this page open, confirmation is automatic.');
  else nmsg('The ESP is restarting. If its address changes, this page will not reconnect: look up the new address in the router.');
}
$('show').onchange = e => { $('psk').type = e.target.checked ? 'text' : 'password'; };
$('fwifi').onsubmit = e => {
  e.preventDefault();
  const s = $('ssid').value, p = $('psk').value, n = t => new TextEncoder().encode(t).length;
  if (!s || n(s) > 32) return wmsg('Enter the network name, up to 32 characters.', true);
  if (p && (n(p) < 8 || n(p) > 64)) return wmsg('The password must be 8 to 64 characters long.', true);
  changeNetwork(`ssid=${encodeURIComponent(s)}&psk=${encodeURIComponent(p)}`, `Try the network “${s}”${p ? '' : ' without a password'}? The ESP will restart.`);
};
$('apshow').onchange = e => { $('appsk').type = e.target.checked ? 'text' : 'password'; };
async function saveAp(p, ok) {
  try { if (!(await post('appsk=' + encodeURIComponent(p))).ok) throw 0; $('appsk').value = ''; write('amsg', ok); setTimeout(readNetwork, 1500); }
  catch { write('amsg', 'Password not saved. Try again.', true); }
}
$('fap').onsubmit = e => {
  e.preventDefault();
  const p = $('appsk').value;
  if (!/^[ -~]{8,63}$/.test(p)) return write('amsg', 'Use 8 to 63 characters, without accented letters.', true);
  saveAp(p, 'Password saved.');
};
$('tap').onclick = async () => {
  if (!confirm('Start the test? The ESP will be unreachable from the home Wi-Fi for about 6 minutes.')) return;
  try { if (!(await post('test_ap=1')).ok) throw 0; } catch { return write('tmsg', 'Test not started. Try again.', true); }
  pending = true; reconnect(); write('tmsg', 'Test started: look for the network from your phone in about a minute and a half.');
};
$('apfw').onclick = () => { if (confirm('Go back to the firmware password?')) saveAp('', 'Using the firmware password.'); };
$('nfw').onclick = () => changeNetwork('firmware=1', 'Go back to the firmware network? The ESP will restart.');
$('mode').onclick = e => { const v = e.target.dataset.v; if (v) { showIpMode(v); imsg(''); } };
$('fip').onsubmit = e => {
  e.preventDefault();
  if (ipMode !== 'static') return changeNetwork('mode=dhcp', 'Use the address assigned by the router? The ESP will restart and its address may change.', imsg);
  const v = {}, names = { ip: 'IP address', mask: 'Netmask', gw: 'Gateway', dns: 'DNS' };
  for (const k in names) {
    v[k] = $('i_' + k).value.trim();
    if (!/^(\d{1,3})(\.\d{1,3}){3}$/.test(v[k]) || v[k].split('.').some(n => n > 255)) return imsg(`${names[k]} is not valid: enter four numbers from 0 to 255, for example 192.168.1.50.`, true);
  }
  const n = t => t.split('.').reduce((a, b) => a * 256 + +b, 0) >>> 0;
  if (((n(v.ip) & n(v.mask)) >>> 0) !== ((n(v.gw) & n(v.mask)) >>> 0)) return imsg('The address and the gateway must be in the same network.', true);
  changeNetwork('mode=static&' + Object.entries(v).map(([k, x]) => `${k}=${x}`).join('&'), `Use the address ${v.ip}? The ESP will restart.`, imsg, v.ip);
};
function showDevice() {
  if (!bootTime) return;
  const m = Math.floor((Date.now() - bootTime) / 60000), g = Math.floor(m / 1440), h = Math.floor(m / 60) % 24;
  const temp = val('sensor/ESP temperature');
  fillTable('dtab', [['Firmware version', st('text_sensor/Firmware version') || '–'], ['ESP temperature (chip)', temp == null ? '–' : fmt(temp, 0) + ' °C'], ['Uptime', (g ? g + ' d ' : '') + (h || g ? h + ' h ' : '') + m % 60 + ' min'], ['ESPHome version', String(st('text_sensor/ESPHome version') || '–').split(' ')[0]]]);
}
$('restart').onclick = async () => {
  if (!confirm('Restart the ESP?')) return;
  write('dmsg', 'Restarting…');
  // the ESP may restart before it answers: no answer within 3 s is not an error
  try { if (!(await fetch('/button/Restart/press', { method: 'POST', signal: AbortSignal.timeout(3000) })).ok) throw 0; }
  catch (e) { if (e?.name !== 'TimeoutError') return write('dmsg', 'Command failed. Try again.', true); }
  reconnect();
};
$('device').ontoggle = showDevice;
$('network').ontoggle = () => { if ($('network').open) readNetwork(); };
setInterval(() => { if ($('network').open || pending) readNetwork(); }, 3000);

let es;
function setLink(ok) { $('link').textContent = ok ? 'Connected' : 'Disconnected'; $('link').classList.toggle('bad', !ok); }
function connect() {
  es?.close();
  lastSeen = Date.now();
  es = new EventSource('/events');
  es.addEventListener('ping', e => {
    lastSeen = Date.now(); setLink(true);
    try { const d = JSON.parse(e.data); if (d.uptime != null) { const a = Date.now() - d.uptime * 1000; if (bootTime && a - bootTime > 5000) write('dmsg', 'Restart completed.'); bootTime = a; showDevice(); } if (d.title) { $('devname').textContent = d.title; document.title = d.title; } } catch { /* empty ping */ }
  });
  es.addEventListener('state', e => {
    lastSeen = Date.now(); setLink(true);
    const d = JSON.parse(e.data);
    E[d.id] = { ...E[d.id], ...d };
    cancelAnimationFrame(connect.f); connect.f = requestAnimationFrame(render);
  });
  es.onerror = () => { setLink(false); es.close(); setTimeout(connect, 4000); };
}
// after a restart the old connection hangs: close it and open a new one
function reconnect() { setTimeout(() => { es.close(); setLink(false); setTimeout(connect, 7000); }, 2000); }
setInterval(() => { if (Date.now() - lastSeen > 45000) { setLink(false); connect(); } if (draft != null) render(); }, 2000);
render();
connect();
readNetwork();
