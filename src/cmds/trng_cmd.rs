use String;

mod simkey;

use crate::{CommonEnv, ShellCmdApi};

#[derive(Debug)]
pub struct TrngCmd {}
impl TrngCmd {
    pub fn new() -> Self { TrngCmd {} }
}

impl<'a> ShellCmdApi<'a> for TrngCmd {
    cmd_api!(trng);

    fn process(&mut self, args: String, env: &mut CommonEnv) -> Result<Option<String>, xous::Error> {
        use core::fmt::Write;
        let mut ret = String::new();
        let helpstring = "trng [pump|key]";

        let mut tokens = args.split(' ');

        if let Some(sub_cmd) = tokens.next() {
            match sub_cmd {
                "pump" => {
                    const ROUNDS: usize = 16;
                    for i in 0..ROUNDS {
                        log::info!("pump round {}", i);
                        let mut buf: [u32; 1020] = [0; 1020];
                        env.trng.fill_buf(&mut buf).unwrap();
                        log::info!("pump samples: {:x}, {:x}, {:x}", buf[0], buf[512], buf[1019]);
                    }
                    write!(ret, "Pumped {}x1k values out of the engine", ROUNDS).unwrap();
                }
                "key" => {
                    // Fresh 128-bit Ki from the hardware TRNG. Printed only, never stored.
                    let mut words = [0u32; 4];
                    env.trng.fill_buf(&mut words).map_err(|e| {
                        log::error!("trng fill_buf failed: {:?}", e);
                        e
                    })?;
                    let ki = simkey::words_to_ki(&words);
                    if simkey::looks_stuck(&ki) {
                        write!(ret, "WARNING: TRNG output looks stuck\n").unwrap();
                    }
                    write!(ret, "{}", simkey::ki_line(&ki)).unwrap();
                }
                "toy" => match tokens.next().and_then(|t| t.trim().parse::<u64>().ok()) {
                    Some(n) => {
                        write!(
                            ret,
                            "TOY demo (not real crypto): key = {}, challenge = {}, answer = ({} x {} + 1000) % 10000 = {}",
                            simkey::TOY_KEY,
                            n,
                            n,
                            simkey::TOY_KEY,
                            simkey::toy_answer(n)
                        )
                        .unwrap();
                    }
                    None => {
                        write!(ret, "usage: trng toy <number>").unwrap();
                    }
                },
                _ => {
                    write!(ret, "{}", helpstring).unwrap();
                }
            }
        } else {
            write!(ret, "{}", helpstring).unwrap();
        }
        Ok(Some(ret))
    }
}
