# LX04 Desk Hub

把闲置的 **小米小爱触屏音箱（LX04，4 英寸 800×480）** 改造成一块 **Apple Liquid Glass（液态玻璃）风格**的 AI 桌面工作台。

跨平台支持 **macOS & Windows**，**零第三方 npm 依赖**（纯 Node.js 18+ 原生模块 + 纯 HTML/CSS/JS），支持 **纯 Wi-Fi 无线运行**（只需插原装电源线），并支持 **键鼠操作自动亮屏 / 无操作 5 分钟自动硬件息屏**。

---

## 核心特性

### 1. AI 编程工作台（Codex & Antigravity 独立分页）
- **Codex 专属页**：直接解析本机 `~/.codex/sessions/*.jsonl`（零 Token 消耗、无需 API Key），实时展示：
  - 任务状态（空闲 / 运行中 / 待确认）与运行计时器 / 当前时钟
  - **5H 剩余 & 7D 剩余**大号百分比、具体刷新时间与渐变进度条（窗口过期自动回满）
  - **ChatGPT 白龙娘动态桌宠**（基于 `ai-work-pet` 实时 WebGL 物理绑定）：呼吸、眨眼、尾巴与翅膀自然摆动；运行中自动掀开笔记本敲代码、待确认挥手提醒、空闲随机表演吃小饼干/白龙抱枕/伸懒腰等 20+ 种动作，点击可随机互动
- **Antigravity 专属页**：自动采集本机 Antigravity 状态与 Gemini 额度（支持 `POST /api/hook/antigravity` 推送与 `/settings` 手动校准兜底），同步展示 **5H 剩余 & 7D 剩余**、具体刷新时间，并搭配 **Gemini 星猫娘动态桌宠**（活脸眨眼、猫耳/尾巴物理跟随，支持看屏幕/记笔记/喝牛奶/猫猫拳/扑星星/比心等 20+ 种动作）。
- **智能自动切屏**：Codex 或 Antigravity 开跑 / 进入 `待确认` 时自动切到对应页面。

### 2. Spotify 黑胶动态歌词舞台（免 OAuth）
- **无需申请 Spotify Developer API / OAuth**：
  - **macOS**：通过 AppleScript 自动同步当前播放曲目、封面、进度与切歌控制；
  - **Windows**：通过原生 SMTC（`GlobalSystemMediaTransportControls`）自动读取曲目与控制播放。
- **三层同步歌词匹配**：`LRCLIB` 精确匹配 → `LRCLIB` 模糊搜索 → **网易云音乐歌词兜底**，并自动本地缓存。

### 3. 全屏液态玻璃翻页时钟 & 独立番茄钟
- 全屏超大 `SF Pro Rounded` 翻页时钟，适配 LX04 **240 DPI** 物理屏幕远距离可读性；
- 独立 **专注（番茄钟）** 标签页（25m / 5m / 15m 预设）。

