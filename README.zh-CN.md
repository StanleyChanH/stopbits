<div align="center">

<img src="public/icons/icon.svg" width="88" height="88" alt="StopBits —— 点亮停止位的 UART 帧" />

# StopBits

**面向单片机与传感器的串口示波器、终端和仪表盘——在浏览器里运行，无需安装。**

[![CI](https://github.com/StanleyChanH/stopbits/actions/workflows/ci.yml/badge.svg)](https://github.com/StanleyChanH/stopbits/actions/workflows/ci.yml)
[![在线体验](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-stanleychanh.github.io%2Fstopbits-f5a623?labelColor=0f1214)](https://stanleychanh.github.io/stopbits/)
[![许可证：MIT](https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF%E8%AF%81-MIT-f5a623?labelColor=0f1214)](LICENSE)
[![欢迎 PR](https://img.shields.io/badge/PRs-%E6%AC%A2%E8%BF%8E-f5a623?labelColor=0f1214)](CONTRIBUTING.md)

[English](README.md) · 简体中文

**[▶ 打开应用](https://stanleychanh.github.io/stopbits/)** —— 需要桌面版 Chrome、Edge 或 Firefox 151+。手边没硬件？点**模拟器**。

</div>

![StopBits 示波器界面：内置模拟器的五路通道，侧栏依次为连接、协议、通道与发送面板](docs/scope-zh.png)

## 为什么再造一个串口工具？

大多数串口工具逼你二选一：要么是**终端**（PuTTY、RealTerm、Arduino 串口监视器），要么是**绘图器**（VOFA+、Serial Studio）。而且一旦板子每秒打印几千行以上，很多工具就开始卡顿。

StopBits 吸收了这些工具的长处，再加上浏览器天然带来的那一点：**零安装**。打开一个网址，选端口，看波形——终端就在旁边一个标签页里。

| 源自…                                         | StopBits 的做法                                     |
| --------------------------------------------- | --------------------------------------------------- |
| VOFA+ —— 紧凑的二进制格式与高速绘图           | JustFloat / FireWater 解析器；解析全部在主线程之外  |
| Arduino Serial Plotter —— 零配置 `name:value` | 自动识别，并增加单位、倍率、偏移和双 Y 轴           |
| Teleplot —— `>name:value\|unit=V`             | 固件自带的单位直接成为通道标签                      |
| Serial Studio —— 帧、仪表盘控件、预设         | 帧视图、可回写设备的仪表盘、能以文件分享的预设      |
| 终端工具 —— Hex、时间戳、过滤                 | 文本 / 帧 / Hex 同屏，支持子串或正则过滤与 Δ 时间戳 |
| 台式示波器 —— 刻度网格、CH1–CH4 配色、荧光    | 是仪器面板，不是网页仪表盘——还有 CRT 模式           |

### 设计原则

- **速度就是功能。** 每个字节都在 Web Worker 里解析；UI 只拿到抽稀后的快照。串口洪峰之下页面依然是 60 fps（见[性能](#性能)）。
- **天然有界。** 环形缓冲覆盖旧数据、终端行折叠，没有任何东西随数据流增长。设备发疯也吃不掉你的内存。
- **终端是一等公民。** 即使什么都解析不出来，文本也照常显示——因为 bug 通常是波特率不对，而不是图表的问题。
- **天然私密。** 没有后端、没有埋点、没有网络请求。字节只留在标签页里；设置、预设和成就存在 `localStorage`。
- **一台有点幽默感的仪器。** 有刻度网格和荧光，也有成就、给字节准备的盖革计数器音效，以及 Konami 秘籍。

## 功能

**示波器**

- 多通道，双 Y 轴（A / B），每通道可设倍率、偏移、单位和颜色
- 自动量程、锁定 Y、滚轮缩放、拖动平移、十字光标、导出 PNG
- 最近 4 096 个采样的逐通道统计：当前、最小、最大、均值、σ、速率
- 暂停显示，采集照常进行

**终端**

- 文本、解码帧、Hex 三种视图，同一块画布
- 时间戳：时钟、经过时间，或与上一行的 Δ
- RX / TX / 系统行、自动换行、复制可见行
- 子串或 `/正则/` 过滤，命中高亮
- 抗洪峰：显示跟不上时按计数折叠行——原始字节仍被完整捕获

**仪表盘**

- 任意通道的读数、条形、表盘控件
- 可回写设备的控件——滑块和按钮，模板形如 `kp={v}\n`

**协议**

- 12 个解析器：6 种文本、5 种二进制，外加自定义二进制帧设计器
- 自动识别，实时置信度条、锁定与一键重识别
- 自定义帧：帧头、长度字、类型化字段、6 种校验、帧尾

**连接**

- 任意波特率（常用列表 + 自由输入）、7/8 数据位、校验位、1–2 停止位、硬件流控
- 默认 1 MB 驱动缓冲区（Web Serial 默认只有 255 字节）
- DTR / RTS 开关，CTS / DSR / DCD / RI 读数，Break
- 1200 波特触摸，让 ESP32-S2/S3、RP2040 和 Leonardo 类板卡重启进入 Bootloader
- 端口列表标注 USB 串口芯片（CH340、CP210x、FT232……）

**其他**

- 发送文本（LF / CRLF / CR）、Hex、文件、定时循环、快捷发送、历史记录（↑ / ↓）
- 导出原始字节（`.bin`）、通道数据（`.csv`）、预设（`.json`）
- 内置模拟器，7 种输出格式
- 深色、浅色、CRT 荧光三种主题；中文与 English
- 可安装的 PWA；首次访问后可离线使用
- 10 个成就、盖革计数器数据音效、↑↑↓↓←→←→BA

## 截图

|  仪表盘 —— 读数、条形与表盘控件  | 终端 —— 解码后的维特智能 JY901 帧 |
| :------------------------------: | :-------------------------------: |
| ![仪表盘](docs/dashboard-zh.png) | ![终端帧视图](docs/frames-zh.png) |

|          浅色主题，分屏视图           |        示波器（英文界面）         |
| :-----------------------------------: | :-------------------------------: |
| ![浅色主题分屏](docs/split-light.png) | ![英文示波器界面](docs/scope.png) |

## 快速开始

**在线使用。** 打开 <https://stanleychanh.github.io/stopbits/>，点**连接**，选端口。安装过程到此结束。

**从源码运行。** 需要 Node.js 22.12+ 与 pnpm 11。

```bash
git clone https://github.com/StanleyChanH/stopbits.git
cd stopbits
pnpm install
pnpm dev # http://localhost:5173 —— localhost 属于安全上下文，接真实串口也没问题
```

### 让固件开口

下面任何一种都够了——StopBits 会自动识别格式。

```cpp
// 1. CSV —— 第一行的标签会成为通道名。
Serial.println("adc,temp"); // 在 setup() 里打印一次
Serial.print(analogRead(A0));
Serial.print(',');
Serial.println(readTempC());

// 2. 键值对 —— Arduino 串口绘图器的约定（`temp = 24.5` 也可以）。
Serial.print("temp:"); Serial.print(24.5); Serial.print('\t');
Serial.print("hum:");  Serial.print(61.0); Serial.print('\t');
Serial.println("lux:1320");

// 3. JSON 行 —— 可以嵌套；数值叶子节点成为通道（imu.gyro[0]……）。
Serial.println("{\"temp\":24.5,\"imu\":{\"gyro\":[1.25,-0.5,0.0]}}");
```

```cpp
// 4. JustFloat —— 二进制。每通道 4 字节，单片机不用做格式化。
void plot(float a, float b, float c) {
  float ch[3] = {a, b, c};
  Serial.write((const uint8_t *)ch, sizeof ch);                  // float32，小端
  static const uint8_t tail[4] = {0x00, 0x00, 0x80, 0x7F};       // +inf
  Serial.write(tail, 4);
}
```

## 协议

| 协议                          | 类型   | 自动识别 | 长什么样                                |
| ----------------------------- | ------ | :------: | --------------------------------------- |
| CSV 数值                      | 文本   |    ✓     | `1.2,3.4,5.6`（也支持 `;`、Tab 或空格） |
| FireWater（VOFA+）            | 文本   |    ✓     | `imu:1.2,3.4`                           |
| 键值对（Arduino 串口绘图器）  | 文本   |    ✓     | `temp:24.5 hum:61` 或 `temp = 24.5`     |
| Teleplot                      | 文本   |    ✓     | `>temp:24.5\|unit=C hum:61`             |
| JSON 行                       | 文本   |    ✓     | `{"temp":24.5,"imu":{"gyro":[1,2,3]}}`  |
| 正则表达式                    | 文本   |    —     | 你的表达式；命名分组成为通道            |
| JustFloat（VOFA+）            | 二进制 |    ✓     | `float32 LE × N` + `00 00 80 7F`        |
| 维特智能 JY61 / JY901 / WT901 | 二进制 |    ✓     | `55 51 …` 11 字节数据包，SUM8 校验      |
| 匿名飞控                      | 二进制 |    ✓     | `AA 05 AF …`（V7）与 `AA AA …`（旧版）  |
| 山外上位机                    | 二进制 |    ✓     | `03 FC … FC 03`                         |
| 攀藤 PMS5003 / PMS7003        | 二进制 |    ✓     | `42 4D …` 32 字节帧                     |
| 自定义帧                      | 二进制 |    —     | 帧头 + [长度] + 字段 + [校验] + 帧尾    |

字节级布局、每种格式的固件示例，以及自动识别如何做判断：
**[docs/protocols.md](docs/protocols.md)**（英文）。

## 浏览器支持

StopBits 基于 [Web Serial API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Serial_API)，它要求安全上下文（HTTPS 或 `localhost`）以及用户手势才能打开端口。

| 浏览器                | Windows | macOS   | Linux   | Android               | iOS / iPadOS |
| --------------------- | ------- | ------- | ------- | --------------------- | ------------ |
| Chrome / Edge / Opera | ✅      | ✅      | ✅      | ⚠️ 仅较新版本，未实测 | ❌           |
| Firefox               | ✅ 151+ | ✅ 151+ | ✅ 151+ | ❌                    | ❌           |
| Safari                | ❌      | ❌      | ❌      | —                     | ❌           |

- **Linux：** 当前用户需要端口的写权限——`sudo usermod -aG dialout "$USER"`，然后注销重登（或者写一条 udev 规则）。
- **一个端口只能开在一个地方。** 串口同一时间只能被一个程序打开；先关掉 Arduino IDE 的串口监视器。
- **Firefox** 只在桌面版提供 Web Serial（151 版，2026 年 5 月）。

除了 Web Serial 连接之外的一切——模拟器、所有视图、仪表盘、导入导出——在任何现代浏览器里都能用。

## 快捷键

| 位置         | 按键                  | 作用                          |
| ------------ | --------------------- | ----------------------------- |
| 示波器、终端 | `Space`               | 暂停 / 继续显示（采集不中断） |
| 示波器       | 滚轮 · 拖动 · 双击    | 缩放 · 平移 · 复位            |
| 发送         | `Ctrl`/`⌘` + `Enter`  | 发送                          |
| 发送         | `↑` / `↓`             | 翻阅发送历史                  |
| 发送         | `Esc`                 | 清空输入                      |
| 任意位置     | `↑ ↑ ↓ ↓ ← → ← → B A` | 切换 CRT 模式                 |

## 性能

在开发笔记本上用 `pnpm bench` 于单个 Worker 线程实测——你的机器会有出入；测试套件只对远低于这些数字的下限做断言：

| 负载                                       | 结果           |
| ------------------------------------------ | -------------- |
| 4.1 MB CSV 文本，4 通道，每 33 ms 一次快照 | ≈ 4.5 MB/s     |
| 4 MB JustFloat 二进制，6 通道              | ≈ 12 MB/s      |
| 4 MB 完全没有换行符的数据                  | 扛住；缓冲有界 |
| 8 通道 × 100 000 个采样抽稀到 1920 列      | ≈ 5 ms         |

**它为什么快**

1. 主线程只负责读取数据块，然后把 `ArrayBuffer` 移交（transfer，不拷贝）给 Worker。
2. Worker 拥有一切：原始环形缓冲、行拼装、解析、统计、抽稀。
3. UI 每秒最多收到 30 个快照，而且已按每像素列归并（min / max / first / last）。
4. 画布渲染跑在 `requestAnimationFrame` 里，直接读一个可变的 `live` 对象；React 只看到一个 4 Hz 的低频状态仓。
5. 采样环覆盖写入、终端行折叠——不论采集多久，内存曲线都是平的。

**坦白的局限**

- 实践中瓶颈是 Web Serial 而不是解析器：USB 转串口芯片（CH340、CP210x、FT232）的吞吐远低于上面的数字。
- 浏览器会节流后台标签页。采集在 Worker 里继续，回来时显示自动补上。
- 打开端口会脉冲 DTR，这会复位经典 Arduino 板（Uno / Nano / Mega）。原生 USB 板不受影响。**连接**面板里有“打开时置位 DTR 与 RTS”的开关。
- 同一个 USB 数据块内的采样共享该块的到达时间（主线程的 `performance.now()`）。在数 kHz 速率下这意味着几百微秒的抖动——画图够用，但不是逻辑分析仪。

## 架构

```mermaid
flowchart LR
    MCU[单片机 / 传感器] -->|USB CDC| WS[Web Serial<br/>主线程]
    WS -->|ArrayBuffer<br/>transfer| W
    subgraph W[Worker 线程]
        R[ByteRing<br/>16 MB 原始字节] --> L[LineAssembler] --> P[协议解析器]
        P --> S[SampleRing<br/>每通道 100k]
        S --> D[Decimator<br/>每像素列 min / max]
    end
    D -->|快照 ≤ 30 Hz| C[Canvas 2D<br/>requestAnimationFrame]
    UI[React UI<br/>4 Hz 状态仓] -.->|configure · view · clear| W
    UI <-->|快照| D
```

```
src/
  core/          纯 TypeScript，不碰 DOM——环形缓冲、行拼装、抽稀、统计、校验和
    protocols/   12 个解析器及其测试
  worker/        管线 Worker 及其消息客户端
  transport/     ITransport：WebSerialTransport、DemoTransport（模拟器）
  components/    React 视图——ScopeView、TerminalView、DashboardView、侧栏各面板
  theme/         设计令牌与 CSS（深色 / 浅色 / CRT）
  i18n/          en.ts 是唯一的真源；zh-CN.ts 必须有相同的键
  fun/           成就、盖革计数器音效
```

`ITransport` 接口是为将来的传输方式（TCP/UDP、Tauri 外壳）预留的接缝：管线从来不知道字节从哪里来。

## 路线图

是想法，不是承诺——欢迎[投票或提议](https://github.com/StanleyChanH/stopbits/discussions)：

- 频谱（FFT）与 XY / 李萨如图模式
- 示波器的边沿与电平触发
- 面向 Wi-Fi 板卡的 TCP / UDP / WebSocket 传输
- 用于原生构建的 Tauri 外壳
- Modbus RTU 遥测与更多传感器协议
- 更多语言——欢迎翻译

## 参与贡献

欢迎报 bug、加协议、做翻译、提 PR——见 [CONTRIBUTING.md](CONTRIBUTING.md)（English / 简体中文）。[Issue 模板](https://github.com/StanleyChanH/stopbits/issues/new/choose)会引导你填上让串口 bug 可复现的那些细节。

## 许可证

[MIT](LICENSE) © StopBits Contributors。字体为 [IBM Plex](https://github.com/IBM/plex)（SIL OFL 1.1），本地打包。

## 致谢

- [VOFA+](https://www.vofa.plus/docs/learning) 的 FireWater 与 JustFloat 格式
- Arduino 串口绘图器与 [Teleplot](https://github.com/nesnes/teleplot) 的绘图约定
- [Serial Studio](https://github.com/Serial-Studio/Serial-Studio) 的“帧 + 仪表盘”思路
- 维特智能、匿名飞控 Wiki、山外与攀藤公开的帧格式
- 所有曾在凌晨两点盯着串口监视器眯眼的人
