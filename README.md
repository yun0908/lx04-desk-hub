# LX04 Desk Hub

把闲置的 **小米小爱触屏音箱（LX04，4 英寸 800×480）** 改造成一块 **曜石黑深色美学（Obsidian Dark Silk）+ 小米 YU7 天际屏光影歌词** 的高颜值 AI 桌面副屏。

跨平台支持 **macOS & Windows**，**零第三方 npm 依赖**（纯 Node.js 18+ 原生模块 + 纯 HTML/CSS/JS），支持 **USB 一线直连（彻底免疫切换 Wi-Fi / 热点）** 与 **无线 Wi-Fi 双模式**，内置 **键鼠联动自动亮屏 / 定时硬件息屏**、**防退回原厂桌面看门狗** 与 **永久屏蔽小米静默 A/B OTA**。

---

## 实机界面预览（LX04 800×480 真机直出截图）

> 以下均为运行在小米小爱触屏音箱 LX04（Android 8.1 / WebView 138）上直接 `adb screencap` 截取的真实画面，已彻底隐藏 WallPanel 悬浮球并开启时钟/音乐页沉浸无顶栏模式。

### 小米 YU7 天际屏全景歌词舞台 × Kawarp WebGL 流体光影
<p align="center">
  <img src="docs/screenshots/music-kawarp.png" alt="音乐全景歌词舞台（Kawarp WebGL 流体光影）" width="760" />
</p>

### 3D 机械翻页时钟 · AI 工作台 · 精密仪表盘番茄钟
| 3D 机械分瓣翻页时钟（自动隐身顶栏） | Antigravity 运行态（顶部微光流光束 + 星猫娘） |
| :---: | :---: |
| ![3D 机械翻页时钟](docs/screenshots/clock-flip3d.png) | ![Antigravity 工作台](docs/screenshots/antigravity-working.png) |
| **Codex 专属页（曜石黑玻璃 + 祖母绿暗丝绸）** | **Braun / Apple Watch 精密圆弧番茄钟** |
| ![Codex 工作台](docs/screenshots/codex-dark.png) | ![精密圆弧番茄钟](docs/screenshots/pomodoro-dial.png) |

---

## 核心特性

