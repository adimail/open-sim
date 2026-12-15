"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const CHECKS = ["login", "fake", "replay", "wrongkey"];
const STATIONS = [
  { key: "detect", n: "01", t: "Detect", s: "automatic" },
  { key: "issue", n: "02", t: "Issue key", s: "in the chip" },
  { key: "register", n: "03", t: "Register", s: "IMSI + label" },
  { key: "verify", n: "04", t: "Verify", s: "4 checks" },
];
const S = { st: null, station: null, wire: [], screen: null, wt: null, wi: 0, busy: false, sel: null, view: "bench",
            lastScreenT: 0, hl: null, error: null, animKey: null,
            trace: localStorage.getItem("opensim.wirelog") === "on" };  // the wire log column: off by default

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
  if (r.wire && r.wire.length) S.wire = r.wire;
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
const fmtMs = ms => ms == null ? "" : ms < 10 ? ms.toFixed(1) : ms.toFixed(0);
const wireLine = n => (S.wire || []).find(x => x.n === n);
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
    $("oled-src").innerHTML = sc.state === "DRAWN" ? `read back from the SIM`
      : `<span class="fail">no screen answered on I2C</span>`;
    $("oled-age").textContent = ago(sc.t);
    if (sc.t !== S.lastScreenT) { S.lastScreenT = sc.t; const o = $("oled"); o.classList.remove("flash"); void o.offsetWidth; o.classList.add("flash"); }
  }
  $("oled").onmouseenter = () => sc && highlight(sc.ref); $("oled").onmouseleave = () => highlight(null);

  // The essentials up front; everything else one click away under "More details".
  const row = (k, v) => `<dt>${k}</dt><dd>${esc(v)}</dd>`;
  $("facts").innerHTML = !sim ? `<dt>—</dt><dd>Press Detect to read the SIM</dd>` :
    (sim.label ? row("Label", sim.label) : "") +
    row("IMSI", sim.imsi) +
    row("Key", `${sim.fp} · ${sim.key === "chip" ? "made in chip" : "test key"}`) +
    row("Saved", sim.saved ? "yes · wrapped" : "no") +
    row("Test", sim.result || "not run");
  $("more").hidden = !sim;
  $("facts-more").innerHTML = !sim ? "" :
    row("ICCID", "8901000000000000001F") +
    row("Replay counter", sim.sqn ?? "—") +
    row("Key process", sim.vault ? `vault ${sim.vault} · shell ${sim.shell || "?"}` : "—") +
    row("Station has key", sim.key_held ? "yes · memory only" : "no");
  $("facts-age").textContent = st.sim_t ? "read from the chip " + ago(st.sim_t) : "";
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
    if (S.st && S.st.connecting) {
      h = `<h1>SIM plugged in</h1><p class="lede">Starting it and reading who it is. This takes about 10 seconds.</p>`;
    } else {
      h = `<h1>Station offline</h1><p class="lede">${S.st && !S.st.port_present ? "No SIM is plugged in. Plug the Dabao into the station's USB port: the station reads it by itself." : "The SIM is plugged in but not answering. Press RESET on the Dabao, wait 5 s, then reconnect."}</p>
      <div class="row"><button class="btn" id="reconnect">Reconnect</button></div>`;
    }
  } else if (sel === 0) {
    h = sim ? `<h1>SIM detected</h1><p class="lede">The station read this SIM by itself when it was plugged in: subscriber number <span class="mono">${esc(imsiFmt(sim.imsi))}</span>, key <span class="mono">${esc(sim.fp)}</span> (${sim.key === "chip" ? "made in the chip" : "public test key"}). The SIM says <span class="mono">SIM READY</span> on its own screen.</p>
      <div class="row"><button class="btn ghost" id="a-detect" ${on ? "" : "disabled"}>Read again</button></div>`
      : `<h1>Detect the SIM</h1><p class="lede">The station reads the SIM by itself when it is plugged in. If that didn't happen, read it now.</p>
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
      <div class="row"><button class="btn" id="a-verify" ${on && sg >= 3 ? "" : "disabled"}>Run acceptance test</button></div>
      ${S.verifyMs != null ? `<p class="timing">All four checks, chip and station together: <b>${(S.verifyMs / 1000).toFixed(2)} s</b></p>` : ""}`;
  }
  if (connected()) h += chipFig(sel);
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

