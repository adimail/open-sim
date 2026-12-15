// Every fact and line of copy on the site lives here, taken from the firmware branch's README,
// docs/opensim.md, docs/website-brief.md and the applications notes. Pages only lay it out.

import { asset } from './paths'

export const REPO = 'https://github.com/adimail/open-sim'

/* ------------------------------------------------------------------ landing */

/** The sticky morph story. Each stage is one shape of the particle SIM and one panel of copy. */
export const STORY = [
  {
    tag: 'Open SIM',
    title: 'Every connected device trusts a chip nobody can inspect.',
    body: 'Robots, trackers, meters and monitors all prove who they are with a SIM. Open SIM is the one you can check: open code, open key handling, and a chip whose design is public.',
  },
  {
    tag: 'The black box',
    title: 'Nobody outside the maker can look inside.',
    body: 'A handful of companies make SIM chips, and their designs are secret. In 2015, reports said keys were stolen from the largest of them. One breach, millions of keys.',
  },
  {
    tag: 'Open all the way down',
    title: 'Now every layer can be checked.',
    body: 'The code, the way it handles keys, and the chip\'s own design are all public. Anyone can audit them, layer by layer.',
  },
  {
    tag: 'Born inside',
    title: 'The key is born in the chip. No factory ever sees it.',
    body: 'The SIM makes its own secret key from real hardware randomness. Only a sealed copy ever leaves.',
  },
  {
    tag: 'Refuses fakes',
    title: 'Fake towers get nothing. Old messages get nothing.',
    body: 'Before it answers, the SIM checks that the network is genuine and the request is new, as the 3GPP standard asks of every SIM. What\'s new is where its key lives.',
  },
] as const

export type IndustryId = 'robotics' | 'logistics' | 'iot' | 'health'

export const INDUSTRIES: {
  id: IndustryId; n: string; name: string; headline: string; today: string; pain: string; gives: string
  uses: { t: string; d: string }[]
}[] = [
  {
    id: 'robotics', n: '01', name: 'Robotics and industry',
    headline: 'Your factory. Your network. Your keys.',
    today: 'Robots, drones and guided vehicles join a private 4G/5G network the factory runs itself.',
    pain: 'The factory owns the network, but not the chip that holds its keys.',
    gives: 'A SIM they issue, audit and adapt themselves. No vendor in the loop.',
    uses: [
      { t: 'Mobile robots', d: 'Every vehicle on the floor logs in with a SIM the plant issued itself.' },
      { t: 'Inspection drones', d: 'Drones over ports and mines refuse a fake tower parked at the fence.' },
      { t: 'Robot cells', d: 'Arms and controllers on a campus network, each with a checkable identity.' },
      { t: 'Own SIM bench', d: 'The plant makes, registers and tests new SIMs on its own bench.' },
    ],
  },
  {
    id: 'logistics', n: '02', name: 'Logistics',
    headline: 'Track the world without trusting a stranger.',
    today: 'Trackers on containers, pallets and trucks report their position as they cross borders.',
    pain: 'Small devices on long trips, carrying keys made by someone else.',
    gives: 'Keys born on the device itself. SIM and tracker app can share one chip, saving cost and space.',
    uses: [
      { t: 'Container trackers', d: 'A position report that only the real container could have signed.' },
      { t: 'Cold chain', d: 'Pallet sensors whose temperature log comes from a device you can audit.' },
      { t: 'Fleet telematics', d: 'Trucks that refuse to talk to a fake roadside tower.' },
      { t: 'Port equipment', d: 'Cranes and gates on the port\'s own private network.' },
    ],
  },
  {
    id: 'iot', n: '03', name: 'Smart infrastructure',
    headline: 'Millions of devices. Every one checkable.',
    today: 'Meters, sensors, chargers and vending machines, in the millions, often on low-power networks.',
    pain: 'Devices run 10 to 15 years in the field, and nobody can audit them.',
    gives: 'A SIM that reports its own checks, so a device can be questioned years after it was installed.',
    uses: [
      { t: 'Smart meters', d: 'Electricity and water meters whose identity can be verified in the field.' },
      { t: 'City sensors', d: 'Street lights and air sensors that turn away replayed commands.' },
      { t: 'EV chargers', d: 'Chargers that prove who they are before money moves.' },
      { t: 'Kiosks and vending', d: 'Unattended machines with a SIM that says what it did.' },
    ],
  },
  {
    id: 'health', n: '04', name: 'Healthcare',
    headline: 'Care you can verify.',
    today: 'Patient monitors, connected medical devices, ambulances and hospital private networks.',
    pain: 'Patient data rides on a chip the hospital cannot inspect.',
    gives: 'An auditable identity for every device on the ward, from a chip anyone can check.',
    uses: [
      { t: 'Remote monitors', d: 'Home devices whose readings come from a SIM the hospital can verify.' },
      { t: 'Ward devices', d: 'Pumps and wearables on the hospital\'s own network, each identity checkable.' },
      { t: 'Ambulances', d: 'Vitals sent on the move, over a link that refuses fake towers.' },
      { t: 'Hospital 5G', d: 'A private network where the hospital issues every SIM itself.' },
    ],
  },
]

