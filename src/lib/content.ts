// Every fact on the page lives here, taken from the firmware branch's README and tests.
// Sections only lay it out, so the copy can be checked in one place.

export const REPO = 'https://github.com/adimail/open-sim'

export const NAV = [
  { id: 'top', label: 'Open SIM' },
  { id: 'stack', label: 'Inside' },
  { id: 'system', label: 'System' },
  { id: 'handshake', label: 'Handshake' },
  { id: 'verdicts', label: 'Attacks' },
  { id: 'lifecycle', label: 'Key' },
  { id: 'usage', label: 'Use it' },
  { id: 'proof', label: 'Proof' },
] as const

/** The exploded chip stack, top layer first. */
export const LAYERS = [
  {
    n: '06', name: 'OLED verdict', kind: 'screen',
    note: 'SSD1306 128×64 on I2C (PB11 / PB12). The chip writes its own verdict: the network can\'t make the SIM say it passed.',
  },
  {
    n: '05', name: 'USIM', kind: 'files',
    note: 'Files MF 3F00, ICCID 2FE2, IMSI 6F07. Commands SELECT A4, READ BINARY B0, AUTHENTICATE 88.',
  },
  {
    n: '04', name: 'sim-vault process', kind: 'vault',
    note: 'The key lives in its own Xous process. The shell lends it one memory page per command and never holds the key.',
  },
  {
    n: '03', name: 'Milenage', kind: 'aes',
    note: '3GPP TS 35.206: f1, f1*, f2–f5, f5*, all on the chip\'s hardware AES-128 engine.',
  },
  {
    n: '02', name: 'Xous microkernel', kind: 'kernel',
    note: 'Open Rust microkernel. The MMU keeps each server in its own address space.',
  },
  {
    n: '01', name: 'Baochip-1x silicon', kind: 'die',
    note: 'RISC-V at 350 MHz, AES, TRNG, 4 MiB ReRAM, 4 BIO pin-processors. Design published down to the RTL.',
  },
] as const

export type ScenarioId = 'identity' | 'login' | 'replay' | 'fake' | 'wrongkey'

export const SCENARIOS: {
  id: ScenarioId; n: string; name: string; attack: string
  send: string; reply: string; meaning: string; oled: [string, string]; outcome: 'ok' | 'refused' | 'sync' | 'read'
}[] = [
  {
    id: 'identity', n: '01', name: 'Read identity', attack: 'Phone asks who this is',
    send: '00A4000402 6F07 · 00B0000009', reply: '080910100000000010 9000',
    meaning: 'IMSI 001010000000001: the subscriber number, on the 001/01 test network.',
    oled: ['SIM READY', 'KEY 7d2ed9'], outcome: 'read',
  },
  {
    id: 'login', n: '02', name: 'Log in', attack: 'The real network',
    send: '0088008122 10 <RAND> 10 <AUTN>', reply: 'DB08 A54211D5E3BA50BF 10 <CK> 10 <IK>',
    meaning: 'The network proved itself (MAC ok), the challenge is fresh, so the SIM answers RES.',
    oled: ['LOGIN OK', 'NETWORK GENUINE'], outcome: 'ok',
  },
  {
    id: 'replay', n: '03', name: 'Replay attack', attack: 'A recorded challenge, sent again',
    send: 'AUTHENTICATE with an old SQN', reply: 'DC0E <AUTS>',
    meaning: 'The sequence number is not newer than the highest seen. Sync failure: no answer is given.',
    oled: ['REPLAY', 'BLOCKED'], outcome: 'sync',
  },
  {
    id: 'fake', n: '04', name: 'Fake network', attack: 'A base station with a forged MAC',
    send: 'AUTHENTICATE with a forged AUTN', reply: '9862',
    meaning: 'XMAC ≠ MAC: this network can\'t prove it holds the key. Refused on the chip.',
    oled: ['FAKE NETWORK', 'BLOCKED'], outcome: 'refused',
  },
  {
    id: 'wrongkey', n: '05', name: 'Wrong key', attack: 'An impostor without the SIM\'s key',
    send: 'AUTHENTICATE built with another K', reply: '9862',
    meaning: 'Without K, nobody can produce a MAC this SIM accepts.',
    oled: ['FAKE NETWORK', 'BLOCKED'], outcome: 'refused',
  },
]

