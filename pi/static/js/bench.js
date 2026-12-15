"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const CHECKS = ["login", "fake", "replay", "wrongkey"];
const STATIONS = [
  { key: "detect", n: "1", t: "Detect", s: "automatic" },
  { key: "issue", n: "2", t: "Issue key", s: "in the chip" },
  { key: "register", n: "3", t: "Register", s: "IMSI + label" },
  { key: "verify", n: "4", t: "Verify", s: "4 checks" },
  { key: "connect", n: "5", t: "Connect", s: "network core" },
];
const HASH_VIEW = { "#setup": "setup", "#subscribers": "subs" };
const VIEW_HASH = { setup: "#setup", subs: "#subscribers" };
const TITLES = { home: "Overview", setup: "Set up and issue", subs: "Subscribers" };
const S = { st: null, station: null, wire: [], screen: null, wt: null, wi: 0, busy: false, sel: null, view: HASH_VIEW[location.hash] || "home",
            lastScreenT: 0, hl: null, error: null, animKey: null,
            trace: localStorage.getItem("opensim.wirelog") === "on" };  // the wire log column: off by default

// ---------------------------------------------------------------- server
async function post(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const j = absorb(await r.json());
  if (j.error) toast(j.error, "bad");
  return j;
}
// small notices, bottom right: results of actions and any error, wherever you are in the app
function toast(text, tone = "ok") {
  const box = $("toasts"); if (!box) return;
  const t = document.createElement("div");
  t.className = "toast " + tone; t.setAttribute("role", tone === "bad" ? "alert" : "status");
  t.innerHTML = `<span class="tdot"></span><span></span>`; t.lastChild.textContent = text;
  box.appendChild(t);
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 300); }, tone === "bad" ? 6000 : 3500);
}
async function getState() {
  const r = await fetch("/api/state");
  if (r.status === 401) { location.href = "/login"; throw new Error("login"); }
  const st = await r.json();
  S.st = st;
  absorb({ wire: st.wire, screen: st.screen, station: st.station, error: st.error, setup: st.setup });
  return st;
}
function absorb(r) {
  if (r.wire && r.wire.length) S.wire = r.wire;
  if ("screen" in r) S.screen = r.screen;
  if (r.station) S.station = r.station;
  if (r.setup) {
    S.setup = r.setup;
  }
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
// The SIM's screen as a card, the same layout the chip draws (src/cmds/sim_cmd/display.rs):
// a stage name, an icon, one big word and a plain-language line. Built only from the SIM's text.
function oledCard(text) {
  const w = text.split(/\s+/).filter(Boolean), j = w.join(" ");
  const m = (tone, tag, head, sub) => ({ tone, tag, head, sub });
  const num = s => +(s.split(":")[1]) || 0;
  if (w.length === 4 && j.startsWith("SIM READY KEY ")) return m("ok", "Detected", "Ready", `key ${w[3]}`);
  if (w.length === 6 && w[0] === "NEW" && w[1] === "KEY" && j.endsWith(" MADE IN CHIP")) return m("key", "Issue", "Key made", `${w[2]} born in this chip`);
  if (w.length >= 3 && w[0] === "LABEL") return { ...m("info", "Register", "", ""), page: [w.slice(2).join(" "), [`number ..${w[1]}`, "label from the bench"]] };
  if (w.length >= 7 && w[0] === "HOME") return { ...m("info", "Subscriber", "", ""), page: [w.slice(7).join(" ") || "No label",
    [`IMSI ${w[1]}`, `key ${w[2]} (${w[3] === "chip" ? "chip" : "TEST"})`, w[4] === "yes" ? "kept at power-off" : "not saved", `ok ${w[5]}  blocked ${w[6]}`]] };
  if (w.length === 3 && w[0] === "IMSI" && w[1] === "SET") return m("info", "Register", "Number", `ends in ${w[2]}`);
  if (w[0] === "LOGIN" && w[1] === "OK") return m("ok", "Verify", "Login OK", "the network proved itself");
  if (j === "FAKE NETWORK BLOCKED") return m("blocked", "Verify", "Blocked", "fake network refused");
  if (j === "REPLAY BLOCKED") return m("blocked", "Verify", "Blocked", "replayed login refused");
  if (j === "TEST KEY ACTIVE") return m("info", "Reset", "Test key", "public demo key is back");
  if (j === "AES CHECK FAILED") return m("fail", "Self test", "AES fail", "hardware AES check failed");
  if (w.length === 5 && j.startsWith("AES ON CHIP ") && w[4] === "FASTER") return m("ok", "Self test", "AES OK", `in hardware, ${w[3]} faster`);
  if (w.length === 3 && w[0] === "TESTED" && /^OK:/.test(w[1]) && /^BLOCKED:/.test(w[2])) return { ...m("ok", "Results", "", ""), counts: [num(w[1]), num(w[2])] };
  return m("info", "SIM", (w[0] || "").slice(0, 8), w.slice(1).join(" "));
}
const OLED_ICON = {
  ok: '<circle cx="12" cy="12" r="9"/><path d="M7.5 12.5l3 3 6-6.5"/>',
  blocked: '<path d="M4 4h16v8l-8 9-8-9z"/><path d="M8 10h8" stroke-width="2.6"/>',
  key: '<circle cx="7.5" cy="12" r="4"/><path d="M11.5 12h9M17 12v3.5M20 12v4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  fail: '<circle cx="12" cy="12" r="9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>',
};
function oledHTML(text) {
  const c = oledCard(text);
  const top = `<div class="oc-top"><span>${esc(c.tag)}</span><span>Open SIM</span></div>`;
  if (c.page) return top + `<div class="oc-page"><b class="oc-head">${esc(c.page[0])}</b>${c.page[1].map(l => `<span class="oc-sub">${esc(l)}</span>`).join("")}</div>`;
  if (c.counts) return top + `<div class="oc-counts"><div><b>${c.counts[0]}</b><span>accepted</span></div><div><b>${c.counts[1]}</b><span>refused</span></div></div>`;
  return top + `<div class="oc-main"><svg class="oc-ico" viewBox="0 0 24 24" aria-hidden="true">${OLED_ICON[c.tone]}</svg>`
    + `<div><b class="oc-head">${esc(c.head)}</b><span class="oc-sub">${esc(c.sub)}</span></div></div>`;
}
const fmtMs = ms => ms == null ? "" : ms < 10 ? ms.toFixed(1) : ms.toFixed(0);
const wireLine = n => (S.wire || []).find(x => x.n === n);
function stage() { return S.station ? S.station.stage : 0; }
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  computer: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  network: svg('<path d="M12 12v8M8.5 8.5a5 5 0 0 1 7 0M5.6 5.6a9 9 0 0 1 12.8 0"/><circle cx="12" cy="12" r="1.4"/>'),
  software: svg('<rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="13" width="7" height="7" rx="1.5"/><path d="M10 7.5h4a3 3 0 0 1 3 3V13M14 16.5h-4a3 3 0 0 1-3-3V11"/>'),
  issue: svg('<path d="M7 3h7l4 4v14H7z"/><rect x="9.5" y="11" width="6" height="6" rx="1"/><path d="M12.5 11v6M9.5 14h6"/>'),
  done: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
};
const ready = () => !!(S.setup && S.setup.ready);   // Setup done: the rest of the app unlocks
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
    px.className = "px oc"; px.innerHTML = oledHTML(sc.text);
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
  const sg = stage(), sel = S.sel ?? Math.min(sg, 4);
  $("rail").innerHTML = STATIONS.map((x, i) => {
    const cls = [i < sg ? "done" : "", i === Math.min(sg, 4) ? "cur" : "", i === sel ? "sel" : "", i > sg ? "locked" : ""].join(" ");
    return `<button class="${cls}" data-st="${i}" ${i > sg ? "disabled" : ""}><span class="n">${x.n}</span><span class="t">${x.t}</span><span class="s">${i < sg ? "done" : x.s}</span></button>`;
  }).join("");
  document.querySelectorAll("[data-st]").forEach(b => b.onclick = () => { S.sel = +b.dataset.st; render(); });
}

