# Open SIM: the premise

_As of 13 Dec 2026_

Every phone and connected device proves who it is to a mobile network with a secret key held on a SIM. Nobody outside a few manufacturers can inspect the chips that hold those keys. Open SIM tests whether a SIM's job can run on silicon whose design is published, so that anyone can inspect the chip holding the key instead of having to trust it.

## SIM authentication

A SIM is a tiny computer under the gold contacts. It holds a secret key, **Ki**, and the operator keeps a copy of the same key. The key never travels over the air.

When a device joins the network:

1. The device says which subscriber it is (its IMSI).
2. The network sends a random challenge (**RAND**) and a proof that it is the real network (**AUTN**).
3. The SIM checks AUTN and refuses a fake or replayed one.
4. The SIM computes an answer (**RES**) from RAND and Ki.
5. The network computes the same answer. If the two match, the device is let in.

The calculation is a standard algorithm called **Milenage** (3GPP TS 35.206), built on AES-128. A sequence number (SQN) stops an old challenge from being replayed.

## The trust problem

- **SIM chips are closed.** A handful of companies make them. Their chip designs and software are secret, so users, companies and operators must trust the maker.
- **That trust has been broken before.**
  - 2015: The Intercept reported that the NSA and GCHQ stole SIM keys from Gemalto, the largest SIM maker.
  - 2019: the Simjacker attack used hidden SMS messages to make some SIMs report a phone's location.
- **Private networks are the most exposed.** Factories, ports, campuses and labs now run their own 4G/5G networks and issue their own SIMs. They choose the keys, but they still trust a chip they cannot check.
- **SIMs are becoming software.** eSIMs, SoftSIMs and integrated SIMs move the SIM's logic onto general processors. Once a SIM is software, what matters is the silicon it runs on, and whether anyone can verify that silicon.

## Open, verifiable silicon

The **Baochip-1x** (on the **Dabao** board, from CrossBar) is a microcontroller whose design is published down to the RTL. CrossBar describes it as "verifiable down to the silicon". It has the parts a SIM needs:

| Part of the chip                        | Use in a SIM                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| BIO (4 small pin processors at 700 MHz) | Exact timing for the ISO 7816 SIM wire protocol                               |
| AES hardware                            | The basis of Milenage                                                         |
| On-chip ReRAM                           | Storage for keys and the anti-replay counter                                  |
| MMU + Xous OS (Rust)                    | Keeps the process holding the key apart from code that reads outside messages |
| Published RTL + IRIS (infrared imaging) | Lets anyone compare the physical chip with its published design               |

If the code, the protocol and the chip design are all open, a SIM's key can be held in hardware that anyone can inspect.

## Existing projects

Open SIM software exists, and microcontrollers already act as SIMs, but all of them run on chips that cannot be inspected.

| Project          | By                  | Description                                           | Closed part                |
| ---------------- | ------------------- | ----------------------------------------------------- | -------------------------- |
| sysmoISIM        | sysmocom            | Programmable SIM cards you load your own keys onto    | Chip and OS                |
| onomondo-uicc    | Onomondo + sysmocom | A full SIM written as software (GPL-3)                | The chip it runs on        |
| SoftSIM          | Onomondo            | Commercial SIM inside an IoT modem's processor        | Modem chips                |
| SIMtrace2 cardem | Osmocom             | Board that stands in for a SIM; a PC answers commands | Key and logic live on a PC |
| esp32-euicc      | Yangyu Chen         | ESP32-S3 acting as an eSIM, in Rust (MIT)             | The ESP32's design         |
| SIMulator        | SBA Research        | Pi Pico that watches and relays SIM traffic           | Relays only; not a SIM     |
| TROPIC01         | Tropic Square       | Auditable open-design security chip                   | Not a SIM                  |
| OpenTitan        | lowRISC             | Open security-chip design                             | A foundation, not a SIM    |

We found no project that runs a SIM's logic and key inside a chip whose design is published. This needs more checking before we claim to be the first.

## Limitations

- **Open to inspection does not mean secure.** A prototype in developer mode is not a certified SIM, and the chip's AES has only basic side-channel protection.
- **Test networks only.** The work targets the official test network code MCC/MNC 001/01, not public operators.
- **Not every block is open.** CrossBar states that some third-party blocks on the chip are closed.
- **The SIM is only one part.** The phone's own chips and the network's weaknesses remain.

## Intended users

**Primary user: operators of private 4G/5G networks.** Factories, ports, mines, campuses, hospitals and labs now run their own mobile networks, often on open-source cores (Open5GS, srsRAN, free5GC). They pick their own subscriber keys and program their own SIMs, yet the chip holding those keys is still a closed product they must trust. Open SIM is built for these operators: the SIM logic, the key handling and the chip design are all open to their own audit, and they can change the SIM for their network without a vendor.

In our demo the Raspberry Pi plays that private network: its authentication centre (the HSS in 4G, the UDM in 5G: the server that holds each SIM's key and issues challenges) and a device on it.

## Other interested groups

| Group                                | Interest                                                               |
| ------------------------------------ | ---------------------------------------------------------------------- |
| Telecom security researchers         | A fully inspectable SIM to study                                       |
| Governments and high-assurance users | Verifiable, sovereign telecom parts                                    |
| IoT device makers                    | Integrated SIMs put the SIM on the device's main chip                  |

Consumer phones and public operators are out of reach in the near term: they need GSMA and Common Criteria certification.

## Context

This premise comes from the **CrossBar Dabao Open Hardware Hackathon**. Submissions are due Tue 15 Dec 2026, 9 pm ET; results are announced 18 Dec. Judging weighs whether it works, whether it is new and open, and how well it uses the chip's own features.

## Sources

- [CrossBar Dabao Hackathon](https://crossbar-inc.com/pages/dabao-hackathon) · [Baochip](https://www.baochip.com/) · [xous-core](https://github.com/betrusted-io/xous-core)
- [onomondo-uicc](https://github.com/onomondo/onomondo-uicc) · [Onomondo SoftSIM](https://onomondo.com/product/softsim/) · [SIMtrace2 Cardem](https://www.osmocom.org/projects/simtrace2/wiki/Cardem)
- [esp32-euicc article](https://pasqualepillitteri.it/en/news/40180/esp32-euicc-open-source-esim-esp32-s3) · [SIMulator paper](https://arxiv.org/pdf/2506.20800) · [TROPIC01](https://tropicsquare.com/tropic01)
- Standards: ISO/IEC 7816-3, ETSI TS 102 221, 3GPP TS 31.102, 3GPP TS 35.206–35.208
- Gemalto key theft (The Intercept, 2015) and Simjacker (AdaptiveMobile, 2019): links still to add
