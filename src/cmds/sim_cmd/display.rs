//! Pictures for the SIM's own OLED (128 × 64 pixels, 1 bit). Pure: no Xous, host-tested.
//!
//! Three kinds of picture:
//! - **Power-up:** the Open SIM stag draws itself in, then the name.
//! - **Something happened:** a card for each thing the SIM just did, with a timeline of this
//!   session's steps along the bottom. It is built only from the SIM's own screen message
//!   (screen.rs), so the station still cannot choose what the screen says.
//! - **Nothing happening:** a slow carousel of the SIM's own facts (its subscriber number, key
//!   fingerprint, what it refused, where the key lives), each read from the SIM's own replies.
//!
//! `Ui::frame(now)` is a pure function of what the SIM has done and the time, so every picture
//! and animation step can be tested and previewed on a laptop.

pub const W: i32 = 128;
pub const H: i32 = 64;
/// The panel's memory: 8 rows of 8 pixels ("pages"), 128 columns; one byte per column of a
/// page, bit 0 at the top. Same layout as the SSD1306, so a frame is sent as it is.
pub type Frame = [u8; 1024];

/// How long a card stays before the carousel takes over, and the carousel's pace.
pub const HOLD_MS: u64 = 10_000;
pub const BOOT_MS: u64 = 4_200;
pub const PAGE_MS: u64 = 4_500;
pub const SLIDE_MS: u64 = 420;
/// Steps kept on a card's timeline (each is a 7-pixel icon).
const TIMELINE: usize = 10;

// ---------------------------------------------------------------------------- drawing

pub struct Canvas {
    pub fb: Frame,
}

impl Canvas {
    pub fn new() -> Self { Canvas { fb: [0; 1024] } }

    pub fn set(&mut self, x: i32, y: i32, on: bool) {
        if x < 0 || y < 0 || x >= W || y >= H {
            return;
        }
        let i = ((y / 8) * W + x) as usize;
        let bit = 1u8 << (y % 8);
        if on { self.fb[i] |= bit } else { self.fb[i] &= !bit }
    }

    pub fn get(&self, x: i32, y: i32) -> bool {
        x >= 0 && y >= 0 && x < W && y < H && self.fb[((y / 8) * W + x) as usize] & (1 << (y % 8)) != 0
    }

    pub fn fill(&mut self, x: i32, y: i32, w: i32, h: i32, on: bool) {
        for yy in y..y + h {
            for xx in x..x + w {
                self.set(xx, yy, on);
            }
        }
    }

    pub fn invert(&mut self, x: i32, y: i32, w: i32, h: i32) {
        for yy in y..y + h {
            for xx in x..x + w {
                let v = self.get(xx, yy);
                self.set(xx, yy, !v);
            }
        }
    }

    pub fn hline(&mut self, x: i32, y: i32, w: i32) { self.fill(x, y, w, 1, true) }

    pub fn line(&mut self, x0: i32, y0: i32, x1: i32, y1: i32) {
        let (dx, dy) = ((x1 - x0).abs(), -(y1 - y0).abs());
        let (sx, sy) = (if x0 < x1 { 1 } else { -1 }, if y0 < y1 { 1 } else { -1 });
        let (mut x, mut y, mut err) = (x0, y0, dx + dy);
        loop {
            self.set(x, y, true);
            if x == x1 && y == y1 {
                break;
            }
            let e2 = 2 * err;
            if e2 >= dy {
                err += dy;
                x += sx;
            }
            if e2 <= dx {
                err += dx;
                y += sy;
            }
        }
    }

    pub fn circle(&mut self, cx: i32, cy: i32, r: i32) {
        let (mut x, mut y, mut err) = (r, 0, 1 - r);
        while x >= y {
            for (a, b) in [(x, y), (y, x), (-y, x), (-x, y), (-x, -y), (-y, -x), (y, -x), (x, -y)] {
                self.set(cx + a, cy + b, true);
            }
            y += 1;
            if err < 0 {
                err += 2 * y + 1;
            } else {
                x -= 1;
                err += 2 * (y - x) + 1;
            }
        }
    }

    /// A picture given as rows of '#' (on) and '.' (off).
    pub fn bitmap(&mut self, x: i32, y: i32, rows: &[&str]) {
        for (dy, row) in rows.iter().enumerate() {
            for (dx, c) in row.bytes().enumerate() {
                if c == b'#' {
                    self.set(x + dx as i32, y + dy as i32, true);
                }
            }
        }
    }

    /// One character of the 5×7 font, top-left at (x, y), each font pixel `scale` × `scale`.
    pub fn glyph(&mut self, ch: char, x: i32, y: i32, scale: i32) {
        for (i, &col) in glyph(ch).iter().enumerate() {
            for bit in 0..8 {
                if col & (1 << bit) != 0 {
                    self.fill(x + i as i32 * scale, y + bit * scale, scale, scale, true);
                }
            }
        }
    }

    /// Text from (x, y); returns where the next character would start.
    pub fn text(&mut self, s: &str, x: i32, y: i32, scale: i32) -> i32 {
        let mut cx = x;
        for ch in s.chars() {
            self.glyph(ch, cx, y, scale);
            cx += 6 * scale;
        }
        cx
    }

    pub fn text_center(&mut self, s: &str, y: i32, scale: i32) {
        self.text(s, (W - text_w(s, scale)) / 2, y, scale);
    }

    pub fn text_right(&mut self, s: &str, right: i32, y: i32, scale: i32) {
        self.text(s, right - text_w(s, scale), y, scale);
    }
}

/// Width in pixels of `s` in the 5×7 font at `scale` (no trailing gap).
pub fn text_w(s: &str, scale: i32) -> i32 {
    let n = s.chars().count() as i32;
    if n == 0 { 0 } else { n * 6 * scale - scale }
}

