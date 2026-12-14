# Where Open SIM fits: robotics, logistics, IoT, healthcare

SIMs are already everywhere in these fields, but every one is a **sealed box from a vendor**. Open SIM does the same job on a chip anyone can inspect.

## How SIMs are used today
| Field | What the SIM does | Who issues it |
|---|---|---|
| **Robotics** | Mobile robots and drones in factories and warehouses join a **private 4G/5G** network | The factory itself, with its own network core |
| **Logistics** | Trackers on containers, pallets and trucks report position over cellular | IoT operators, often roaming across countries |
| **M2M / IoT** | Smart meters, sensors, vending machines, in the millions, often on low-power networks (NB-IoT, LTE-M). The SIM can also secure the device's internet connections (GSMA IoT SAFE) | Operators or IoT platforms |
| **Healthcare** | Remote patient monitors, connected medical devices, ambulances, hospital private networks | Device makers, hospitals |

## The gaps in today's SIMs, and where the Baochip fits
| Gap today | Why it matters | Open SIM on the Baochip | Status |
|---|---|---|---|
| **Nobody can inspect the chip** | Factories, hospitals and governments must trust a vendor's secret design | Open chip design (RTL), open code | ✅ |
| **Keys are injected at a vendor's factory** | One vendor breach can leak keys for millions of SIMs (the Gemalto case, 2015) | Key **born inside the chip** (TRNG); only a sealed copy leaves (`sim provision`) | ✅ on the board |
| **Devices live 10–15 years, unaudited** | Meters and medical devices can't be checked in the field | The SIM reports its own checks (`sim trace`) | ✅ partly |
| **Physical attacks on stolen devices** | Keys pulled out of the SIM's memory | Key stored only **wrapped** by the chip's keystore (`persist.rs`) | ✅ on the board |
| **SIM and device app are separate chips** | Cost and board space, especially for small trackers | Xous runs the SIM in its own **isolated process** (`sim-vault`) next to the device's app on one chip | ✅ on the board |

## What Open SIM still needs, per field
| Needed | Robotics | Logistics | IoT | Healthcare | Effort |
|---|---|---|---|---|---|
| **SIM contacts** (ISO 7816 via BIO), so a modem can use it | ●● | ●● | ●● | ●● | days |
| **Full USIM file set** a modem reads at start-up | ●● | ●● | ●● | ●● | 1–2 days |
| **Load keys into the operator's core** (e.g. Open5GS) | ●● | ● | ●● | ●● | hours |
| **Remote SIM management** (GSMA IoT eSIM, SGP.32): change operator without touching the device | – | ●● | ● | – | weeks |
| **Public-key signing on the SIM** (IoT SAFE style), so it secures TLS connections too | ● | ● | ●● | ● | days–weeks |
| **Low-power sleep** for battery devices | – | ●● | ●● | ● | days |
| **Tamper-proof audit log** (one-way counters for anti-rollback) | – | – | ● | ●● | days; spare board needed (counters wear out) |
| **Certification** (GSMA security accreditation, medical approvals) | ● | ● | ● | ●● | months; needs a company |

●● key need · ● useful · – not needed

## Where we start: robotics and industrial IoT on private 5G
- These customers **already run their own network** (Open5GS, srsRAN) and **issue their own SIMs**: exactly what the provisioning station (Bench 001) does.
- They need the fewest new pieces: SIM contacts, the USIM files, and loading the key into their core.
- Logistics and healthcare come next: they need remote management and certification.

**In one sentence:** *Every robot, tracker and meter trusts a SIM nobody can inspect. Open SIM makes that trust checkable, starting with factories that already run their own private 5G.*

See also: [integrations.md](integrations.md) (what is proven with Osmocom today) and the README's "What this means for 4G and 5G".
