# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-30

First public release.

### Added

- **Web Serial transport** — any baud rate, 7/8 data bits, parity, stop bits, hardware flow
  control, 1 MB driver buffer, modem-line readout and toggles (DTR, RTS, CTS, DSR, DCD, RI),
  Break, and a 1200-baud touch to enter the bootloader on ESP32-S2/S3, RP2040 and
  Leonardo-class boards. Port picker names the USB-serial chip.
- **12 protocol parsers** with confidence-scored auto-detection: CSV, FireWater, labeled pairs,
  Teleplot, JSON Lines, regular expression, JustFloat, WitMotion JY61/JY901, ANO (V7 and
  legacy), ShanWai, Plantower PMS, and a custom binary frame designer with six checksums.
- **Worker-thread pipeline** — 16 MB raw ring, 100 000 samples per channel, rolling statistics,
  min/max decimation per pixel column, snapshots at up to 30 Hz; every buffer bounded.
- **Scope** — dual Y axes, zoom and pan, crosshair, per-channel statistics, PNG export, pause
  while capture continues.
- **Terminal** — text, decoded frames and hex views; clock / elapsed / Δ timestamps; RX, TX
  and system rows; substring or regex filter; flood-safe row folding.
- **Dashboard** — readout, bar and gauge widgets, plus sliders and buttons that write back to
  the device.
- **Send** — text, hex, files, repeat timer, quick-send macros, input history.
- **Presets** — save connection and protocol settings by name; share them as JSON files
  (validated on import).
- **Export** — raw bytes (`.bin`), channel data (`.csv`), presets (`.json`).
- **Simulator** with seven output formats, for evaluating without hardware.
- **Themes** — dark, light and CRT phosphor; **languages** — English and 简体中文.
- **PWA** — installable, offline after the first visit.
- **Fun** — ten achievements, a Geiger-counter data sound, and a Konami code.
- **CI** — format, lint, typecheck, tests and build on every push; automatic GitHub Pages
  deployment from `main`.

[0.1.0]: https://github.com/StanleyChanH/stopbits/releases/tag/v0.1.0
