# LX04 Desk Hub

把闲置的 **小米小爱触屏音箱（LX04，4 英寸 800×480）** 改造成一块 **纯黑无盒子极简风（Apple / Nothing）+ 小米 YU7 天际屏光影歌词** 的满屏硬件级 AI 桌面副屏。

跨平台支持 **macOS & Windows**，**零第三方 npm 依赖**（纯 Node.js 18+ 原生模块 + 纯 HTML/CSS/JS）：
- **零顶栏满屏 `800×480` 纯黑空间**：无标签栏、无灰色卡片框、无蓝球悬浮按钮，纯 `#000000` 画面与音箱物理黑边融为一体；
- **音箱顶部物理音量 `+/-` 键直接切页（零系统音量弹窗）** + **全屏触屏左右滑动切页**；
- **USB 一线直连（彻底免疫电脑切换 Wi-Fi / 热点）** + **键鼠联动自动亮/息屏** + **防退回原厂桌面看门狗** + **永久屏蔽小米静默 A/B OTA**。

---

## 实机界面预览（LX04 800×480 真机直出截图）

> 以下均为运行在小米小爱触屏音箱 LX04（Android 8.1 / WebView 138）上直接 `adb screencap` 截取的真实满屏画面。

### 小米 YU7 天际屏全景歌词舞台 × Kawarp WebGL 流体光影
<p align="center">
  <img src="docs/screenshots/music-kawarp.png" alt="音乐全景歌词舞台（Kawarp WebGL 流体光影）" width="760" />
</p>

### 纯黑无盒子极简风（Apple / Nothing）：AI 工作台 · 无框翻页时钟 · 精密圆弧番茄钟
| Antigravity 工作台（星猫娘 + 顶部微光流光束） | Codex 专属页（白龙娘 + 极细荧光进度轨） |
| :---: | :---: |
| ![Antigravity 工作台](docs/screenshots/antigravity-working.png) | ![Codex 工作台](docs/screenshots/codex-dark.png) |
| **纯黑无框 3D 翻页时钟（国际橙秒数）** | **Braun / Apple Watch 精密圆弧番茄钟** |
| ![纯黑无框翻页时钟](docs/screenshots/clock-flip3d.png) | ![精密圆弧番茄钟](docs/screenshots/pomodoro-dial.png) |

---

## 核心特性

### 1. 纯黑无盒子极简美学（Apple / Nothing）& 零顶栏满屏交互
- **真 `#000000` 极简空间**：彻底移除顶栏、小时间与厚重的深灰卡片框，仅靠 `1px` 极细建筑分割线、超大高对比度数字排版与国际橙 `#ff5a1f` 点缀构建现代硬件仪式感；
- **音箱物理音量键秒切页面（零音量弹窗）**：
  - 服务端通过 `adb exec-out cat /dev/input/event0`（与 `event1`）直接监听 16 字节内核原始 `input_event`（0% CPU、`<1ms` 响应）：**`音量 +` 下一页 / `音量 -` 上一页**；
  - 配合 Magisk 无系统覆写 `mtk-kpd.kl` 与 `mtk-pmic-keys.kl`（将 `115/114` 映射为 `F11/F12`），按物理音量键切页时**彻底不弹系统音量条、不响提示音**（电源键与小爱语音调音量完全不受影响）；
- **全屏触屏左右滑动切页**：在屏幕任意位置（含音乐舞台、甚至划过二次元桌宠区域）左滑下一页 / 右滑上一页；切页瞬间底部浮现极简 5 点指示器，1.4 秒后自动隐身；
- 自动隐藏 WallPanel 右下角原生蓝色设置悬浮球。