/// Splits text into lines of at most `width` characters, breaking at spaces where possible.
pub fn wrap(text: &str, width: usize) -> Vec<String> {
    let mut lines = Vec::new();
    let mut line = String::new();
    for word in text.split_whitespace() {
        let mut word: Vec<char> = word.chars().collect();
        while word.len() > width {
            if !line.is_empty() {
                lines.push(core::mem::take(&mut line));
            }
            lines.push(word.drain(..width).collect());
        }
        let needed = if line.is_empty() { word.len() } else { line.chars().count() + 1 + word.len() };
        if needed > width && !line.is_empty() {
            lines.push(core::mem::take(&mut line));
        }
        if !line.is_empty() {
            line.push(' ');
        }
        line.extend(word);
    }
    if !line.is_empty() {
        lines.push(line);
    }
    lines
}

/// Smooth start and stop for a 0..1 progress.
fn ease(p: f32) -> f32 {
    let p = p.clamp(0.0, 1.0);
    p * p * (3.0 - 2.0 * p)
}

fn progress(t: u64, start: u64, len: u64) -> f32 {
    if t <= start { 0.0 } else { ((t - start) as f32 / len as f32).min(1.0) }
}

// ---------------------------------------------------------------------------- the stag

/// The Open SIM stag (pi/static/img/stag-mark.png, scaled to 44 pixels tall, 1 bit).
pub const STAG: [&str; 44] = [
    "...............................#",
    "...............................#",
    "...........................#...#",
    "...........................##..#",
    "...........................##.##",
    "...........................####.",
    "...........................###..",
    "..........................###...",
    ".........................###....",
    ".......................###......",
    "......................##........",
    "....................###.........",
    "....................#..##.......",
    ".....................###........",
    "...................#####........",
    ".................#######........",
    "...............##########.......",
    "..............###########.......",
    "...............####...###.......",
    "......................####......",
    "......................####......",
    ".....................#####......",
    "....................#######.....",
    "###########################.....",
    "##########################......",
    ".#########################......",
    "..#######################.......",
    "..#######################.......",
    "..######################........",
    "..#####################.........",
    "..#####################.........",
    "..######........######.#........",
    "..######.#.......####.##........",
    "..######.#.......####.##........",
    "#######.##.......#######........",
    "######..##.......###.##.........",
    "###.....##........##.##.........",
    "###.....##........##.##.........",
    ".#......##........##.##.........",
    "##......#.........##.##.........",
    "##......#.........##.##.........",
    "##......#.........##.##.........",
    "##......#.........##.##.........",
    "##......#.........#..##.........",
];
const STAG_H: i32 = 44;

/// The stag with only its lowest `rows` rows drawn (it builds up from the ground at power-up).
fn stag_rising(c: &mut Canvas, x: i32, y: i32, rows: i32) {
    let from = (STAG_H - rows).max(0) as usize;
    c.bitmap(x, y + from as i32, &STAG[from..]);
}

// ---------------------------------------------------------------------------- icons

/// What kind of thing happened: sets the card's icon and its mark on the timeline.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tone {
    /// It worked (SIM ready, login accepted, AES check passed).
    Ok,
    /// The SIM refused an attack (fake network, replay): the result you want.
    Blocked,
    /// A key event (new key made in the chip).
    Key,
    /// Information (number set, test key back).
    Info,
    /// Something failed.
    Fail,
}

fn big_icon(c: &mut Canvas, tone: Tone, cx: i32, cy: i32) {
    match tone {
        Tone::Ok => {
            c.circle(cx, cy, 8);
            for d in 0..2 {
                c.line(cx - 4, cy + d - 1, cx - 1, cy + d + 2);
                c.line(cx - 1, cy + d + 2, cx + 4, cy + d - 3);
            }
        }
        Tone::Blocked => {
            // a shield, with a bar across: refused
            c.line(cx - 7, cy - 7, cx + 7, cy - 7);
            c.line(cx - 7, cy - 7, cx - 7, cy + 1);
            c.line(cx + 7, cy - 7, cx + 7, cy + 1);
            c.line(cx - 7, cy + 1, cx, cy + 8);
            c.line(cx + 7, cy + 1, cx, cy + 8);
            c.fill(cx - 4, cy - 2, 9, 3, true);
        }
        Tone::Key => {
            c.circle(cx - 4, cy, 4);
            c.fill(cx - 5, cy - 1, 2, 2, true);
            c.fill(cx, cy - 1, 9, 2, true);
            c.fill(cx + 5, cy + 1, 2, 3, true);
            c.fill(cx + 8, cy + 1, 2, 4, true);
        }
        Tone::Info => {
            c.circle(cx, cy, 8);
            c.fill(cx - 1, cy - 5, 2, 2, true);
            c.fill(cx - 1, cy - 2, 2, 7, true);
        }
        Tone::Fail => {
            c.circle(cx, cy, 8);
            for d in 0..2 {
                c.line(cx - 4 + d, cy - 4, cx + 4 + d, cy + 4);
                c.line(cx + 4 + d, cy - 4, cx - 4 + d, cy + 4);
            }
        }
    }
}

fn small_icon(c: &mut Canvas, tone: Tone, x: i32, y: i32) {
    const OK: [&str; 7] = ["......#", ".....##", "#...##.", "##.##..", ".###...", "..#....", "......."];
    const BLOCKED: [&str; 7] = ["#######", "#######", "#.....#", "#######", ".#####.", "..###..", "...#..."];
    const KEY: [&str; 7] = [".......", ".##....", "#..####", "#..#.#.", ".##....", ".......", "......."];
    const INFO: [&str; 7] = [".......", "..###..", ".#####.", ".#####.", ".#####.", "..###..", "......."];
    const FAIL: [&str; 7] = ["#.....#", ".#...#.", "..#.#..", "...#...", "..#.#..", ".#...#.", "#.....#"];
    let rows = match tone {
        Tone::Ok => &OK,
        Tone::Blocked => &BLOCKED,
        Tone::Key => &KEY,
        Tone::Info => &INFO,
        Tone::Fail => &FAIL,
    };
    c.bitmap(x, y, rows);
}