export const ALSO_FOR = [
  { t: 'Security researchers', d: 'A SIM they can finally study, end to end.' },
  { t: 'Governments', d: 'Sovereign telecom parts they can verify themselves.' },
] as const

/** What the chip's own screen shows, cycled in the proof panel. */
export const VERDICTS: { lines: [string, string]; tone: 'ok' | 'bad' | 'plain'; label: string }[] = [
  { lines: ['LOGIN OK', 'NET GENUINE'], tone: 'ok', label: 'Genuine network' },
  { lines: ['FAKE NETWORK', 'BLOCKED'], tone: 'bad', label: 'Fake tower' },
  { lines: ['REPLAY', 'BLOCKED'], tone: 'bad', label: 'Replayed message' },
  { lines: ['NEW KEY', 'MADE IN CHIP'], tone: 'plain', label: 'Key born inside' },
  { lines: ['TESTED OK:1', 'BLOCKED:3'], tone: 'ok', label: 'Acceptance test' },
]

/** Straight talk on the landing page: what is the standard, what is new. */
export const STRAIGHT: { k: string; title: string; items: { t: string; d: string }[] }[] = [
  {
    k: 'Today', title: 'What it is',
    items: [
      { t: 'A SIM\'s authentication on open silicon', d: 'The Baochip-1x runs the SIM side: its files, its commands and the 3GPP login maths.' },
      { t: 'The Pi plays the phone and the network', d: 'A Raspberry Pi sends the same commands a phone would, over USB. A modem can\'t use the board yet: the SIM contacts are next.' },
    ],
  },
  {
    k: 'Standard', title: 'What every SIM does',
    items: [
      { t: 'Refuses fake networks', d: 'A forged proof gets 98 62. This is 3GPP TS 33.102: we follow the standard, we did not invent it.' },
      { t: 'Refuses replayed challenges', d: 'An old sequence number gets DC + AUTS. Ours is simplified: one counter, strictly higher, not the full Annex C array.' },
    ],
  },
  {
    k: 'New', title: 'Where the key lives',
    items: [
      { t: 'Born in the chip', d: 'The hardware random generator makes the key. No factory, no Pi, no person ever holds it in the clear.' },
      { t: 'Kept in an isolated vault', d: 'Its own Xous process behind the MMU. The shell that talks to the outside never sees the key.' },
      { t: 'Wrapped by the keystore', d: 'What survives power-off is only the key wrapped under the chip\'s own secret.' },
      { t: 'On the CPU\'s AES instructions', d: 'sim aes-check names the AES the vault runs on and times it against software AES on the board.' },
    ],
  },
]

export const PROOF_CHECKS = [
  { t: 'Reads its identity', ok: true },
  { t: 'Logs in to the genuine network', ok: true },
  { t: 'Refuses a replayed message', ok: true },
  { t: 'Refuses a fake network', ok: true },
  { t: 'Refuses a network without its key', ok: true },
] as const