/** The five checks inside every AUTHENTICATE, in the order the chip runs them. */
export const CHECKS = [
  { k: 'Challenge', d: 'RAND (16 bytes) and AUTN arrive from the network.' },
  { k: 'Unmask SQN', d: 'AK = f5(K, RAND). SQN = (SQN ⊕ AK) ⊕ AK.' },
  { k: 'Our network?', d: 'XMAC = f1(K, SQN, RAND, AMF). Must equal MAC, else 9862.' },
  { k: 'Fresh?', d: 'SQN must be newer than the highest seen, else DC (AUTS).' },
  { k: 'Answer', d: 'RES = f2, CK = f3, IK = f4. Reply DB 08 <RES> …' },
] as const

export const LIFECYCLE = [
  { k: 'Born', cmd: 'sim provision', d: 'The chip\'s hardware TRNG makes a fresh 128-bit key. It never leaves in the clear.' },
  { k: 'Sealed', cmd: 'PROV KI_FP 3f9a1c SEALED 9F…', d: 'Only AES(transport key, Ki) leaves, plus a fingerprint.' },
  { k: 'Installed', cmd: 'unseal · check KCV', d: 'The network unseals it and checks the fingerprint matches.' },
  { k: 'Proven', cmd: 'DB 08 …', d: 'A login with the new key succeeds. The old key is now refused.' },
  { k: 'Retired', cmd: 'sim test-key', d: 'The saved copy is wiped. The SIM is blank again.' },
] as const

export const STATIONS = [
  { k: 'Detect', d: 'Read IMSI, key fingerprint and key origin.', oled: 'SIM READY KEY 7d2ed9' },
  { k: 'Issue key', d: 'The chip makes its own key; the bench receives only the sealed copy.', oled: 'NEW KEY 3f9a1c MADE IN CHIP' },
  { k: 'Register', d: 'Write the next subscriber number and add it to the list.', oled: 'IMSI SET 0000000002' },
  { k: 'Verify', d: 'A genuine login must pass; fake, replayed and wrong-key must be refused.', oled: 'TESTED OK:1 BLOCKED:3' },
] as const

export const PROTOCOL = [
  ['sim info', 'IMSI 001010000000001 KI_FP 7d2ed9 SQN 000000000003 KEY test'],
  ['sim apdu 00A4000402 6F07', 'R 9000'],
  ['sim apdu 00B0000009', 'R 080910100000000010 9000'],
  ['sim provision', 'PROV KI_FP 3f9a1c SEALED 9F…'],
  ['sim trace', 'T MAC BAD SQN_RX - SQN_HI 000000000003 RESULT FAKE'],
  ['sim summary', 'S OK 1 MAC 2 REPLAY 1'],
  ['sim test-key', 'OK'],
] as const

export const QUICKSTART = [
  { t: 'Build both programs', c: 'bash tools/build-apps.sh' },
  { t: 'Flash: copy apps.uf2 to BAOCHIP', c: 'cp apps.uf2 /Volumes/BAOCHIP/' },
  { t: 'Start the chip once', c: 'python3 boot_chip.py' },
  { t: 'Run all five scenarios', c: 'python3 login.py all   # 5/5' },
  { t: 'Open the bench', c: 'bash run_dashboard.sh   # :5000' },
] as const

/** 3GPP TS 35.208 Test Set 1. Public test values, reproduced on the chip. */
export const VECTORS = [
  ['K', '465b5ce8b199b49faa5f0a2ee238a6bc'],
  ['OPc', 'cd63cb71954a9f4e48a5994e37a02baf'],
  ['f1  MAC-A', '4a9ffac354dfafb3'],
  ['f2  RES', 'a54211d5e3ba50bf'],
  ['f3  CK', 'b40ba9a3c58b2a05bbf0d987b21bf8cb'],
  ['f4  IK', 'f769bcd751044604127672711c6d3441'],
  ['f5  AK', 'aa689c648370'],
] as const

export const WHY = [
  ['Know what the hardware does', 'Secret design, under NDA', 'Published down to the RTL'],
  ['Check the chip you hold', 'Not possible', 'Package built for IRIS infrared inspection'],
  ['Software that touches the key', 'Closed OS and applet', 'Xous + this repo, in Rust'],
  ['A real random source', 'Inside the black box', 'On-chip TRNG'],
  ['Keep the key from the parser', 'Vendor\'s claim', 'MMU, one process per server'],
] as const

export const LIMITS = [
  'Developer-mode board. Inspectable is not unhackable.',
  'The demo transport key is public, so sealing here protects nothing yet.',
  'USB today, not the ISO 7816 SIM wire. Same APDUs; BIO drives the real wire next.',
  'Test network 001/01 only. Not certified for public operators.',
] as const
