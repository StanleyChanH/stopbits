# Security policy

## Supported versions

| Version  | Supported           |
| -------- | ------------------- |
| `main`   | ✅                  |
| releases | latest release only |

StopBits is a static web app with no server. Fixes ship as soon as `main` deploys to GitHub
Pages, so there is nothing to backport.

## What matters here

- **Serial data is local.** The app has no backend and makes no network requests of its own
  (the only outbound links are to GitHub for documentation). Any code path that sends captured
  bytes or settings off-device is a security bug.
- **Imported files are untrusted.** The only files the app opens are ones you pick yourself:
  preset JSON, validated and rebuilt field by field by `src/lib/presets.ts` before it reaches
  the pipeline, and **Send file**, whose bytes go straight to the port and nowhere else.
- **Regular expressions run on your machine.** The Regex protocol runs on the worker thread and
  the terminal filter on the main thread; a pathological pattern can stall that thread. Only
  your own tab is affected, but treat a preset or pattern from someone else like any shared
  config file.
- **Web Serial permission is yours.** The app only opens a port after a click and the browser's
  own picker; it never requests a port on load, and never writes to the port unless you press
  Send or a dashboard control.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting: **Security → Report a vulnerability** on
the repository page. You will get an acknowledgement within a few days and a fix or a
timetable within a week for anything exploitable.

Please do not open a public issue for an exploitable problem. If private reporting is
unavailable to you, open a minimal issue asking for a private channel and a maintainer will
respond.
