# Baochip (dabao) Development Workflow

---

## 1. How the board works

The board is always in one of two modes.

|                    | **Bootloader mode** (loading)                   | **Run mode** (working)                |
| ------------------ | ----------------------------------------------- | ------------------------------------- |
| What it does       | Accepts new code                                | Runs Xous and your app                |
| Shows up in Finder | Yes, as the **BAOCHIP** drive                   | No (the drive disappears)             |
| Serial port        | `/dev/cu.usbmodemCVLDN71`                       | `/dev/cu.usbmodemCVLDN73`             |
| Console prompt     | Bootloader commands (`boot`, `uf2`, `reset`, …) | Your app's `[console]` prompt         |
| How you get here   | Use your board's bootloader-entry method        | Type `boot` in the bootloader console |

**Key rule:** you can only put new code on the chip in **bootloader mode**, and you can only use your app in **run mode**.

---

## 2. One-time setup

- [x] Stable Rust installed (`rustup default stable`)
- [x] Baochip VS Code extension installed
- [x] Hardware target: `dabao`
- [x] Build mode: `out-of-tree`
- [x] Bootloader mode serial port: `/dev/cu.usbmodemCVLDN71`
- [x] Run mode serial port: `/dev/cu.usbmodemCVLDN73`
- [x] Baochip location: `/Volumes/BAOCHIP`
- [x] App created: `baochip`
- [x] Loader and Xous kernel flashed to the board

> The port names are specific to this board and this Mac. If they change (another board, another USB port), run `ls /dev/cu.*` and update them in the Baochip sidebar under **Setup**.

---

## 3. The everyday loop

Repeat these steps every time you change your code.

### Step 1: Edit

Change your code (for example `src/shell.rs`) and save it (`⌘S`).

### Step 2: Build

In the Baochip sidebar, click **Build (cargo build)**.

- Success: the Terminal ends with no red `error` lines and creates `apps.uf2`.
- Failure: red `error` lines point to a file and line number. Fix them and build again.
- Yellow `warning` lines are fine and don't block the build.

### Step 3: Enter bootloader mode

Put the board into bootloader mode. The **BAOCHIP** drive appears in Finder.

### Step 4: Flash your app

In the VS Code Terminal (inside the project folder), run:

```bash
cp -X apps.uf2 /Volumes/BAOCHIP/
```

`-X` skips macOS file metadata that the board's drive can't store. Without it, `cp` fails.

### Step 5: Boot

1. Click **Monitor**. It connects to the bootloader port (`…CVLDN71`).
2. Type `boot` and press **Enter**. Echo is off, so the letters may not show.
3. The monitor reports "port disconnected". **This is normal**: the board is restarting into run mode.

### Step 6: Use your app

1. Wait about 5 seconds.
2. Click **Monitor** again. It connects to the run port (`…CVLDN73`).
3. You'll see the `[console]` prompt. Type commands to your app, for example:
   ```
   echo hello
   ```
4. Press `Ctrl+C` to close the monitor.

---

## 4. Quick reference

### Commands

| Task                                  | Command                            |
| ------------------------------------- | ---------------------------------- |
| List serial ports                     | `ls /dev/cu.*`                     |
| Flash your app                        | `cp -X apps.uf2 /Volumes/BAOCHIP/` |
| Check that the board drive is mounted | `ls /Volumes/BAOCHIP`              |
| Clean build files                     | Sidebar → **Clean (cargo clean)**  |

### Sidebar buttons

| Button                             | What it does                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------- |
| **Build (cargo build)**            | Compiles your code into `apps.uf2`                                               |
| **Flash device**                   | Copies the firmware to the board (currently fails on macOS, see Troubleshooting) |
| **Monitor**                        | Opens the serial console to the board                                            |
| **Build · Flash · Boot · Monitor** | All of the above in one click                                                    |
| **Build · Flash · Boot**           | Same, without opening the monitor                                                |
| **Clean (cargo clean)**            | Deletes build output so the next build starts fresh                              |

### Bootloader console commands

`altboot`, `audit`, `boot`, `boardtype`, `bootwait`, `echo`, `idmode`, `ifr`, `localecho`, `lockdown`, `paranoid`, `reset`, `self_destruct`, `skipping`, `uf2`

The one you need day to day is **`boot`**. Avoid **`self_destruct`** and **`lockdown`** unless you know exactly what they do.

### App console commands (from the template)

`echo`, `ver`, `trng`, `i2cdetect`, `test`, `usb`, `ws2812`, `touch`

---

## 5. Troubleshooting

| Problem                                                             | What it means                                               | Fix                                                        |
| ------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| **BAOCHIP** drive is missing in Finder                              | The board is in run mode                                    | Normal. Enter bootloader mode when you need to flash.      |
| `Flash failed: EISDIR: illegal operation on a directory`            | The extension's copy step fails on macOS                    | Flash manually with `cp -X apps.uf2 /Volumes/BAOCHIP/`     |
| `could not copy extended attributes … Attribute not found`          | You ran `cp` without `-X`                                   | Use `cp -X`                                                |
| `Command not recognized` with a list including `boot`, `uf2`        | You're in the bootloader console, not your app              | Type `boot` and press Enter                                |
| `Serial read errors – port may be disconnecting` right after `boot` | The board restarted into run mode                           | Normal. Click **Monitor** again.                           |
| `Run mode serial port … is not present`                             | The board is in bootloader mode, or the port name changed   | Run `ls /dev/cu.*` and update **Set run mode serial port** |
| Monitor connects but shows nothing                                  | The app printed before you connected                        | Press **Enter** once                                       |
| Red `error[...]` lines during build                                 | Your code doesn't compile                                   | Read the file and line shown, fix, rebuild                 |
| `error[E0133]: call to unsafe function`                             | Calling an `unsafe` Xous function outside an `unsafe` block | Wrap the call: `unsafe { ... }`                            |

---

## 6. Project hygiene

- Keep a `.gitignore` in the project root that ignores `target/`, `*.uf2`, `.DS_Store` and `.vscode/settings.json`.
- **Commit** `Cargo.lock` so builds stay repeatable.
- Commit after each working change, so you can always go back to code that ran on the board.

---

## 7. Learn more

Links in the Baochip sidebar under **Documentation**:

- Coder's Guide to the Baochip 1x
- The Xous Operating System
- Documentation for Baochip-1x SoC

Report extension bugs (like the macOS flash failure) from the **Welcome to Baochip** page → **Report an issue**.
