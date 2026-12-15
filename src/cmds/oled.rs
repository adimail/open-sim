//! Minimal driver for a 128x64 SSD1306 OLED on the I2C bus (SCL = PB11, SDA = PB12).
//!
//! The screen's memory is 8 "pages", each 8 pixels tall and 128 columns wide.
//! One byte = one column of 8 pixels in a page (bit 0 = top pixel).

use bao1x_api::{I2cApi, I2cResult};
use bao1x_hal::i2c::I2c;

use super::sim_cmd::display::glyph;

pub const WIDTH: usize = 128;
pub const PAGES: usize = 8;

/// Common I2C addresses for these screens; we try them in order.
const ADDRESSES: [u8; 2] = [0x3C, 0x3D];

/// I2C "control byte" that tells the screen what follows.
const CTRL_CMD: u8 = 0x00;
const CTRL_DATA: u8 = 0x40;

/// Set to 2 if your screen is a 1.3" SH1106 and text looks shifted.
const COLUMN_OFFSET: u8 = 0;

pub struct Oled {
    i2c: I2c,
    addr: u8,
    fb: [u8; WIDTH * PAGES],
    /// True once `fb` matches what the panel shows, so `draw` can send only changed pages.
    synced: bool,
}

impl Oled {
    /// Finds the screen and initializes it. Returns None if no screen answers.
    pub fn new() -> Option<Oled> {
        let mut i2c = I2c::new();
        let mut buf = [0u8; 1];
        let addr = ADDRESSES
            .iter()
            .copied()
            .find(|&a| matches!(i2c.i2c_read(a, 0x00, &mut buf, false), Ok(I2cResult::Ack(_))))?;
        let mut oled = Oled { i2c, addr, fb: [0u8; WIDTH * PAGES], synced: false };
        if oled.init() { Some(oled) } else { None }
    }

    fn command(&mut self, cmds: &[u8]) -> bool {
        matches!(self.i2c.i2c_write(self.addr, CTRL_CMD, cmds), Ok(I2cResult::Ack(_)))
    }

    fn init(&mut self) -> bool {
        self.command(&[
            0xAE, // display off
            0xD5, 0x80, // clock divide
            0xA8, 0x3F, // multiplex: 64 rows
            0xD3, 0x00, // display offset 0
            0x40, // start line 0
            0x8D, 0x14, // charge pump on
            0x20, 0x02, // page addressing mode
            0xA1, // flip horizontally (pin header on top)
            0xC8, // flip vertically
            0xDA, 0x12, // COM pins config for 128x64
            0x81, 0xCF, // contrast
            0xD9, 0xF1, // pre-charge
            0xDB, 0x40, // VCOMH
            0xA4, // show RAM contents
            0xA6, // normal (not inverted)
            0xAF, // display on
        ])
    }

    pub fn clear(&mut self) { self.fb.fill(0); }

    /// Shows a whole picture (same byte layout as the panel: see display.rs). Sends only the
    /// 8-pixel rows that changed since the last picture, so a still screen costs no I2C traffic.
    pub fn draw(&mut self, frame: &[u8; WIDTH * PAGES]) -> bool {
        for page in 0..PAGES {
            let r = page * WIDTH..(page + 1) * WIDTH;
            if self.synced && self.fb[r.clone()] == frame[r.clone()] {
                continue;
            }
            self.fb[r.clone()].copy_from_slice(&frame[r]);
            if !self.send_page(page) {
                self.synced = false;
                return false;
            }
        }
        self.synced = true;
        true
    }

    /// Send every row again on the next `draw` (in case something else wrote to the panel).
    pub fn resync(&mut self) { self.synced = false; }

    fn send_page(&mut self, page: usize) -> bool {
        let col = COLUMN_OFFSET;
        if !self.command(&[0xB0 | page as u8, col & 0x0F, 0x10 | (col >> 4)]) {
            return false;
        }
        let row: [u8; WIDTH] = self.fb[page * WIDTH..(page + 1) * WIDTH].try_into().unwrap();
        matches!(self.i2c.i2c_write(self.addr, CTRL_DATA, &row), Ok(I2cResult::Ack(_)))
    }

    /// Sends the whole framebuffer to the screen, one page at a time.
    pub fn flush(&mut self) -> bool {
        for page in 0..PAGES {
            let col = COLUMN_OFFSET;
            if !self.command(&[0xB0 | page as u8, col & 0x0F, 0x10 | (col >> 4)]) {
                return false;
            }
            let row: [u8; WIDTH] = self.fb[page * WIDTH..(page + 1) * WIDTH].try_into().unwrap();
            if !matches!(self.i2c.i2c_write(self.addr, CTRL_DATA, &row), Ok(I2cResult::Ack(_))) {
                return false;
            }
        }
        true
    }

    /// Draws one character. `x` in pixels, `page` in 8-pixel rows, `scale` 1 or 2.
    fn draw_char(&mut self, ch: char, x: usize, page: usize, scale: usize) {
        let glyph = glyph(ch);
        for (i, &colbits) in glyph.iter().enumerate() {
            if scale == 1 {
                let px = x + i;
                if px < WIDTH && page < PAGES {
                    self.fb[page * WIDTH + px] = colbits;
                }
            } else {
                // stretch each bit to 2 pixels tall, spread over 2 pages
                let mut tall: u16 = 0;
                for bit in 0..8 {
                    if colbits & (1 << bit) != 0 {
                        tall |= 0b11 << (bit * 2);
                    }
                }
                for dx in 0..2 {
                    let px = x + i * 2 + dx;
                    for (dp, byte) in [(0, tall as u8), (1, (tall >> 8) as u8)] {
                        let p = page + dp;
                        if px < WIDTH && p < PAGES {
                            self.fb[p * WIDTH + px] = byte;
                        }
                    }
                }
            }
        }
    }

    /// Clears the screen and shows `text`, word-wrapped.
    /// Uses big letters if the text fits, small letters otherwise.
    pub fn show_text(&mut self, text: &str) -> bool {
        self.clear();
        let big = wrap(text, WIDTH / 12);
        let (lines, scale) = if big.len() <= PAGES / 2 { (big, 2) } else { (wrap(text, WIDTH / 6), 1) };
        for (row, line) in lines.iter().take(PAGES / scale).enumerate() {
            for (col, ch) in line.chars().enumerate() {
                self.draw_char(ch, col * 6 * scale, row * scale, scale);
            }
        }
        self.flush()
    }
}

/// Splits text into lines of at most `width` characters, breaking at spaces where possible.
fn wrap(text: &str, width: usize) -> Vec<String> {
    let mut lines = Vec::new();
    let mut line = String::new();
    for word in text.split_whitespace() {
        let mut word: Vec<char> = word.chars().collect();
        // break words longer than a whole line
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
