//! `sim aes-check`: proves which AES the SIM's Milenage really runs on, on the board.
//!
//! Milenage uses `aes::Aes128` from the Xous `aes` crate. Built with the `bao1x` feature
//! for the chip, that type is `aes::zkn::Aes128`: it runs on the CPU's AES instructions
//! (RISC-V Zkn scalar crypto). On a laptop the same name is the software AES.
//! This command times the same work on both and checks they agree:
//!
//! `AES HW aes::zkn::Aes128 20000 blk 31 ms | SW aes::soft::Aes128Soft 20000 blk 410 ms | x13.2 | FIPS197 ok | SAME ok | TS1 RES a54211d5e3ba50bf ok`
//!
//! Pure (std only): host-tested in `host-tests`, where both sides are software.

use std::hint::black_box;
use std::time::Instant;

use aes::cipher::{BlockEncrypt, KeyInit, generic_array::GenericArray};
use aes::{Aes128, Aes128Soft};

use super::milenage::Milenage;

pub const BLOCKS: u32 = 20_000;

fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{:02x}", x)).collect() }

/// One AES block with any AES-128 type.
fn one<C: BlockEncrypt>(c: &C, x: &[u8; 16]) -> [u8; 16] {
    let mut b = GenericArray::clone_from_slice(x);
    c.encrypt_block(&mut b);
    let mut o = [0u8; 16];
    o.copy_from_slice(&b);
    o
}

/// `n` chained encryptions (each output feeds the next, so none can be skipped):
/// the final block, and the time taken in milliseconds.
fn chain<C: BlockEncrypt>(c: &C, n: u32) -> ([u8; 16], u128) {
    let mut x = [0u8; 16];
    let t = Instant::now();
    for _ in 0..n {
        x = one(c, black_box(&x));
    }
    (black_box(x), t.elapsed().as_millis())
}

/// The one-line report.
pub fn run() -> String {
    // FIPS-197 Appendix C.1: AES-128 known answer.
    let key: [u8; 16] = core::array::from_fn(|i| i as u8);
    let pt: [u8; 16] = core::array::from_fn(|i| (i as u8) * 0x11);
    let want = "69c4e0d86a7b0430d8cdb78070b4c55a";
    let hw = Aes128::new(GenericArray::from_slice(&key));
    let sw = Aes128Soft::new(GenericArray::from_slice(&key));
    let fips = hex(&one(&hw, &pt)) == want && hex(&one(&sw, &pt)) == want;

    let (hw_out, hw_ms) = chain(&hw, BLOCKS);
    let (sw_out, sw_ms) = chain(&sw, BLOCKS);
    let speedup = if hw_ms == 0 { "x>".to_string() + &sw_ms.to_string() } else { format!("x{:.1}", sw_ms as f32 / hw_ms as f32) };

    // The SIM's own path: Milenage f2 (RES) on 3GPP TS 35.208 Test Set 1.
    let k = [0x46, 0x5b, 0x5c, 0xe8, 0xb1, 0x99, 0xb4, 0x9f, 0xaa, 0x5f, 0x0a, 0x2e, 0xe2, 0x38, 0xa6, 0xbc];
    let op = [0xcd, 0xc2, 0x02, 0xd5, 0x12, 0x3e, 0x20, 0xf6, 0x2b, 0x6d, 0x67, 0x6a, 0xc7, 0x2c, 0xb3, 0x18];
    let rand = [0x23, 0x55, 0x3c, 0xbe, 0x96, 0x37, 0xa8, 0x9d, 0x21, 0x8a, 0xe6, 0x4d, 0xae, 0x47, 0xbf, 0x35];
    let res = hex(&Milenage::with_op(&k, &op).f2345(&rand).res);

    format!(
        "AES HW {} {} blk {} ms | SW {} {} blk {} ms | {} | FIPS197 {} | SAME {} | TS1 RES {} {}",
        core::any::type_name::<Aes128>(),
        BLOCKS,
        hw_ms,
        core::any::type_name::<Aes128Soft>(),
        BLOCKS,
        sw_ms,
        speedup,
        if fips { "ok" } else { "FAIL" },
        if hw_out == sw_out { "ok" } else { "FAIL" },
        res,
        if res == "a54211d5e3ba50bf" { "ok" } else { "FAIL" },
    )
}

#[cfg(test)]
mod tests {
    #[test]
    fn report_checks_pass() {
        let r = super::run();
        assert!(r.starts_with("AES HW "), "{r}");
        assert!(r.contains("FIPS197 ok") && r.contains("SAME ok") && r.ends_with("a54211d5e3ba50bf ok"), "{r}");
    }
}