// ---------------------------------------------------------------------------- cards

/// What a card says. `tag` names the stage of the bench, `head` is the big word (at most
/// 8 characters, beside the icon), `sub` the plain-language detail.
#[derive(Clone, Debug, PartialEq)]
pub struct Card {
    pub tone: Tone,
    pub tag: &'static str,
    pub head: String,
    pub sub: String,
    /// The SIM's own counts, for the results card: (accepted, refused).
    pub counts: Option<(u32, u32)>,
}

/// The card for one of the SIM's screen messages (screen.rs). Unknown text still shows: as a
/// plain card, word-wrapped.
pub fn card(msg: &str) -> Card {
    let w: Vec<&str> = msg.split_whitespace().collect();
    let mk = |tone, tag, head: &str, sub: String| Card { tone, tag, head: head.to_string(), sub, counts: None };
    match w.as_slice() {
        ["SIM", "READY", "KEY", fp] => mk(Tone::Ok, "DETECTED", "READY", format!("key {}", fp)),
        ["NEW", "KEY", fp, "MADE", "IN", "CHIP"] => mk(Tone::Key, "ISSUE", "NEW KEY", format!("{} made in this chip", fp)),
        ["IMSI", "SET", n] => mk(Tone::Info, "REGISTER", "NUMBER", format!("ends in {}", n)),
        ["LOGIN", "OK", ..] => mk(Tone::Ok, "VERIFY", "LOGIN OK", "the network proved itself".to_string()),
        ["FAKE", "NETWORK", "BLOCKED"] => mk(Tone::Blocked, "VERIFY", "BLOCKED", "fake network refused".to_string()),
        ["REPLAY", "BLOCKED"] => mk(Tone::Blocked, "VERIFY", "BLOCKED", "replayed login refused".to_string()),
        ["TEST", "KEY", "ACTIVE"] => mk(Tone::Info, "RESET", "TEST KEY", "public demo key is back".to_string()),
        ["AES", "CHECK", "FAILED"] => mk(Tone::Fail, "SELF TEST", "AES FAIL", "hardware AES check failed".to_string()),
        ["AES", "ON", "CHIP", x, "FASTER"] => mk(Tone::Ok, "SELF TEST", "AES OK", format!("in hardware, {} faster", x)),
        ["TESTED", t, b] if t.starts_with("OK:") && b.starts_with("BLOCKED:") => {
            let n = |s: &str| s.split(':').nth(1).and_then(|v| v.parse().ok()).unwrap_or(0);
            Card { counts: Some((n(t), n(b))), ..mk(Tone::Ok, "RESULTS", "", String::new()) }
        }
        _ => {
            let head: String = w.first().map(|s| s.chars().take(8).collect()).unwrap_or_default();
            mk(Tone::Info, "SIM", &head, w.get(1..).map(|r| r.join(" ")).unwrap_or_default())
        }
    }
}

/// The top line every screen shares: a stage name on the left, a right-hand note, and a rule.
fn header(c: &mut Canvas, left: &str, right: &str) {
    c.text(left, 0, 0, 1);
    c.text_right(right, W, 0, 1);
    c.hline(0, 10, W);
}

fn draw_card(c: &mut Canvas, card: &Card, timeline: &[Tone], age: u64) {
    header(c, card.tag, "OPEN SIM");
    if let Some((ok, refused)) = card.counts {
        // the results: two big numbers that count up
        let p = ease(progress(age, 0, 700));
        let shown = |n: u32| ((n as f32 * p).round() as u32).min(n);
        for (i, (n, label)) in [(shown(ok), "accepted"), (shown(refused), "refused")].iter().enumerate() {
            let cx = 32 + i as i32 * 64;
            let s = n.to_string();
            c.text(&s, cx - text_w(&s, 3) / 2, 15, 3);
            c.text(label, cx - text_w(label, 1) / 2, 39, 1);
        }
        c.fill(63, 15, 1, 30, true);
    } else {
        big_icon(c, card.tone, 11, 23);
        c.text(&card.head, 26, 16, 2);
        for (i, line) in wrap(&card.sub, 17).iter().take(2).enumerate() {
            c.text(line, 26, 34 + i as i32 * 9, 1);
        }
    }
    // this session so far, newest on the right edge of the list
    c.hline(0, 52, W);
    for (i, tone) in timeline.iter().enumerate() {
        small_icon(c, *tone, 2 + i as i32 * 12, 56);
    }
    // a newly arrived card flashes once, so a glance tells you something just happened
    if age < 110 {
        c.invert(0, 0, W, H);
    }
}

// ---------------------------------------------------------------------------- facts

/// What the SIM has said about itself, kept from its own replies.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Facts {
    pub imsi: Option<String>,
    pub fp: Option<String>,
    /// true: a key made in this chip; false: the public test key.
    pub chip_key: Option<bool>,
    pub vault_pid: Option<u32>,
    pub shell_pid: Option<u32>,
    /// Logins accepted and attacks refused under the current key.
    pub ok: u32,
    pub refused: u32,
    /// The AES self-test's speed-up, e.g. "x13.3".
    pub aes: Option<String>,
}

fn field<'a>(reply: &'a str, name: &str) -> Option<&'a str> {
    let mut it = reply.split_whitespace();
    while let Some(w) = it.next() {
        if w == name {
            return it.next();
        }
    }
    None
}

