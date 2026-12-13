//! 3GPP TS 35.206 Milenage (f1, f1*, f2, f3, f4, f5, f5*).
//! Pure: no Xous/hardware deps, only the `aes` crate (hardware AES on the chip,
//! software AES on the host), so it is unit-tested on the laptop with TS 35.208 vectors.

use aes::Aes128;
use aes::cipher::{BlockEncrypt, KeyInit, generic_array::GenericArray};

pub type Block = [u8; 16];

fn xor(a: &Block, b: &Block) -> Block {
    let mut o = [0u8; 16];
    for i in 0..16 {
        o[i] = a[i] ^ b[i];
    }
    o
}

/// Cyclic rotate left by `r` bytes (Milenage r1..r5 are whole bytes).
fn rot(x: &Block, r: usize) -> Block {
    let mut o = [0u8; 16];
    for i in 0..16 {
        o[i] = x[(i + r) % 16];
    }
    o
}

/// Constant c_i: all zero except the last byte.
fn c(last: u8) -> Block {
    let mut b = [0u8; 16];
    b[15] = last;
    b
}

/// Outputs of f2..f5 for one RAND.
pub struct Vectors {
    pub res: [u8; 8],
    pub ck: Block,
    pub ik: Block,
    pub ak: [u8; 6],
}

pub struct Milenage {
    cipher: Aes128,
    opc: Block,
}

impl Milenage {
    /// Key K plus operator key OP (OPc is derived: OPc = E_K(OP) xor OP).
    pub fn with_op(k: &Block, op: &Block) -> Self {
        let cipher = Aes128::new(GenericArray::from_slice(k));
        let mut m = Milenage { cipher, opc: [0u8; 16] };
        m.opc = xor(&m.enc(op), op);
        m
    }

    /// Key K plus an already-derived OPc.
    #[allow(dead_code)]
    pub fn with_opc(k: &Block, opc: &Block) -> Self {
        Milenage { cipher: Aes128::new(GenericArray::from_slice(k)), opc: *opc }
    }

    #[allow(dead_code)]
    pub fn opc(&self) -> &Block { &self.opc }

    fn enc(&self, x: &Block) -> Block {
        let mut b = GenericArray::clone_from_slice(x);
        self.cipher.encrypt_block(&mut b);
        let mut o = [0u8; 16];
        o.copy_from_slice(&b);
        o
    }

    fn temp(&self, rand: &Block) -> Block { self.enc(&xor(rand, &self.opc)) }

    /// f1 and f1*: returns (MAC-A, MAC-S).
    pub fn f1(&self, rand: &Block, sqn: &[u8; 6], amf: &[u8; 2]) -> ([u8; 8], [u8; 8]) {
        let temp = self.temp(rand);
        let mut in1 = [0u8; 16];
        in1[0..6].copy_from_slice(sqn);
        in1[6..8].copy_from_slice(amf);
        in1[8..14].copy_from_slice(sqn);
        in1[14..16].copy_from_slice(amf);
        // r1 = 64 bits = 8 bytes, c1 = 0
        let out1 = xor(&self.enc(&xor(&temp, &rot(&xor(&in1, &self.opc), 8))), &self.opc);
        let mut mac_a = [0u8; 8];
        let mut mac_s = [0u8; 8];
        mac_a.copy_from_slice(&out1[0..8]);
        mac_s.copy_from_slice(&out1[8..16]);
        (mac_a, mac_s)
    }

    fn out(&self, temp: &Block, r: usize, c_last: u8) -> Block {
        xor(&self.enc(&xor(&rot(&xor(temp, &self.opc), r), &c(c_last))), &self.opc)
    }

    /// f2 (RES), f3 (CK), f4 (IK), f5 (AK).
    pub fn f2345(&self, rand: &Block) -> Vectors {
        let temp = self.temp(rand);
        let out2 = self.out(&temp, 0, 0x01);
        let ck = self.out(&temp, 4, 0x02);
        let ik = self.out(&temp, 8, 0x04);
        let mut res = [0u8; 8];
        let mut ak = [0u8; 6];
        res.copy_from_slice(&out2[8..16]);
        ak.copy_from_slice(&out2[0..6]);
        Vectors { res, ck, ik, ak }
    }

    /// f5* (AK used for resynchronisation).
    pub fn f5star(&self, rand: &Block) -> [u8; 6] {
        let out5 = self.out(&self.temp(rand), 12, 0x08);
        let mut ak = [0u8; 6];
        ak.copy_from_slice(&out5[0..6]);
        ak
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn h<const N: usize>(s: &str) -> [u8; N] {
        let mut o = [0u8; N];
        for i in 0..N {
            o[i] = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap();
        }
        o
    }

    // 3GPP TS 35.208, Test Set 1
    #[test]
    fn test_set_1() {
        let m = Milenage::with_op(
            &h("465b5ce8b199b49faa5f0a2ee238a6bc"),
            &h("cdc202d5123e20f62b6d676ac72cb318"),
        );
        assert_eq!(*m.opc(), h::<16>("cd63cb71954a9f4e48a5994e37a02baf"));
        let rand = h("23553cbe9637a89d218ae64dae47bf35");
        let (mac_a, mac_s) = m.f1(&rand, &h("ff9bb4d0b607"), &h("b9b9"));
        assert_eq!(mac_a, h::<8>("4a9ffac354dfafb3"));
        assert_eq!(mac_s, h::<8>("01cfaf9ec4e871e9"));
        let v = m.f2345(&rand);
        assert_eq!(v.res, h::<8>("a54211d5e3ba50bf"));
        assert_eq!(v.ck, h::<16>("b40ba9a3c58b2a05bbf0d987b21bf8cb"));
        assert_eq!(v.ik, h::<16>("f769bcd751044604127672711c6d3441"));
        assert_eq!(v.ak, h::<6>("aa689c648370"));
        assert_eq!(m.f5star(&rand), h::<6>("451e8beca43b"));
    }

    #[test]
    fn with_opc_matches_with_op() {
        let k = h("465b5ce8b199b49faa5f0a2ee238a6bc");
        let a = Milenage::with_op(&k, &h("cdc202d5123e20f62b6d676ac72cb318"));
        let b = Milenage::with_opc(&k, &h("cd63cb71954a9f4e48a5994e37a02baf"));
        let rand = h("23553cbe9637a89d218ae64dae47bf35");
        assert_eq!(a.f2345(&rand).res, b.f2345(&rand).res);
    }
}
