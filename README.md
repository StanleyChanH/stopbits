<div align="center">

<img src="public/icons/icon.svg" width="88" height="88" alt="StopBits — a UART frame with the stop bit lit" />

# StopBits

**A serial oscilloscope, terminal and dashboard for microcontrollers and sensors — in your browser, nothing to install.**

[![CI](https://github.com/StanleyChanH/stopbits/actions/workflows/ci.yml/badge.svg)](https://github.com/StanleyChanH/stopbits/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/live%20demo-stanleychanh.github.io%2Fstopbits-f5a623?labelColor=0f1214)](https://stanleychanh.github.io/stopbits/)
[![License: MIT](https://img.shields.io/badge/license-MIT-f5a623?labelColor=0f1214)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-f5a623?labelColor=0f1214)](CONTRIBUTING.md)

English · [简体中文](README.zh-CN.md)

**[▶ Open the app](https://stanleychanh.github.io/stopbits/)** — desktop Chrome, Edge or Firefox 151+. No hardware? Press **Simulator**.

</div>

![StopBits scope view: five channels from the built-in simulator, with the side panel showing connection, protocol, channels and send controls](docs/scope.png)

## Why another serial tool?

Most serial tools make you choose: a **terminal** (PuTTY, RealTerm, the Arduino monitor) or a **plotter** (VOFA+, Serial Studio). Many of them also struggle the moment a board prints faster than a few thousand lines per second.

StopBits borrows the best ideas from those tools and adds the one thing a browser gives you for free: **zero installation**. Open a URL, pick a port, see the waveform — and the terminal is one tab away.

| Learned from…                                              | What StopBits does with it                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| VOFA+ — compact binary formats and fast plotting           | JustFloat / FireWater parsers; all parsing off the main thread                      |
| Arduino Serial Plotter — zero-config `name:value`          | Auto-detected, plus units, scale, offset and dual Y axes                            |
| Teleplot — `>name:value\|unit=V`                           | Units sent by the firmware label the channel                                        |
| Serial Studio — frames, dashboard widgets, presets         | Frame view, dashboard with write-back controls, presets you can share as a file     |
| Terminal tools — hex, timestamps, filtering                | Text / frames / hex in one view, with substring or regex filters and Δ-t timestamps |
| Bench oscilloscopes — graticule, CH1–CH4 colours, phosphor | An instrument panel, not a web dashboard — including a CRT mode                     |

### Design principles

- **Speed is a feature.** Every byte is parsed in a Web Worker; the UI only ever sees decimated snapshots. The page stays at 60 fps while the port floods (see [Performance](#performance)).
- **Bounded by construction.** Rings overwrite, terminal rows fold, nothing grows with the stream. A misbehaving device cannot eat your RAM.
- **The terminal is a first-class view.** Text always renders, even when nothing parses — because the bug is usually a wrong baud rate, not a chart problem.
- **Private by construction.** No backend, no telemetry, no network calls. Bytes stay in the tab; settings, presets and achievements live in `localStorage`.
- **An instrument with a sense of humour.** Graticule and phosphor — and achievements, a Geiger-counter data sound and a Konami code.

## Features

**Scope**

- Multi-channel, dual Y axes (A / B), per-channel scale, offset, unit and colour
- Autoscale, Y-lock, wheel zoom, drag pan, crosshair, PNG export
- Per-channel statistics over the last 4 096 samples: current, min, max, mean, σ, rate
- Pause the display while capture keeps running

**Terminal**

- Text, decoded-frame and hex views in one canvas
- Timestamps: wall clock, elapsed, or Δ since the previous line
- RX / TX / system rows, wrap, copy visible lines
- Filter by substring or `/regex/`, with highlights
- Flood-safe: rows fold with a counter when the display cannot keep up — raw bytes are still captured

**Dashboard**

- Readout, bar and gauge widgets for any channel
- Controls that write back to the device — sliders and buttons with templates like `kp={v}\n`

**Protocols**

- 12 parsers: 6 text, 5 binary, plus a custom binary frame designer
- Auto-detect with live confidence scores, lock-in and one-click re-detect
- Custom frames: header, length field, typed fields, 6 checksums, trailer

**Connection**

- Any baud rate (standard list + free entry), 7/8 data bits, parity, 1–2 stop bits, hardware flow control
- 1 MB driver buffer by default (the Web Serial default is 255 bytes)
- DTR / RTS toggles, CTS / DSR / DCD / RI readout, Break
- 1200-baud touch to reboot ESP32-S2/S3, RP2040 and Leonardo-class boards into their bootloader
- Port picker that names the USB-serial chip (CH340, CP210x, FT232, …)

**Everything else**

- Send text (LF / CRLF / CR), hex, files, repeat timers, quick-send macros, history (↑ / ↓)
- Export raw bytes (`.bin`), channel data (`.csv`), presets (`.json`)
- Built-in simulator with 7 output formats
- Dark, light and CRT-phosphor themes; English and 简体中文
- Installable PWA; works offline after the first visit
- 10 achievements, Geiger-counter data sound, ↑↑↓↓←→←→BA

## Screenshots

| Dashboard — readouts with live statistics and write-back controls | Terminal — decoded WitMotion frames (Chinese UI) |
| :---------------------------------------------------------------: | :----------------------------------------------: |
|               ![Dashboard view](docs/dashboard.png)               |   ![Terminal frames view](docs/frames-zh.png)    |

|             Light theme, split view             | Dashboard widgets — readout, bar and gauge (Chinese UI) |
| :---------------------------------------------: | :-----------------------------------------------------: |
| ![Light theme split view](docs/split-light.png) |       ![Dashboard widgets](docs/dashboard-zh.png)       |

## Quick start

**Online.** Open <https://stanleychanh.github.io/stopbits/>, click **Connect**, pick the port. That is the whole installation.

**From source.** Needs Node.js 22.12+ and pnpm 11.

```bash
git clone https://github.com/StanleyChanH/stopbits.git
cd stopbits
pnpm install
pnpm dev # http://localhost:5173 — localhost counts as a secure context, so real ports work
```

### Make your firmware speak

Any of these is enough — StopBits recognises the format automatically.

```cpp
// 1. CSV — the first row of labels names the channels.
Serial.println("adc,temp"); // once, in setup()
Serial.print(analogRead(A0));
Serial.print(',');
Serial.println(readTempC());

// 2. Labeled pairs — the Arduino Serial Plotter convention (`temp = 24.5` works too).
Serial.print("temp:"); Serial.print(24.5); Serial.print('\t');
Serial.print("hum:");  Serial.print(61.0); Serial.print('\t');
Serial.println("lux:1320");

// 3. JSON Lines — nested is fine; numeric leaves become channels (imu.gyro[0], …).
Serial.println("{\"temp\":24.5,\"imu\":{\"gyro\":[1.25,-0.5,0.0]}}");
```

```cpp
// 4. JustFloat — binary. Four bytes per channel, no formatting on the MCU.
void plot(float a, float b, float c) {
  float ch[3] = {a, b, c};
  Serial.write((const uint8_t *)ch, sizeof ch);                  // float32, little-endian
  static const uint8_t tail[4] = {0x00, 0x00, 0x80, 0x7F};       // +inf
  Serial.write(tail, 4);
}
```

## Protocols

| Protocol                               | Type  | Auto-detect | Looks like                                        |
| -------------------------------------- | ----- | :---------: | ------------------------------------------------- |
| CSV numbers                            | text  |      ✓      | `1.2,3.4,5.6` (also `;`, tab or spaces)           |
| FireWater (VOFA+)                      | text  |      ✓      | `imu:1.2,3.4`                                     |
| Labeled pairs (Arduino Serial Plotter) | text  |      ✓      | `temp:24.5 hum:61` or `temp = 24.5`               |
| Teleplot                               | text  |      ✓      | `>temp:24.5\|unit=C hum:61`                       |
| JSON Lines                             | text  |      ✓      | `{"temp":24.5,"imu":{"gyro":[1,2,3]}}`            |
| Regular expression                     | text  |      —      | your pattern; named groups become channels        |
| JustFloat (VOFA+)                      | bytes |      ✓      | `float32 LE × N` + `00 00 80 7F`                  |
| WitMotion JY61 / JY901 / WT901         | bytes |      ✓      | `55 51 …` 11-byte packets with SUM8               |
| ANO flight controller (匿名飞控)       | bytes |      ✓      | `AA 05 AF …` (V7) and `AA AA …` (legacy)          |
| ShanWai smart car (山外)               | bytes |      ✓      | `03 FC … FC 03`                                   |
| Plantower PMS5003 / PMS7003            | bytes |      ✓      | `42 4D …` 32-byte frames                          |
| Custom frame                           | bytes |      —      | header + [length] + fields + [checksum] + trailer |

Byte-level layouts, firmware snippets for every format, and how auto-detection decides:
**[docs/protocols.md](docs/protocols.md)**.

## Browser support

StopBits is built on the [Web Serial API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API), which needs a secure context (HTTPS or `localhost`) and a user gesture to open a port.

| Browser               | Windows | macOS   | Linux   | Android                         | iOS / iPadOS |
| --------------------- | ------- | ------- | ------- | ------------------------------- | ------------ |
| Chrome / Edge / Opera | ✅      | ✅      | ✅      | ⚠️ recent builds only; untested | ❌           |
| Firefox               | ✅ 151+ | ✅ 151+ | ✅ 151+ | ❌                              | ❌           |
| Safari                | ❌      | ❌      | ❌      | —                               | ❌           |

- **Linux:** your user needs write access to the port — `sudo usermod -aG dialout "$USER"`, then log out and back in (or add a udev rule).
- **One tab per port.** A serial port can be open in only one place at a time; close the Arduino IDE's serial monitor first.
- **Firefox** ships Web Serial on desktop only (version 151, May 2026).

Everything except the Web Serial connection — the simulator, all views, the dashboard, import and export — works in any modern browser.

## Keyboard shortcuts

| Where           | Keys                        | Action                                       |
| --------------- | --------------------------- | -------------------------------------------- |
| Scope, Terminal | `Space`                     | Pause / resume the display (capture goes on) |
| Scope           | Wheel · drag · double-click | Zoom · pan · reset                           |
| Send            | `Ctrl`/`⌘` + `Enter`        | Send                                         |
| Send            | `↑` / `↓`                   | Browse send history                          |
| Send            | `Esc`                       | Clear the input                              |
| Anywhere        | `↑ ↑ ↓ ↓ ← → ← → B A`       | Toggle CRT mode                              |

## Performance

Measured with `pnpm bench` on one worker thread of a development laptop — your machine will differ, and the suite only enforces floors well below these numbers:

| Workload                                                     | Result            |
| ------------------------------------------------------------ | ----------------- |
| 4.1 MB of CSV text, 4 channels, snapshot every 33 ms         | ≈ 4.5 MB/s        |
| 4 MB of JustFloat binary, 6 channels                         | ≈ 12 MB/s         |
| 4 MB with no line terminator at all                          | survives; bounded |
| Decimating 8 channels × 100 000 samples down to 1920 columns | ≈ 5 ms            |

**How it stays fast**

1. The main thread only reads chunks and hands the `ArrayBuffer`s to a Worker — transferred, not copied.
2. The worker owns everything: raw ring, line assembly, parsing, statistics, decimation.
3. The UI receives at most 30 snapshots per second, already reduced to one bucket per pixel column (min / max / first / last).
4. Canvas rendering runs in `requestAnimationFrame` and reads a mutable `live` object; React only sees a 4 Hz store of low-frequency state.
5. Sample rings overwrite and terminal rows fold, so memory is flat however long the capture runs.

**Honest caveats**

- In practice Web Serial is the ceiling, not the parser: USB-CDC bridges (CH340, CP210x, FT232) top out well below the numbers above.
- Browsers throttle background tabs. Capture continues in the worker; the display catches up when you come back.
- Opening a port pulses DTR, which resets classic Arduino boards (Uno / Nano / Mega). Native-USB boards are not affected. The **Connection** panel has a switch for DTR/RTS-on-open.
- All samples within one USB chunk share the chunk's arrival time (`performance.now()` on the main thread). At multi-kHz rates that is a few hundred microseconds of jitter — fine for plotting, not a logic analyser.

## Architecture

```mermaid
flowchart LR
    MCU[MCU / sensor] -->|USB CDC| WS[Web Serial<br/>main thread]
    WS -->|ArrayBuffer<br/>transferred| W
    subgraph W[Worker thread]
        R[ByteRing<br/>16 MB raw] --> L[LineAssembler] --> P[Protocol parsers]
        P --> S[SampleRing<br/>100k per channel]
        S --> D[Decimator<br/>min / max per pixel column]
    end
    D -->|snapshot ≤ 30 Hz| C[Canvas 2D<br/>requestAnimationFrame]
    UI[React UI<br/>4 Hz store] -.->|configure · view · clear| W
    UI <-->|snapshots| D
```

```
src/
  core/          pure TypeScript, no DOM — rings, line assembler, decimator, statistics, checksums
    protocols/   the 12 parsers and their tests
  worker/        the pipeline worker and its message client
  transport/     ITransport: WebSerialTransport, DemoTransport (the simulator)
  components/    React views — ScopeView, TerminalView, DashboardView, side-panel sections
  theme/         design tokens and CSS (dark / light / CRT)
  i18n/          en.ts is the source of truth; zh-CN.ts must have the same keys
  fun/           achievements, Geiger-counter sound
```

The `ITransport` interface is the seam for future transports (TCP/UDP, a Tauri shell): the pipeline never knows where bytes come from.

## Roadmap

Ideas, not promises — [vote or propose](https://github.com/StanleyChanH/stopbits/discussions):

- Spectrum (FFT) and XY / Lissajous modes
- Edge and level triggering on the scope
- TCP / UDP / WebSocket transports for Wi-Fi boards
- A Tauri shell for a native build
- Modbus RTU telemetry and more sensor protocols
- More locales — translations are welcome

## Contributing

Bug reports, protocol additions, translations and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) (English / 简体中文). The [issue templates](https://github.com/StanleyChanH/stopbits/issues/new/choose) ask for the details that make serial bugs reproducible.

## License

[MIT](LICENSE) © StopBits Contributors. Fonts are [IBM Plex](https://github.com/IBM/plex) (SIL OFL 1.1), bundled locally.

## Acknowledgements

- [VOFA+](https://www.vofa.plus/docs/learning) for the FireWater and JustFloat formats
- Arduino Serial Plotter and [Teleplot](https://github.com/nesnes/teleplot) for their plotting conventions
- [Serial Studio](https://github.com/Serial-Studio/Serial-Studio) for the frames-and-dashboard approach
- WitMotion, the ANO (匿名飞控) wiki, 山外 and Plantower for publishing their frame layouts
- Everyone who has ever squinted at a serial monitor at 2 a.m.