impl Facts {
    /// Learn from one command and the SIM's reply to it.
    pub fn absorb(&mut self, args: &str, reply: &str) {
        let sub = args.split_whitespace().next().unwrap_or("");
        if reply.starts_with("IMSI ") {
            self.imsi = field(reply, "IMSI").map(str::to_string);
            self.fp = field(reply, "KI_FP").map(str::to_string);
            self.chip_key = field(reply, "KEY").map(|k| k == "chip");
            if let Some(p) = field(reply, "VAULT").and_then(|v| v.parse().ok()) {
                self.vault_pid = Some(p);
            }
            if let Some(p) = field(reply, "SHELL").and_then(|v| v.parse().ok()) {
                self.shell_pid = Some(p);
            }
        } else if reply.starts_with("PROV ") {
            self.fp = field(reply, "KI_FP").map(str::to_string);
            self.chip_key = Some(true);
            (self.ok, self.refused) = (0, 0);
        } else if reply.starts_with("S ") {
            let n = |k| field(reply, k).and_then(|v| v.parse::<u32>().ok());
            if let (Some(ok), Some(mac), Some(rep)) = (n("OK"), n("MAC"), n("REPLAY")) {
                (self.ok, self.refused) = (ok, mac + rep);
            }
        } else if reply.starts_with("R DB08") {
            self.ok += 1;
        } else if reply == "R 9862" || reply.starts_with("R DC0E") {
            self.refused += 1;
        } else if sub == "imsi" && reply == "OK" {
            self.imsi = args.split_whitespace().nth(1).map(str::to_string);
        } else if sub == "test-key" && reply == "OK" {
            self.chip_key = Some(false);
            self.fp = None;
            (self.ok, self.refused) = (0, 0);
        } else if reply.starts_with("AES HW ") && !reply.contains("FAIL") {
            self.aes = reply.split_whitespace().find(|w| w.starts_with('x') && w.len() > 1).map(str::to_string);
        }
    }
}

// ---------------------------------------------------------------------------- idle pages

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Page {
    Brand,
    Subscriber,
    Key,
    Results,
    Vault,
    Aes,
}

/// The stag and the name: the last power-up picture, and the carousel's first page.
fn draw_brand(c: &mut Canvas) {
    c.bitmap(10, 10, &STAG);
    c.text("OPEN", 54, 12, 2);
    c.text("SIM", 54, 29, 2);
    c.text("open chip", 54, 47, 1);
    c.text("open key", 54, 56, 1);
}

fn dots(c: &mut Canvas, i: usize, n: usize) {
    for k in 0..n {
        let x = W - (n - k) as i32 * 6;
        if k == i { c.fill(x, 2, 4, 4, true) } else { c.fill(x + 1, 3, 2, 2, true) }
    }
}

fn draw_page(c: &mut Canvas, page: Page, f: &Facts, i: usize, n: usize) {
    if page == Page::Brand {
        draw_brand(c);
        return;
    }
    let title = match page {
        Page::Subscriber => "SUBSCRIBER",
        Page::Key => "SECRET KEY",
        Page::Results => "RESULTS",
        Page::Vault => "KEY VAULT",
        Page::Aes => "AES-128",
        Page::Brand => "",
    };
    c.text(title, 0, 0, 1);
    dots(c, i, n);
    c.hline(0, 10, W);
    match page {
        Page::Subscriber => {
            let imsi = f.imsi.as_deref().unwrap_or("");
            let (net, msin) = imsi.split_at(imsi.len().min(5));
            c.text_center(msin, 20, 2);
            let net = if net.len() == 5 { format!("network {}-{}", &net[..3], &net[3..]) } else { String::new() };
            c.text_center(&net, 42, 1);
        }
        Page::Key => {
            c.text_center(f.fp.as_deref().unwrap_or("-"), 16, 2);
            c.text_center("fingerprint", 33, 1);
            let how = if f.chip_key == Some(true) { "made in this chip" } else { "public test key" };
            c.text_center(how, 47, 1);
            if f.chip_key == Some(true) {
                c.text_center("never leaves it", 56, 1);
            }
        }
        Page::Results => {
            for (k, (n, label)) in [(f.ok, "accepted"), (f.refused, "refused")].iter().enumerate() {
                let cx = 32 + k as i32 * 64;
                let s = n.to_string();
                c.text(&s, cx - text_w(&s, 3) / 2, 17, 3);
                c.text(label, cx - text_w(label, 1) / 2, 42, 1);
            }
            c.fill(63, 17, 1, 30, true);
            c.text_center("logins", 55, 1);
        }
        Page::Vault => {
            c.text_center("the key lives in", 16, 1);
            let p = format!("PROCESS {}", f.vault_pid.unwrap_or(0));
            c.text_center(&p, 28, 2);
            let s = match f.shell_pid {
                Some(s) => format!("walled off from {}", s),
                None => "walled off by the MMU".to_string(),
            };
            c.text_center(&s, 48, 1);
        }
        Page::Aes => {
            c.text_center("in hardware", 16, 1);
            c.text_center(f.aes.as_deref().unwrap_or(""), 27, 2);
            c.text_center("faster than", 46, 1);
            c.text_center("software", 55, 1);
        }
        Page::Brand => {}
    }
}

// ---------------------------------------------------------------------------- the screen

/// What the screen shows, as a function of time.
pub struct Ui {
    pub facts: Facts,
    event: Option<(Card, u64)>,
    timeline: Vec<Tone>,
    boot: u64,
}

impl Ui {
    pub fn new(now: u64) -> Self { Ui { facts: Facts::default(), event: None, timeline: Vec::new(), boot: now } }

