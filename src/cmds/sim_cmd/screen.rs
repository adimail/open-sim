//! The SIM's own OLED text. Pure (no Xous): host-tested in `host-tests`.
//!
//! The text is built only from the SIM's own reply, so the station cannot choose what
//! the screen says. It lives apart from usim.rs so the shell process, which drives the
//! OLED, never compiles or holds the key logic (that runs in the vault process).

/// What the SIM's own OLED should say after a command, built only from what the SIM itself
/// just did (its reply). The Pi can't choose the text. ASCII only; the big font fits
/// 4 lines of 10 characters. None = leave the screen alone (e.g. SELECT / READ BINARY / info).
pub fn screen_message(args: &str, reply: &str) -> Option<String> {
    let args = args.trim();
    let sub = args.split_whitespace().next().unwrap_or("");
    let field = |name: &str| -> Option<&str> {
        let mut it = reply.split_whitespace();
        while let Some(w) = it.next() {
            if w == name {
                return it.next();
            }
        }
        None
    };
    if reply.starts_with("PROV ") {
        return Some(format!("NEW KEY {} MADE IN CHIP", field("KI_FP")?));
    }
    if reply.starts_with("R DB08") {
        return Some("LOGIN OK network verified".to_string());
    }
    if reply == "R 9862" {
        return Some("FAKE NETWORK BLOCKED".to_string());
    }
    if reply.starts_with("R DC0E") {
        return Some("REPLAY BLOCKED".to_string());
    }
    match (sub, reply) {
        ("detect", r) if r.starts_with("IMSI ") => Some(format!("SIM READY KEY {}", field("KI_FP")?)),
        ("imsi", "OK") => {
            let imsi = args.split_whitespace().nth(1)?;
            Some(format!("IMSI SET {}", &imsi[imsi.len().saturating_sub(10)..]))
        }
        ("test-key", "OK") => Some("TEST KEY ACTIVE".to_string()),
        ("aes-check", r) if r.starts_with("AES HW ") => Some(if r.contains("FAIL") {
            "AES CHECK FAILED".to_string()
        } else {
            let x = r.split_whitespace().find(|w| w.starts_with('x') && w.len() > 1)?;
            format!("AES ON CHIP {} FASTER", x)
        }),
        ("summary", r) if r.starts_with("S ") => {
            let blocked: u32 = field("MAC")?.parse::<u32>().ok()? + field("REPLAY")?.parse::<u32>().ok()?;
            Some(format!("TESTED OK:{} BLOCKED:{}", field("OK")?, blocked))
        }
        _ => None,
    }
}

/// Reply to `sim screen`: the text the SIM last chose for its OLED, and whether the panel
/// acknowledged it (DRAWN) or no screen answered on I2C (NOPANEL). NONE before the first message.
pub fn screen_reply(text: Option<&str>, drawn: bool) -> String {
    match text {
        None => "SCREEN NONE -".to_string(),
        Some(t) => format!("SCREEN {} {}", if drawn { "DRAWN" } else { "NOPANEL" }, t),
    }
}

