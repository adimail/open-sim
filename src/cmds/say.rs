use String;

use super::oled::Oled;
use crate::{CommonEnv, ShellCmdApi};

/// `say <message>`: shows the message on the console and on the OLED screen.
/// First step toward the message board.
#[derive(Debug)]
pub struct Say {}

impl<'a> ShellCmdApi<'a> for Say {
    cmd_api!(say);

    fn process(&mut self, args: String, _env: &mut CommonEnv) -> Result<Option<String>, xous::Error> {
        let message = args.trim();
        if message.is_empty() {
            return Ok(Some(String::from("usage: say <message>")));
        }
        let mut reply = String::from(message);
        match Oled::new() {
            Some(mut oled) => {
                if !oled.show_text(message) {
                    reply.push_str("\n(screen stopped responding: check SCL/SDA wires)");
                }
            }
            None => reply.push_str("\n(no screen found at 0x3C/0x3D: check wiring)"),
        }
        Ok(Some(reply))
    }
}