### 4. Apple Liquid Glass 光学材质 & LX04 嵌入式性能优化
- 借鉴 [Kyant0/AndroidLiquidGlass](https://github.com/Kyant0/AndroidLiquidGlass) 的液态玻璃美学，采用**纯 GPU 硬件加速**的 `backdrop-filter: blur + saturate` 搭配方向性双高光镜面边与自定义星空壁纸（`public/wallpaper.jpg`，可直接替换），在升级 **WebView 138** 后的 LX04 上呈现通透质感；
- **专为 LX04（MT8167 / PowerVR GE8300）深度优化**：
  - 单个共享 WebGL 桌宠舞台 + `400×440` 20fps 独立合成层渲染，避免多 WebGL 上下文抢占显存；
  - 后台静默预热另一位角色 + 非 AI 页自动暂停 WebGL + `/pet/characters/` 永久本地缓存；
  - 页面切换采用 `visibility + opacity` 零重排图层切换与 `touchstart` 零延迟触控响应，日常切页丝滑跟手。

### 5. 键鼠联动自动亮屏 / 硬件息屏
- **macOS** 通过 `ioreg IOHIDSystem`、**Windows** 通过 `GetLastInputInfo` 实时检测键鼠空闲时长（无需额外隐私权限）；
- 鼠标/键盘一动 → 通过无线 ADB 下发 `KEYCODE_WAKEUP` 秒速亮屏；
- 连续 5 分钟（可在 `/settings` 自定义）无操作 → 自动下发 `KEYCODE_SLEEP` 彻底关闭音箱背光息屏。

### 6. 电脑端 `/settings` 控制中心
- 内嵌 **800×480 LX04 实机模拟预览框**；
- 支持一键演示模式、遥控切页、自动切屏策略、轮播、夜间模式、鼠标联动息屏参数配置与手动亮/息屏测试。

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

推荐采用开源无损方案（保留 100% 原厂小爱同学 + 升级 Chromium WebView 138 + 无线运行）：

1. **解锁与开启 Root ADB + 升级 WebView 138**：参考 [HuaxinLab/Xiaoai-Speaker-LX04](https://github.com/HuaxinLab/Xiaoai-Speaker-LX04) 离线修补原厂 `boot` 并通过 Magisk 无系统挂载 LineageOS WebView 138（`armeabi-v7a`）。
2. **安装全屏 Kiosk 浏览器**：安装开源的 [WallPanel](https://github.com/TheTimeWalker/wallpanel-android/releases)，将首页设为电脑的局域网地址 `http://<你的电脑IP>:3780/`，并开启常亮与开机自启。
3. **开启无线 ADB（可选，用于鼠标联动息屏/亮屏）**：在 `/data/adb/service.d/` 启动脚本中开启 `service.adb.tcp.port 5555`，然后在 `/settings` 中填入 `<音箱IP>:5555`。
4. **路由器绑定静态 IP**：建议在路由器中分别给电脑和 LX04 绑定静态局域网 IP，拔掉数据线后只插原装电源线即可长期免维护运行。

### macOS 开机自动后台启动（LaunchAgent）
可将服务配置为 `~/Library/LaunchAgents/com.lx04.deskhub.plist` 实现开机自启与崩溃自动拉起。

---

## 目录结构

```text
lx04-desk-hub/
├── server/
│   ├── index.js                 # HTTP + SSE 服务、API 路由与自动切屏调度
│   ├── config.js                # 持久化配置 (data/config.json)
│   └── collectors/
│       ├── codex.js             # ~/.codex/sessions 状态与 5H/7D 剩余额度采集
│       ├── antigravity.js       # Antigravity 状态与 5H/7D 剩余额度采集（自动/Hook/手动）
│       ├── spotify.js           # macOS AppleScript / Windows SMTC + 多源同步歌词
│       └── idle.js              # macOS / Windows 键鼠空闲检测 + 无线 ADB 亮/息屏
├── public/
│   ├── index.html               # 800×480 液态玻璃触屏主页面
│   ├── styles.css               # 适配 240 DPI 的 Apple Liquid Glass 样式
│   ├── app.js                   # ES5 兼容前端逻辑（SSE、共享桌宠状态机、零延迟触控）
│   ├── pet/                     # ai-work-pet 实时 WebGL 桌宠引擎（GPT 白龙娘 & Gemini 星猫娘）
│   ├── wallpaper.jpg            # 自定义背景壁纸（可自由替换）
│   ├── settings.html            # 电脑端 /settings 控制中心与 800×480 预览
│   ├── settings.css
│   └── settings.js
├── scripts/
│   ├── start-mac.command        # macOS 一键启动
│   ├── start-win.bat            # Windows 一键启动
│   ├── adb-connect.sh           # macOS USB ADB 反向代理
│   └── adb-connect.bat          # Windows USB ADB 反向代理
└── docs/
    └── LX04-FLASH-GUIDE.md      # LX04 刷机与投屏避坑指南
```

---

## 致谢

- [hhxk233/ai-work-pet](https://github.com/hhxk233/ai-work-pet) — GPT 白龙娘 & Gemini 星猫娘实时 WebGL 桌宠引擎与原画素材（代码 MIT / 原画 CC BY-NC 4.0）
- [HuaxinLab/Xiaoai-Speaker-LX04](https://github.com/HuaxinLab/Xiaoai-Speaker-LX04) — LX04 离线修补 `boot` 与 WebView 138 无系统挂载方案
- [Kyant0/AndroidLiquidGlass](https://github.com/Kyant0/AndroidLiquidGlass) — 液态玻璃 SDF 凸透镜折射视觉灵感
- [TheTimeWalker/wallpanel-android](https://github.com/TheTimeWalker/wallpanel-android) — 开源 Android 全屏仪表盘浏览器
- [LRCLIB](https://lrclib.net/) — 免费开源同步歌词接口

## License

代码采用 [MIT](LICENSE) 开源协议；`public/pet/characters/` 下的桌宠原画与贴图素材源自 [hhxk233/ai-work-pet](https://github.com/hhxk233/ai-work-pet)，遵循 **CC BY-NC 4.0**（署名、非商业性使用，详见 `public/pet/LICENSE-ART.md`）。
