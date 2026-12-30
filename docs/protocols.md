# Protocol reference

Every parser in StopBits, at the byte level: what the stream has to look like, how frames are
validated, which channels come out, and a firmware snippet that produces the format. If a
stream does not plot, the answer is usually on this page.

- [How data flows](#how-data-flows)
- [Auto-detection](#auto-detection)
- [Text protocols](#text-protocols) — [CSV](#csv), [FireWater](#firewater), [Labeled pairs](#labeled-pairs), [Teleplot](#teleplot), [JSON Lines](#json-lines), [Regular expression](#regular-expression)
- [Binary protocols](#binary-protocols) — [JustFloat](#justfloat), [WitMotion](#witmotion), [ANO](#ano), [ShanWai](#shanwai), [Plantower PMS](#plantower-pms), [Custom frame](#custom-frame)
- [Adding a protocol](#adding-a-protocol)

## How data flows

```
USB chunk ──► ByteRing (16 MB raw, for export) ──► LineAssembler ──► text parsers ──┐
   │                  (hex view mirror)                 (≤ 4096 B/line)              ├─► channels · frames · terminal rows
   └────────────────────────────────────────────────► byte window ──► binary parsers ──┘
```

- **Timestamps** are stamped on the main thread with `performance.now()` when a chunk arrives
  from the operating system. Everything parsed from one chunk shares that timestamp.
- **Text protocols** see complete lines. Lines end at `\n` (a preceding `\r` is removed); a
  line longer than 4096 bytes is cut into 4096-byte rows flagged as truncated. UTF-8 is decoded
  with replacement characters, so garbage never throws.
- **Binary protocols** see the raw byte stream through a bounded window. They search for their
  signature, validate the whole candidate frame, and on any failure drop **one** byte and try
  again — so a parser that joins a stream mid-frame resynchronises within one frame.
- **Terminal output is independent of parsing.** Raw text rows, decoded frames and the hex
  view are produced whether or not anything parses.
- **A channel is a name.** Values that arrive with the same name go to the same channel, up to
  32 channels. A name seen for the first time creates a channel in the order of first appearance.

## Auto-detection

With **Protocol › Auto-detect**, every recognisable parser scores the stream concurrently:

| Rule                     | Value                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| Confidence of a parser   | `ok / (ok + bad)`, counted as 0 until it has 3 good frames                                           |
| Lock immediately         | best confidence ≥ 0.8                                                                                |
| Lock anyway (a decision) | best confidence ≥ 0.5 after 3 s or 4096 lines+bytes                                                  |
| Tie-break                | parser order: CSV, FireWater, Labeled, Teleplot, JSON Lines, JustFloat, WitMotion, ANO, ShanWai, PMS |
| While detecting          | parsers only **score**; nothing is plotted until one is locked                                       |

Scoring only until locked is what keeps near-identical formats (CSV vs. FireWater) from
producing duplicate channels. **Detect again** (the ⟳ button) forgets the verdict and re-scores
from zero — use it after flashing new firmware. A **regular expression** (if a pattern is set)
and your **custom frame** (if configured) take part in the scoring like any other parser.

Select a protocol explicitly to skip detection and commit from the first frame.

## Text protocols

All text protocols accept numbers in the form `123`, `-1.5`, `+2`, `.25`, `1.2e-3`, `1E6`.
Hex (`0x1A`), `NaN` and `inf` are rejected — a line containing one counts as a **bad** line.

### CSV

The simplest format: numbers separated by a delimiter, one frame per line.

```
adc,temp,pressure
512,24.5,1013.2
513,24.6,1013.1
```

| Aspect     | Behaviour                                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| Delimiter  | auto: `,` if present, else `;`, else tab, else runs of whitespace                                                           |
| Header row | a first row whose tokens are all non-numeric labels with no `:` or `=` (`adc,temp`) names the channels; otherwise `ch1…chN` |
| Validation | every token must be numeric; one bad token rejects the line (counts as bad)                                                 |
| Channels   | one per column                                                                                                              |

```cpp
Serial.println("adc,temp");                    // once: the header names the channels
Serial.print(analogRead(A0)); Serial.print(','); Serial.println(readTempC());
```

### FireWater

[VOFA+](https://www.vofa.plus/docs/learning/dataengines/firewater)'s text format: CSV with an
optional text prefix. The prefix is dropped.

```
imu:1.2,3.4,5.6
imu:1.3,3.5,5.7
```

A prefix is text before the first `:` that is shorter than 32 characters and contains no
digits — so a timestamp like `12:30:05,1.5` is not mistaken for one. Channels are `ch1…chN`.

```cpp
printf("imu:%f,%f,%f\n", ax, ay, az);
```

### Labeled pairs

The Arduino Serial Plotter convention: `name:value` or `name = value`, separated by commas,
semicolons or whitespace. A line is accepted only if it consists **entirely** of such pairs.

```
temp:24.5	hum:61	lux:1320
temp = 24.6, hum = 61, lux = 1310
```

Channels take their names from the pairs; a `|unit=V` suffix (Teleplot style) is honoured.
Lines starting with `>` are left to the Teleplot parser.

```cpp
Serial.print("temp:"); Serial.print(t); Serial.print('\t');
Serial.print("hum:");  Serial.println(h);
```

### Teleplot

[Teleplot](https://github.com/nesnes/teleplot)'s format is Labeled pairs with a mandatory `>`
prefix, so it can share a line with ordinary `printf` output.

```
>temp:24.5|unit=C hum:61|unit=%
```

### JSON Lines

One JSON object (or array of numbers) per line. Every numeric leaf becomes a channel, named by
its path; nested objects are joined with `.` and array elements suffixed with `[i]`. Nesting
deeper than 6 levels is ignored; non-numeric leaves are ignored. Invalid JSON counts as bad.

```
{"temp":24.5,"imu":{"gyro":[1.25,-0.5,0.0],"ok":true}
→ temp, imu.gyro[0], imu.gyro[1], imu.gyro[2]
```

### Regular expression

You supply the pattern; it is tested against each line. Capture groups become channels:
**named** groups use their names, otherwise groups are `ch1…chN`, and a pattern with no groups
yields `ch1` from the whole match. Every captured value must be numeric.

```
pattern:  T=(?<temp>[+-]?\d+\.?\d*)\s+H=(?<hum>\d+)
line:     T=24.5 H=61        → temp=24.5, hum=61
```

## Binary protocols

Binary frames are shown decoded in the terminal's **Frames** view and never as text.

### JustFloat

[VOFA+](https://www.vofa.plus/docs/learning/dataengines/justfloat)'s binary format: N
little-endian IEEE-754 `float32` values followed by the 4-byte tail `00 00 80 7F` (+∞). There is
no header, length or checksum — the tail is the only delimiter, and the channel count is
inferred from the bytes in front of it (up to 64).

```
float32 LE × N | 00 00 80 7F
```

| Aspect     | Behaviour                                                                              |
| ---------- | -------------------------------------------------------------------------------------- |
| Validation | the bytes before a tail must be a non-zero multiple of 4, ≤ 64 floats; otherwise bad   |
| Resync     | anything between the last good frame and a tail that is not a multiple of 4 is garbage |
| Channels   | `ch1…chN`                                                                              |

```cpp
void plot(float a, float b, float c) {
  float ch[3] = {a, b, c};
  Serial.write((const uint8_t *)ch, sizeof ch);              // float32, little-endian
  static const uint8_t tail[4] = {0x00, 0x00, 0x80, 0x7F};   // +inf
  Serial.write(tail, 4);
}
```

### WitMotion

WitMotion JY61 / JY901 / WT901 inertial modules (and the many MPU6050 boards that emulate
them). 11-byte packets at 8N1:

```
0x55 | TYPE | D0 D1 D2 D3 D4 D5 D6 D7 | SUM8
```

`SUM8` is the low byte of the sum of the first 10 bytes. `TYPE` selects the payload:

| TYPE  | Payload (little-endian) | Channels                            | Scale          |
| ----- | ----------------------- | ----------------------------------- | -------------- |
| 0x50  | date/time               | — (frame only)                      | —              |
| 0x51  | int16 × 3               | `acc.x` `acc.y` `acc.z` [g]         | / 32768 × 16   |
| 0x52  | int16 × 3               | `gyro.x` `gyro.y` `gyro.z` [°/s]    | / 32768 × 2000 |
| 0x53  | int16 × 3               | `roll` `pitch` `yaw` [°]            | / 32768 × 180  |
| 0x54  | int16 × 3               | `mag.x` `mag.y` `mag.z` (raw)       | —              |
| 0x59  | float32 × 4             | `quat.w` `quat.x` `quat.y` `quat.z` | —              |
| other | —                       | — (frame `WIT type:0xNN`)           | —              |

Bytes before a `0x55` are treated as noise (not an error). A wrong `SUM8` counts as bad and
the parser advances one byte.

### ANO

The 匿名飞控 (ANO) upper-computer protocol. Two generations share the lead byte `0xAA`:

```
V7:      AA 05 AF | FUNC | LEN | DATA[LEN] | SUM8 | ADD16 (LE)
Legacy:  AA AA    | TYPE | LEN | DATA[LEN] | SUM8
```

- `LEN` ≤ 240, otherwise the candidate is bad.
- `SUM8` = low byte of the sum of every byte from the header through `DATA`.
- `ADD16` (V7 only) = Σ(i × byte[i]) over the same range, low 16 bits, little-endian.

| Frame                        | Decoded channels                           |
| ---------------------------- | ------------------------------------------ |
| V7 `FUNC=0x01`, LEN ≥ 6      | `roll` `pitch` `yaw` [°] — int16 LE × 0.01 |
| V7 `FUNC=0xF1…0xFA`          | int16 LE run → `f<N>.u<K>`                 |
| Legacy `TYPE=0x01`, LEN ≥ 6  | `roll` `pitch` `yaw` [°] — int16 BE × 0.01 |
| Legacy `TYPE=0x02`, LEN ≥ 12 | `acc.x/y/z`, `gyro.x/y/z` — int16 BE       |
| anything else                | frame only, with the payload as hex        |

```cpp
// V7 attitude frame (FUNC 0x01): roll, pitch, yaw in centi-degrees.
uint8_t f[] = {0xAA, 0x05, 0xAF, 0x01, 6, lo(roll), hi(roll), lo(pitch), hi(pitch), lo(yaw), hi(yaw)};
uint8_t sum = 0, add = 0;                       // then append SUM8, ADD16 lo, ADD16 hi
```

### ShanWai

The 山外 smart-car frame. No length field and no checksum: the channel count is whatever fits
between the two markers.

```
03 FC | int16 BE × N | FC 03
```

N must be ≥ 1; an odd number of payload bytes counts as bad. Channels are `ch1…chN`. A
`FC 03` inside the data can end a frame early — a property of the protocol, not of the parser.

### Plantower PMS

PMS5003 / PMS7003 particulate sensors: 32 bytes at 9600 8N1, about once per second.

```
42 4D | TLEN (u16 BE) | DATA… | VERSION | ERROR | CHECK (u16 BE)
```

- `TLEN` counts everything after itself: data + version + error + checksum. 28 for the
  PMS5003/7003 (12 data words), 20 for the PMS3003 (8 data words). Anything else is bad.
- `CHECK` is the sum of all preceding bytes.

| Words (PMS5003) | Channel                                                  | Unit   |
| --------------- | -------------------------------------------------------- | ------ |
| 1–3             | `pm1.0` `pm2.5` `pm10`                                   | µg/m³  |
| 4–6             | `pm1.0_atm` `pm2.5_atm` `pm10_atm`                       | µg/m³  |
| 7–12            | `pm0.3` `pm0.5` `pm1.0_cnt` `pm2.5_cnt` `pm5` `pm10_cnt` | #/0.1L |

### Custom frame

Design your own binary frame in the **Protocol › Custom frame** panel:

```
HEADER | [LEN] | FIELD… | [CHECKSUM] | TRAILER
```

| Part     | Options                                                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Header   | any number of bytes, hex (`AA 55`). The parser searches for it; an empty header disables the parser.                                              |
| Length   | none (fixed layout) · 1 or 2 bytes · little/big endian · counts payload bytes or the whole frame                                                  |
| Fields   | any number, each `u8 i8 u16le u16be i16le i16be u32le u32be i32le i32be f32le f32be`, with ×scale and unit                                        |
| Checksum | none · `sum8` · `xor8` · `sum16` · `crc16-modbus` · `crc16-ccitt` (false) · `crc16-xmodem`; little/big endian; covers from the header or after it |
| Trailer  | any number of bytes, hex, placed after the checksum                                                                                               |

Validation order is header → length → trailer → checksum; any failure drops one byte and
resynchronises. The payload may be up to 2048 bytes. If fields are declared, their total size
must match the length word; if no fields are declared, frames are shown raw (hex) with no
channels.

```cpp
// Default layout: AA 55 | LEN=12 | f32le × 3 | sum8 over all preceding bytes
uint8_t f[17] = {0xAA, 0x55, 12};
memcpy(f + 3, (float[]){a, b, c}, 12);
uint8_t s = 0; for (int i = 0; i < 15; i++) s += f[i];
f[16] = s;
Serial.write(f, 17);
```

## Adding a protocol

Parsers live in [`src/core/protocols/`](../src/core/protocols) and implement one of two
interfaces from `types.ts`:

```ts
interface TextProtocol {
  id: string
  ok: number // frames accepted
  bad: number // frames that looked like this protocol but failed validation
  feedLine(line: string, sink: ParseSink): boolean
  reset(): void
}
interface BinaryProtocol {
  id: string
  ok: number
  bad: number
  feedBytes(bytes: Uint8Array, sink: ParseSink): void
  reset(): void
}
```

A parser reports through the `ParseSink` given to it:

- `sink.samples(names, values, units?)` — one value per channel, arrays aligned
- `sink.frame(text)` — a human-readable decode for the Frames view
- keep `ok` / `bad` accurate — they drive auto-detection

Binary parsers should keep their state in a `ByteWindow` (from `util.ts`), feed it with
`w.feed(bytes, drain)` (which calls `drain` in window-sized pieces so a large read cannot
overflow it), keep partial headers with `w.keepHeaderSuffix([...])`, and advance by one byte on
any validation failure.

Then:

1. Register the id in `src/core/protocols/index.ts` — `ProtocolId`, `PROTOCOL_IDS`,
   `createProtocol`, `DETECTABLE` (if it has an unambiguous signature) and `isBinary`.
2. Add `proto.<id>.name` and `proto.<id>.desc` to **both** `src/i18n/en.ts` and `zh-CN.ts`.
3. Add tests next to the parser (`*.test.ts`), including a frame split across two `feedBytes`
   calls and a corrupted frame followed by a good one.
4. Document it here, with a hex capture from a real device.

For a `regex`-like protocol the pattern is the same, but the parser is created with a user
configuration object (`ProtocolConfig`) in `createProtocol`.