    /// Start the power-up picture now (when the panel is found), unless something already happened.
    pub fn power_up(&mut self, now: u64) {
        if self.event.is_none() {
            self.boot = now;
        }
    }

    /// One command and the SIM's reply; `msg` is the SIM's screen message for it, if any.
    pub fn command(&mut self, args: &str, reply: &str, msg: Option<&str>, now: u64) {
        self.facts.absorb(args, reply);
        let Some(msg) = msg else { return };
        let card = card(msg);
        if msg.starts_with("SIM READY") {
            self.timeline.clear(); // a new SIM session at the bench
        }
        if card.counts.is_none() {
            self.timeline.push(card.tone);
            if self.timeline.len() > TIMELINE {
                self.timeline.remove(0);
            }
        }
        self.event = Some((card, now));
    }

    fn pages(&self) -> Vec<Page> {
        let f = &self.facts;
        let mut p = vec![Page::Brand];
        if f.imsi.as_deref().map_or(false, |s| s.len() > 5) {
            p.push(Page::Subscriber);
        }
        if f.fp.is_some() {
            p.push(Page::Key);
        }
        if f.ok + f.refused > 0 {
            p.push(Page::Results);
        }
        if f.vault_pid.is_some() {
            p.push(Page::Vault);
        }
        if f.aes.is_some() {
            p.push(Page::Aes);
        }
        p
    }

    fn render_page(&self, i: usize) -> Frame {
        let pages = self.pages();
        let mut c = Canvas::new();
        draw_page(&mut c, pages[i % pages.len()], &self.facts, i % pages.len(), pages.len());
        c.fb
    }

    fn render_card(&self, card: &Card, age: u64) -> Frame {
        let mut c = Canvas::new();
        draw_card(&mut c, card, &self.timeline, age);
        c.fb
    }

    /// The picture at time `now` (milliseconds, same clock as `new` and `command`).
    pub fn frame(&self, now: u64) -> Frame {
        // something just happened
        if let Some((card, t)) = &self.event {
            if now < t + HOLD_MS {
                return self.render_card(card, now.saturating_sub(*t));
            }
        }
        // power-up: the stag rises, slides aside, the name types in
        let age = now.saturating_sub(self.boot);
        if self.event.is_none() && age < BOOT_MS {
            let mut c = Canvas::new();
            let rise = ease(progress(age, 100, 900));
            let slide = ease(progress(age, 1100, 500));
            let x = 48 - (38.0 * slide) as i32;
            stag_rising(&mut c, x, 10, (STAG_H as f32 * rise).ceil() as i32);
            let typed = |s: &str, at: u64| -> String {
                let n = (progress(age, at, 60 * s.len() as u64) * s.len() as f32).round() as usize;
                s.chars().take(n).collect()
            };
            c.text(&typed("OPEN", 1600), 54, 12, 2);
            c.text(&typed("SIM", 1850), 54, 29, 2);
            c.text(&typed("open chip", 2200), 54, 47, 1);
            c.text(&typed("open key", 2500), 54, 56, 1);
            return c.fb;
        }
        // nothing happening: the carousel, each page sliding in from the right
        let since = match &self.event {
            Some((_, t)) => t + HOLD_MS,
            None => self.boot + BOOT_MS,
        };
        let t = now.saturating_sub(since);
        let i = (t / PAGE_MS) as usize;
        let within = t % PAGE_MS;
        let cur = self.render_page(i);
        if within >= SLIDE_MS {
            return cur;
        }
        let prev = if i > 0 {
            if self.pages().len() < 2 {
                return cur;
            }
            self.render_page(i - 1)
        } else if let Some((card, _)) = &self.event {
            self.render_card(card, HOLD_MS)
        } else {
            return cur; // the power-up ends on the first page already
        };
        slide(&prev, &cur, (ease(within as f32 / SLIDE_MS as f32) * W as f32) as i32)
    }
}

/// `from` moving out to the left by `off` columns, `to` following it in from the right.
fn slide(from: &Frame, to: &Frame, off: i32) -> Frame {
    let mut out = [0u8; 1024];
    for page in 0..8 {
        for x in 0..W {
            let sx = x + off;
            let b = if sx < W { from[(page * W + sx) as usize] } else { to[(page * W + sx - W) as usize] };
            out[(page * W + x) as usize] = b;
        }
    }
    out
}

// ---------------------------------------------------------------------------- font

pub fn glyph(ch: char) -> &'static [u8; 5] {
    let c = ch as u32;
    if (0x20..=0x7E).contains(&c) { &FONT[(c - 0x20) as usize] } else { &FONT[('?' as u32 - 0x20) as usize] }
}

