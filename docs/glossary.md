# Glossary: what the Bench page shows

**The whole idea in one line:** the network asks a question only the right key can answer; the SIM first checks the question is genuine and new, then answers; the key never leaves the chip.

## Top: the 4 steps
| Step | Meaning | Analogy |
|---|---|---|
| **01 Detect** | Read the SIM that's plugged in | A shop scans a new card |
| **02 Issue key** | The chip makes its own secret key | The card creates its own PIN, and nobody else ever sees it |
| **03 Register** | Give the SIM a subscriber number (IMSI) and a label | Write the customer's name on the account |
| **04 Verify** | Acceptance test: 1 genuine login and 3 attacks | Quality check before handing it out |

## Left: "The SIM"
| Term | Meaning |
|---|---|
| **The SIM's own screen** | What the chip itself shows on its OLED. The Pi can't fake this |
| **IMSI** | The SIM's subscriber number in the network (`001 01 …`). 001-01 is the official test network |
| **ICCID** | The serial number printed on the card |
| **Key fingerprint (KCV)** | A short code (e.g. `8dfc90`) that identifies the key **without revealing it**: first 3 bytes of AES(key, zeros). Like the last 4 digits of a card |
| **Key origin** | *made in the chip* (born from its hardware random generator) or *test* (the public 3GPP test key) |
| **Replay counter (SQN)** | Sequence number of the last accepted login. An older number means a replayed challenge, which is refused |
| **Key held in: vault process · shell** | The key lives in a separate, isolated Xous program (the vault). The console program (the shell) never holds it |
| **Survives power-off** | The key is saved on the chip, only wrapped (encrypted) by the chip's own secret |
| **Station holds key** | Whether the Pi still knows this key. It forgets on restart, so you issue a new one |
| **CHIP / STATION tags** | Where a value came from: read from the chip, or known by the station (Pi) |

## Right: "Protocol trace"
| Term | Meaning |
|---|---|
| **TX** / **RX** | Sent to the chip / received from the chip |
| **ms** | How long the chip took to answer (includes the 2 ms per character pacing) |
| **APDU** | One command message to a SIM, in the standard SIM-card language (ISO 7816 / 3GPP TS 31.102) |

## Words inside a login
| Term | Meaning |
|---|---|
| **RAND** | A random challenge from the network |
| **AUTN** | The network's proof that it's genuine: the hidden counter, the AMF field and a **MAC** |
| **MAC** | A signature made with the key. A wrong MAC means a fake network |
| **AK** | A mask, computed from the key and RAND, that hides the counter inside AUTN |
| **RES** / **XRES** | The SIM's answer / the answer the network expects. Equal means login OK |
| **CK / IK** | Session keys for encrypting and protecting the data afterwards |
| **Milenage** | The 3GPP recipe (built on AES-128) that computes all of the above (3GPP TS 35.206) |

## The SIM's replies (status words)
| Code | Meaning |
|---|---|
| **DB 08 …** | Accepted: here are RES, CK and IK |
| **98 62** | Refused: wrong signature (fake network or wrong key) |
| **DC 0E …** | Refused: old counter (replay). Carries **AUTS**, a resync token for the real network |
| **90 00** | OK (normal success) |
| **6A 82**, **67 00**, **6D 00** … | Errors: file not found, wrong length, unknown command |

## Issuing and Subscribers
| Term | Meaning |
|---|---|
| **Sealed** | The new key, locked with the operator's **transport key**, so only the operator can open it |
| **Transport key** | The operator's unlocking key. In this demo it's a public value (stated in the limits) |
| **Active / Retired** | In use / switched off for good: its key is wiped from the chip |
| **Certificate** | The printable acceptance-test result (e.g. PASSED 4/4) |
| **Fake base station** | A network that doesn't know the key, so it has to guess the MAC: refused (98 62) |
| **Wrong-key network** | A network with a different key: refused (98 62) |
| **Replayed challenge** | A recorded genuine challenge sent again: refused (DC 0E) |

## Other words in the repo
| Term | Meaning |
|---|---|
| **Dabao / Baochip-1x** | The board / its open-design RISC-V chip |
| **Xous** | The chip's small operating system (Rust microkernel) |
| **TRNG** | True random number generator, the hardware source of new keys |
| **Keystore / RRAM** | The chip's protected key storage / its non-volatile memory (keeps data without power) |
| **BIO** | The chip's small pin coprocessors: the planned driver for the real SIM contacts |
| **ISO 7816** | The standard for the metal contacts and wire protocol between a phone and a SIM |
| **Osmocom / osmo-auc-gen** | An independent open-source mobile network project / its challenge-generator tool |
| **Private 4G/5G network** | A mobile network run by an organisation itself (e.g. with Open5GS), issuing its own SIMs |