// ---------------------------------------------------------------- schematic: what this step uses inside the chip
const HW = ["TRNG", "AES", "Keystore", "RRAM", "OLED"];
const FIG = [
  { out: "sim detect", back: "IMSI · KCV", vault: "reads who it is", hw: { RRAM: "IMSI,|counter", OLED: "SIM READY" } },
  { out: "sim provision", back: "KCV + sealed key", vault: "makes and wraps a new key",
    hw: { TRNG: "128 random|bits", AES: "seal for|operator", Keystore: "wrap with|chip key", RRAM: "stores|wrapped key" } },
  { out: "sim imsi …", back: "OK", vault: "stores the subscriber number", hw: { RRAM: "new IMSI" } },
  { out: "RAND · AUTN", back: "RES or refusal", vault: "Milenage, then 3 checks",
    hw: { AES: "Milenage|f1–f5", RRAM: "replay|counter", OLED: "shows|verdict" } },
];
function chipFig(i) {
  const f = FIG[i], W = 76, G = 7, X = 340;
  let s = `<svg class="fig" viewBox="0 0 760 236" role="img" aria-label="Inside the chip: parts this step uses">
  <defs><marker id="ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" class="fh"/></marker></defs>
  <rect class="fb on" x="1" y="40" width="109" height="66" rx="3"/>
  <text class="ft" x="16" y="66">Station</text><text class="fs" x="16" y="86">operator</text>
  <line class="fl" x1="112" y1="62" x2="258" y2="62" marker-end="url(#ah)"/><text class="fm" x="181" y="52" text-anchor="middle">${f.out}</text>
  <line class="fl" x1="258" y1="86" x2="114" y2="86" marker-end="url(#ah)"/><text class="fm" x="181" y="104" text-anchor="middle">${f.back}</text>
  <rect class="fchip" x="250" y="10" width="508" height="224" rx="6"/>
  <text class="ft" x="266" y="30">Baochip-1x</text><text class="fs" x="742" y="30" text-anchor="end">RISC-V · Xous microkernel</text>
  <rect class="fb on" x="262" y="44" width="60" height="58" rx="3"/><text class="ft sm" x="292" y="70" text-anchor="middle">USB</text><text class="fs" x="292" y="88" text-anchor="middle">serial</text>
  <line class="fl" x1="322" y1="73" x2="340" y2="73"/>
  <rect class="fb on" x="340" y="44" width="408" height="58" rx="3"/>
  <text class="ft sm" x="354" y="68">sim-vault</text><text class="fs" x="354" y="88">isolated process</text>
  <text class="fn" x="734" y="78" text-anchor="end">${f.vault}</text>`;
  HW.forEach((n, k) => {
    const x = X + k * (W + G), on = n in f.hw, cx = x + W / 2;
    s += `${on ? `<line class="fl" x1="${cx}" y1="102" x2="${cx}" y2="134"/>` : ""}
    <rect class="fb ${on ? "on" : "off"}" x="${x}" y="134" width="${W}" height="44" rx="3"/>
    <text class="ft sm ${on ? "" : "dim"}" x="${cx}" y="161" text-anchor="middle">${n}</text>
    ${on ? `<text class="fn" x="${cx}" y="198" text-anchor="middle">${f.hw[n].split("|").map((t, j) => `<tspan x="${cx}" dy="${j ? 14 : 0}">${t}</tspan>`).join("")}</text>` : ""}`;
  });
  return `<div class="figwrap"><div class="sec"><span class="cap">Inside the chip</span></div><div class="figscroll">${s}</svg></div>
    <p class="figcap">Outlined: the parts of the chip this step uses. Grey: idle.</p></div>`;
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
  S.seen = S.seen || new Set();
  $("seq").innerHTML = w.steps.map((s, k) => {
    const future = k > S.wi, cur = k === S.wi;
    const id = w.name + ":" + k + ":" + w.sent, fresh = !future && !S.seen.has(id);  // animate a step once, when it happens
    if (!future) S.seen.add(id);
    const line = s.ref && wireLine(s.ref), ms = line && line.dir === "<" && line.resp != null ? `<span class="ms">chip ${fmtMs(line.resp)} ms</span>` : "";
    const vals = !future && s.values.length ? `<div class="vals">${s.values.map(v => `<span>${esc(v.label)}</span><span title="${esc(v.full)}">${esc(v.value)}</span>`).join("")}</div>` : "";
    return `<div class="st ${future ? "future" : s.state} ${cur ? "cur" : ""}" data-ref="${s.ref ?? ""}">
      <div class="txt"><span class="num">${String(k + 1).padStart(2, "0")}</span><div>
        <span class="ttl">${esc(s.title)}</span><span class="tag">${esc(SRC[s.source] || s.source)}</span>${ms}
        ${cur || !future ? `<div class="why">${esc(s.sentence)}</div>` : ""}${vals}</div></div>
      ${arrowSvg(future ? null : s.arrow, att, fresh, cur ? 64 : 46)}</div>`;
  }).join("");
  document.querySelectorAll(".st").forEach(el => { el.onmouseenter = () => highlight(+el.dataset.ref || null); el.onmouseleave = () => highlight(null); });
  const r = w.result, end = S.wi === w.steps.length - 1, reply = w.sent && wireLine(w.reply_ref);
  const timing = reply && reply.resp != null ? `<div class="timing">SIM answered in <b>${fmtMs(reply.resp)} ms</b> after the last character arrived · round trip ${fmtMs(reply.rtt)} ms, most of it our 2 ms per character sending pace</div>` : "";
  $("outcome").innerHTML = r && end ? `<div class="outcome ${r.tone}"><b>${{ ok: "PASS", blocked: "REFUSED", fail: "UNEXPECTED" }[r.tone]}</b><span>${esc(r.text)}<small>${esc(r.detail)}</small>${timing}</span></div>` : "";
}

