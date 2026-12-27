# CRT Sim 桌面版（macOS / Windows）

把浏览器扩展里的 CRT 引擎搬到桌面：给**整块屏幕、屏幕上的一个区域，或任意一个程序窗口**实时加上扫描线、荧光罩、辉光、弧度、LUT 和输入信号模拟。参数、预设和浏览器扩展完全一样（同一份 `presets.js` / `crt-engine.js` / 设置面板）。

## 两种用法

| 模式 | 做什么 | 适合 | 平台 |
|---|---|---|---|
| **全屏叠加 / 区域叠加** | 在一块屏幕（或其中一个可拖动的区域）上盖一层“玻璃”：它实时捕获下面的画面并显示 CRT 版本，鼠标键盘会**穿透**到下面的程序。 | 全屏游戏、模拟器、看视频、整个桌面 | Windows 10 2004+ ✅；macOS 14 及更早 ✅；macOS 15+ ⚠（见下文） |
| **窗口捕获** | 只捕获一个程序窗口，在单独的“CRT · 窗口名”窗口里显示。可设置置顶 + 点击穿透，把它盖在原窗口上直接玩。 | 模拟器、单个程序 | 全平台 ✅ |

### macOS 15（Sequoia）及更新版本的限制
全屏 / 区域叠加依赖“把叠加窗口排除在屏幕捕获之外”。Windows 用的是 `WDA_EXCLUDEFROMCAPTURE`，一直有效；macOS 以前用 `NSWindowSharingNone`，但从 macOS 15 起 ScreenCaptureKit 不再遵守它，Apple 也表示目前没有公开 API 可以做到。所以在 macOS 15+ 上，叠加层可能会把自己也捕获进去，出现无限嵌套的画面。遇到时请改用**窗口捕获**模式（控制台里也会提示）。

## 安装

从 [Releases](https://github.com/14Cire/crt-sim/releases/latest) 下载对应的文件：

| 系统 | 文件 |
|---|---|
| Mac，Apple 芯片（M1 及以后） | `CRT-Sim-1.0.0-mac-arm64.dmg` |
| Mac，Intel | `CRT-Sim-1.0.0-mac-x64.dmg` |
| Windows 10 2004 及更新，64 位 | `CRT-Sim-1.0.0-win-x64-setup.exe` |

**macOS**
1. 打开 dmg，把 CRT Sim 拖进「应用程序」。
2. 程序只做了 ad-hoc 签名，没有苹果公证，第一次打开会提示无法验证。到「系统设置 → 隐私与安全性」，在“安全性”一栏点 **仍要打开**。也可以在终端里去掉隔离标记：
   ```sh
   xattr -dr com.apple.quarantine "/Applications/CRT Sim.app"
   ```
3. 在「系统设置 → 隐私与安全性 → 录屏与系统录音」里允许 CRT Sim，然后退出再打开。每个版本的签名都不一样，升级以后要把列表里旧的那条删掉，重新允许一次。

**Windows**：安装包没有数字签名，SmartScreen 提示“已保护你的电脑”时，点 **更多信息 → 仍要运行**。

每个文件旁边有同名的 `.sha256`，可以核对下载是否完整。安装包由 GitHub 的机器从本仓库的源码打出来，过程见 [`.github/workflows/desktop.yml`](../.github/workflows/desktop.yml)。

## 使用

1. 打开后出现**控制台**。左边选来源：“屏幕”或“窗口”（双击缩略图直接开始）。
2. 点 **全屏叠加** / **区域叠加** / **在 CRT 窗口中显示**。
3. 右边是和浏览器扩展相同的设置面板：显示器预设、输入信号（行频 / 带宽，与扫描线数联动）、扫描线、荧光罩、辉光、色彩 / LUT。改动实时生效。
4. 关掉控制台后程序留在**托盘 / 菜单栏**里继续运行；从托盘可以重新打开控制台或退出。

| 快捷键（全局） | Windows | macOS |
|---|---|---|
| 显示 / 隐藏所有 CRT 画面 | `Ctrl+Alt+C` | `⌘⌥C` |
| 编辑叠加区域（拖动 / 拉伸）· 切换窗口的点击穿透 | `Ctrl+Alt+E` | `⌘⌥E` |
| 停止全部 | `Ctrl+Alt+X` | `⌘⌥X` |

小提示：
- **区域叠加**：按 `Ctrl+Alt+E`（`⌘⌥E`）进入编辑，拖动 / 拉伸绿色虚线框，按 `Esc` 完成；区域会按屏幕记住。
- **窗口捕获 + 点击穿透**：先把 CRT 窗口拖到原窗口上方对齐，再打开“点击穿透”，之后的点击会作用到原窗口；按快捷键可以随时关掉穿透。
- 低分辨率模拟器窗口（高度 ≤ 600 像素）可以在“捕获画面”里开启“低分辨率源使用原生线数”，扫描线会和源的真实行数一一对应。
- 程序请求捕获时会要求不包含鼠标指针（`cursor: 'never'`），你看到的是系统真实的指针。如果某个系统版本仍把指针捕获进画面，会多出一个延迟一两帧的 CRT 指针，属于已知情况。
- 屏幕捕获会带来大约 1–2 帧的延迟，对节奏要求极高的游戏建议用模拟器自带的着色器。

## 从源码运行 / 打包

需要 Node.js 18+。
```sh
cd desktop
npm install
npm run sync            # 从上一级目录同步共享的引擎、预设、面板和 LUT（仓库里已同步，改过引擎后再运行）
npm start               # 运行
npm run test-pattern    # 用内置测试图案运行（不需要屏幕录制权限）
npm run dist:mac        # 在 Mac 上：生成 dmg（arm64 + x64，ad-hoc 签名）
npm run dist:win        # 在 Windows 上：生成安装包
```

在 GitHub 上发布一个 Release，安装包会自动打好、挂上去。

## 文件

```
main.js              主进程：托盘、全局快捷键、叠加 / 窗口输出、每个输出独立的捕获会话
preload.js           渲染进程与主进程之间的安全桥
renderer/control.*   控制台（来源选择、运行列表、LUT 导入 + 共享设置面板）
renderer/output.*    输出窗口：getDisplayMedia → <video> → CRT 引擎（WebGL2）
shared/              与浏览器扩展共享的 presets.js、crt-engine.js、panel.js/css、luts/
test/harness.js      无屏幕捕获环境下的自动测试（测试图案 + 截图）
```

## 测试情况

每次打包，安装包都会在 GitHub 的机器上真的装一次、开一次，用内置测试图案看 CRT 窗口画不画得出来：

- Mac（Apple 芯片，macOS 26）：能装、能开、画得出来，约 50 帧（虚拟机）。
- Windows Server 2025：能装、能开、画得出来。那台机器没有显卡，用软件画，帧数不作数。
- Mac（Intel，macOS 15）：能装、能开。那台机器没有显卡，CRT 画面这一步没有验到。

真实的屏幕捕获、点击穿透、捕获排除和全局快捷键用的是 Electron 的标准接口，**还没有在真人的电脑上逐项试过**。遇到问题欢迎[提 issue](https://github.com/14Cire/crt-sim/issues)，写清系统版本和具体现象。

许可：代码为 MIT；LUT 不在 MIT 范围内，它们和其他第三方数据的来源见 `CREDITS.md`。