/// 5x7 ASCII font, characters 0x20 (space) to 0x7E (~). One byte per column, bit 0 at top.
pub const FONT: [[u8; 5]; 95] = [
    [0x00, 0x00, 0x00, 0x00, 0x00], // ' '
    [0x00, 0x00, 0x5F, 0x00, 0x00], // !
    [0x00, 0x07, 0x00, 0x07, 0x00], // "
    [0x14, 0x7F, 0x14, 0x7F, 0x14], // #
    [0x24, 0x2A, 0x7F, 0x2A, 0x12], // $
    [0x23, 0x13, 0x08, 0x64, 0x62], // %
    [0x36, 0x49, 0x56, 0x20, 0x50], // &
    [0x00, 0x08, 0x07, 0x03, 0x00], // '
    [0x00, 0x1C, 0x22, 0x41, 0x00], // (
    [0x00, 0x41, 0x22, 0x1C, 0x00], // )
    [0x2A, 0x1C, 0x7F, 0x1C, 0x2A], // *
    [0x08, 0x08, 0x3E, 0x08, 0x08], // +
    [0x00, 0x80, 0x70, 0x30, 0x00], // ,
    [0x08, 0x08, 0x08, 0x08, 0x08], // -
    [0x00, 0x00, 0x60, 0x60, 0x00], // .
    [0x20, 0x10, 0x08, 0x04, 0x02], // /
    [0x3E, 0x51, 0x49, 0x45, 0x3E], // 0
    [0x00, 0x42, 0x7F, 0x40, 0x00], // 1
    [0x72, 0x49, 0x49, 0x49, 0x46], // 2
    [0x21, 0x41, 0x49, 0x4D, 0x33], // 3
    [0x18, 0x14, 0x12, 0x7F, 0x10], // 4
    [0x27, 0x45, 0x45, 0x45, 0x39], // 5
    [0x3C, 0x4A, 0x49, 0x49, 0x31], // 6
    [0x41, 0x21, 0x11, 0x09, 0x07], // 7
    [0x36, 0x49, 0x49, 0x49, 0x36], // 8
    [0x46, 0x49, 0x49, 0x29, 0x1E], // 9
    [0x00, 0x00, 0x14, 0x00, 0x00], // :
    [0x00, 0x40, 0x34, 0x00, 0x00], // ;
    [0x00, 0x08, 0x14, 0x22, 0x41], // <
    [0x14, 0x14, 0x14, 0x14, 0x14], // =
    [0x00, 0x41, 0x22, 0x14, 0x08], // >
    [0x02, 0x01, 0x59, 0x09, 0x06], // ?
    [0x3E, 0x41, 0x5D, 0x59, 0x4E], // @
    [0x7C, 0x12, 0x11, 0x12, 0x7C], // A
    [0x7F, 0x49, 0x49, 0x49, 0x36], // B
    [0x3E, 0x41, 0x41, 0x41, 0x22], // C
    [0x7F, 0x41, 0x41, 0x41, 0x3E], // D
    [0x7F, 0x49, 0x49, 0x49, 0x41], // E
    [0x7F, 0x09, 0x09, 0x09, 0x01], // F
    [0x3E, 0x41, 0x41, 0x51, 0x73], // G
    [0x7F, 0x08, 0x08, 0x08, 0x7F], // H
    [0x00, 0x41, 0x7F, 0x41, 0x00], // I
    [0x20, 0x40, 0x41, 0x3F, 0x01], // J
    [0x7F, 0x08, 0x14, 0x22, 0x41], // K
    [0x7F, 0x40, 0x40, 0x40, 0x40], // L
    [0x7F, 0x02, 0x1C, 0x02, 0x7F], // M
    [0x7F, 0x04, 0x08, 0x10, 0x7F], // N
    [0x3E, 0x41, 0x41, 0x41, 0x3E], // O
    [0x7F, 0x09, 0x09, 0x09, 0x06], // P
    [0x3E, 0x41, 0x51, 0x21, 0x5E], // Q
    [0x7F, 0x09, 0x19, 0x29, 0x46], // R
    [0x26, 0x49, 0x49, 0x49, 0x32], // S
    [0x03, 0x01, 0x7F, 0x01, 0x03], // T
    [0x3F, 0x40, 0x40, 0x40, 0x3F], // U
    [0x1F, 0x20, 0x40, 0x20, 0x1F], // V
    [0x3F, 0x40, 0x38, 0x40, 0x3F], // W
    [0x63, 0x14, 0x08, 0x14, 0x63], // X
    [0x03, 0x04, 0x78, 0x04, 0x03], // Y
    [0x61, 0x59, 0x49, 0x4D, 0x43], // Z
    [0x00, 0x7F, 0x41, 0x41, 0x41], // [
    [0x02, 0x04, 0x08, 0x10, 0x20], // backslash
    [0x00, 0x41, 0x41, 0x41, 0x7F], // ]
    [0x04, 0x02, 0x01, 0x02, 0x04], // ^
    [0x40, 0x40, 0x40, 0x40, 0x40], // _
    [0x00, 0x03, 0x07, 0x08, 0x00], // `
    [0x20, 0x54, 0x54, 0x78, 0x40], // a
    [0x7F, 0x28, 0x44, 0x44, 0x38], // b
    [0x38, 0x44, 0x44, 0x44, 0x28], // c
    [0x38, 0x44, 0x44, 0x28, 0x7F], // d
    [0x38, 0x54, 0x54, 0x54, 0x18], // e
    [0x00, 0x08, 0x7E, 0x09, 0x02], // f
    [0x18, 0xA4, 0xA4, 0x9C, 0x78], // g
    [0x7F, 0x08, 0x04, 0x04, 0x78], // h
    [0x00, 0x44, 0x7D, 0x40, 0x00], // i
    [0x20, 0x40, 0x40, 0x3D, 0x00], // j
    [0x7F, 0x10, 0x28, 0x44, 0x00], // k
    [0x00, 0x41, 0x7F, 0x40, 0x00], // l
    [0x7C, 0x04, 0x78, 0x04, 0x78], // m
    [0x7C, 0x08, 0x04, 0x04, 0x78], // n
    [0x38, 0x44, 0x44, 0x44, 0x38], // o
    [0xFC, 0x18, 0x24, 0x24, 0x18], // p
    [0x18, 0x24, 0x24, 0x18, 0xFC], // q
    [0x7C, 0x08, 0x04, 0x04, 0x08], // r
    [0x48, 0x54, 0x54, 0x54, 0x24], // s
    [0x04, 0x04, 0x3F, 0x44, 0x24], // t
    [0x3C, 0x40, 0x40, 0x20, 0x7C], // u
    [0x1C, 0x20, 0x40, 0x20, 0x1C], // v
    [0x3C, 0x40, 0x30, 0x40, 0x3C], // w
    [0x44, 0x28, 0x10, 0x28, 0x44], // x
    [0x4C, 0x90, 0x90, 0x90, 0x7C], // y
    [0x44, 0x64, 0x54, 0x4C, 0x44], // z
    [0x00, 0x08, 0x36, 0x41, 0x00], // {
    [0x00, 0x00, 0x77, 0x00, 0x00], // |
    [0x00, 0x41, 0x36, 0x08, 0x00], // }
    [0x02, 0x01, 0x02, 0x04, 0x02], // ~
];

