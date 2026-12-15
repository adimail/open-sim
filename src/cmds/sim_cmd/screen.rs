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


/// Longest subscriber label the SIM accepts (`sim label`): it must fit its screen.
pub const LABEL_MAX: usize = 16;

/// The label the station gives this SIM, checked: 1 to 16 characters of letters, digits,
/// space and `- _ . # /`, runs of spaces made one. Anything else is refused, so the label
/// can't carry control codes or long text onto the screen or into the station's records.
pub fn check_label(text: &str) -> Result<String, String> {
    let label = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if label.is_empty() {
        return Err("ERR label: give 1 to 16 characters".to_string());
    }
    if label.chars().count() > LABEL_MAX {
        return Err(format!("ERR label: at most {} characters", LABEL_MAX));
    }
    if !label.chars().all(|c| c.is_ascii_alphanumeric() || " -_.#/".contains(c)) {
        return Err("ERR label: only letters, digits, space and - _ . # /".to_string());
    }
    Ok(label)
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

/// Screen text after `sim label`: the label and the SIM's own subscriber number (last 10 digits).
pub fn label_message(label: &str, info: &str) -> String {
    let imsi = field(info, "IMSI").unwrap_or("-");
    format!("LABEL {} {}", &imsi[imsi.len().saturating_sub(10)..], label)
}

/// The home page (`sim home`, sent by the station when the bench is idle), from the SIM's own
/// `info` and `summary` replies: `HOME <imsi> <key fp> <chip|test> <saved yes|no> <accepted>
/// <refused> [label]`. None if the SIM's replies aren't what they should be.
pub fn home_message(info: &str, summary: &str, label: Option<&str>) -> Option<String> {
    if !info.starts_with("IMSI ") || !summary.starts_with("S ") {
        return None;
    }
    let n = |k: &str| field(summary, k).and_then(|v| v.parse::<u32>().ok());
    let refused = n("MAC")? + n("REPLAY")?;
    let mut s = format!(
        "HOME {} {} {} {} {} {}",
        field(info, "IMSI")?,
        field(info, "KI_FP")?,
        field(info, "KEY")?,
        field(info, "SAVED").unwrap_or("no"),
        n("OK")?,
        refused
    );
    if let Some(l) = label {
        s.push(' ');
        s.push_str(l);
    }
    Some(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    const INFO: &str = "IMSI 001010000000002 KI_FP 9986f1 SQN 000000000004 KEY chip SAVED yes VAULT 9";

    #[test]
    fn labels_are_short_and_plain() {
        assert_eq!(check_label("  Line 3   sensor ").unwrap(), "Line 3 sensor");
        assert_eq!(check_label("Robot-7/arm_2.#1").unwrap(), "Robot-7/arm_2.#1");
        assert_eq!(check_label("abcdefghijklmnop").unwrap().len(), LABEL_MAX);
        assert!(check_label("abcdefghijklmnopq").is_err(), "17 characters");
        assert!(check_label("").is_err() && check_label("   ").is_err());
        for bad in ["a;b", "<script>", "tab\u{7}", "é", "a\"b", "50%"] {
            assert!(check_label(bad).is_err(), "{bad:?}");
        }
        assert!(check_label("way too long for the small screen").unwrap_err().starts_with("ERR label"));
    }

    #[test]
    fn label_and_home_come_from_the_sims_replies() {
        assert_eq!(label_message("Line 3 sensor", INFO), "LABEL 0000000002 Line 3 sensor");
        assert_eq!(
            home_message(INFO, "S OK 1 MAC 2 REPLAY 1", Some("Line 3 sensor")).as_deref(),
            Some("HOME 001010000000002 9986f1 chip yes 1 3 Line 3 sensor")
        );
        assert_eq!(home_message(INFO, "S OK 0 MAC 0 REPLAY 0", None).as_deref(), Some("HOME 001010000000002 9986f1 chip yes 0 0"));
        assert_eq!(home_message("ERR no vault process", "S OK 0 MAC 0 REPLAY 0", None), None);
        assert_eq!(home_message(INFO, "ERR x", None), None);
    }
}
