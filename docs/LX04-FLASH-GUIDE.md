# LX04 出厂包刷机与 ADB 投屏避坑指南

> 适用型号：**小米小爱触屏音箱（LX04，4 英寸 800×480，MT8167，Android 8.1，1GB RAM）**

---

## 一、 刷机前准备

1. **带数据传输功能的 Micro-USB 线**（非常关键，纯充电线无法识别端口）。
2. **揭开底部防滑胶垫**：LX04 底部黑色胶垫下藏着 Micro-USB 调试口，慢慢掀开即可，刷完可重新贴回。
3. **电脑环境（优先推荐 Windows）**：
   - **Windows**：安装联发科 USB 驱动（`MediaTek SP Driver` / `UsbDk`），准备 **SP Flash Tool** 或 **mtkclient**。
   - **macOS**：可安装 Python 工具 [`bkerler/mtkclient`](https://github.com/bkerler/mtkclient) 进行底层备份和刷写。

---

## 二、 刷机核心步骤（务必先备份）

1. **备份原厂关键分区（救砖底牌）**
   - 刷机前务必通过 `mtkclient` 或 SP Flash Tool 的 Readback 功能备份 `nvram`、`proinfo`、`boot`（最好整机备份）。
   - MT8167 芯片只要有原厂备份，基本刷不死。
2. **刷入开启 ADB 的官改包**
   - 在恩山无线论坛或 GitHub 搜索 `LX04 官改 v5` / `LX04 patch mod` 下载对应刷机包。
   - 音箱断电后按住组合键（通常是音量+或顶部按键，按具体刷机包说明）插入 Micro-USB 线进入联发科 BROM/Preloader 模式线刷。
3. **验证 ADB 已开启**
   - 开机后插上 USB 线，在电脑终端运行：
     ```bash
     adb devices
     ```
   - 看到设备序列号显示 `device` 即成功。

---

## 三、 将 LX04 Desk Hub 投上屏幕

### 1. 在 LX04 上安装全屏 WebView 壳（二选一）
- **方案 A（最省心）**：下载 **Fully Kiosk Browser** APK（选择兼容 Android 8.1 / armeabi-v7a 的版本），通过 `adb install fully-kiosk.apk` 安装，设置开机自启 + 隐藏状态栏 + 常亮。
- **方案 B（轻量）**：安装任意支持全屏的轻量浏览器或开源 WebView Kiosk APK。

### 2. 连接方式（二选一）
- **USB 有线直连（桌面最稳，供电+通信一根线）**：
  - macOS 运行 `./scripts/adb-connect.sh`
  - Windows 双击 `scripts\adb-connect.bat`
  - 在 LX04 浏览器打开：`http://127.0.0.1:3780/`
- **局域网 Wi-Fi 模式**：
  - 确保电脑与 LX04 在同一局域网，在 LX04 浏览器打开控制中心显示的局域网地址：`http://<你的电脑IP>:3780/`
