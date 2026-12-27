# CRT Sim — 显像管模拟器（浏览器扩展 + JS 库）

**直接试用：** https://14cire.github.io/crt-sim/ （用电脑上的 Chrome 或 Edge 打开效果最完整）

给**任意网页**加上 CRT 显像管效果：扫描线、荧光罩（荫栅 / 槽罩 / 荫罩）、辉光与光晕、球面弧度、圆角暗角、LUT 与荧光粉色域，并内置 26 个按真实资料调校的显示器预设（Sony BVM/PVM、Trinitron、JVC、Commodore 1084S、NEC XM29plus、单色绿屏/琥珀屏……）。

- **整页模式**：效果叠加在整个网页上，网页照常滚动、点击、输入。
- **视频/画布模式**：用 WebGL2 着色器（移植自公有领域的 crt-lottes）直接处理 `<video>` 和 `<canvas>` 的像素，适合网页模拟器和复古游戏视频。
- 同一套引擎也可以作为普通 JS 库嵌进你自己的网站。

另有**桌面版**（macOS / Windows），可以给整块屏幕、屏幕区域或任意程序窗口加同样的效果：

**下载桌面版：** [Mac（Apple 芯片）](https://github.com/14Cire/crt-sim/releases/download/v1.0.0/CRT-Sim-1.0.0-mac-arm64.dmg) · [Mac（Intel）](https://github.com/14Cire/crt-sim/releases/download/v1.0.0/CRT-Sim-1.0.0-mac-x64.dmg) · [Windows](https://github.com/14Cire/crt-sim/releases/download/v1.0.0/CRT-Sim-1.0.0-win-x64-setup.exe) · [全部版本](https://github.com/14Cire/crt-sim/releases)

安装包没有苹果公证和微软的数字签名，第一次打开会被系统拦一下，放行办法和用法见 [`desktop/README.md`](desktop/README.md)。

所有数值都标了出处，见 [`CREDITS.md`](CREDITS.md)，扩展里也可以在“出处与许可”页面查看。

---

## 安装

### Chrome / Edge / Brave（推荐，效果最完整）
1. 点仓库页面右上的 **Code → Download ZIP**，下载后解压。
2. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启右上角 **开发者模式**。
3. 点 **加载已解压的扩展程序**，选择解压出来的文件夹（里面直接能看到 `manifest.json` 的那一层）。
4. 刷新已经打开的网页，点工具栏上的 CRT 图标即可开关。

### Firefox（121+）
1. 打开 `about:debugging#/runtime/this-firefox` → **临时载入附加组件** → 选择 `manifest.json`。
2. Firefox 下整页模式会自动走**兼容渲染**：有扫描线、荧光罩、色彩 / LUT、暗角，但没有辉光和弧度（原因见下文“技术说明”）。视频 / 画布模式用的是标准 WebGL2，理论上完全可用。
3. 说明：本扩展只在 Chrome 中实际测试过；Firefox 的清单和兼容渲染路径按规范编写但未实测，遇到问题请优先使用 Chrome / Edge，也欢迎[提 issue](https://github.com/14Cire/crt-sim/issues)。

---

## 使用

- **弹出窗口**：开关当前网站、选预设、调常用参数。
- **快捷键** `Alt + Shift + C`：在当前网站开关（可在 `chrome://extensions/shortcuts` 修改）。
- **完整设置页**（弹窗右上角 ⚙）：全部参数、导入自定义 LUT、管理网站、导入导出 JSON、打开测试页。
- 参数改动会**实时同步**到所有已启用的标签页。
- 双击参数名可把这一项恢复成预设值；橙色圆点表示它已偏离预设。
- 勾选“切换预设时保留输入信号 / 线数”和“保留画面比例”后，换显示器时不会覆盖你自己设的信号、接口、线数和比例。
- 选了真机不支持的行频（比如给 PVM-20M4 输入 31 kHz VGA）时，信息框会提示该显示器在实机上无法同步。

### 主要参数

| 分组 | 参数 | 说明 |
|---|---|---|
| 画面 | 画面比例 | 铺满 / 4:3 / 5:4 / 3:2 / 16:9 / 8:7 / 1:1。非铺满时四周加黑边，可选“让网页重排进画面”。 |
| | 水平 / 垂直弧度 | 即 crt-lottes 的 `warpX` / `warpY`。 |
| | 圆角、暗角 | 在弯曲后的坐标里计算，跟着弧度走。 |
| 输入信号 | 信号制式 | 240p / 480i（NTSC）、288p / 576i（PAL）、350 线 MDA、384p 中分辨率、480p VGA、600p、768p、1080i。 |
| | 扫描线数跟随输入信号 | 开启后：线数 =（行频 ÷ 场频 − 场消隐行数）×（隔行 ? 2 : 1）。在“扫描线”里拖线数会反推行频，两边始终一致。 |
| | 行频 / 场频 / 隔行 | 可以自由调；改了任意一项，制式会变成“自定义”。隔行时可选逐场交替显示（真实的隔行闪烁）。 |
| | 接口 / 视频带宽（相当于“码率”） | RGB / 色差（不限）、S 端子、复合（PAL / NTSC 梳状 / 普通电视陷波）。亮度带宽决定水平清晰度（面板会换算成 TVL），色度带宽决定颜色渗色。 |
| 扫描线 | 线数 | 画面高度内的扫描线条数。与输入信号联动时由信号决定（标 ⛓）。 |
| | 光束宽度 | 映射为 Lottes 的 `hardScan`（0.7 ≈ −8）。 |
| | 亮部光束变宽 | 越亮的行光束越粗，扫描线缝隙被“填满”。 |
| | 水平锐度（聚焦） | 显像管自身的聚焦，映射为 `hardPix`；信号带宽造成的模糊在“输入信号”里调。 |
| 荧光罩 | 类型 | 荫栅（特丽珑）、槽罩、荫罩（点状），以及 crt-lottes 的 3 种原版图案。 |
| | TVL / 固定点距 | 点距 ≈ 画面高度（物理像素）÷ TVL，与 Sony Megatron 的换算一致；也可以直接指定像素。 |
| | 荧光罩强度 | 1.0 = Lottes 默认的 maskDark 0.5 / maskLight 1.5。 |
| 辉光 | 辉光 / 光晕 | 短距辉光（单位：扫描线）+ 长距光晕（单位：画面高度）。 |
| 色彩 | LUT | 内置 7 个 RetroArch 显示器 LUT，也可以导入 `.cube` 或 RetroArch 条带 PNG。 |
| | 荧光粉色域 / 白点 | SMPTE-C、EBU、P22-J、P22 80/90 年代、RPTV、NTSC 1953、单色 P1/P3/P4；D65、9300K+27MPCD 等。 |
| | CRT Gamma、亮度、对比度、饱和度、噪点、闪烁 | |
| 视频/画布 | 处理 video / canvas、原生线数、比例、过扫描 | |

### 内置预设

**广播 / 专业**：Sony BVM-D20F1 · Sony PVM-20M4 · Sony PVM-20L4 · Sony PVM-1910 · Sony PVM-2730 · JVC TM-H1950CG · Kurozumi PVM 校色
**家用电视**：Sony Trinitron · 日版家用显像管（NTSC-J）· JVC D-Series AV-36D501 · Toshiba Microfilter · B&O MX8000 · AEG CTV 4800 VT（PAL）
**电脑显示器**：Commodore 1084S · NEC XM29plus · ViewSonic A90f+ · Mitsubishi Diamond Pro 750SB · NEC MultiSync FE990
**街机**：crt-lottes 街机 · Sega Virtua Fighter 机台 · Sammy Atomiswave 机台
**单色**：绿色 P1 · 琥珀 P3 · 白色 P4
**通用**：轻度扫描线（适合阅读）· 重度复古

---

## 在自己的网站里使用（JS 库）

```html
<script src="src/presets.js"></script>
<script src="src/crt-engine.js"></script>
<script>
  // 预设 + 覆盖参数
  CRTSim.enable(
    { preset: 'sony-pvm-20m4', overrides: { lines: 240, aspect: '4:3', mode: 'both' } },
    { lutBase: 'luts/' }          // LUT .bin 文件所在目录（只在用到 LUT 时需要）
  );
  // CRTSim.disable();
</script>
```

需要更细的控制时，直接用 `Engine`：

```js
const engine = new CRTSim.Engine({
  zIndex: 1000,                    // 想让自己的 UI 盖在效果上面时调低
  renderer: 'auto',                // 'backdrop' | 'compat'
  lutLoader: async id => CRTSim.decodeBinLut(await (await fetch('luts/' + CRTSimData.LUTS[id].file)).arrayBuffer())
});
engine.update(CRTSimData.resolveSettings({ preset: 'commodore-1084s' }));
// engine.destroy();
```

其他导出：`CRTSim.parseCube(text)`、`CRTSim.parseLutImage(imageData)`、`CRTSim.buildColour(settings)`、`CRTSim.makeMaskTile(type, pitch, strength)`、`CRTSimData.PRESETS` 等。`demo/demo.html` 是完整示例（需要通过 http 打开，例如 `python3 -m http.server`）。

---

## 技术说明

**整页模式**在视口上叠了几层固定定位、不接收鼠标事件的图层：

1. **A 层** `backdrop-filter: url(#svg)`：色彩（亮度对比度 → LUT 近似 → CRT gamma → 荧光粉矩阵）和光束模糊；子元素是一张 1 像素宽的扫描线画布（半透明黑，按物理像素精确对齐）。
2. **B 层** `backdrop-filter: url(#svg)`：亮部光束变宽、辉光、光晕、荧光罩亮度补偿，以及用 `feDisplacementMap` 做的弧度（按 Lottes `Warp()` 生成位移图）。
3. **M 层**：荧光罩，`mix-blend-mode: multiply`。
4. **F / N 层**：圆角、暗角、闪烁和噪点。

这种做法不改动网页本身的 DOM 和布局（只有在选了画面比例并开启“重排”时才会给 `<html>` 设宽度），所以固定定位的导航栏、iframe 等都正常。SVG 滤镜不能执行 3D LUT，所以整页模式用“3×4 矩阵 + 每通道曲线”最小二乘拟合 LUT（XM29plus LUT 的平均误差约 0.04）；视频/画布模式则用 3D 纹理精确查表。

`backdrop-filter` 引用 SVG 滤镜目前只有 Chromium 系浏览器支持，其他浏览器自动退回兼容渲染（把色彩滤镜挂在 `<html>` 上，扫描线和荧光罩照常叠加）。

**视频/画布模式**在每个 `<video>`/`<canvas>` 后面插入一个同尺寸的 WebGL2 画布：
1. 把源画面盒式降采样到“虚拟分辨率”（线数 × 比例；低分辨率模拟器画布直接用原生分辨率）；
2. 模拟信号通路：转到 YIQ，按亮度 / 色度带宽分别做水平高斯滤波，再做色彩处理（LUT、gamma、荧光粉矩阵），输出线性光；
3. 在虚拟分辨率下做可分离高斯模糊，生成光晕；
4. 主着色器移植自 crt-lottes：3 行高斯光束 + 水平高斯滤波 + bloom + 弧度 + 荧光罩贴图 + 圆角暗角；隔行信号按场只画奇数行或偶数行，每 1/场频 秒交替。

**输入信号模块**：整页模式里，色度渗色是 A 层 SVG 滤镜开头的一段 YIQ 处理（只对 I/Q 做水平模糊），亮度带宽并入光束的水平模糊；隔行时扫描线按“场”的间距画，并以场频交替平移一行。换算公式和数据出处见 `CREDITS.md` 第 4 节。

### 已知限制
- 带 DRM 的视频（Netflix 等）和没有 CORS 的跨域视频浏览器不允许读取像素，会自动跳过（整页模式仍可用）。
- 视频元素本身全屏时（不是播放器容器全屏）无法叠加 WebGL 画布。
- 页面严格的 CSP 禁止 `data:` 图片时，弧度会自动关闭，其他效果不受影响。
- 后打开、位于 top layer 的网页弹窗（`<dialog>`、全屏元素）会显示在效果层上方。
- 整页效果每一帧都要处理整个视口，4K 屏幕或核显上如果卡顿，把“画质”调到“均衡”或“流畅”。
- 开启“减少动态效果”（prefers-reduced-motion）时，噪点抖动、闪烁和逐场交替会自动停用（隔行信号改为两场叠加的静态显示）。

---

## 目录结构

```
manifest.json          扩展清单（MV3，Chrome / Edge / Firefox）
background.js          快捷键、首次安装默认值
src/presets.js         预设、荧光粉色域、白点、LUT 目录（每个预设都附出处）
src/crt-engine.js      引擎：色彩数学、LUT 拟合、荧光罩图案、整页渲染、WebGL 渲染
src/content.js         内容脚本：读取设置 → 驱动引擎
ui/                    弹出窗口、设置页、共享面板组件、出处页
luts/                  由 RetroArch LUT 转换的 .bin（CLUT 头 + N³ RGB）
demo/demo.html         测试页 / 库用法示例（`index.html` 会跳到这里）
desktop/               桌面版（Electron）
tools/                 LUT 转换脚本、出处页生成脚本
```

许可：代码为 MIT（见 `LICENSE`）。`luts/` 里的色彩表来自 RetroArch 社区，不在 MIT 范围内，说明见 [`luts/README.md`](luts/README.md)；其他第三方数据的来源见 `CREDITS.md`。