#[cfg(test)]
mod tests {
    use super::*;

    const INFO: &str = "IMSI 001010000000007 KI_FP 3f9a1c SQN 000000000020 KEY chip SAVED yes VAULT 2 SHELL 1";

    /// Every screen message the SIM can send has a card that fits: a big word beside the icon
    /// (8 characters at 2×) and at most two lines of detail (17 characters at 1×).
    #[test]
    fn every_message_has_a_card_that_fits() {
        for msg in [
            "SIM READY KEY 7d2ed9",
            "NEW KEY 3f9a1c MADE IN CHIP",
            "IMSI SET 0000000002",
            "LOGIN OK network verified",
            "FAKE NETWORK BLOCKED",
            "REPLAY BLOCKED",
            "TEST KEY ACTIVE",
            "AES ON CHIP x13.3 FASTER",
            "AES CHECK FAILED",
        ] {
            let c = card(msg);
            assert_ne!(c.tag, "SIM", "{msg} fell through to the plain card");
            assert!(c.head.len() <= 8 && 26 + text_w(&c.head, 2) <= W, "{msg}: head {:?}", c.head);
            assert!(wrap(&c.sub, 17).len() <= 2, "{msg}: sub {:?}", c.sub);
            assert!(c.tag.len() <= 12, "{msg}");
        }
        assert_eq!(card("TESTED OK:3 BLOCKED:4").counts, Some((3, 4)));
        assert_eq!(card("REPLAY BLOCKED").tone, Tone::Blocked);
        // unknown text still shows, never panics
        assert_eq!(card("SOMETHING ELSE ENTIRELY").head, "SOMETHIN");
        assert_eq!(card("").head, "");
    }

    #[test]
    fn page_titles_clear_the_dots() {
        for p in [Page::Subscriber, Page::Key, Page::Results, Page::Vault, Page::Aes] {
            let mut c = Canvas::new();
            draw_page(&mut c, p, &Facts::default(), 0, 6);
            // the dots take the last 6 × 6 columns of the top line; the title must end before
            let title_end = (0..W).rev().find(|&x| (0..8).any(|y| c.get(x, y)) && x < W - 36).unwrap_or(0);
            assert!((W - 37..W - 36).all(|x| !(0..8).any(|y| c.get(x, y))), "{:?} runs into the dots", p);
            assert!(title_end < W - 37);
        }
    }

    #[test]
    fn facts_come_from_the_sims_own_replies() {
        let mut f = Facts::default();
        f.absorb("info", INFO);
        assert_eq!(f.imsi.as_deref(), Some("001010000000007"));
        assert_eq!(f.fp.as_deref(), Some("3f9a1c"));
        assert_eq!((f.chip_key, f.vault_pid, f.shell_pid), (Some(true), Some(2), Some(1)));
        f.absorb("apdu 0088", "R DB08A542 9000");
        f.absorb("apdu 0088", "R 9862");
        f.absorb("apdu 0088", "R DC0E1234 9000");
        assert_eq!((f.ok, f.refused), (1, 2));
        f.absorb("summary", "S OK 1 MAC 2 REPLAY 1");
        assert_eq!((f.ok, f.refused), (1, 3), "the SIM's own counts win");
        f.absorb("imsi 001010000000009", "OK");
        assert_eq!(f.imsi.as_deref(), Some("001010000000009"));
        f.absorb("imsi 12", "ERR imsi must be 15 digits");
        assert_eq!(f.imsi.as_deref(), Some("001010000000009"));
        f.absorb("aes-check", "AES HW a 1 blk 30 ms | SW b 1 blk 400 ms | x13.3 | FIPS197 ok | SAME ok | TS1 RES 00 ok");
        assert_eq!(f.aes.as_deref(), Some("x13.3"));
        f.absorb("test-key", "OK");
        assert_eq!((f.chip_key, f.fp.clone(), f.ok, f.refused), (Some(false), None, 0, 0));
    }

    #[test]
    fn power_up_then_carousel_then_card_then_back() {
        let mut ui = Ui::new(1000);
        let blank = [0u8; 1024];
        assert_eq!(ui.frame(1000), blank, "starts dark");
        assert_ne!(ui.frame(1000 + 600), blank, "the stag is rising");
        // the power-up ends exactly on the carousel's first page: no jump
        let mut brand = Canvas::new();
        draw_brand(&mut brand);
        assert_eq!(ui.frame(1000 + BOOT_MS - 1), brand.fb);
        assert_eq!(ui.frame(1000 + BOOT_MS), brand.fb);
        // with no facts there is only one page: it stays
        assert_eq!(ui.frame(1000 + BOOT_MS + 3 * PAGE_MS + 10), brand.fb);

        // a SIM is read: facts arrive, a card shows and holds
        ui.command("detect", INFO, Some("SIM READY KEY 3f9a1c"), 50_000);
        let first = ui.frame(50_000);
        let card_frame = ui.frame(50_500);
        assert_ne!(first, card_frame, "a new card flashes once");
        assert_eq!(ui.frame(50_000 + HOLD_MS - 1), card_frame, "and then holds still");
        // then the carousel resumes, sliding out of the card
        let sliding = ui.frame(50_000 + HOLD_MS + SLIDE_MS / 2);
        assert!(sliding != card_frame && sliding != brand.fb);
        assert_eq!(ui.frame(50_000 + HOLD_MS + SLIDE_MS), brand.fb);
        // pages: brand, subscriber, key, vault (no results or AES yet)
        assert_eq!(ui.pages(), vec![Page::Brand, Page::Subscriber, Page::Key, Page::Vault]);
        let p2 = ui.frame(50_000 + HOLD_MS + PAGE_MS + SLIDE_MS);
        assert_ne!(p2, brand.fb);
        // the carousel wraps round
        assert_eq!(ui.frame(50_000 + HOLD_MS + 4 * PAGE_MS + SLIDE_MS), brand.fb);
    }

