//! How the shell and the vault process talk. Pure (no Xous): host-tested in `host-tests`.
//!
//! The vault (src/bin/sim-vault) owns the SIM: its key, Milenage, the TRNG call that makes
//! a new key, and the saved slots. The shell only lends it one 4 KiB page per command:
//! the `sim …` arguments go in, the one-line reply comes back in the same page. The key
//! never enters the shell's address space; Xous's MMU keeps each process's memory private.

/// The vault's name on the Xous name server. It accepts a single connection: the shell
/// connects first at boot, so no other process can ever reach the SIM.
pub const SERVER_NAME: &str = "_Open SIM vault_";
/// The one message the vault understands: a mutable lend of one page.
pub const OP_COMMAND: usize = 0;
pub const PAGE: usize = 4096;
/// Longest text either way: the page less its 2-byte length header.
pub const MAX_TEXT: usize = PAGE - 2;

/// Write `text` into the page as a 2-byte little-endian length, then the bytes.
/// False (and nothing written) if it doesn't fit.
pub fn put(page: &mut [u8], text: &str) -> bool {
    let b = text.as_bytes();
    if page.len() < 2 || b.len() > page.len() - 2 || b.len() > MAX_TEXT {
        return false;
    }
    page[..2].copy_from_slice(&(b.len() as u16).to_le_bytes());
    page[2..2 + b.len()].copy_from_slice(b);
    true
}

/// Read the text back. None if the length is impossible or the bytes are not UTF-8.
pub fn get(page: &[u8]) -> Option<&str> {
    if page.len() < 2 {
        return None;
    }
    let n = u16::from_le_bytes([page[0], page[1]]) as usize;
    if n > page.len() - 2 {
        return None;
    }
    core::str::from_utf8(&page[2..2 + n]).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let mut page = [0u8; PAGE];
        assert!(put(&mut page, "apdu 00A4000402 6F07"));
        assert_eq!(get(&page), Some("apdu 00A4000402 6F07"));
        assert!(put(&mut page, "OK")); // a shorter reply in the same page
        assert_eq!(get(&page), Some("OK"));
        assert!(put(&mut page, ""));
        assert_eq!(get(&page), Some(""));
    }

    #[test]
    fn limits() {
        let mut page = [0u8; PAGE];
        let big = "x".repeat(MAX_TEXT);
        assert!(put(&mut page, &big));
        assert_eq!(get(&page).map(str::len), Some(MAX_TEXT));
        assert!(!put(&mut page, &"x".repeat(MAX_TEXT + 1)));
        assert!(!put(&mut [0u8; 1], "a"));
        assert_eq!(get(&[0xFF, 0xFF, b'a']), None); // length past the end
        assert_eq!(get(&[2, 0, 0xFF, 0xFE]), None); // not UTF-8
        assert_eq!(get(&[0u8; 1]), None);
    }
}
