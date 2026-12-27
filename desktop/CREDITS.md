# 出处与许可 · Credits & Sources

CRT Sim 的**代码全部为原创**（MIT 许可，见 `LICENSE`），只有下面列出的**算法、数值数据和 LUT 图像**来自第三方。每个显示器预设在界面里也会单独列出自己的数据出处（预设卡片 →“数据出处”）。

参考版本：`libretro/slang-shaders` master，提交 `02bf134555c4595bd6b69be89feaff923da83754`（2026-11-20）。

---

## 1. 着色器算法

### crt-lottes — Timothy Lottes（公有领域）
- 文件：[`crt/shaders/crt-lottes.slang`](https://github.com/libretro/slang-shaders/blob/master/crt/shaders/crt-lottes.slang)
- 原文声明：*“PUBLIC DOMAIN CRT STYLED SCAN-LINE SHADER by Timothy Lottes”*
- 用在哪里：“视频/画布”模式的 WebGL 片元着色器（`src/crt-engine.js` 里的 `FS_CRT`）把它移植成 GLSL ES 3.0，包括 `Fetch / Dist / Gaus / Horz3 / Horz5 / Horz7 / Tri / Bloom / Warp`，以及 4 种荧光罩（压缩电视、荫栅、拉伸 VGA、VGA）。我在此基础上加了：按亮度逐通道改变光束宽度、扫描线强度混合、远距光晕、圆角/暗角、3D LUT 和荧光粉色域。
- 整页模式的扫描线剖面、弧度（`Warp`）和 `crt-lottes 街机` 预设的默认值（hardScan −8、hardPix −3、warpX 0.031、warpY 0.041、maskDark 0.5、maskLight 1.5、shadowMask 3、bloom 0.15）也取自这里。

## 2. 显示器预设参数

### Sony Megatron Colour Video Monitor — MajorPainTheCactus
- 目录：[`hdr/`](https://github.com/libretro/slang-shaders/tree/master/hdr)，预设 [`hdr/sony_megatron_v1_presets/*-sdr.slangp`](https://github.com/libretro/slang-shaders/tree/master/hdr/sony_megatron_v1_presets)
- 采用的数据：
  - 各显示器预设的 `hcrt_crt_screen_type`（荫栅 / 荫罩 / 槽罩）、`hcrt_crt_resolution`（300/600/800/1000 TVL 档）、`hcrt_colour_system`（NTSC-J = D93 白点）、`hcrt_brightness`、`hcrt_saturation`。涉及的预设：Sony PVM-20L4、PVM-1910、PVM-2730，JVC TM-H1950CG，JVC D-Series AV-36D501，Toshiba Microfilter，Bang & Olufsen MX8000，AEG CTV 4800 VT，Sega Virtua Fighter，Sammy Atomiswave，ViewSonic A90f+。
  - `hdr/shaders/include/sony_megatron_v1.h` 中各分辨率 / TVL 对应的荧光罩尺寸表，据此得出“点距 ≈ 画面高度（物理像素）÷ TVL”的换算，以及 2/3/4 像素点距时的子像素排列（MG、RGB、RGBX）。
- 换算说明：Megatron 的亮度、饱和度是它自己的曲线参数，本项目做了近似换算（亮度 ×0.2，饱和度 1 + 0.5×值），并非逐像素一致。
- 许可：这些文件没有许可证头；本项目只引用了数值参数和图案定义，没有复制代码。

### crt-royale 预设 — TroggleMonkey（crt-royale，GPL-2.0）/ Kurozumi / hunterk
- [`presets/crt-royale-kurozumi.slangp`](https://github.com/libretro/slang-shaders/blob/master/presets/crt-royale-kurozumi.slangp)：荫栅、`beam_min_sigma 0.02` / `beam_max_sigma 0.16`、`halation_weight 0.0037`、`diffusion_weight 0.0011`、`crt_gamma 2.4` → “Kurozumi PVM 校色”预设。
- [`presets/crt-royale-xm29plus.slangp`](https://github.com/libretro/slang-shaders/blob/master/presets/crt-royale-xm29plus.slangp)：槽罩（`mask_type 1`）、`mask_triad_size_desired 3`、`beam_max_sigma 0.25`、`bloom_excess 0.335`、`diffusion_weight 0.075`、平面几何 → “NEC XM29plus”预设。
- 只用作参数参考，没有使用 crt-royale 的代码。

### 显示器规格
| 显示器 | 采用的数据 | 来源 |
|---|---|---|
| Sony BVM-D20F1 | 900 TVL | [crtdatabase.com](https://crtdatabase.com/crts/sony/sony-bvm-d20f1u) |
| Sony BVM D 系列 | SMPTE-C 标准荧光粉 | [Sony BVM D-Series brochure（archive.org）](https://archive.org/download/bvm_dseries/bvm_dseries.pdf) |
| Sony PVM-20M4 | 800 TV lines、荫栅间距 0.31 mm、SMPTE-C 荧光粉 | [Sony 产品目录（crtdatabase.com 托管）](https://crtdatabase.com/crts/sony/sony-pvm-20s1wu/brochure.pdf)、[crtdatabase.com](https://crtdatabase.com/crts/sony/sony-pvm-20m4u) |
| Sony PVM-20L4 | 800 TVL（4:3）/ 600 TVL（16:9）、0.31 mm | [consolemods.org](https://consolemods.org/wiki/CRT:PVM-20L4) |
| Commodore 1084S | 槽状三元组点距 0.42 mm、15625 Hz、可视 13 寸 | [Big Book of Amiga Hardware](https://bigbookofamigahardware.com/bboah/product.aspx?id=850)、[crtdatabase.com](https://crtdatabase.com/crts/commodore/commodore-1084s-p) |

1084S 的 `tvl≈450` 是按可视高度约 198 mm ÷ 0.42 mm 推算的。

## 3. 色彩数据

### Grade — Dogway（José Linares，GPL-2.0-or-later）
- 文件：[`misc/shaders/grade.slang`](https://github.com/libretro/slang-shaders/blob/master/misc/shaders/grade.slang)
- 采用的数值（CIE 1931 xy 色度坐标，属于事实性数据，未使用代码）：
  - SMPTE-C（SMPTE RP 145 / 170M）：R .630/.340，G .310/.595，B .155/.070
  - EBU Tech.3213（PAL 470BG）：R .640/.330，G .290/.600，B .150/.060
  - P22-J（日本家用 CRT）：R .625/.350，G .280/.605，B .152/.062
  - P22 80 年代：R .6470/.3430，G .2820/.6200，B .1472/.0642
  - P22 90 年代：R .6661/.3329，G .3134/.6310，B .1472/.0642
  - RPTV：R .640/.335，G .341/.586，B .150/.070
  - NTSC-J 白点 9300K+27MPCD：x .281，y .311
  - 各制式的默认组合（PAL = 470BG + D65；NTSC-U = SMPTE-C + D65；NTSC-J = P22-J + 9300K+27MPCD）

### UCF CAP5725 色度坐标表
- [Chromaticity Coordinates of Various Phosphors](https://www.cs.ucf.edu/courses/cap5725/spring2003/Chromaticity.htm)：NTSC 1953 原色与 Illuminant C、KDS VS19 与 NEC MultiSync C400 的 P22 实测原色。

### 单色荧光粉
- [Curt Palme — CRT Phosphor Research](https://curtpalme.com/forum_archived/crt_phosphor_research_20090315.pdf)：P1 发光峰值 525 nm、P3 602 nm。
- [Wikipedia — Monochrome monitor](https://en.wikipedia.org/wiki/Monochrome_monitor)：P1 绿、P3 琥珀、P4 白。
- 显示用的 sRGB 色调（P1 `#33ff33`、P3 `#ffb000`、P4 `#e9efff`）是按峰值波长取的近似值。

### 标准公式
- XYZ → 线性 sRGB 矩阵与 sRGB 传递函数：IEC 61966-2-1。
- 色温 → xy：CIE 日光轨迹公式（CIE 15）。

## 4. 输入信号（行频 / 场频 / 视频带宽）

“输入信号”模块用下面两条关系把**信号时序**和**扫描线数、水平清晰度**联动起来：

- 可见线数 =（行频 ÷ 场频 − 场消隐时间 × 行频）×（隔行 ? 2 : 1）
- 水平可分辨像素 = 2 × 带宽（MHz）× 有效行时间（µs）；TVL = 像素 × 3/4（4:3 画面）

第二条换算可以和文献对上：NTSC 有效行约 52.7 µs，换算下来约 79 线/MHz，与 US 4630099 中“约 80 线/MHz、多数接收机约 3 MHz ≈ 240 线”的说法一致；4.2 MHz 则对应约 332 TVL。

| 数据 | 采用的数值 | 来源 |
|---|---|---|
| NTSC 每场行数 | 15.75 kHz ÷ 60 Hz = 262.5 行 | [Columbia CSEE4840 Video](https://www.cs.columbia.edu/~sedwards/classes/2016/4840-spring/video.pdf) |
| NTSC 有效行时间 | 52.7 µs | [UCSB ECE160 Lecture 5](https://courses.ece.ucsb.edu/ECE160/160_S11PMMS/ECE160Lecture5.pdf) |
| 各制式标称视频带宽、PAL 行消隐 | M/NTSC 4.2 MHz，B/G 5 MHz，I 5.5 MHz；行消隐 12 µs | [ITU-R BT.470-5](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.470-5-199802-S!!PDF-E.pdf) |
| NTSC 色度带宽 | I 信号 1.3 MHz，Q 信号 0.4 MHz | [SMPTE EG 27-2004](https://pub.smpte.org/doc/eg27/20041108-pub/eg0027-2004_stable2010.pdf) |
| 普通电视的亮度带宽 | 约 3 MHz ≈ 240 线；约 80 线/MHz | [US 4630099](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4630099) |
| 普通电视的色度带宽 | 许多接收机色度解调仅约 1 MHz | [US 4622578](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4622578) |
| VGA 640×480 | 25.175 MHz，31.469 kHz，59.94 Hz，每行 800 像素、每场 525 行 | [Columbia CSEE4840 Video](https://www.cs.columbia.edu/~sedwards/classes/2016/4840-spring/video.pdf) |
| VGA 消隐 | 有效行 25.422 µs，场消隐 1.430 ms（45 行） | [Linux viafb 文档](https://docs.kernel.org/next/fb/viafb.html) |
| SVGA 800×600@60 | 40 MHz，每行 1056 像素 | [Altium VGA 时序表](https://techdocs.altium.com/display/FPGA/32-bit+VGA+Controllers+-+Timing+Information) |
| SVGA / XGA 行频 | SVGA 37.8 kHz，XGA 48.5 kHz / 65 MHz | [Columbia CSEE4840 Video (2006)](https://www.cs.columbia.edu/%7Esedwards/classes/2006/4840/video.pdf) |
| 中分辨率街机 | Sega Model 1：496×384，24 kHz，逐行；中分辨率时序 25.00 kHz / 60 Hz，有效 32.0 µs、15.4 ms | [Sega Retro — Model 1](https://segaretro.org/Model_1)、[Museum of the Game](https://arcade-museum.com/monitor.html) |
| IBM MDA | 720×350，18.432 kHz，50 Hz | [Wikipedia — IBM MDA](https://en.wikipedia.org/wiki/IBM_Monochrome_Display_Adapter) |
| 1080i | 每帧 1125 行，33.75 kHz，每行 2200 / 有效 1920 | SMPTE ST 274（[Wikipedia — 1080i](https://en.wikipedia.org/wiki/1080i)） |
| 显示器支持的行频 | BVM-D20F1：15–45 kHz；PVM-20M4：15 kHz；Commodore 1084 系列：15.75 kHz | [BVM-D20F1U 说明书](https://www.manualsdir.com/manuals/147478/sony-bvm-d20f1u.html?page=10)、[crtdatabase.com](https://crtdatabase.com/crts/sony/sony-pvm-20m4u)、[Big Book of Amiga Hardware](https://bigbookofamigahardware.com/bboah/product.aspx?id=850) |

几点说明：
- 每个制式的“场消隐时间”和“有效行比例”是按上表的总行数 / 有效行数反推出来的（例如 PAL 312.5 − 288 = 24.5 行 → 1.568 ms），保证选择制式时线数和标准完全一致。
- S 端子 5 MHz 亮度带宽是经验值（S 端子亮度不经过陷波滤波，取 PAL B/G 的标称值作参考）。
- “复合视频”只模拟了带宽造成的亮度模糊和色度渗色，没有模拟点爬行（dot crawl）和彩虹纹等串扰。

## 5. LUT 图像

来自 [`reshade/shaders/LUT/`](https://github.com/libretro/slang-shaders/tree/master/reshade/shaders/LUT)，用 `tools/convert_luts.py` 转换成 `luts/*.bin`。转换时按 `LUT.slang` 的条带排列读取（像素 x = b·N + r，y = g），64³ 的 Kurozumi LUT 三线性重采样到 33³，其余保持 32³。

| 本项目文件 | 原文件 | 作者 / 加入记录 |
|---|---|---|
| `nec-xm29plus.bin` | `NEC_XM29plus_capture.png` | torridgristle；hunterk 于 2018-12-04 加入（提交 `f8459caa`，“add some shaders and LUTs from torridgristle and crt-royale-xm29 preset”） |
| `sony-trinitron-std50.bin` | `Sony_Trinitron_Std_50_no_gamma.png` | 同上 |
| `mitsubishi-dp750sb-9300k.bin` | `Mitsubishi_Diamond_Pro_750SB_9300K.png` | 同上 |
| `nec-fe990-9300k.bin` | `NEC_MultiSync_FE990_9300K.png` | 同上 |
| `kurozumi-d93-rec601.bin` | `Kurozumi_64_D93_Rec601.png` | 用于 crt-royale-kurozumi；hunterk 于 2019-09-25 加入（提交 `4ca30e98`） |
| `kurozumi-d65-rec601.bin` | `Kurozumi_64_D65_Rec601.png` | 同上 |
| `kurozumi-d65-ebu.bin` | `Kurozumi_64_D65_EBU.png` | 同上 |

许可说明：slang-shaders 仓库没有统一的顶层许可证，这些 LUT 图像本身也没有单独标注许可（torridgristle 在同一仓库中的着色器声明为 *public domain*）。本项目按“注明出处、非商业分发”的方式附带它们；**如需商业分发，请先自行向原作者确认授权**，或删除 `luts/` 目录（引擎在没有 LUT 时照常工作）。

---

感谢 libretro / RetroArch 社区多年来公开分享的 CRT 研究成果。