### 2. 小米 YU7 天际屏风格歌词舞台 & Kawarp WebGL 流体背景
- **Kawarp 5-Pass WebGL1 流体着彩引擎**：移植开源 [better-lyrics/kawarp](https://github.com/better-lyrics/kawarp)（MIT），实时从当前播放的专辑封面提取色调，经过 **Tint 着色 → 8-Pass Kawase 模糊 → 1.1s 切歌平滑过渡 → 2-Octave Simplex 域扭曲 → 暗角防色带抖动** 渲染满屏流体背景；专为 LX04（MT8167 / PowerVR GE8300）调优为 `256×154` / `16fps`，切离音乐页自动停帧 0 功耗。
- **三层全景歌词舞台**：满屏 `800×480` 流体光影 + 左右三轨防重叠漂浮歌词回声 + GPU `translate3d` 丝滑纵向滚轮主歌词（支持网易云 `tlyric` 双语译文），轻触呼出切歌胶囊。
- **免 OAuth 全自动同步歌词**：macOS（AppleScript）/ Windows（原生 SMTC）零配置读取曲目、封面与进度，内置 `/api/artwork` 跨域封面 LRU 缓存代理 + `LRCLIB` + 网易云双语歌词兜底缓存。

### 3. AI 编程工作台（Codex & Antigravity 独立分页）
- **Codex 专属页**：直接解析本机 `~/.codex/sessions/*.jsonl`（零 Token 消耗、无需 API Key），展示任务状态、计时器、**5H & 7D 剩余百分比**、单行刷新时间与极细荧光进度轨，搭配悬浮于纯黑空间的 **ChatGPT 白龙娘 WebGL 动态桌宠**。
- **Antigravity 专属页**：自动采集本机状态与 Gemini 额度（支持 `POST /api/hook/antigravity` 推送与 `/settings` 手动校准），搭配 **Gemini 星猫娘 WebGL 动态桌宠**（单画布严格互斥切角，零重叠、秒切换）。
- **顶部微光 Border Beam**：当 AI 处于 `运行中` 或 `等你回复` 时，左栏顶部自动流过一道 `2px` 微光流光束并智能自动切屏。

### 4. 无框 3D 翻页时钟 · Apple StandBy 暗红护眼 · 精密圆弧番茄钟
- **纯黑无框 3D 翻页时钟**：`244px` 超大纯白翻页数字直接浮于 `#000000` 空间，配呼吸冒号、国际橙秒数与极简日期；
- **Apple StandBy 暗红护眼夜间模式**：`/settings` 可开启 `StandBy 暗红护眼时钟 (standby_red)`，深夜纯黑底 + 低亮度暗红数字不刺眼；
- **Braun / Apple Watch 精密圆弧番茄钟**：无框 `284×284` 60 格微刻度 SVG 表盘 + 国际橙进度环 + 纯白「开始专注」主按钮。

### 5. USB 有线免断联 · 防退回原厂桌面 · 永久封死静默 OTA
- **USB 一线直连优先（推荐）**：音箱插原装电源 + 底部 Micro-USB 接电脑，通过 `adb reverse tcp:3780 tcp:3780` 走本地回环通道，**电脑切换 Wi-Fi / 连热点 / 断网均零断联**；同时保留无线 ADB + MAC 反查 IP 兜底。
- **键鼠联动自动亮/息屏**：macOS（`ioreg IOHIDSystem`）/ Windows（`GetLastInputInfo`）零权限检测空闲，动键鼠秒速亮屏并自动拉回 WallPanel，空闲超时自动 `KEYCODE_SLEEP` 关闭背光。
- **一键音箱端加固（`scripts/deploy-lx04.sh`）**：
  - 持久化 `~/.android/adbkey.pub` 到 `/data/misc/adb/adb_keys`，重启永不 `unauthorized`；
  - 12 秒前台守护看门狗 + `oom_score_adj=-200` 抗 LMK 杀后台，退回小米桌面自动拉回（避让小爱语音/闹钟/设置）；
  - Magisk 无系统 `.replace` 隐藏 `MicoRomUpdate` + 停用 `update_engine`，彻底杜绝小米静默 A/B OTA 切槽；
  - Magisk 无系统键位映射屏蔽物理音量键系统弹窗。

### 6. 电脑端 `/settings` 控制中心
- 内嵌 **800×480 LX04 实机模拟预览框**（支持鼠标左右拖拽模拟滑屏切页）；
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
   脚本会自动完成：`adb_keys` 持久化、WallPanel 无蓝球全屏配置、物理音量键去弹窗映射、屏蔽静默 OTA 升级、安装前台守护看门狗并拉起工作台（首次部署后建议重启一次音箱使 Magisk 模块全部生效）。

### macOS 开机自动后台启动（LaunchAgent）
可将服务配置为 `~/Library/LaunchAgents/com.lx04.deskhub.plist` 实现开机自启与崩溃自动拉起。

---

## 目录结构

```text
lx04-desk-hub/
├── server/
│   ├── index.js                 # HTTP + SSE 服务、/api/page/step、/api/artwork 代理与自动切屏调度
│   ├── config.js                # 持久化配置 (data/config.json)
│   └── collectors/
│       ├── codex.js             # ~/.codex/sessions 状态与 5H/7D 剩余额度采集
│       ├── antigravity.js       # Antigravity 状态与 5H/7D 剩余额度采集（自动/Hook/手动）
│       ├── spotify.js           # macOS AppleScript / Windows SMTC + 多源/网易云双语同步歌词
│       └── idle.js              # 键鼠空闲亮息屏 + USB/无线 ADB 管理 + 零缓冲物理音量键监听
├── public/
│   ├── index.html               # 满屏 800×480 无顶栏触屏主页面
│   ├── styles.css               # 纯黑无盒子极简风（Apple / Nothing）+ YU7 歌词舞台样式
│   ├── app.js                   # ES5 兼容前端逻辑（SSE、全屏左右滑动、瞬显页码点、翻页时钟）
│   ├── kawarp.js                # better-lyrics/kawarp 5-Pass WebGL1 流体光影引擎（MT8167 调优版）
│   ├── pet/                     # ai-work-pet 实时 WebGL 桌宠引擎（GPT 白龙娘 & Gemini 星猫娘）
│   ├── settings.html            # 电脑端 /settings 控制中心与 800×480 预览
│   ├── settings.css
│   └── settings.js
├── scripts/
│   ├── deploy-lx04.sh           # LX04 一键加固脚本（USB/Wi-Fi、无蓝球、去音量弹窗、看门狗、封 OTA）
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
- [hhxk233/ai-work-pet](https://github.com/hhxk233/ai-work-pet) — GPT 白龙娘 & Gemini 星猫娘实时 WebGL 桌宠引擎与原画素材（代码 MIT / 原画 CC BY-NC 4.0）
- [HuaxinLab/Xiaoai-Speaker-LX04](https://github.com/HuaxinLab/Xiaoai-Speaker-LX04) — LX04 离线修补 `boot` 与 WebView 138 无系统挂载方案
- [TheTimeWalker/wallpanel-android](https://github.com/TheTimeWalker/wallpanel-android) — 开源 Android 全屏仪表盘浏览器
- [LRCLIB](https://lrclib.net/) — 免费开源同步歌词接口

## License

代码采用 [MIT](LICENSE) 开源协议；`public/pet/characters/` 下的桌宠原画与贴图素材源自 [hhxk233/ai-work-pet](https://github.com/hhxk233/ai-work-pet)，遵循 **CC BY-NC 4.0**（署名、非商业性使用，详见 `public/pet/LICENSE-ART.md`）。
