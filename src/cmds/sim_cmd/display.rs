//! Pictures for the SIM's own OLED (128 × 64 pixels, 1 bit). Pure: no Xous, host-tested.
//!
//! One still picture per thing the SIM does: a card (the bench stage, an icon, one big word,
//! one plain line) with this session's steps as small icons along the bottom. It is built only
//! from the SIM's own screen message (screen.rs), so the station cannot choose what it says.
//!
//! Deliberately no animation and no background redraws: the OLED shares the shell process with
//! the USB console, and I2C traffic while a command is arriving garbled the console (a screen
//! thread redrawing every 50 ms took the demo from 5/5 to 2/5). A picture is drawn once, when
//! the SIM answers, and then left alone.

pub const W: i32 = 128;
pub const H: i32 = 64;
/// The panel's memory: 8 rows of 8 pixels ("pages"), 128 columns; one byte per column of a
/// page, bit 0 at the top. Same layout as the SSD1306, so a frame is sent as it is.
pub type Frame = [u8; 1024];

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

    pub fn fill(&mut self, x: i32, y: i32, w: i32, h: i32, on: bool) {
        for yy in y..y + h {
            for xx in x..x + w {
                self.set(xx, yy, on);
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
    /// A page instead of icon + big word: a title (the label) and up to 4 lines of detail.
    pub page: Option<(String, Vec<String>)>,
    /// The idle home page: not a step, so it stays off the session timeline.
    pub home: bool,
}

/// The card for one of the SIM's screen messages (screen.rs). Unknown text still shows: as a
/// plain card, word-wrapped.
pub fn card(msg: &str) -> Card {
    let w: Vec<&str> = msg.split_whitespace().collect();
    let mk = |tone, tag, head: &str, sub: String| Card { tone, tag, head: head.to_string(), sub, counts: None, page: None, home: false };
    match w.as_slice() {
        ["SIM", "READY", "KEY", fp] => mk(Tone::Ok, "DETECTED", "READY", format!("key {}", fp)),
        ["NEW", "KEY", fp, "MADE", "IN", "CHIP"] => mk(Tone::Key, "ISSUE", "KEY MADE", format!("{} born in this chip", fp)),
        ["LABEL", tail, label @ ..] if !label.is_empty() => Card {
            page: Some((label.join(" "), vec![format!("number ..{}", tail), "label from the bench".to_string()])),
            ..mk(Tone::Info, "REGISTER", "", String::new())
        },
        ["HOME", imsi, fp, key, saved, ok, refused, label @ ..] => {
            let title = if label.is_empty() { "NO LABEL".to_string() } else { label.join(" ") };
            let key = if *key == "chip" { "(chip)" } else { "(TEST)" };
            let saved = if *saved == "yes" { "kept at power-off" } else { "not saved" };
            Card {
                page: Some((title, vec![
                    format!("IMSI {}", imsi),
                    format!("key {} {}", fp, key),
                    saved.to_string(),
                    format!("ok {}  blocked {}", ok, refused),
                ])),
                home: true,
                ..mk(Tone::Info, "SUBSCRIBER", "", String::new())
            }
        }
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

fn draw_card(c: &mut Canvas, card: &Card, timeline: &[Tone]) {
    header(c, card.tag, "OPEN SIM");
    if let Some((title, lines)) = &card.page {
        // the label large if it fits (10 characters at 2x), else plain
        let big = title.chars().count() <= 10;
        c.text(title, 0, 14, if big { 2 } else { 1 });
        let y0 = if big { 31 } else { 25 };
        let room = if card.home { 4 } else { 2 };
        for (i, line) in lines.iter().take(room).enumerate() {
            c.text(line, 0, y0 + i as i32 * if card.home { 8 } else { 9 }, 1);
        }
        if card.home {
            return; // the home page uses the whole screen: no timeline
        }
    } else if let Some((ok, refused)) = card.counts {
        // the results: two big numbers, the SIM's own counts
        for (i, (n, label)) in [(ok, "accepted"), (refused, "refused")].iter().enumerate() {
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
}

// ---------------------------------------------------------------------------- the screen

/// What the screen shows: the card for the SIM's last message, with this session's timeline.
pub struct Ui {
    event: Option<Card>,
    timeline: Vec<Tone>,
}

impl Ui {
    pub fn new() -> Self { Ui { event: None, timeline: Vec::new() } }

    /// The SIM just said `msg` (screen.rs): its card, as a still picture to draw once.
    pub fn show(&mut self, msg: &str) -> Frame {
        let card = card(msg);
        if msg.starts_with("SIM READY") {
            self.timeline.clear(); // a new SIM session at the bench
        }
        if card.counts.is_none() && !card.home {
            self.timeline.push(card.tone);
            if self.timeline.len() > TIMELINE {
                self.timeline.remove(0);
            }
        }
        self.event = Some(card);
        self.frame()
    }

    /// The current picture (blank before the SIM's first message).
    pub fn frame(&self) -> Frame {
        let mut c = Canvas::new();
        if let Some(card) = &self.event {
            draw_card(&mut c, card, &self.timeline);
        }
        c.fb
    }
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
            if c.page.is_some() {
                continue;
            }
            assert_ne!(c.tag, "SIM", "{msg} fell through to the plain card");
            assert!(c.head.len() <= 8 && 26 + text_w(&c.head, 2) <= W, "{msg}: head {:?}", c.head);
            assert!(wrap(&c.sub, 17).len() <= 2, "{msg}: sub {:?}", c.sub);
            assert!(c.tag.len() <= 12, "{msg}");
        }
        assert_eq!(card("TESTED OK:3 BLOCKED:4").counts, Some((3, 4)));
        // the label and home pages: every line fits the 21 characters of the screen
        for msg in [
            "LABEL 0000000002 Line 3 sensor",
            "LABEL 0000000002 abcdefghijklmnop",
            "HOME 001010000000002 9986f1 chip yes 12 345 abcdefghijklmnop",
            "HOME 001010000000001 7d2ed9 test no 0 0",
        ] {
            let c = card(msg);
            let (title, lines) = c.page.clone().expect(msg);
            assert!(text_w(&title, if title.len() <= 10 { 2 } else { 1 }) <= W, "{msg}: {title}");
            for l in &lines {
                assert!(text_w(l, 1) <= W, "{msg}: {l:?} is too wide");
            }
        }
        assert!(card("HOME 001010000000002 9986f1 chip yes 1 3 Line 3").home);
        assert_eq!(card("REPLAY BLOCKED").tone, Tone::Blocked);
        // unknown text still shows, never panics
        assert_eq!(card("SOMETHING ELSE ENTIRELY").head, "SOMETHIN");
        assert_eq!(card("").head, "");
    }

    /// A picture depends only on what the SIM said: no clock, so nothing to redraw later.
    #[test]
    fn pictures_are_still() {
        let mut ui = Ui::new();
        assert_eq!(ui.frame(), [0u8; 1024], "blank before the first message");
        let f = ui.show("LOGIN OK network verified");
        assert_ne!(f, [0u8; 1024]);
        assert_eq!(ui.frame(), f, "the same picture until the SIM says something new");
        let g = ui.show("REPLAY BLOCKED");
        assert_ne!(f, g);
        assert_eq!(ui.frame(), g);
    }

    #[test]
    fn home_page_stays_off_the_timeline() {
        let mut ui = Ui::new();
        ui.show("SIM READY KEY 3f9a1c");
        ui.show("LABEL 0000000002 Line 3");
        let home = ui.show("HOME 001010000000002 3f9a1c chip yes 1 3 Line 3");
        assert_eq!(ui.timeline, vec![Tone::Ok, Tone::Info]);
        assert_ne!(home, [0u8; 1024]);
    }

    #[test]
    fn timeline_is_this_session() {
        let mut ui = Ui::new();
        ui.show("SIM READY KEY 3f9a1c");
        ui.show("NEW KEY 3f9a1c MADE IN CHIP");
        ui.show("LOGIN OK network verified");
        ui.show("FAKE NETWORK BLOCKED");
        ui.show("TESTED OK:1 BLOCKED:1");
        assert_eq!(ui.timeline, vec![Tone::Ok, Tone::Key, Tone::Ok, Tone::Blocked]);
        ui.show("SIM READY KEY 3f9a1c");
        assert_eq!(ui.timeline, vec![Tone::Ok], "a new SIM starts a new timeline");
        for _ in 0..20 {
            ui.show("FAKE NETWORK BLOCKED");
        }
        assert_eq!(ui.timeline.len(), TIMELINE);
        assert!(2 + (TIMELINE as i32 - 1) * 12 + 7 <= W, "the timeline fits the width");
    }

    /// Not a test: writes every card to $OLED_PREVIEW as JSON, for a laptop preview.
    /// `OLED_PREVIEW=/tmp/oled.json cargo test preview -- --ignored`
    #[test]
    #[ignore]
    fn preview() {
        let Ok(path) = std::env::var("OLED_PREVIEW") else { return };
        let mut ui = Ui::new();
        let shots: Vec<(String, Frame)> = [
            "SIM READY KEY 7d2ed9",
            "NEW KEY 3f9a1c MADE IN CHIP",
            "IMSI SET 0000000007",
            "LOGIN OK network verified",
            "FAKE NETWORK BLOCKED",
            "REPLAY BLOCKED",
            "TESTED OK:1 BLOCKED:2",
            "AES ON CHIP x8.6 FASTER",
            "LABEL 0000000002 Line 3 sensor",
            "HOME 001010000000002 9986f1 chip yes 1 3 Line 3 sensor",
            "TEST KEY ACTIVE",
            "AES CHECK FAILED",
        ]
        .iter()
        .map(|m| (m.to_string(), ui.show(m)))
        .collect();
        let json: Vec<String> = shots
            .iter()
            .map(|(n, f)| format!("{{\"name\":{:?},\"fb\":[{}]}}", n, f.iter().map(|b| b.to_string()).collect::<Vec<_>>().join(",")))
            .collect();
        std::fs::write(path, format!("[{}]", json.join(","))).unwrap();
    }
}