// ---------------------------------------------------------------- protocol trace
function renderTrace() {
  const w = S.wire || [];
  $("trace-n").textContent = w.length ? `${w.length} lines` : "";
  if (!w.length) return;
  const el = $("trace"), atBottom = el.parentElement.scrollHeight - el.parentElement.scrollTop - el.parentElement.clientHeight < 40;
  el.innerHTML = w.map(x => {
    const bad = x.dir === "<" && /^R 98|^ERR/.test(x.text);
    return `<div class="tr ${x.dir === "<" ? "rx" : "tx"} ${bad ? "bad" : ""} ${S.hl === x.n ? "hl" : ""}" data-n="${x.n}" title="${esc(x.decode)}">
      <span class="tm">${clock(x.t)}</span><span class="dir">${x.dir === ">" ? "TX" : "RX"}</span>
      <span class="raw" title="${esc(x.text)}">${esc(x.text)}</span><span class="rtt" title="${x.rtt != null ? `response ${fmtMs(x.resp)} ms after the last character · round trip ${fmtMs(x.rtt)} ms incl. sending pace` : ""}">${x.resp != null ? `<b>${fmtMs(x.resp)}</b> ms` : ""}</span>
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
  document.querySelectorAll("[data-retire]").forEach(b => b.onclick = () => {
    // Retire wipes the key saved on the chip: it can't be undone, so ask first.
    if (!confirm(`Retire SIM ${b.dataset.retire}? This wipes its key from the chip and can't be undone.`)) return;
    run(() => post("/api/station/retire/" + b.dataset.retire));
  });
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
  $("tracecol").hidden = !S.trace; $("benchview").classList.toggle("with-trace", S.trace);
  $("trace-toggle").classList.toggle("on", S.trace); $("trace-toggle").setAttribute("aria-pressed", S.trace);
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.view === S.view));
}

// ---------------------------------------------------------------- actions
async function run(fn) {
  if (S.busy) return null;
  S.busy = true; render();
  try { return await fn(); } finally { S.busy = false; await getState().catch(() => {}); render(); }  // catch up once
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

// one exchange, live: the station prepares the challenge (network steps appear),
// sends it to the chip, and the SIM's steps appear the moment it answers. No artificial delay.
async function playScenario(name) {
  const v = await post("/api/wt/prepare/" + name);
  if (v.error) return false;
  S.wt = v; S.wi = Math.max(0, v.send_at - 1); render();
  const r = await post("/api/wt/send");
  if (r.error) return false;
  S.wt = r; S.wi = r.steps.length - 1; render();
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
    const t0 = performance.now();
    S.verifyMs = null;
    for (const c of CHECKS) if (!(await playScenario(c))) return;
    S.verifyMs = performance.now() - t0;
    await post("/api/station/verify/finish");
  });
}

// ---------------------------------------------------------------- wiring
document.querySelectorAll("nav button").forEach(b => b.onclick = () => { S.view = b.dataset.view; render(); });
$("trace-toggle").onclick = () => {
  S.trace = !S.trace; localStorage.setItem("opensim.wirelog", S.trace ? "on" : "off"); render();
};
// Live updates pushed by the station only when something changes (no polling).
// While an action runs, its own replies update the page instead.
const events = new EventSource("/api/events");
events.onmessage = e => {
  if (S.busy) return;
  const st = JSON.parse(e.data);
  S.st = st;
  absorb({ wire: st.wire, screen: st.screen, station: st.station, error: st.error });
  render();
};
setInterval(() => { $("oled-age").textContent = S.screen && S.screen.state !== "NONE" ? ago(S.screen.t) : ""; $("facts-age").textContent = S.st && S.st.sim_t ? "read from the chip " + ago(S.st.sim_t) : ""; }, 1000);