export const ROADMAP = [
  { phase: 'Now', t: 'A working prototype', d: 'A SIM\'s authentication runs on the Baochip-1x: real logins, keys born in the chip, its own verdict on its own screen. A Raspberry Pi stands in for the phone and the network, over USB.', status: 'Done' },
  { phase: 'Next', t: 'The real SIM contacts', d: 'Speak the SIM card\'s own wire (ISO 7816) on the chip\'s BIO cores, so a modem can use it, plus the full set of files a modem reads at start-up.', status: 'Days' },
  { phase: 'Lock', t: 'Close developer mode', d: 'Firmware signed with the operator\'s own keys, then lockdown: only that firmware boots, and any other image finds the keys erased.', status: 'Per deployment' },
  { phase: 'Then', t: 'Plug into private 5G', d: 'Load each SIM\'s keys into the operator\'s open-source network core, and log in to a real private network.', status: 'Hours to days' },
  { phase: 'Later', t: 'Fleets and certification', d: 'Change operator without touching the device, sleep for battery life, a tamper-proof audit log, and formal certification.', status: 'Weeks to months' },
] as const

/* ------------------------------------------------------------------ whitepaper */

export const WP_TOC = [
  { id: 'abstract', t: 'Abstract' },
  { id: 'sim', t: 'What a SIM does' },
  { id: 'trust', t: 'The trust problem' },
  { id: 'baochip', t: 'Why the Baochip-1x' },
  { id: 'inside', t: 'Inside the chip' },
  { id: 'handshake', t: 'The handshake' },
  { id: 'attacks', t: 'Attacks it refuses' },
  { id: 'lifecycle', t: 'Key lifecycle' },
  { id: 'bench', t: 'The provisioning bench' },
  { id: 'proof', t: 'Proof' },
  { id: 'fit', t: 'Where it fits' },
  { id: 'limits', t: 'Honest limits' },
  { id: 'roadmap', t: 'Roadmap' },
  { id: 'try', t: 'Try it yourself' },
  { id: 'credits', t: 'Prior art and credits' },
] as const

export const LOGIN_STEPS = [
  { who: 'device', t: 'Who I am', d: 'The device tells the network which subscriber it is (its IMSI).' },
  { who: 'network', t: 'Challenge', d: 'The network sends a random challenge (RAND) and a proof that it is the real network (AUTN).' },
  { who: 'sim', t: 'Check', d: 'The SIM checks the proof and the sequence number, and refuses a fake or replayed challenge.' },
  { who: 'sim', t: 'Answer', d: 'The SIM computes an answer (RES) from the challenge and its secret key.' },
  { who: 'network', t: 'Let in', d: 'The network computes the same answer. If the two match, the device is let in.' },
] as const

/** The exploded chip stack, top layer first. */
export const LAYERS = [
  { n: '06', name: 'OLED verdict', note: 'SSD1306 128×64 on I2C. The chip writes its own verdict: the network can\'t make the SIM say it passed.' },
  { n: '05', name: 'USIM', note: 'Files MF 3F00, ICCID 2FE2, IMSI 6F07. Commands SELECT A4, READ BINARY B0, AUTHENTICATE 88.' },
  { n: '04', name: 'sim-vault process', note: 'The key lives in its own Xous process. The shell lends it one memory page per command and never holds the key.' },
  { n: '03', name: 'Milenage', note: '3GPP TS 35.206: f1, f1*, f2–f5, f5*, on the CPU\'s AES instructions (RISC-V Zkn). sim aes-check times them against software AES.' },
  { n: '02', name: 'Xous microkernel', note: 'Open Rust microkernel. The MMU keeps each server in its own address space.' },
  { n: '01', name: 'Baochip-1x silicon', note: 'RISC-V with AES instructions, TRNG, keystore, ReRAM, four BIO pin-processors. Design published down to the RTL.' },
] as const