### 1. 小米 YU7 天际屏风格歌词舞台 & Kawarp WebGL 流体背景
- **Kawarp 5-Pass WebGL1 流体着彩引擎**：移植开源 [better-lyrics/kawarp](https://github.com/better-lyrics/kawarp)（MIT），实时从当前播放的专辑封面提取色调，经过 **Tint 着色 → 8-Pass Kawase 模糊 → 1.1s 切歌平滑过渡 → 2-Octave Simplex 域扭曲 → 暗角防色带抖动** 渲染出流动极光背景；专为 LX04（MT8167 / PowerVR GE8300）调优为 `256×154` 离屏画布 + `16fps` 节流，切离音乐页自动停帧 0 功耗。
- **三层全景歌词舞台**：
  - 底层全屏流体光影 + 中层左右三轨防重叠漂浮歌词回声（错峰渐显、零高开销模糊） + 顶层 GPU `translate3d` 丝滑纵向滚轮主歌词（无遮挡半透明色块、自动字号阶梯、支持网易云 `tlyric` 双语译文）；
  - 播放 4.5 秒无操作自动隐身顶部导航栏，轻触屏幕任意位置呼出顶栏与切歌控制胶囊。
- **免 OAuth 全自动同步歌词**：
  - **macOS** 通过 AppleScript、**Windows** 通过原生 SMTC 实时读取曲目/封面/进度与切歌控制；
  - 内置 `/api/artwork` 跨域封面 LRU 缓存代理 + `LRCLIB` 精确/模糊搜索 + 网易云双语歌词兜底缓存。

### 2. 曜石黑暗丝绸视觉体系（Obsidian Dark Silk & PhoneBox Depth）
- 借鉴 [ersinkoc/phonebox](https://github.com/ersinkoc/phonebox)（MIT）深度暗黑玻璃规范：纯黑 `#050609` 基底 + 随当前分页自适应切换色调的慢漂暗丝绸微光（Codex 祖母绿 / AG 靛蓝紫 / 时钟冷月光 / 番茄钟暖琥珀）；
- 卡片采用 **1px 顶部受光沿 + 极细内描边 + 多层深邃阴影**，彻底移除压榨 MT8167 GPU 的实时 `backdrop-filter: blur()`，视觉更通透同时切页零掉帧；
- 自动禁用并隐藏 WallPanel 右下角原生天蓝色设置悬浮球，实现真正的全屏无缝边框。

### 3. AI 编程工作台（Codex & Antigravity 独立分页）
- **Codex 专属页**：直接解析本机 `~/.codex/sessions/*.jsonl`（零 Token 消耗、无需 API Key），展示任务状态（空闲 / 运行中 / 待确认）、运行计时器、**5H & 7D 剩余百分比**、单行防换行刷新时间胶囊、发光能量进度条，搭配 **ChatGPT 白龙娘 WebGL 动态桌宠**。
- **Antigravity 专属页**：自动采集本机状态与 Gemini 额度（支持 `POST /api/hook/antigravity` 推送与 `/settings` 手动校准），搭配 **Gemini 星猫娘 WebGL 动态桌宠**（呼吸、眨眼、耳尾物理摆动与 20+ 互动动作）。
- **顶部微光 Border Beam**：当 AI 处于 `运行中` 或 `等你回复` 状态时，左侧状态卡顶部自动浮现一道极细流光束，余光一扫即知任务状态并自动切屏。

### 4. 3D 机械翻页时钟 · Apple StandBy 暗红护眼 · 精密圆弧番茄钟
- **3D 机械分瓣翻页时钟**：四叶结构 `rotateX` 真实翻页动画，中缝上下像素级精准对齐，配两侧暗金属铰链、柔和呼吸冒号与右下角琥珀色秒数；4.5 秒无操作自动隐身顶栏全屏居中。
- **Apple StandBy 暗红护眼夜间模式**：在 `/settings` 可开启 `StandBy 暗红护眼时钟 (standby_red)`，深夜以纯黑底 + 极低亮度暗红数字显示，床头/桌面不刺眼。
- **Braun / Apple Watch 精密圆弧番茄钟**：`280×280` 圆形 SVG 仪表盘，60 格微刻度 + 四向主刻度 + 发光橙色进度弧 + 居中大号倒计时，右侧配 25m / 5m / 15m 极简档位与高对比度纯白主按钮。

### 5. USB 有线免断联 · 防退回原厂桌面 · 永久封死静默 OTA
- **USB 一线直连优先（推荐）**：音箱插原装电源 + 底部 Micro-USB 接电脑，通过 `adb reverse tcp:3780 tcp:3780` 走本地回环通道，**无论电脑怎么切换 Wi-Fi、连手机热点还是断网，副屏永远在线零断联**；同时也保留无线 ADB + MAC 地址自动寻址兜底。
- **键鼠联动自动亮屏 / 硬件息屏**：macOS（`ioreg IOHIDSystem`）/ Windows（`GetLastInputInfo`）零权限检测空闲，敲键动鼠标秒速 `KEYCODE_WAKEUP` 亮屏并自动拉回 WallPanel，空闲超时自动 `KEYCODE_SLEEP` 关背光息屏。
- **一键音箱端加固（`scripts/deploy-lx04.sh`）**：
  - 自动持久化 `~/.android/adbkey.pub` 到 `/data/misc/adb/adb_keys`，彻底告别重启后 `unauthorized`；
  - 安装 12 秒轻量前台守护看门狗 + `oom_score_adj=-200` 抗 LMK 杀后台，退回小米原厂桌面时自动拉回（同时智能避让小爱语音/闹钟/系统设置）；
  - 通过 Magisk 无系统 `.replace` 干净隐藏 `MicoRomUpdate` 并停用 `update_engine`，彻底杜绝小米后台静默 A/B OTA 切槽覆盖 Root/WebView；
  - 前端禁用双宠后台预加载并在切角时主动调用 `WEBGL_lose_context` 释放显存，1GB 内存 LX04 长期运行剩余内存稳定 **220+ MB**。

### 6. 电脑端 `/settings` 控制中心
- 内嵌 **800×480 LX04 实机模拟预览框**；
- 支持遥控切页、自动切屏策略、轮播、夜间模式（极暗 / 全黑 / StandBy 暗红）、键鼠联动息屏参数配置与手动亮/息屏测试。

---

## 快速开始（macOS / Windows）

### 环境要求
- **Node.js 18+**（无需 `npm install`，零外部依赖）

### 启动服务
```bash
git clone https://github.com/yun0908/lx04-desk-hub.git
cd lx04-desk-hub
node server/index.js
```

或直接双击启动脚本：
- **macOS**：`scripts/start-mac.command`
- **Windows**：`scripts/start-win.bat`

启动后在电脑浏览器打开：
- **控制中心 & 800×480 实时预览**：`http://127.0.0.1:3780/settings`
- **纯 800×480 工作台界面**：`http://127.0.0.1:3780/`

---

## 部署到小米小爱触屏音箱 LX04

> 完整刷机与上屏指南见 [`docs/LX04-FLASH-GUIDE.md`](docs/LX04-FLASH-GUIDE.md)。

1. **解锁与开启 Root ADB + 升级 WebView 138**：参考 [HuaxinLab/Xiaoai-Speaker-LX04](https://github.com/HuaxinLab/Xiaoai-Speaker-LX04) 离线修补原厂 `boot` 并通过 Magisk 无系统挂载 LineageOS WebView 138（`armeabi-v7a`）。
2. **安装全屏 Kiosk 浏览器**：安装开源的 [WallPanel](https://github.com/TheTimeWalker/wallpanel-android/releases)。
3. **运行一键音箱端加固部署脚本**：
   ```bash
   # USB 有线直连模式（推荐：彻底免疫换 Wi-Fi / 热点）
   bash scripts/deploy-lx04.sh --usb

   # 或无线 Wi-Fi 模式
   bash scripts/deploy-lx04.sh --wifi
   ```
   脚本会自动完成：`adb_keys` 持久化、WallPanel 无蓝球全屏配置、禁用原厂屏保、Magisk 屏蔽静默 OTA 升级、安装前台守护看门狗并立即拉起工作台。

### macOS 开机自动后台启动（LaunchAgent）
可将服务配置为 `~/Library/LaunchAgents/com.lx04.deskhub.plist` 实现开机自启与崩溃自动拉起。

---

## 目录结构

```text
lx04-desk-hub/
├── server/
│   ├── index.js                 # HTTP + SSE 服务、/api/artwork 代理、API 路由与自动切屏调度
│   ├── config.js                # 持久化配置 (data/config.json)
│   └── collectors/
│       ├── codex.js             # ~/.codex/sessions 状态与 5H/7D 剩余额度采集
│       ├── antigravity.js       # Antigravity 状态与 5H/7D 剩余额度采集（自动/Hook/手动）
│       ├── spotify.js           # macOS AppleScript / Windows SMTC + 多源/网易云双语同步歌词
│       └── idle.js              # 键鼠空闲检测 + USB/无线 ADB 亮息屏与 WallPanel 自动恢复
├── public/
│   ├── index.html               # 800×480 触屏主页面（YU7 歌词舞台 / 3D 翻页时钟 / 精密番茄钟）
│   ├── styles.css               # Obsidian Dark Silk + PhoneBox Depth + StandBy 暗红样式
│   ├── app.js                   # ES5 兼容前端逻辑（SSE、自动隐身顶栏、翻页时钟、桌宠状态机）
│   ├── kawarp.js                # better-lyrics/kawarp 5-Pass WebGL1 流体光影引擎（MT8167 调优版）
│   ├── pet/                     # ai-work-pet 实时 WebGL 桌宠引擎（GPT 白龙娘 & Gemini 星猫娘）
│   ├── settings.html            # 电脑端 /settings 控制中心与 800×480 预览
│   ├── settings.css
│   └── settings.js
├── scripts/
│   ├── deploy-lx04.sh           # LX04 一键加固脚本（USB/Wi-Fi、无蓝球、防退桌面、封死静默 OTA）
│   ├── start-mac.command        # macOS 一键启动
│   ├── start-win.bat            # Windows 一键启动
│   ├── adb-connect.sh           # macOS USB ADB 反向代理
│   └── adb-connect.bat          # Windows USB ADB 反向代理
└── docs/
    ├── LX04-FLASH-GUIDE.md      # LX04 刷机与投屏避坑指南
    └── screenshots/             # LX04 800×480 真机直出截图
```

---

## 致谢

- [better-lyrics/kawarp](https://github.com/better-lyrics/kawarp) — 零依赖 WebGL Kawase 模糊与域扭曲流体背景引擎（MIT）
- [ersinkoc/phonebox](https://github.com/ersinkoc/phonebox) — 曜石黑 Depth 玻璃材质与微光边界视觉灵感（MIT）
- [hhxk233/ai-work-pet](https://github.com/hhxk233/ai-work-pet) — GPT 白龙娘 & Gemini 星猫娘实时 WebGL 桌宠引擎与原画素材（代码 MIT / 原画 CC BY-NC 4.0）
- [HuaxinLab/Xiaoai-Speaker-LX04](https://github.com/HuaxinLab/Xiaoai-Speaker-LX04) — LX04 离线修补 `boot` 与 WebView 138 无系统挂载方案
- [TheTimeWalker/wallpanel-android](https://github.com/TheTimeWalker/wallpanel-android) — 开源 Android 全屏仪表盘浏览器
- [LRCLIB](https://lrclib.net/) — 免费开源同步歌词接口

## License

代码采用 [MIT](LICENSE) 开源协议；`public/pet/characters/` 下的桌宠原画与贴图素材源自 [hhxk233/ai-work-pet](https://github.com/hhxk233/ai-work-pet)，遵循 **CC BY-NC 4.0**（署名、非商业性使用，详见 `public/pet/LICENSE-ART.md`）。
