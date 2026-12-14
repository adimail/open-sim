"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const CHECKS = ["login", "fake", "replay", "wrongkey"];
const STATIONS = [
  { key: "detect", n: "01", t: "Detect", s: "read the SIM" },
  { key: "issue", n: "02", t: "Issue key", s: "born in the chip" },
  { key: "register", n: "03", t: "Register", s: "subscriber number" },
  { key: "verify", n: "04", t: "Verify", s: "acceptance test" },
];
const S = { st: null, station: null, wire: [], screen: null, wt: null, wi: 0, busy: false, sel: null, view: "bench",
            lastScreenT: 0, hl: null, error: null, animKey: null };

// ---------------------------------------------------------------- server
async function post(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  return absorb(await r.json());
}
async function getState() {
  const r = await fetch("/api/state");
  const st = await r.json();
  S.st = st;
  absorb({ wire: st.wire, screen: st.screen, station: st.station, error: st.error });
  return st;
}
function absorb(r) {
  if (r.wire) S.wire = r.wire;
  if ("screen" in r) S.screen = r.screen;
  if (r.station) S.station = r.station;
  S.error = r.error || null;
  return r;
}

// ---------------------------------------------------------------- helpers
const imsiFmt = i => i && i.length === 15 ? `${i.slice(0, 3)} ${i.slice(3, 5)} ${i.slice(5)}` : (i || "—");
function ago(t) {
  if (!t) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? `${s} s ago` : `${Math.floor(s / 60)} min ago`;
}
function clock(t) {
  const d = new Date(t);
  return d.toTimeString().slice(0, 8) + "." + String(d.getMilliseconds()).padStart(3, "0");
}
function wrap10(text) {               // same greedy wrap as the chip's oled.rs: 10 chars a line
  const lines = []; let line = "";
  for (let w of text.split(/\s+/).filter(Boolean)) {
    while (w.length > 10) { if (line) { lines.push(line); line = ""; } lines.push(w.slice(0, 10)); w = w.slice(10); }
    if (!line) line = w; else if (line.length + 1 + w.length <= 10) line += " " + w; else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}
function stage() { return S.station ? S.station.stage : 0; }
function connected() { return !!(S.st && S.st.connected); }

// ---------------------------------------------------------------- header + device
function renderHeader() {
  const st = S.st; if (!st) return;
  $("simstamp").hidden = !st.simulated;
  const on = st.connected;
  $("link").innerHTML = `<span class="led ${on ? "on" : ""}"></span>${on ? "link" : st.port_present ? "port idle" : "not present"} · ${esc(st.port)}`;
}

function renderDevice() {
  const st = S.st || {}, present = st.port_present, sim = (S.station && S.station.sim) || null;

  const sc = S.screen, px = $("oled-px");
  if (!present) {
    px.className = "px blank"; px.textContent = "no SIM present";
    $("oled-src").textContent = "SIM's own screen"; $("oled-age").textContent = "";
  } else if (!sc || sc.state === "NONE") {
    px.className = "px blank"; px.textContent = "the SIM hasn't drawn anything yet";
    $("oled-src").textContent = "SIM's own screen, read back"; $("oled-age").textContent = sc ? ago(sc.t) : "";
  } else {
    const lines = wrap10(sc.text);
    px.className = "px" + (lines.length > 4 ? " small" : "");
    px.textContent = lines.slice(0, lines.length > 4 ? 8 : 4).join("\n");
    $("oled-src").innerHTML = sc.state === "DRAWN" ? `read back from the SIM <span class="src">chip</span>`
      : `<span class="fail">SIM chose this, but no screen answered on I2C</span>`;
    $("oled-age").textContent = ago(sc.t);
    if (sc.t !== S.lastScreenT) { S.lastScreenT = sc.t; const o = $("oled"); o.classList.remove("flash"); void o.offsetWidth; o.classList.add("flash"); }
  }
  $("oled").onmouseenter = () => sc && highlight(sc.ref); $("oled").onmouseleave = () => highlight(null);

  const row = (k, v, src) => `<dt>${k}</dt><dd>${esc(v)}${src ? `<span class="src">${src}</span>` : ""}</dd>`;
  $("facts").innerHTML = !sim ? `<dt>—</dt><dd>Press Detect to read the SIM</dd>` :
    row("Label", sim.label || "not registered", "station") +
    row("IMSI", imsiFmt(sim.imsi), "chip") +
    row("ICCID", "8901000000000000001F", "chip") +
    row("Key fingerprint", sim.fp, "chip") +
    row("Key origin", sim.key === "chip" ? "made in the chip" : "public test key", "chip") +
    row("Replay counter", sim.sqn ?? "—", "chip") +
    row("Station holds key", sim.key_held ? "yes · memory only" : "no", "station") +
    row("Acceptance test", sim.result || "not run", "station");
  $("facts-age").textContent = st.sim_t ? "chip values read " + ago(st.sim_t) : "";
}

// ---------------------------------------------------------------- procedure
function renderRail() {
  const sg = stage(), sel = S.sel ?? Math.min(sg, 3);
  $("rail").innerHTML = STATIONS.map((x, i) => {
    const cls = [i < sg ? "done" : "", i === Math.min(sg, 3) ? "cur" : "", i === sel ? "sel" : "", i > sg ? "locked" : ""].join(" ");
    return `<button class="${cls}" data-st="${i}" ${i > sg ? "disabled" : ""}><span class="n">${x.n}</span><span class="t">${x.t}</span><span class="s">${i < sg ? "done" : x.s}</span></button>`;
  }).join("");
  document.querySelectorAll("[data-st]").forEach(b => b.onclick = () => { S.sel = +b.dataset.st; render(); });
}

function renderPanel() {
  const sg = stage(), sel = S.sel ?? Math.min(sg, 3), sim = S.station && S.station.sim, on = connected() && !S.busy;
  const err = $("err"); err.hidden = !S.error; err.textContent = S.error || "";
  let h = "";
  if (!connected()) {
    h = `<h1>Station offline</h1><p class="lede">${S.st && !S.st.port_present ? "No SIM is plugged in. Plug the Dabao into the station's USB port, wait a few seconds, then reconnect." : "The SIM is plugged in but not answering. Press RESET on the Dabao, wait 5 s, then reconnect."}</p>
      <div class="row"><button class="btn" id="reconnect">Reconnect</button></div>`;
  } else if (sel === 0) {
    h = `<h1>Detect the SIM</h1><p class="lede">The station asks the SIM who it is. The SIM answers with its subscriber number, its key fingerprint and its replay counter, and says <span class="mono">SIM READY</span> on its own screen.</p>
      <div class="row"><button class="btn" id="a-detect" ${on ? "" : "disabled"}>Detect SIM</button></div>`;
  } else if (sel === 1) {
    h = `<h1>Issue a key, born in the chip</h1><p class="lede">The chip's hardware random generator makes a fresh 128-bit key. It stays in the chip. Only its fingerprint and a copy sealed with the operator's transport key come back to the station.</p>
      <div class="row"><button class="btn" id="a-issue" ${on && sg >= 1 ? "" : "disabled"}>Issue new key</button></div>
      ${sim && sim.key === "chip" ? `<p class="note">This SIM already has a chip-made key (${esc(sim.fp)}). Issuing again replaces it.</p>` : ""}`;
  } else if (sel === 2) {
    const reg = sim && sim.registered;
    h = `<h1>Register the subscriber</h1><p class="lede">${reg ? `Registered as <span class="mono">${esc(imsiFmt(sim.imsi))}</span>. Change the label and register again to rename it.`
      : `The station writes the next free subscriber number, <span class="mono">${esc(imsiFmt(S.station && S.station.next_imsi))}</span>, into the SIM and adds it to the subscriber list.`}</p>
      <div class="row"><input class="field" id="label" maxlength="40" placeholder="Label, e.g. Line 3 sensor" value="${esc((sim && sim.label) || "")}">
      <button class="btn" id="a-register" ${on && sg >= 2 ? "" : "disabled"}>Register</button></div>`;
  } else {
    const v = S.station && S.station.verify;
    const rows = CHECKS.map(c => {
      const ck = v && v.checks.find(x => x.name === c), running = S.busy && S.wt && S.wt.name === c;
      const word = ck && ck.ok === true ? `<span class="verdict pass">PASS</span>` : ck && ck.ok === false ? `<span class="verdict fail">FAIL</span>` : running ? `<span class="verdict run">RUNNING</span>` : `<span class="verdict" style="color:var(--ink3)">—</span>`;
      const exp = { login: "accepted · DB 08", fake: "refused · 98 62", replay: "refused · DC 0E", wrongkey: "refused · 98 62" }[c];
      const lbl = { login: "Genuine login", fake: "Fake base station", replay: "Replayed challenge", wrongkey: "Network with the wrong key" }[c];
      return `<tr><td>${lbl}</td><td class="m">${exp}</td><td>${word}</td></tr>`;
    }).join("");
    h = `<h1>Acceptance test</h1><p class="lede">Four checks against the chip itself. A SIM ships only if it accepts its own network and refuses all three attacks. The result becomes a certificate.</p>
      <table class="checks"><thead><tr><th>Check</th><th>Expected reply from the SIM</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row"><button class="btn" id="a-verify" ${on && sg >= 3 ? "" : "disabled"}>Run acceptance test</button></div>`;
  }
  // Polling re-renders every 2 s: rebuild the panel only when it changed, and keep
  // whatever is being typed in the label box (text, focus, cursor) across a rebuild.
  if (h === S.panelHtml) return;
  S.panelHtml = h;
  const old = $("label"), draft = old && { value: old.value, focus: document.activeElement === old,
                                          a: old.selectionStart, b: old.selectionEnd };
  $("panel").innerHTML = h;
  const fresh = $("label");
  if (fresh && draft) { fresh.value = draft.value; if (draft.focus) { fresh.focus(); fresh.setSelectionRange(draft.a, draft.b); } }
  const bind = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
  bind("reconnect", doReconnect); bind("a-detect", doDetect); bind("a-issue", doIssue); bind("a-register", doRegister); bind("a-verify", doVerify);
  const lab = $("label"); if (lab) lab.onkeydown = e => { if (e.key === "Enter") doRegister(); };
}

// ---------------------------------------------------------------- sequence diagram (the step player)
const LANE_X = [55, 165, 275];
function arrowSvg(a, att, animate, h) {
  const lanes = ["network", "device", "sim"];
  let s = `<svg viewBox="0 0 330 ${h}" preserveAspectRatio="none" style="height:${h}px">`;
  LANE_X.forEach(x => s += `<line class="life" x1="${x}" y1="0" x2="${x}" y2="${h}"/>`);
  if (a) {
    const i = lanes.indexOf(a.frm), j = lanes.indexOf(a.to), x1 = LANE_X[i], x2 = LANE_X[j], y = 26, dir = x2 > x1 ? 1 : -1;
    const red = att && a.frm === "network";
    s += `<circle class="node" cx="${x1}" cy="${y}" r="2.6"/>`;
    s += `<line class="msg ${red ? "att" : ""} ${animate ? "anim" : ""}" x1="${x1}" y1="${y}" x2="${x2 - dir * 7}" y2="${y}"/>`;
    s += `<path class="head ${red ? "att" : ""}" d="M${x2} ${y} l${-dir * 8} -4 v8 z"/>`;
    s += `<text class="mlabel" x="${(x1 + x2) / 2}" y="${y - 7}" text-anchor="middle">${esc(a.label)}</text>`;
  }
  return s + `</svg>`;
}

function renderExchange() {
  const w = S.wt, box = $("exchange");
  if (!w) { box.hidden = true; return; }
  box.hidden = false;
  const att = w.panels.network.attacker;
  const titles = { login: "Exchange · genuine login", fake: "Exchange · fake base station", replay: "Exchange · replayed challenge",
                   wrongkey: "Exchange · network with the wrong key", provision: "Exchange · issuing a key" };
  $("seq-title").textContent = titles[w.name] || "Exchange";
  $("lanes").innerHTML = `<div class="${att ? "att" : ""}">${att ? "Attacker" : "Network"}</div><div>Device</div><div>SIM</div>`;
  const SRC = { network: att ? "attacker" : "network", device: "to the chip now", sim: "from the chip" };
  const key = w.name + ":" + S.wi + ":" + w.sent, fresh = key !== S.animKey;  // animate only a new step
  S.animKey = key;
  $("seq").innerHTML = w.steps.map((s, k) => {
    const future = k > S.wi, cur = k === S.wi;
    const vals = cur && s.values.length ? `<div class="vals">${s.values.map(v => `<span>${esc(v.label)}</span><span title="${esc(v.full)}">${esc(v.value)}</span>`).join("")}</div>` : "";
    return `<div class="st ${future ? "future" : s.state} ${cur ? "cur" : ""}" data-ref="${s.ref ?? ""}">
      <div class="txt"><span class="num">${String(k + 1).padStart(2, "0")}</span><div>
        <span class="ttl">${esc(s.title)}</span><span class="tag">${esc(SRC[s.source] || s.source)}</span>
        ${cur || !future ? `<div class="why">${esc(s.sentence)}</div>` : ""}${vals}</div></div>
      ${arrowSvg(future ? null : s.arrow, att, cur && fresh, cur ? 64 : 46)}</div>`;
  }).join("");
  document.querySelectorAll(".st").forEach(el => { el.onmouseenter = () => highlight(+el.dataset.ref || null); el.onmouseleave = () => highlight(null); });
  $("pos").textContent = `step ${S.wi + 1} / ${w.steps.length}`;
  $("back").disabled = S.wi === 0; $("next").disabled = S.wi >= w.steps.length - 1;
  const r = w.result, end = S.wi === w.steps.length - 1;
  $("outcome").innerHTML = r && end ? `<div class="outcome ${r.tone}"><b>${{ ok: "PASS", blocked: "REFUSED", fail: "UNEXPECTED" }[r.tone]}</b><span>${esc(r.text)}<small>${esc(r.detail)}</small></span></div>` : "";
}

// ---------------------------------------------------------------- protocol trace
function renderTrace() {
  const w = S.wire || [];
  $("trace-n").textContent = w.length ? `${w.length} lines` : "";
  if (!w.length) return;
  const el = $("trace"), atBottom = el.parentElement.scrollHeight - el.parentElement.scrollTop - el.parentElement.clientHeight < 40;
  el.innerHTML = w.map(x => {
    const bad = x.dir === "<" && /^R 98|^ERR/.test(x.text);
    return `<div class="tr ${x.dir === "<" ? "rx" : "tx"} ${bad ? "bad" : ""} ${S.hl === x.n ? "hl" : ""}" data-n="${x.n}">
      <span class="tm">${clock(x.t)}</span><span class="dir">${x.dir === ">" ? "TX" : "RX"}</span>
      <span class="raw" title="${esc(x.text)}">${esc(x.text)}</span><span class="rtt">${x.rtt != null ? x.rtt.toFixed(0) + " ms" : ""}</span>
      <span class="dec">${esc(x.decode)}</span></div>`;
  }).join("");
  if (atBottom) el.parentElement.scrollTop = el.parentElement.scrollHeight;
}
function highlight(n) {
  S.hl = n || null;
  document.querySelectorAll(".tr").forEach(el => el.classList.toggle("hl", +el.dataset.n === S.hl));
  const t = S.hl && document.querySelector(`.tr[data-n="${S.hl}"]`);
  if (t) t.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// ---------------------------------------------------------------- certificate
function certHtml(c, imsi) {
  if (!c) return "";
  const ok = c.result.startsWith("PASSED");
  const rows = c.checks.map(k => `<tr><td>${esc(k.label)}</td><td class="m">${esc(k.expected)}</td><td class="m">${esc(k.evidence)}</td>
      <td><span class="verdict ${k.passed ? "pass" : "fail"}">${k.passed ? "PASS" : "FAIL"}</span></td></tr>`).join("");
  return `<div class="cert">
    ${c.simulated ? `<div class="stamp">SIMULATED · NOT HARDWARE</div>` : ""}
    <div class="top"><div><div class="cap">Acceptance test certificate · ${esc(imsi)}</div><h2>${esc(c.sim.label)}</h2></div>
      <span class="res ${ok ? "ok" : "bad"}">${esc(c.result)}</span></div>
    <div class="grid">
      <div><span class="cap">IMSI</span><span class="v">${esc(imsiFmt(c.sim.imsi))}</span></div>
      <div><span class="cap">ICCID</span><span class="v">${esc(c.sim.iccid)}</span></div>
      <div><span class="cap">Key fingerprint (KCV)</span><span class="v">${esc(c.sim.fp)}</span></div>
      <div><span class="cap">Key origin</span><span class="v">${esc(c.sim.origin)}</span></div>
      <div><span class="cap">SIM's own counts</span><span class="v">${esc(c.chip_counts)}</span></div>
      <div><span class="cap">SIM's own screen</span><span class="v">${esc((c.chip_screen || "").replace(/^SCREEN \w+ /, ""))}</span></div>
    </div>
    <table class="checks"><thead><tr><th>Check</th><th>Expected</th><th>Evidence: the SIM's reply</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="cap" style="margin-top:6px">What this test does not prove</div><ul>${c.limits.map(l => `<li>${esc(l)}</li>`).join("")}</ul>
    <p class="foot">Tested ${esc(c.date)} · link ${esc(c.port)} · Milenage per 3GPP TS 35.206, matching TS 35.208 Test Set 1 on this chip's AES engine.</p>
  </div>`;
}
function renderCertBox() {
  const v = S.station && S.station.verify, sim = S.station && S.station.sim;
  const row = sim && S.station.rows.find(r => r.imsi === sim.imsi);
  const show = v && v.done && row && row.certificate && (S.sel ?? Math.min(stage(), 3)) === 3;
  $("certbox").innerHTML = show ? certHtml(row.certificate, row.imsi) + `<div class="row" style="margin-top:12px"><button class="btn ghost" onclick="window.print()">Print certificate</button></div>` : "";
}

// ---------------------------------------------------------------- subscribers
function renderSubs() {
  const rows = (S.station && S.station.rows) || [];
  $("reg").innerHTML = rows.length ? rows.map(r => `<tr class="${r.status}">
      <td>${esc(r.label)}</td><td class="m">${esc(imsiFmt(r.imsi))}</td><td class="m">${esc(r.fp)}</td><td class="m">${esc(r.issued)}</td>
      <td><span class="verdict ${(r.result || "").startsWith("PASSED") ? "pass" : r.result ? "fail" : ""}">${esc(r.result || "not run")}</span>${r.checked ? `<br><span class="foot">${esc(r.checked)}</span>` : ""}</td>
      <td class="m">${esc(r.chip_counts || "")}</td><td>${esc(r.status)}</td>
      <td class="row" style="gap:6px">${r.certificate ? `<button class="btn ghost" data-cert="${esc(r.imsi)}">Certificate</button>` : ""}
        ${r.status === "active" ? `<button class="btn ghost" data-retire="${esc(r.imsi)}">Retire</button>` : ""}</td></tr>`).join("")
    : `<tr><td colspan="8" class="foot">No SIMs issued yet. On the Bench: Detect, Issue key, Register, Verify.</td></tr>`;
  document.querySelectorAll("[data-cert]").forEach(b => b.onclick = () => openCert(b.dataset.cert));
  document.querySelectorAll("[data-retire]").forEach(b => b.onclick = () => run(() => post("/api/station/retire/" + b.dataset.retire)));
}
function openCert(imsi) {
  const r = S.station.rows.find(x => x.imsi === imsi); if (!r) return;
  const o = $("overlay");
  o.innerHTML = `<div>${certHtml(r.certificate, r.imsi)}<div class="row" style="margin-top:12px"><button class="btn" onclick="window.print()">Print</button><button class="btn ghost" id="close">Close</button></div></div>`;
  o.hidden = false; $("close").onclick = closeOverlay;
}
function closeOverlay() { $("overlay").hidden = true; $("overlay").innerHTML = ""; }
// ---------------------------------------------------------------- render all
function render() {
  renderHeader(); renderDevice(); renderRail(); renderPanel(); renderExchange(); renderTrace(); renderCertBox(); renderSubs();
  $("benchview").hidden = S.view !== "bench"; $("subsview").hidden = S.view !== "subs";
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.view === S.view));
}