    #[test]
    fn info_polling_does_not_stop_the_carousel() {
        let mut ui = Ui::new(0);
        ui.command("detect", INFO, Some("SIM READY KEY 3f9a1c"), 0);
        let t = HOLD_MS + PAGE_MS + SLIDE_MS;
        let before = ui.frame(t);
        ui.command("info", INFO, None, t); // the dashboard reads the SIM every few seconds
        assert_eq!(ui.frame(t), before);
    }

    #[test]
    fn timeline_is_this_session() {
        let mut ui = Ui::new(0);
        ui.command("detect", INFO, Some("SIM READY KEY 3f9a1c"), 0);
        ui.command("provision", "PROV KI_FP 3f9a1c SEALED 00", Some("NEW KEY 3f9a1c MADE IN CHIP"), 1);
        ui.command("apdu 00", "R DB08 9000", Some("LOGIN OK network verified"), 2);
        ui.command("apdu 00", "R 9862", Some("FAKE NETWORK BLOCKED"), 3);
        ui.command("summary", "S OK 1 MAC 1 REPLAY 0", Some("TESTED OK:1 BLOCKED:1"), 4);
        assert_eq!(ui.timeline, vec![Tone::Ok, Tone::Key, Tone::Ok, Tone::Blocked]);
        ui.command("detect", INFO, Some("SIM READY KEY 3f9a1c"), 5);
        assert_eq!(ui.timeline, vec![Tone::Ok], "a new SIM starts a new timeline");
        for i in 0..20 {
            ui.command("apdu 00", "R 9862", Some("FAKE NETWORK BLOCKED"), 6 + i);
        }
        assert_eq!(ui.timeline.len(), TIMELINE);
        assert!(2 + (TIMELINE as i32 - 1) * 12 + 7 <= W, "the timeline fits the width");
    }

    /// Not a test: writes every picture to $OLED_PREVIEW as JSON, for a laptop preview.
    /// `OLED_PREVIEW=/tmp/oled.json cargo test preview -- --ignored`
    #[test]
    #[ignore]
    fn preview() {
        let Ok(path) = std::env::var("OLED_PREVIEW") else { return };
        let mut shots: Vec<(String, Frame)> = Vec::new();
        let ui = Ui::new(0);
        for t in [300u64, 600, 900, 1300, 1700, 2100, 2600, 3500] {
            shots.push((format!("power-up {} ms", t), ui.frame(t)));
        }
        let mut ui = Ui::new(0);
        let steps: [(&str, &str, &str); 8] = [
            ("detect", INFO, "SIM READY KEY 7d2ed9"),
            ("provision", "PROV KI_FP 3f9a1c SEALED 00", "NEW KEY 3f9a1c MADE IN CHIP"),
            ("imsi 001010000000007", "OK", "IMSI SET 0000000007"),
            ("apdu 00", "R DB08A542 9000", "LOGIN OK network verified"),
            ("apdu 00", "R 9862", "FAKE NETWORK BLOCKED"),
            ("apdu 00", "R DC0E1234 9000", "REPLAY BLOCKED"),
            ("apdu 00", "R 9862", "FAKE NETWORK BLOCKED"),
            ("summary", "S OK 1 MAC 2 REPLAY 1", "TESTED OK:1 BLOCKED:3"),
        ];
        let mut t = 10_000;
        for (a, r, m) in steps {
            ui.command(a, r, Some(m), t);
            shots.push((m.to_string(), ui.frame(t + 2000)));
            t += 3000;
        }
        shots.push(("flash".into(), ui.frame(t - 3000 + 50)));
        ui.command("aes-check", "AES HW a 1 blk 30 ms | SW b 1 blk 400 ms | x13.3 | FIPS197 ok | SAME ok | TS1 RES 00 ok", Some("AES ON CHIP x13.3 FASTER"), t);
        shots.push(("AES ON CHIP x13.3 FASTER".into(), ui.frame(t + 2000)));
        shots.push(("TEST KEY ACTIVE".into(), { let mut c = Canvas::new(); draw_card(&mut c, &card("TEST KEY ACTIVE"), &[Tone::Info], 1000); c.fb }));
        shots.push(("AES CHECK FAILED".into(), { let mut c = Canvas::new(); draw_card(&mut c, &card("AES CHECK FAILED"), &[Tone::Fail], 1000); c.fb }));
        let idle = t + HOLD_MS;
        shots.push(("card slides out".into(), ui.frame(idle + SLIDE_MS / 2)));
        for k in 0..ui.pages().len() as u64 {
            shots.push((format!("idle page {}", k + 1), ui.frame(idle + k * PAGE_MS + SLIDE_MS + 100)));
        }
        shots.push(("page slide".into(), ui.frame(idle + PAGE_MS + SLIDE_MS / 2)));
        let json: Vec<String> = shots
            .iter()
            .map(|(n, f)| format!("{{\"name\":{:?},\"fb\":[{}]}}", n, f.iter().map(|b| b.to_string()).collect::<Vec<_>>().join(",")))
            .collect();
        std::fs::write(path, format!("[{}]", json.join(","))).unwrap();
    }
}