/** The five checks inside every AUTHENTICATE, in the order the chip runs them. */
export const CHECKS = [
  { k: 'Challenge', d: 'RAND (16 bytes) and AUTN arrive from the network.' },
  { k: 'Unmask SQN', d: 'AK = f5(K, RAND); the sequence number is unmasked with it.' },
  { k: 'Our network?', d: 'XMAC = f1(K, SQN, RAND, AMF). Must equal MAC, else 98 62.' },
  { k: 'Fresh?', d: 'SQN must be strictly higher than the last accepted, else DC (AUTS). Simplified: one counter, not the TS 33.102 Annex C array.' },
  { k: 'Answer', d: 'RES = f2, CK = f3, IK = f4. Reply DB 08 <RES> …' },
] as const

export const SCENARIOS: {
  name: string; attack: string; reply: string; meaning: string; oled: [string, string]; tone: 'ok' | 'bad' | 'plain'
}[] = [
  { name: 'Read identity', attack: 'Phone asks who this is', reply: '08 09 10 10 00 00 00 00 10', meaning: 'IMSI 001010000000001, on the 001/01 test network.', oled: ['SIM READY', 'KEY 7d2ed9'], tone: 'plain' },
  { name: 'Log in', attack: 'The real network', reply: 'DB 08 <RES> 10 <CK> 10 <IK>', meaning: 'The network proved itself and the challenge is fresh, so the SIM answers.', oled: ['LOGIN OK', 'NET GENUINE'], tone: 'ok' },
  { name: 'Replay attack', attack: 'A recorded challenge, sent again', reply: 'DC 0E <AUTS>', meaning: 'Sequence number not newer than the highest seen: sync failure, no answer.', oled: ['REPLAY', 'BLOCKED'], tone: 'bad' },
  { name: 'Fake network', attack: 'A base station with a forged MAC', reply: '98 62', meaning: 'This network can\'t prove it holds the key. Refused on the chip.', oled: ['FAKE NETWORK', 'BLOCKED'], tone: 'bad' },
  { name: 'Wrong key', attack: 'An impostor without the SIM\'s key', reply: '98 62', meaning: 'Without the key, nobody can produce a proof this SIM accepts.', oled: ['FAKE NETWORK', 'BLOCKED'], tone: 'bad' },
]

export const LIFECYCLE = [
  { k: 'Born', d: 'The chip\'s hardware random generator makes a fresh 128-bit key. It is saved only wrapped by the chip\'s own key.' },
  { k: 'Sealed', d: 'The key leaves only encrypted with a transport key (AES), plus its fingerprint. In this demo that transport key is a public constant; a real operator agrees one per batch with the issuer.' },
  { k: 'Installed', d: 'The network unseals it, checks the fingerprint matches, and keeps it in its authentication centre.' },
  { k: 'Proven', d: 'A login with the new key succeeds; the old key is now refused.' },
  { k: 'Retired', d: 'The saved copy is wiped and the SIM is blank again, ready for the next card.' },
] as const

export const STATIONS = [
  { k: 'Detect', d: 'Read IMSI, key fingerprint and key origin.', oled: ['SIM READY', 'KEY 7d2ed9'] as [string, string] },
  { k: 'Issue key', d: 'The chip makes its own key; the bench receives only the sealed copy.', oled: ['NEW KEY 3f9a1c', 'MADE IN CHIP'] as [string, string] },
  { k: 'Register', d: 'Write the next subscriber number and add it to the list.', oled: ['IMSI SET', '0000000002'] as [string, string] },
  { k: 'Verify', d: 'A genuine login must pass; fake, replayed and wrong-key must be refused.', oled: ['TESTED OK:1', 'BLOCKED:3'] as [string, string] },
] as const