// ---------------------------------------------------------------- actions
async function run(fn) {
  if (S.busy) return null;
  S.busy = true; render();
  try { return await fn(); } finally { S.busy = false; render(); }
}
async function doReconnect() { await run(async () => { await post("/api/connect"); await getState(); }); }
async function doDetect() {
  if (!connected()) return;
  await run(async () => { const r = await post("/api/station/detect"); if (!r.error) { S.wt = null; S.sel = null; } });
}
async function doRegister() {
  const lab = $("label"); if (!lab || stage() < 2) return;
  await run(async () => { const r = await post("/api/station/register", { label: lab.value }); if (!r.error) S.sel = null; });
}

// the player: prepare (network side), step, send at the Delivery step, play to the end
let timer = null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function playScenario(name) {
  const v = await post("/api/wt/prepare/" + name);
  if (v.error) return false;
  S.wt = v; S.wi = 0; render();
  while (S.wi < S.wt.steps.length - 1) {
    if (!$("auto").checked) { await waitManual(); } else { await sleep(+$("speed").value); }
    if (!(await stepForward())) return false;
  }
  await getState(); render();
  return true;
}
let manualResolve = null;
function waitManual() { return new Promise(r => { manualResolve = r; }); }
async function stepForward() {
  if (S.wi + 1 === S.wt.send_at && !S.wt.sent) {
    const v = await post("/api/wt/send");
    if (v.error) return false;
    S.wt = v;
  }
  S.wi++; render();
  return true;
}
async function doIssue() {
  if (stage() < 1 || !connected()) return;
  S.sel = 1;
  await run(async () => { await playScenario("provision"); });
  S.sel = null; render();
}
async function doVerify() {
  if (stage() < 3 || !connected()) return;
  S.sel = 3;
  await run(async () => {
    const r = await post("/api/station/verify/start");
    if (r.error) return;
    for (const c of CHECKS) {
      if (!(await playScenario(c))) return;
      await sleep(900);
    }
    await post("/api/station/verify/finish");
  });
}

// ---------------------------------------------------------------- wiring
document.querySelectorAll("nav button").forEach(b => b.onclick = () => { S.view = b.dataset.view; render(); });
$("next").onclick = () => { if (manualResolve) { const r = manualResolve; manualResolve = null; r(); } else if (S.wt && !S.busy && S.wi < S.wt.steps.length - 1) { S.wi++; render(); } };
$("back").onclick = () => { if (S.wt && S.wi > 0 && !manualResolve) { S.wi--; render(); } };
$("auto").onchange = () => { if ($("auto").checked && manualResolve) { const r = manualResolve; manualResolve = null; r(); } };
getState().then(render);
setInterval(async () => { if (!S.busy) { await getState(); render(); } }, 2000);
setInterval(() => { $("oled-age").textContent = S.screen && S.screen.state !== "NONE" ? ago(S.screen.t) : ""; $("facts-age").textContent = S.st && S.st.sim_t ? "chip values read " + ago(S.st.sim_t) : ""; }, 1000);