function renderPanel() {
  const sg = stage(), sel = S.sel ?? Math.min(sg, 4), sim = S.station && S.station.sim, on = connected() && !S.busy;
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
      <div class="row"><input class="field" id="label" maxlength="16" pattern="[A-Za-z0-9 ._#/-]{1,16}" title="1 to 16 characters: letters, digits, space and - _ . # /" placeholder="Label, e.g. Line 3 sensor" value="${esc((sim && sim.label) || "")}">
      <button class="btn" id="a-register" ${on && sg >= 2 ? "" : "disabled"}>Register</button></div>`;
  } else if (sel === 4) {
    h = connectPanel(sim, on, sg);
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
  bindConnect(bind);
  const fig = $("fig"); if (fig) fig.ontoggle = () => { S.figOpen = fig.open; };
  bind("reconnect", doReconnect); bind("a-detect", doDetect); bind("a-issue", doIssue); bind("a-register", doRegister); bind("a-verify", doVerify);
  const lab = $("label"); if (lab) lab.onkeydown = e => { if (e.key === "Enter") doRegister(); };
}

// ---------------------------------------------------------------- shared bits for Setup and Connect
const KEY_SAFE = "never a key";
const sec = (n, title, body, off) => `<div class="cstep ${off ? "off" : ""}"><span class="cn">${n}</span><div><h3>${title}</h3>${body}</div></div>`;
const inkBlock = (bar, text, copyId, copied) => `<div class="inkbox"><div class="inkbar"><span>${esc(bar)}</span>${copyId ? `<button class="mini" id="${copyId}">${copied ? "Copied" : "Copy"}</button>` : ""}</div><pre class="ink">${esc(text)}</pre></div>`;
const kvGrid = pairs => `<div class="kv">${pairs.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>`;
const verdict = ok => `<span class="verdict ${ok ? "pass" : "fail"}">${ok ? "PASS" : "FAIL"}</span>`;
function copyText(text, what) {
  navigator.clipboard.writeText(text).then(() => { S.copied = what; rerender(); setTimeout(() => { S.copied = null; rerender(); }, 1500); });
}
function rerender() { S.panelHtml = null; S.setupHtml = null; render(); }
// Rebuild a block only when it changed, keeping the field being typed in (text, focus, cursor).
function setHtml(el, html, key) {
  if (S[key] === html) return false;
  S[key] = html;
  const a = document.activeElement, id = a && el.contains(a) && a.id, sel = id && "selectionStart" in a ? [a.selectionStart, a.selectionEnd] : null;
  el.innerHTML = html;
  const b = id && document.getElementById(id);
  if (b) { b.focus(); if (sel && b.setSelectionRange) try { b.setSelectionRange(...sel); } catch (e) { /* not a text field */ } }
  return true;
}
const coreName = id => ((S.setup && S.setup.cores.find(c => c.id === id)) || {}).name || id;
function osCommand(c) {
  if (!c) return "";
  if (c.simulated) return "python3 dashboard.py --fake          # simulated SIM, no board";
  return c.os === "Windows" ? `py login.py --port ${c.port} all` : c.os === "Linux" ? "python3 login.py all" : `python3 login.py --port ${c.port} all`;
}

// ---------------------------------------------------------------- 00 setup (once per bench)
S.net = null;   // network form draft
S.sys = { name: "", kind: "Inventory", delivery: "webhook", url: "", fields: ["imsi", "label", "fingerprint", "result"] };
S.newSecret = null;
function renderSetup() {
  const su = S.setup; if (!su) return;
  const n = S.net || (S.net = { ...su.network }), c = su.computer, on = connected() && !S.busy;
  // 1. computer
  const comp = c ? `${kvGrid([["Operating system", c.os + (c.simulated ? " · simulated SIM" : "")], ["Python", c.python], ["SIM's port", c.port],
      ["USB serial ports seen", (c.ports || []).join(", ") || "—"], ["Round trip", `${c.rtt_ms} ms`], ["Checked", c.checked]])}
      <div class="hostres">${verdict(c.ok)}<span class="mono">${esc(c.reply)}</span></div>
      ${inkBlock(`the same SIM from a terminal on ${c.os}`, osCommand(c), "s-copycmd", S.copied === "s-cmd")}`
    : `<p class="note" style="margin-top:0">Not checked yet.</p>`;
  // 2. network
  const cards = su.cores.map(x => `<button class="card ${n.core === x.id ? "on" : ""}" data-score="${x.id}" ${x.ready ? "" : "disabled"}>
      <b>${esc(x.name)}</b><small>${x.ready ? "ready" : x.id === "open5gs" ? "next" : "later"}</small></button>`).join("");
  const seg = [["opc", "OPc", "recommended"], ["op", "OP", ""]].map(([v, t, s]) => `<button class="${n.op_kind === v ? "on" : ""}" data-sop="${v}">${t}${s ? ` <small>${s}</small>` : ""}</button>`).join("");
  const plmn = (n.mcc || "") + (n.mnc || ""), dirty = ["core", "mcc", "mnc", "op_kind"].some(k => n[k] !== su.network[k]);
  const used = S.station ? S.station.rows.filter(r => r.imsi.startsWith(su.network.mcc + su.network.mnc)).length : 0;
  // 3. software
  const fieldsOf = s => s.fields.map(f => su.fields[f]).join(", ");
  const sysRows = su.systems.length ? `<div class="tscroll"><table class="checks ink"><thead><tr><th>System</th><th>Gets</th><th>Delivery</th><th>Last</th><th></th></tr></thead><tbody>
      ${su.systems.map(s => `<tr><td><b>${esc(s.name)}</b><br><span class="foot">${esc(s.kind)}</span></td><td>${esc(fieldsOf(s))}</td>
        <td class="m">${s.delivery === "webhook" ? `webhook<br><span class="foot">${esc(s.url)}</span><br><span class="foot">secret ${esc(s.secret_fp)}…</span>` : "pull API<br><span class=\"foot\">/api/v1/subscribers</span>"}</td>
        <td class="m">${s.last ? `${verdict(s.last.ok)} ${esc(s.last.evidence)}<br><span class="foot">${esc(s.last.event)} · ${esc(s.last.at)}</span>` : "—"}</td>
        <td><div class="acts">${s.delivery === "webhook" ? `<button class="btn ghost sm" data-stest="${esc(s.id)}">Send test</button>` : ""}<button class="btn ghost sm" data-sdel="${esc(s.id)}">Remove</button></div></td></tr>`).join("")}
      </tbody></table></div>` : `<p class="note" style="margin-top:0">No systems yet. Add one below, or skip: Connect then hands the SIM to the core only.</p>`;
  const y = S.sys, sample = { imsi: plmn.padEnd(15, "0").slice(0, 14) + "2", label: "Line 3 sensor", fingerprint: "09ba24", key_origin: "made inside the chip (TRNG)",
    result: "PASSED 4/4", core: "PASSED 2/2", issued: "2026-12-15 20:10", chip_counts: "S OK 1 MAC 2 REPLAY 1" };
  const preview = JSON.stringify({ api: "open-sim/v1", event: "sim.connected", sim: Object.fromEntries(y.fields.map(f => [f, sample[f]])) }, null, 1);
  const checks = Object.entries(su.fields).map(([f, l]) => `<label class="chk"><input type="checkbox" data-sfield="${f}" ${y.fields.includes(f) ? "checked" : ""}> ${esc(l)}</label>`).join("")
    + `<label class="chk lock" title="The station never shares a key, sealed or plain"><input type="checkbox" disabled> Key (K / OPc) · ${KEY_SAFE}</label>`;
  const form = `<div class="addsys">
      <div class="frow"><label>Name<input class="field" id="s-name" maxlength="40" placeholder="e.g. Plant inventory" value="${esc(y.name)}"></label>
        <label>Kind<select class="field" id="s-kind">${su.kinds.map(k => `<option ${k === y.kind ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></label></div>
      <div class="field-row"><span>Delivery</span><div class="seg">${[["webhook", "Webhook push"], ["pull", "Pull API"]].map(([v, t]) => `<button class="${y.delivery === v ? "on" : ""}" data-sdeliv="${v}">${t}</button>`).join("")}</div></div>
      ${y.delivery === "webhook" ? `<div class="frow"><label class="wide">Webhook address<input class="field" id="s-url" placeholder="http://192.168.1.20:8090/opensim" value="${esc(y.url)}"></label></div>`
        : `<p class="note">The system reads <span class="mono">GET /api/v1/subscribers</span> and <span class="mono">/api/v1/sim</span> itself.</p>`}
      <div class="chks">${checks}</div>
      ${inkBlock("what it receives for each SIM (sample)", preview)}
      <div class="mfoot"><button class="btn ghost" id="s-cancel">Cancel</button><button class="btn" id="s-add" ${S.busy ? "disabled" : ""}>Add system</button></div></div>`;
  const secretBox = S.newSecret ? `<div class="secretbox">${inkBlock("webhook secret: shown once, copy it now", `python3 webhook_receiver.py --secret ${S.newSecret}`, "s-copysecret", S.copied === "s-secret")}
      <p class="note">Run this on the receiving computer to see signed events arrive. The station keeps the secret to sign each event (header <span class="mono">X-OpenSIM-Signature</span>).</p></div>` : "";
  const nSims = S.station ? S.station.rows.length : 0;
  const TILES = [
    { id: "computer", t: "Computer", done: su.done.computer, lock: false, st: su.done.computer ? "done" : "to do" },
    { id: "network", t: "Network", done: su.done.network, lock: !su.done.computer, st: su.done.network ? `${su.network.mcc} · ${su.network.mnc}` : "to do" },
    { id: "software", t: "Software", done: su.done.software, lock: !su.done.network, st: su.systems.length ? `${su.systems.length} system${su.systems.length > 1 ? "s" : ""}` : "optional" },
    { id: "issue", t: "Issue a SIM", done: false, lock: !su.ready, st: !su.ready ? "after setup" : nSims ? `${nSims} issued` : "ready" },
  ];
  const next = TILES.find(x => !x.done && !x.lock && x.id !== "software") || TILES[3];
  const tiles = `<div class="tiles">${TILES.map(x => `<button class="tile ${S.open === x.id ? "open" : ""} ${x.done ? "done" : ""} ${x.lock ? "lock" : ""} ${x === next && !S.open ? "next" : ""}" data-open="${x.id}" data-badge="${x.id === "computer" ? "Start here" : "Next"}" ${x.lock ? "disabled" : ""}
      title="${x.lock ? (x.id === "issue" ? "Finish Computer and Network first" : "Finish the one before first") : ""}">
      <span class="tico">${x.done ? ICON.done : x.lock ? ICON.lock : ICON[x.id]}</span><b>${x.t}</b><small>${esc(x.st)}</small></button>`).join("")}</div>`;
  const BODY = {
    computer: `<p class="note" style="margin-top:0">The SIM is a plain USB serial device: no drivers, the same code on Linux, Windows and macOS. One timed <span class="mono">sim info</span> from this computer proves the link.</p>
      ${comp}<div class="row" style="margin-top:14px"><button class="btn ${c ? "ghost" : ""}" id="s-check" ${on ? "" : "disabled"}>${c ? "Check again" : "Check link from this computer"}</button></div>`,
    network: `<div class="cards">${cards}</div>
      <div class="frow" style="margin-top:16px"><label>MCC · country<input class="field num" id="s-mcc" maxlength="3" inputmode="numeric" value="${esc(n.mcc)}"></label>
        <label>MNC · network<input class="field num" id="s-mnc" maxlength="3" inputmode="numeric" value="${esc(n.mnc)}"></label>
        <div class="field-row" style="margin:0"><span>The core stores</span><div class="seg">${seg}</div></div></div>
      <p class="note">The next SIM gets IMSI <span class="mono">${esc(imsiFmt(S.station && plmn === su.network.mcc + su.network.mnc ? S.station.next_imsi : plmn.padEnd(15, "0").slice(0, 14) + "2"))}</span>. 001 · 01 is the official test network. Transport key: the public demo key; a real operator seals with its own.${used ? ` ${used} SIM${used > 1 ? "s" : ""} already on ${esc(su.network.mcc)} · ${esc(su.network.mnc)} keep their numbers.` : ""}</p>
      <div class="row"><button class="btn" id="s-savenet" ${dirty || !su.done.network ? "" : "disabled"}>${su.done.network ? "Save changes" : "Use this network"}</button></div>`,
    software: `<p class="note" style="margin-top:0">Optional. Software that should receive each SIM's details (never its key) after it is issued.</p>${sysRows}<div class="row" style="margin-top:14px"><button class="btn ${su.systems.length ? "ghost" : ""}" id="s-open">+ Add system</button></div>`,
  };
  const open = TILES.find(x => x.id === S.open && !x.lock);
  const html = `${tiles}
    ${open && BODY[open.id] ? `<section class="tilebody"><div class="tbhead"><h3>${open.t}</h3><button class="iconbtn" id="s-fold" aria-label="Close">×</button></div>${BODY[open.id]}</section>` : ""}
    ${!open ? `<p class="hint">${su.ready ? "Setup is done. Open <b>Issue a SIM</b> to issue one." : `Start with <b>${next.t}</b>.`}</p>` : ""}
    ${S.sysOpen ? `<div class="modal-bg" id="s-modal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="s-mtitle">
      <div class="mhead"><h3 id="s-mtitle">${S.newSecret ? "System added" : "Add a system"}</h3><button class="iconbtn" id="s-close" aria-label="Close">×</button></div>
      <div class="mbody">${S.newSecret ? secretBox : form}</div>
      ${S.newSecret ? `<div class="mfoot"><button class="btn" id="s-done">Done</button></div>` : ""}</div></div>` : ""}`;
  if (!setHtml($("setupbox"), html, "setupHtml")) return;
  bindSetup();
}
function bindSetup() {
  const on = (sel, ev, fn) => document.querySelectorAll(sel).forEach(el => el[ev] = fn.bind(null, el));
  const draft = () => { S.setupHtml = null; render(); };
  const n = S.net, y = S.sys;
  on("[data-score]", "onclick", b => { n.core = b.dataset.score; draft(); });
  on("[data-sop]", "onclick", b => { n.op_kind = b.dataset.sop; draft(); });
  on("[data-sdeliv]", "onclick", b => { y.delivery = b.dataset.sdeliv; draft(); });
  on("[data-sfield]", "onchange", b => { const f = b.dataset.sfield; y.fields = b.checked ? [...y.fields, f] : y.fields.filter(x => x !== f); draft(); });
  const inp = (id, fn) => { const el = $(id); if (el) el.oninput = () => { fn(el.value); draft(); }; };
  inp("s-mcc", v => n.mcc = v.replace(/\D/g, "")); inp("s-mnc", v => n.mnc = v.replace(/\D/g, ""));
  inp("s-name", v => y.name = v); inp("s-url", v => y.url = v);
  const k = $("s-kind"); if (k) k.onchange = () => { y.kind = k.value; };
  const click = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
  click("s-check", () => run(async () => {
    const r = await post("/api/setup/computer/check");
    const c = r.setup && r.setup.computer; if (!r.error && c) toast(`Link ${c.ok ? "OK" : "FAILED"} · ${c.port} · ${c.rtt_ms} ms`, c.ok ? "ok" : "bad");
    if (c && c.ok && !(r.setup.done.network)) S.open = "network";
  }).then(rerender));
  click("s-savenet", () => run(async () => { const r = await post("/api/setup/network", n); if (!r.error) { toast(`Network saved · ${n.mcc} ${n.mnc} · ${n.op_kind === "opc" ? "OPc" : "OP"}`); if (r.setup && r.setup.ready) S.open = "issue"; } }).then(rerender));
  const close = () => { S.sysOpen = false; S.newSecret = null; rerender(); };
  click("s-open", () => { S.sysOpen = true; S.newSecret = null; rerender(); const f = $("s-name"); if (f) f.focus(); });
  click("s-close", close); click("s-cancel", close); click("s-done", close);
  const bg = $("s-modal"); if (bg) bg.onclick = e => { if (e.target === bg) close(); };
  click("s-add", () => run(async () => {
    const r = await post("/api/setup/systems", y);
    if (!r.error) {
      toast(`${y.name} added`);
      S.sys = { ...y, name: "", url: "" };
      if (r.secret) S.newSecret = r.secret; else S.sysOpen = false;  // a webhook: show its secret once
    }
  }).then(rerender));
  on("[data-sdel]", "onclick", b => { if (confirm("Remove this system? It stops getting SIM data.")) run(() => post(`/api/setup/systems/${b.dataset.sdel}/delete`)).then(rerender); });
  on("[data-stest]", "onclick", b => run(async () => {
    const r = await post(`/api/setup/systems/${b.dataset.stest}/test`);
    if (r.test) toast(`Test event: ${r.test.evidence}`, r.test.ok ? "ok" : "bad");
  }).then(rerender));
  click("s-copycmd", () => copyText(osCommand(S.setup.computer), "s-cmd"));
  click("s-copysecret", () => copyText(`python3 webhook_receiver.py --secret ${S.newSecret}`, "s-secret"));
  on("[data-open]", "onclick", b => { S.open = S.open === b.dataset.open ? null : b.dataset.open; rerender(); });
  click("s-fold", () => { S.open = null; rerender(); });
}
function renderChip() {
  const su = S.setup, b = $("setup-chip"); if (!su) return;
  b.hidden = false;
  const n = su.network, need = !su.done.network || !su.done.computer;
  b.innerHTML = need ? `<b>Setup needed</b><span>finish Computer and Network</span>`
    : `<b>${esc(coreName(n.core))}</b><span>${esc(n.mcc)} · ${esc(n.mnc)} · ${su.systems.length} system${su.systems.length === 1 ? "" : "s"}</span>`;
  b.classList.toggle("warn", need);
}

// ---------------------------------------------------------------- 05 connect (per SIM, to everything in Setup)
S.core = { record: null, checks: null, deliveries: null, imsi: null };
function connectPanel(sim, on, sg) {
  const C = S.core, su = S.setup, row = sim && S.station && S.station.rows.find(r => r.imsi === sim.imsi && r.status === "active");
  if (sim && C.imsi !== sim.imsi) {  // another SIM: start from what the station saved for it
    Object.assign(C, { imsi: sim.imsi, record: null, checks: (row && row.core && row.core.checks) || null,
                       deliveries: (row && row.connect && row.connect.systems) || null });
  }
  if (!su) return "";
  const n = su.network, ok = sg >= 4 && on && su.done.network, rec = C.record, imsi = (sim && sim.imsi) || "", file = `opensim-${imsi}.json`;
  const targets = [`<div class="tgt"><b>${esc(coreName(n.core))}</b><span>network core · ${esc(n.mcc)} ${esc(n.mnc)} · ${n.op_kind === "opc" ? "OPc" : "OP"} · key sealed</span></div>`]
    .concat(su.systems.map(s => `<div class="tgt"><b>${esc(s.name)}</b><span>${esc(s.kind)} · ${s.delivery === "webhook" ? "webhook push" : "pull API"} · ${s.fields.length} fields, ${KEY_SAFE}</span></div>`)).join("");
  const results = C.checks ? `<div class="tscroll"><table class="checks ink"><thead><tr><th>Target</th><th>Check</th><th>Evidence</th><th>Result</th></tr></thead><tbody>
      ${C.checks.map(c => `<tr><td>${esc(coreName(n.core))}</td><td>${esc(c.label)}<br><span class="foot">expected ${esc(c.expected)}</span></td><td class="m">${esc(c.evidence)}</td><td>${verdict(c.ok)}</td></tr>`).join("")}
      ${(C.deliveries || []).map(d => `<tr><td>${esc(d.name)}</td><td>${d.delivery === "pull" ? "Readable by pull" : d.delivery ? "SIM data delivered" : "Delivered"}</td><td class="m">${esc(d.evidence)}</td><td>${verdict(d.ok)}</td></tr>`).join("")}
      </tbody></table></div>` : "";
  const cmds = `python3 core_import.py ${file} --dry-run\npython3 core_import.py ${file} --vty 127.0.0.1:4258`;
  return `<h1>Connect this SIM</h1>
    <p class="lede">Hands this SIM to everything chosen in Setup. The core gets the key only <b>sealed</b> and then logs in to the chip itself; software systems get the SIM's data, ${KEY_SAFE}.</p>
    ${sec("A", "Targets from Setup", `<div class="tgts">${targets}</div><div class="row" style="margin-top:12px"><button class="btn ghost sm" id="c-setup">Change in Setup</button></div>`, !su.done.network)}
    ${sec("B", "Sealed record for the core", `<div class="row"><button class="btn ghost" id="c-build" ${ok ? "" : "disabled"}>Build sealed record</button></div>
      ${rec ? `${inkBlock(file, JSON.stringify(rec, null, 1), "c-copy", S.copied === "c-rec")}<div class="row" style="margin-top:8px"><button class="btn ghost sm" id="c-dl">Download ${esc(file)}</button></div>
        <p class="note">K and ${rec.op_kind === "opc" ? "OPc" : "OP"} are sealed (<span class="mono">k_sealed</span>, <span class="mono">op_sealed</span>); only the fingerprint <span class="mono">${esc(rec.kcv)}</span> is readable. The station keeps no copy.</p>` : ""}`, !ok)}
    ${sec("C", "Connect", `<p class="note" style="margin-top:0">The core opens the record and challenges the chip (its counter starts at 0, so the SIM first asks to resync), then its challenge is replayed. Then each system gets this SIM's data.</p>
      <div class="row"><button class="btn" id="c-run" ${ok ? "" : "disabled"}>Connect this SIM</button>${row && row.connect ? `<span class="note" style="margin:0">last: ${esc(row.connect.result)} · ${esc(row.connect.at)}</span>` : ""}</div>${results}`, !ok)}
    ${sec("D", "Import on the core's machine", `${inkBlock("on the OsmoHLR machine", cmds, "c-copycmd", S.copied === "c-cmd")}
      <p class="note">Opens the record, checks the fingerprint, and sends it to OsmoHLR's console over a local socket: the key is never on a command line or the screen. Not yet run against a live OsmoHLR.</p>`, !ok || !(C.checks && C.checks.every(c => c.ok)))}
    ${!su.done.network ? `<p class="note">Choose the network in Setup first.</p>` : sg < 4 ? `<p class="note">Verify the SIM first: only a SIM that passed its acceptance test is connected.</p>` : ""}`;
}
function bindConnect(bind) {
  const C = S.core;
  bind("c-setup", () => go("setup"));
  bind("c-build", () => run(async () => { const r = await post("/api/core/record"); if (!r.error) { C.record = r.record; toast("Sealed record ready"); } }).then(rerender));
  bind("c-run", () => run(async () => {
    const r = await post("/api/deliver/run");
    if (r.error) return;
    Object.assign(C, { record: r.record, checks: r.checks, deliveries: r.deliveries });
    const all = [...r.checks, ...r.deliveries], ok = all.filter(x => x.ok).length;
    toast(`Connected: ${ok}/${all.length} checks passed`, ok === all.length ? "ok" : "bad");
  }).then(rerender));
  bind("c-copy", () => copyText(JSON.stringify(C.record, null, 1), "c-rec"));
  bind("c-copycmd", () => copyText(`python3 core_import.py opensim-${C.imsi}.json --dry-run\npython3 core_import.py opensim-${C.imsi}.json --vty 127.0.0.1:4258`, "c-cmd"));
  bind("c-dl", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(C.record, null, 1)], { type: "application/json" }));
    a.download = `opensim-${C.imsi}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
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
  { out: "core's RAND · AUTN", back: "DC 0E, then RES", vault: "answers the core",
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
  return `<details class="figwrap" id="fig" ${S.figOpen ? "open" : ""}><summary>How this step works inside the chip</summary><div class="figscroll">${s}</svg></div>
    <p class="figcap">Outlined: the parts of the chip this step uses. Grey: idle.</p></details>`;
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
  if (!w || (S.sel ?? Math.min(stage(), 4)) === 4) { box.hidden = true; return; }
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
  const show = v && v.done && row && row.certificate && (S.sel ?? Math.min(stage(), 4)) === 3;
  $("certbox").innerHTML = show ? certHtml(row.certificate, row.imsi) + `<div class="row" style="margin-top:12px"><button class="btn ghost" onclick="window.print()">Print certificate</button></div>` : "";
}

// ---------------------------------------------------------------- subscribers
function renderSubs() {
  const all = (S.station && S.station.rows) || [], q = (S.q || "").trim().toLowerCase();
  const rows = q ? all.filter(r => [r.label, r.imsi, r.fp].some(v => (v || "").toLowerCase().includes(q))) : all;
  $("subs-n").textContent = q ? `${rows.length} of ${all.length}` : `${all.length} SIM${all.length === 1 ? "" : "s"}`;
  $("reg").innerHTML = rows.length ? rows.map(r => `<tr class="${r.status}">
      <td>${esc(r.label)}</td><td class="m">${esc(imsiFmt(r.imsi))}</td><td class="m">${esc(r.fp)}</td><td class="m">${esc(r.issued)}</td>
      <td><span class="verdict ${(r.result || "").startsWith("PASSED") ? "pass" : r.result ? "fail" : ""}">${esc(r.result || "not run")}</span>${r.checked ? `<br><span class="foot">${esc(r.checked)}</span>` : ""}${r.core && r.core.result ? `<br><span class="foot">core ${esc(r.core.core)} · ${esc(r.core.result)}</span>` : ""}</td>
      <td class="m">${esc(r.chip_counts || "")}</td><td>${pill(r.status, r.status === "active" ? "info" : "")}</td>
      <td><div class="acts row-acts">${r.certificate ? `<button class="btn ghost" data-cert="${esc(r.imsi)}">Certificate</button>` : ""}
        ${r.status === "active" ? `<button class="btn ghost" data-retire="${esc(r.imsi)}">Retire</button>` : ""}</div></td></tr>`).join("")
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
  renderHeader(); renderDevice(); renderRail(); renderPanel(); renderExchange(); renderTrace(); renderCertBox(); renderSubs(); renderSetup(); renderChip(); renderHome();
  if (S.setup && !ready() && S.view !== "setup") { S.view = "setup"; history.replaceState(null, "", "#setup"); }
  document.querySelectorAll("nav button").forEach(b => {
    const lock = !!S.setup && !ready() && b.dataset.view !== "setup";
    b.disabled = lock; b.classList.toggle("locked", lock); b.title = lock ? "Finish Setup first" : b.textContent.trim();
  });
  const issuing = S.view === "setup" && S.open === "issue" && ready();
  $("benchview").hidden = !issuing; $("setupview").classList.toggle("issuing", issuing); $("subsview").hidden = S.view !== "subs"; $("setupview").hidden = S.view !== "setup"; $("homeview").hidden = S.view !== "home";
  $("tracecol").hidden = !S.trace; $("benchview").classList.toggle("with-trace", S.trace);
  $("trace-toggle").classList.toggle("on", S.trace); $("trace-toggle").setAttribute("aria-pressed", S.trace);
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.view === S.view));
  const sim = S.station && S.station.sim, rows = (S.station && S.station.rows) || [];
  $("pagetitle").textContent = issuing ? "Issue a SIM" : TITLES[S.view];
  const st = S.st || {};
  $("link-top").className = "pill-st " + (st.connected ? "ok" : st.connecting ? "run" : "bad");
  $("link-top").innerHTML = `<span class="dot"></span>${st.connected ? (st.simulated ? "Simulated SIM" : "SIM online") : st.connecting ? "Connecting" : "Offline"}`;
  $("crumb").textContent = issuing && sim ? `Bench 001 · SIM ${imsiFmt(sim.imsi)}${sim.label ? " · " + sim.label : ""}` : "Bench 001";
  $("trace-toggle").hidden = !issuing;
  $("subs-count").textContent = rows.filter(r => r.status === "active").length || "";
  const su = S.setup, need = su && !(su.done.network && su.done.computer);
  $("setup-badge").hidden = !need; $("setup-badge").textContent = need ? "to do" : "";
}

// ---------------------------------------------------------------- overview (home)
function go(view, sel) {
  if (view === "bench") { view = "setup"; S.open = "issue"; }  // issuing lives on the Setup page, as its 4th part
  if (S.setup && !ready() && view !== "setup") { toast("Finish Setup first: Computer and Network", "bad"); view = "setup"; }
  S.view = view; if (sel != null) S.sel = sel;
  history.replaceState(null, "", VIEW_HASH[view] || location.pathname);
  render(); const m = document.querySelector("body > main:not([hidden])"); if (m) m.scrollTop = 0;
}
const metric = (title, value, hint, tone) => `<article class="metric ${tone || ""}"><p class="mt">${esc(title)}</p><p class="mv">${esc(value)}</p><p class="mh">${esc(hint)}</p></article>`;
const pill = (text, tone) => `<span class="pill ${tone || ""}">${esc(text)}</span>`;
const resultPill = r => !r ? pill("not run") : r.startsWith("PASSED") ? pill(r, "ok") : pill(r, "bad");
function renderHome() {
  const su = S.setup, rows = (S.station && S.station.rows) || [], sim = S.station && S.station.sim, sg = stage();
  const setupDone = !!(su && su.done.network && su.done.computer), hasSims = rows.length > 0;
  let html;
  if (!setupDone || !hasSims) {
    // first run: one guide, three steps, one button lit at a time
    const cur = !setupDone ? 0 : 1;
    const G = [
      ["Set up the bench", "Tell the station which computer and which network the SIMs are for. You do this once.", setupDone, "setup", "Start setup"],
      ["Issue your first SIM", "Plug in the board and follow the steps on screen. The chip makes its own secret key and must pass 4 security checks.", hasSims, "bench", "Issue a SIM"],
      ["See your SIMs", "Every SIM you issue is listed with its test certificate.", false, "subs", "Open the list"],
    ];
    html = `<div class="welcome"><h1 class="ph">Welcome to Open SIM</h1>
      <p class="psub">This station turns the board into a SIM card whose code and key you can check yourself. Three steps, about 5 minutes.</p></div>
      <ol class="guide">${G.map(([t, d, done, view, btn], i) => `<li class="${done ? "done" : i === cur ? "cur" : ""}">
        <span class="gn">${done ? "" : i + 1}</span><div class="gb"><h3>${t}</h3><p>${d}</p></div>
        ${done ? pill("done", "ok") : `<button class="btn ${i === cur ? "" : "ghost"}" data-go="${view}" ${i > cur ? "disabled" : ""}>${btn}</button>`}</li>`).join("")}</ol>
      <details class="gloss"><summary>New to SIM words?</summary><dl>
        <dt>SIM</dt><dd>The chip that proves a device may use a mobile network.</dd>
        <dt>IMSI</dt><dd>The SIM's subscriber number, like a phone number for the network.</dd>
        <dt>Key fingerprint</dt><dd>A short code that identifies the secret key without revealing it. The key itself is never shown.</dd>
        <dt>Network core</dt><dd>The operator's server that checks each SIM when it logs in.</dd></dl></details>`;
  } else {
    const passed = rows.filter(r => (r.result || "").startsWith("PASSED")).length, conn = rows.filter(r => r.connect && r.connect.result === "PASSED").length;
    const active = rows.filter(r => r.status === "active").length;
    const now = !connected() ? `<p class="muted">${S.st && S.st.connecting ? "A board was plugged in. Starting it…" : "No board plugged in. Plug the Dabao into the station's USB port to issue a SIM."}</p>`
      : `<p class="muted">${sim && sim.label ? `<b>${esc(sim.label)}</b> · ` : ""}SIM <span class="mono">${esc(imsiFmt(sim && sim.imsi))}</span> · ${sg >= 5 ? "all 5 steps done" : `next step: <b>${STATIONS[Math.min(sg, 4)].t}</b>`}</p>
        <div class="bar" style="margin-top:12px"><span style="width:${Math.min(sg, 5) * 20}%"></span></div>`;
    const recent = rows.slice().reverse().slice(0, 5);
    html = `<div class="section-head"><div><h1 class="ph">Overview</h1><p class="psub">Your SIMs at a glance.</p></div>
        <button class="btn" data-go="bench">Issue a SIM</button></div>
      <section class="metrics three">
        ${metric("SIMs issued", active, rows.length > active ? `${rows.length - active} retired` : "active now")}
        ${metric("Passed all checks", passed, `of ${rows.length}`, "ok")}
        ${metric("On the network", conn, "logged in to the core", "info")}
      </section>
      <article class="panel pad" style="margin-top:14px"><div class="phead"><h3>On the bench now</h3>${connected() ? `<button class="btn ghost sm" data-go="bench">${sg >= 5 ? "Open" : "Continue"}</button>` : ""}</div>${now}</article>
      <article class="panel" style="margin-top:14px"><div class="phead pad-h"><h3>Latest SIMs</h3><button class="btn ghost sm" data-go="subs">See all</button></div>
        <div class="tablepanel flat"><table class="reg"><thead><tr><th>Label</th><th>Subscriber number</th><th>Checks</th><th>Status</th></tr></thead><tbody>
        ${recent.map(r => `<tr class="${r.status}"><td>${esc(r.label)}</td><td class="m">${esc(imsiFmt(r.imsi))}</td><td>${resultPill(r.result)}</td><td>${pill(r.status, r.status === "active" ? "info" : "")}</td></tr>`).join("")}
        </tbody></table></div></article>`;
  }
  if (!setHtml($("homebox"), html, "homeHtml")) return;
  document.querySelectorAll("#homebox [data-go]").forEach(b => b.onclick = () => go(b.dataset.go));
}

// ---------------------------------------------------------------- search / jump to (Ctrl K)
S.pitems = []; S.pi = 0;
function paletteItems() {
  const sg = stage(), rows = (S.station && S.station.rows) || [];
  const items = [
    { t: "Overview", k: "page", run: () => go("home") },
    { t: "Setup", k: "page", sub: "computer, network, software", run: () => go("setup") },
    { t: "Issue a SIM", k: "page", sub: "Setup, part 4", run: () => go("bench") },
    { t: "Subscribers", k: "page", run: () => go("subs") },
    ...STATIONS.map((x, i) => ({ t: `${x.n} ${x.t}`, k: "step", sub: i > sg ? "locked: finish the step before" : x.s, off: i > sg || !connected() || !ready(), run: () => go("bench", i) })),
    { t: theme() === "dark" ? "Switch to light mode" : "Switch to dark mode", k: "action", run: () => setTheme(theme() === "dark" ? "light" : "dark", true) },
    { t: S.trace ? "Hide the wire log" : "Show the wire log", k: "action", run: () => { S.trace = !S.trace; localStorage.setItem("opensim.wirelog", S.trace ? "on" : "off"); go("bench"); } },
    ...rows.map(r => ({ t: r.label || r.imsi, k: "SIM", sub: `${imsiFmt(r.imsi)} · ${r.fp} · ${r.result || "not tested"}`,
                        run: () => { S.q = r.imsi; $("subs-q").value = r.imsi; go("subs"); } })),
  ];
  const q = $("cmdk-in").value.trim().toLowerCase();
  if (!ready()) items.splice(0, items.length, ...items.filter(x => x.t === "Setup" || x.k === "action"));
  return q ? items.filter(x => (x.t + " " + (x.sub || "") + " " + x.k).toLowerCase().includes(q)) : items;
}
function renderPalette() {
  S.pitems = paletteItems().filter(x => !x.off);
  S.pi = Math.min(S.pi, Math.max(0, S.pitems.length - 1));
  $("cmdk-list").innerHTML = S.pitems.length ? S.pitems.map((x, i) => `<li class="ci ${i === S.pi ? "on" : ""}" data-i="${i}"><span class="ck">${esc(x.k)}</span><span class="ct">${esc(x.t)}</span>${x.sub ? `<span class="cs">${esc(x.sub)}</span>` : ""}</li>`).join("")
    : `<li class="cempty">Nothing matches.</li>`;
  document.querySelectorAll("#cmdk-list .ci").forEach(li => { li.onclick = () => pick(S.pitems[+li.dataset.i]); li.onmousemove = () => { if (S.pi !== +li.dataset.i) { S.pi = +li.dataset.i; renderPalette(); } }; });
  const cur = document.querySelector("#cmdk-list .ci.on"); if (cur) cur.scrollIntoView({ block: "nearest" });
}
function openPalette() { $("cmdk").hidden = false; $("cmdk-in").value = ""; S.pi = 0; renderPalette(); $("cmdk-in").focus(); }
function closePalette() { $("cmdk").hidden = true; }
function pick(x) { if (!x) return; closePalette(); x.run(); }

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
$("setupview").appendChild($("benchview"));  // the issuing workspace sits under the Setup tiles
if (location.hash === "#bench") { S.open = "issue"; S.view = "setup"; history.replaceState(null, "", "#setup"); }
document.querySelectorAll("nav button").forEach(b => b.onclick = () => go(b.dataset.view));
$("subs-q").oninput = e => { S.q = e.target.value; renderSubs(); };
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("cmdk").hidden ? openPalette() : closePalette(); return; }
  if (e.key === "Escape" && !$("cmdk").hidden) { closePalette(); return; }
  if (e.key === "Escape" && S.sysOpen) { S.sysOpen = false; S.newSecret = null; rerender(); }
});
$("search-open").onclick = openPalette;
$("cmdk").onclick = e => { if (e.target === $("cmdk")) closePalette(); };
$("cmdk-in").oninput = () => { S.pi = 0; renderPalette(); };
$("cmdk-in").onkeydown = e => {
  const n = S.pitems.length;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (n) { S.pi = (S.pi + (e.key === "ArrowDown" ? 1 : n - 1)) % n; renderPalette(); } }
  else if (e.key === "Enter" && n) { e.preventDefault(); pick(S.pitems[S.pi]); }
};
// sidebar: full or icons only, remembered
document.body.classList.add("collapsed");  // the sidebar is a slim icon rail; names show on hover
$("setup-chip").onclick = () => go("setup");
$("trace-toggle").onclick = () => {
  S.trace = !S.trace; localStorage.setItem("opensim.wirelog", S.trace ? "on" : "off"); render();
};
// Live updates pushed by the station only when something changes (no polling).
// While an action runs, its own replies update the page instead.
// A browser allows only 6 connections per site: a tab in the background closes its live
// connection (so other tabs can still open) and reopens it, catching up, when you come back.
let events = null;
function listen() {
  if (events) return;
  events = new EventSource("/api/events");
  events.onmessage = e => {
    if (S.busy) return;
    const st = JSON.parse(e.data);
    S.st = st;
    absorb({ wire: st.wire, screen: st.screen, station: st.station, error: st.error, setup: st.setup });
    render();
  };
}
function unlisten() { if (events) { events.close(); events = null; } }
document.addEventListener("visibilitychange", () => {
  if (document.hidden) unlisten();
  else { getState().then(render).catch(() => {}); listen(); }
});
window.addEventListener("pagehide", unlisten);
if (!document.hidden) listen();
getState().then(render).catch(() => {});
setInterval(() => { $("oled-age").textContent = S.screen && S.screen.state !== "NONE" ? ago(S.screen.t) : ""; $("facts-age").textContent = S.st && S.st.sim_t ? "read from the chip " + ago(S.st.sim_t) : ""; }, 1000);

// light and dark: follows the system until the person picks one, then remembers the pick
const theme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";
function setTheme(t, save) {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  root.dataset.theme = t;
  if (save) { try { localStorage.setItem("opensim.theme", t); } catch (e) {} }
  const next = t === "dark" ? "Switch to light mode" : "Switch to dark mode";
  const b = $("theme-toggle"); b.title = next; b.setAttribute("aria-label", next);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
}
$("theme-toggle").onclick = () => setTheme(theme() === "dark" ? "light" : "dark", true);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", e => {
  let saved = null; try { saved = localStorage.getItem("opensim.theme"); } catch (err) {}
  if (!saved) setTheme(e.matches ? "dark" : "light", false);
});
setTheme(theme(), false);