export const WHY = [
  ['Know what the hardware does', 'Secret design, under NDA', 'Published down to the RTL'],
  ['Check the chip you hold is that design', 'Not possible', 'Package built for IRIS infrared inspection'],
  ['Know what software touches the key', 'Closed OS and applet', 'Xous, an open Rust microkernel, plus this repo'],
  ['A real random source for keys', 'Inside the black box', 'On-chip TRNG, readable by our code'],
  ['Fast, standard crypto', 'Inside the black box', 'AES instructions in the CPU (RISC-V Zkn)'],
  ['Keep the key from code that parses outside messages', 'Vendor\'s claim', 'MMU, one process per Xous server'],
  ['Speak the SIM wire\'s exact timing', 'Fixed hardware', 'BIO: four programmable I/O processors'],
] as const

/** 3GPP TS 35.208 Test Set 1. Public test values, reproduced on the chip. */
export const VECTORS = [
  ['K', '465b5ce8b199b49faa5f0a2ee238a6bc'],
  ['OP', 'cdc202d5123e20f62b6d676ac72cb318'],
  ['OPc', 'cd63cb71954a9f4e48a5994e37a02baf'],
  ['f1  MAC-A', '4a9ffac354dfafb3'],
  ['f2  RES', 'a54211d5e3ba50bf'],
  ['f3  CK', 'b40ba9a3c58b2a05bbf0d987b21bf8cb'],
  ['f4  IK', 'f769bcd751044604127672711c6d3441'],
  ['f5  AK', 'aa689c648370'],
] as const

export const GAPS = [
  ['Nobody can inspect the chip', 'Factories, hospitals and governments must trust a vendor\'s secret design', 'Open chip design (RTL), open code', 'Done'],
  ['Keys are injected at a vendor\'s factory', 'One vendor breach can leak keys for millions of SIMs', 'Key born inside the chip; only a sealed copy leaves', 'On the board'],
  ['Devices live 10–15 years, unaudited', 'Meters and medical devices can\'t be checked in the field', 'The SIM reports its own checks (sim trace)', 'Partly'],
  ['Physical attacks on stolen devices', 'Keys pulled out of the SIM\'s memory', 'Key stored only wrapped by the chip\'s keystore', 'On the board'],
  ['SIM and device app are separate chips', 'Cost and board space, especially for small trackers', 'The SIM runs in its own isolated process next to the device\'s app', 'On the board'],
] as const

/** ●● key need · ● useful · – not needed. Columns: robotics, logistics, IoT, healthcare. */
export const NEEDS = [
  ['SIM contacts (ISO 7816 via BIO), so a modem can use it', '●●', '●●', '●●', '●●', 'days'],
  ['Full USIM file set a modem reads at start-up', '●●', '●●', '●●', '●●', '1–2 days'],
  ['Load keys into the operator\'s core (e.g. Open5GS)', '●●', '●', '●●', '●●', 'hours'],
  ['Remote SIM management (GSMA SGP.32)', '–', '●●', '●', '–', 'weeks'],
  ['Public-key signing on the SIM (IoT SAFE style)', '●', '●', '●●', '●', 'days–weeks'],
  ['Low-power sleep for battery devices', '–', '●●', '●●', '●', 'days'],
  ['Tamper-proof audit log (one-way counters)', '–', '–', '●', '●●', 'days'],
  ['Certification (GSMA, medical approvals)', '●', '●', '●', '●●', 'months'],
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
  { t: 'Flash: copy apps.uf2 to the BAOCHIP drive', c: 'cp apps.uf2 /Volumes/BAOCHIP/' },
  { t: 'Start the chip once', c: 'python3 boot_chip.py' },
  { t: 'Run all five scenarios', c: 'python3 login.py all   # 5/5' },
  { t: 'Open the bench', c: 'bash run_dashboard.sh   # :5000' },
] as const

