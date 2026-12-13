//! Network side for testing: prints `sim apdu` AUTHENTICATE commands (Test Set 1 K/OP).
//! usage: cargo run -q --example gen_auth -- <sqn decimal> [fake]
use simkey::milenage::Milenage;

fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{:02x}", x)).collect() }
fn h16(s: &str) -> [u8; 16] {
    let mut o = [0u8; 16];
    for i in 0..16 { o[i] = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap(); }
    o
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let sqn: u64 = a[1].parse().unwrap();
    let fake = a.get(2).map(|s| s == "fake").unwrap_or(false);
    let m = Milenage::with_op(&h16("465b5ce8b199b49faa5f0a2ee238a6bc"), &h16("cdc202d5123e20f62b6d676ac72cb318"));
    let rand = h16("23553cbe9637a89d218ae64dae47bf35");
    let amf = [0x80, 0x00];
    let s: [u8; 6] = sqn.to_be_bytes()[2..8].try_into().unwrap();
    let v = m.f2345(&rand);
    let (mac, _) = m.f1(&rand, &s, &amf);
    let mut autn = [0u8; 16];
    for i in 0..6 { autn[i] = s[i] ^ v.ak[i]; }
    autn[6..8].copy_from_slice(&amf);
    autn[8..16].copy_from_slice(&mac);
    if fake { autn[15] ^= 1; }
    println!("sim apdu 0088008122 10{} 10{}", hex(&rand), hex(&autn));
}