export const LIMITS = [
  ['Developer mode: the holder can read the key', 'Our board accepts any image signed with Baochip\'s public developer key, so whoever holds it can reflash it and read the keys. The fix: firmware signed with the operator\'s own keys, then lockdown, so other images find the keys erased.'],
  ['Demo transport key', 'The key that seals a new SIM key (OpenSIM-demo-KT1) is compiled into the firmware and public in the repo, so here it protects nothing. A real operator agrees one per batch with the SIM issuer, or derives it with a key agreement (ECDH).'],
  ['Simplified replay check', 'One counter: the SQN must be strictly higher than the last accepted. Real SIMs keep the TS 33.102 Annex C array, which tolerates slightly out-of-order challenges.'],
  ['App slots, not hardware key slots', 'The key survives power-off wrapped by the chip, but the dev board\'s root secret is not locked down.'],
  ['One board', 'Every "new SIM" on the bench is the same Dabao, retired and issued again.'],
  ['Two processes, one CPU', 'The MMU keeps the key from other software on the chip; it does not stop physical attacks.'],
  ['USB, not the SIM wire', 'A Raspberry Pi stands in for the phone and the network, sending the same commands over USB serial. A modem can\'t use it until the ISO 7816 contacts are done.'],
  ['Test network only', 'MCC/MNC 001/01. Not certified for public operators. Inspectable is not unhackable.'],
] as const

export const CREDITS = [
  ['onomondo-uicc', 'Open-source SIM (UICC) implementation', 'https://github.com/onomondo/onomondo-uicc'],
  ['SIMtrace2', 'Osmocom SIM-card protocol tracer', 'https://osmocom.org/projects/simtrace2'],
  ['esp32-euicc', 'eUICC experiments on the ESP32', ''],
  ['Xous', 'Open Rust microkernel by bunnie', 'https://github.com/betrusted-io/xous-core'],
  ['Baochip-1x', 'Open-design microcontroller from CrossBar', 'https://www.baochip.com/'],
  ['3GPP', 'TS 35.206–35.208 (Milenage), TS 31.102 (USIM), TS 33.102 (3G security)', ''],
] as const

/* ------------------------------------------------------------------ landing v2 */

/** The chapter names the header counter reads out, in page order. */
export const CHAPTERS = [
  { id: 'top', label: 'The stag' },
  { id: 'black-box', label: 'The black box' },
  { id: 'breach', label: 'One breach' },
  { id: 'layers', label: 'Open all the way down' },
  { id: 'look-inside', label: 'Look inside' },
  { id: 'reel', label: 'What it does' },
  { id: 'answer', label: 'Who it\'s for' },
  { id: 'proof', label: 'Proof' },
  { id: 'straight', label: 'What\'s new' },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'end', label: 'Open SIM' },
] as const

/** What the industries section swaps through: one loud word, one quiet line. */
export const ANSWERS = [
  { word: 'Robotics', img: asset('img/robot.jpg'), line: 'Robots, drones and guided vehicles on a private 5G network the factory runs, and SIMs it issues itself.' },
  { word: 'Logistics', img: asset('img/ship.jpg'), line: 'Trackers on containers and trucks, with keys born on the device and position reports only the real container could sign.' },
  { word: 'Infrastructure', img: asset('img/die.jpg'), line: 'Meters, sensors and chargers that run fifteen years in the field, and can still be questioned about what they did.' },
  { word: 'Healthcare', img: asset('img/monitor.jpg'), line: 'Monitors and ward devices whose identity the hospital can verify, from a chip anyone can check.' },
] as const

/** The numbers that float in on the proof section. */
export const BUBBLES = [
  { v: '5/5', k: 'scenarios on the chip', skin: 'ink' },
  { v: '41', k: 'chip tests', skin: 'half' },
  { v: '39', k: 'network tests', skin: 'thermal' },
  { v: '10', k: 'rounds of attack', skin: 'line' },
  { v: '0', k: 'keys on the bench', skin: 'photo' },
  { v: '128', k: 'bit key, born inside', skin: 'ink' },
  { v: '1', k: 'test set, matched exactly', skin: 'half' },
] as const

/** Photos used on the site, with their licences. */
export const IMAGE_CREDITS = [
  ['Earth from Apollo 17', 'NASA', 'Public domain'],
  ['Pentium II die', 'Martijn Boer', 'Public domain'],
  ['Cell phone tower, Los Angeles', 'Downtowngal', 'CC BY-SA 3.0'],
  ['Waves at Flat Point, Saba', 'CareAhLine', 'CC0'],
  ['KUKA robotic arm', 'Oleg Yunakov', 'CC BY-SA 4.0'],
  ['NYK Themis, Port of Los Angeles', 'Downtowngal', 'CC BY-SA 4.0'],
  ['ICU monitor', 'Quinn Dombrowski', 'CC BY-SA 2.0'],
  ['SIM card', 'Omegatron', 'CC BY-SA 3.0'],
] as const

/* ------------------------------------------------------------------ the silicon chapter */

/** The silicon chapter's steps, each held for a stretch of the scroll (`at` is where it starts, 0..1). */
export const SILICON_STEPS = [
  {
    at: 0, k: 'The board', t: 'Dabao: 21 × 41 mm',
    d: 'An evaluation board for the Baochip-1x: the chip, what it needs to run, and nothing else. Two copper layers, 32 castellated pins, USB-C. Drag it round.',
  },
  {
    at: 0.12, k: 'The parts', t: 'What keeps the chip alive',
    d: 'USB-C brings 5 V and the data link to the Pi. Two switching regulators step that down to the chip\'s own supplies. A 48 MHz crystal is its heartbeat. PROG and RESET start and restart it.',
  },
  {
    at: 0.32, k: 'The board', t: 'Six thin sheets',
    d: 'Silkscreen, solder mask, copper, glass-fibre core, copper, mask. The top copper carries the chip\'s pins to the edge; the bottom is mostly ground, a quiet reference for USB.',
  },
  {
    at: 0.5, k: 'The chip', t: 'No plastic body at all',
    d: 'The Baochip-1x comes as a chip-scale package: the silicon die itself, about 4 mm a side, on 71 solder balls. The circuits face down onto the balls. Flip it over and there they are.',
  },
  {
    at: 0.72, k: 'The silicon', t: 'A whole computer in 22 nm',
    d: 'Made by TSMC at 22 nm. A RISC-V CPU with an MMU, four I/O cores, memory that remembers, and the hardware security a SIM needs. Everything that computes on data is open design: you can read it.',
  },
] as const

/** How Open SIM uses each part of the chip: the silicon chapter's last word. */
export const SILICON_USES = [
  { b: 'CPU + MMU', u: 'Runs Xous. The MMU walls the vault off as its own process, so the shell never sees the key.' },
  { b: 'TRNG', u: 'Makes the 128-bit key K inside the chip (sim provision). Nobody ever types it in.' },
  { b: 'Key slots', u: 'Wrap K under the chip\'s own secret. Only the wrapped key is stored.' },
  { b: 'AES', u: 'Milenage, the 3GPP login maths, runs on the CPU\'s AES instructions.' },
  { b: 'ReRAM', u: 'Keeps the firmware and the wrapped key through power-off, without a battery.' },
  { b: 'USB', u: 'Carries the phone\'s commands (APDUs) from the Raspberry Pi.' },
  { b: 'I2C pins', u: 'PB11 and PB12 drive the OLED that shows the SIM\'s own verdict.' },
  { b: 'BIO', u: 'Next: the real SIM contacts (ISO 7816), timed to the bit.' },
] as const

/** The forge: the four new things, one beat each, in scroll order. */
export const FORGE_BEATS = [
  { n: '01', t: 'Born in the chip', d: 'The hardware random generator makes the key. No factory, no Pi, no person ever holds it in the clear.', hud: 'TRNG → 128 BITS' },
  { n: '02', t: 'Kept in an isolated vault', d: 'Its own Xous process behind the MMU. The shell that talks to the outside never sees the key.', hud: 'MMU · PROCESS WALL' },
  { n: '03', t: 'Wrapped by the keystore', d: 'What survives power-off is only the key wrapped under the chip\'s own secret.', hud: 'KEYSTORE · WRAP → RERAM' },
  { n: '04', t: 'On the CPU\'s AES instructions', d: 'sim aes-check names the AES the vault runs on and times it against software AES on the board.', hud: 'AES · 10 ROUNDS' },
] as const
