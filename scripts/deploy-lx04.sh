#!/bin/bash
set -euo pipefail

MODE="${1:---usb}"   # --usb (推荐：彻底免疫换 Wi-Fi) 或 --wifi
PORT="${2:-3780}"
ADB_BIN="$(command -v adb || echo /opt/homebrew/bin/adb)"

echo "=================================================="
echo "  LX04 Desk Hub 音箱端一键加固部署 (${MODE})"
echo "=================================================="

# 1. 检测目标设备（优先 USB，其次已授权无线 ADB）
SERIAL=""
USB_SER="$("$ADB_BIN" devices | awk 'NR>1 && $2=="device" && $1 !~ /:/ {print $1; exit}')"
WIFI_SER="$("$ADB_BIN" devices | awk 'NR>1 && $2=="device" && $1 ~ /:/ {print $1; exit}')"

if [ -n "$USB_SER" ]; then
  SERIAL="$USB_SER"
  echo "[1/5] 检测到 USB 直连音箱: $SERIAL"
elif [ -n "$WIFI_SER" ]; then
  SERIAL="$WIFI_SER"
  echo "[1/5] 检测到无线 ADB 音箱: $SERIAL"
else
  echo "[!] 未检测到已授权的 LX04 设备。"
  echo "    - 若采用 USB 模式（推荐，换 Wi-Fi 不受影响）：请用数据线把 LX04 接到 Mac 后重跑本脚本。"
  echo "    - 若采用无线模式：请先确认音箱与 Mac 同 Wi-Fi，且已完成 ADB 授权。"
  "$ADB_BIN" devices -l
  exit 1
fi

# 2. 持久化写入本机 ADB 公钥到 /data/misc/adb/adb_keys，防止重启后变成 unauthorized
echo "[2/5] 持久化写入本机 ADB 公钥到 /data/misc/adb/adb_keys..."
if [ -f "$HOME/.android/adbkey.pub" ]; then
  PUBKEY="$(tr -d '\r\n' < "$HOME/.android/adbkey.pub")"
  "$ADB_BIN" -s "$SERIAL" shell "
    mkdir -p /data/misc/adb
    touch /data/misc/adb/adb_keys
    if ! grep -qF '$PUBKEY' /data/misc/adb/adb_keys; then
      printf '%s\n' '$PUBKEY' >> /data/misc/adb/adb_keys
    fi
    chown 1000:2000 /data/misc/adb/adb_keys 2>/dev/null || chown system:shell /data/misc/adb/adb_keys 2>/dev/null || true
    chmod 0640 /data/misc/adb/adb_keys
    restorecon /data/misc/adb/adb_keys 2>/dev/null || true
  "
  echo "    已写入 /data/misc/adb/adb_keys ✓"
else
  echo "    [警告] 未找到 $HOME/.android/adbkey.pub，跳过公钥持久化"
fi

# 3. 决定 WallPanel 目标地址与 adbd 模式
if [ "$MODE" = "--usb" ]; then
  LAUNCH_URL="http://127.0.0.1:${PORT}/"
  ADB_TCP_BLOCK='# USB 有线模式：保留 USB ADB（不切 TCP 5555），换 Wi-Fi/断网零影响
setprop service.adb.tcp.port -1'
  "$ADB_BIN" -s "$SERIAL" reverse "tcp:${PORT}" "tcp:${PORT}"
  echo "[3/5] 已配置 USB 模式：adb reverse tcp:${PORT} -> tcp:${PORT}，地址 ${LAUNCH_URL}"
else
  MAC_IP="$(ipconfig getifaddr en1 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || echo '127.0.0.1')"
  LAUNCH_URL="http://${MAC_IP}:${PORT}/"
  ADB_TCP_BLOCK='# 无线 ADB 模式
setprop service.adb.tcp.port 5555
stop adbd
start adbd'
  echo "[3/5] 已配置无线模式：地址 ${LAUNCH_URL}"
fi

# 4. 写入 WallPanel 配置 + 关闭系统屏保干扰 + 彻底封死小米静默 A/B 升级
echo "[4/5] 更新 WallPanel 启动地址、禁用原厂屏保，并彻底封死小米后台 A/B OTA 升级..."
"$ADB_BIN" -s "$SERIAL" shell "
PREF='/data/data/xyz.wallpanel.app/shared_prefs/xyz.wallpanel.app_preferences.xml'
OWNER=\$(stat -c '%u:%g' \"\$PREF\" 2>/dev/null || echo 'u0_a44:u0_a44')
am force-stop xyz.wallpanel.app
mkdir -p /data/data/xyz.wallpanel.app/shared_prefs
cat << 'EOF' > \"\$PREF\"
<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\" ?>
<map>
    <string name=\"setting_app_launchurl\">${LAUNCH_URL}</string>
    <boolean name=\"setting_app_preventsleep\" value=\"true\" />
    <boolean name=\"setting_android_startonboot\" value=\"true\" />
    <boolean name=\"pref_browser_settings_updated\" value=\"true\" />
    <boolean name=\"pref_dark_theme\" value=\"true\" />
    <boolean name=\"pref_full_screen\" value=\"true\" />
    <boolean name=\"pref_settings_disable\" value=\"true\" />
    <boolean name=\"pref_settings_transparent\" value=\"true\" />
</map>
EOF
chown \"\$OWNER\" \"\$PREF\" 2>/dev/null || true
chmod 0660 \"\$PREF\" 2>/dev/null || true
settings put system screen_off_timeout 2147483647 2>/dev/null || true
settings put secure screensaver_enabled 0 2>/dev/null || true

# 封死小米后台静默 A/B OTA（用 Magisk 无系统 .replace 干净隐藏 MicoRomUpdate，不触发 persistent 进程崩溃弹窗）
pm enable com.xiaomi.mico.romupdate >/dev/null 2>&1 || true
stop update_engine >/dev/null 2>&1 || true
mkdir -p /data/adb/modules/lx04-webview/system/priv-app/MicoRomUpdate
touch /data/adb/modules/lx04-webview/system/priv-app/MicoRomUpdate/.replace
chown -R 0:0 /data/adb/modules/lx04-webview/system/priv-app
chmod 0755 /data/adb/modules/lx04-webview/system/priv-app /data/adb/modules/lx04-webview/system/priv-app/MicoRomUpdate
chmod 0644 /data/adb/modules/lx04-webview/system/priv-app/MicoRomUpdate/.replace
chcon -R u:object_r:system_file:s0 /data/adb/modules/lx04-webview/system/priv-app 2>/dev/null || true

# 将音箱顶部物理音量加/减键映射为切页功能键（避免按音量键切页时弹出系统音量条，小爱语音调音量仍正常）
mkdir -p /data/adb/modules/lx04-webview/system/usr/keylayout
cat << 'KLEOF' > /data/adb/modules/lx04-webview/system/usr/keylayout/mtk-kpd.kl.tmp
key 158   BACK
key 102   HOME
key 105   DPAD_LEFT
key 106   DPAD_RIGHT
key 103   DPAD_UP
key 108   DPAD_DOWN
key 232   DPAD_CENTER
key 115   F11
key 114   F12
key 113   MUTE
key 116   POWER
key 164   MEDIA_PLAY_PAUSE
key 128   MEDIA_STOP
key 163   MEDIA_NEXT
key 165   MEDIA_PREVIOUS
KLEOF
mv /data/adb/modules/lx04-webview/system/usr/keylayout/mtk-kpd.kl.tmp /data/adb/modules/lx04-webview/system/usr/keylayout/mtk-kpd.kl
cat << 'KLEOF' > /data/adb/modules/lx04-webview/system/usr/keylayout/mtk-pmic-keys.kl.tmp
key 114   F12
key 115   F11
key 116   POWER
KLEOF
mv /data/adb/modules/lx04-webview/system/usr/keylayout/mtk-pmic-keys.kl.tmp /data/adb/modules/lx04-webview/system/usr/keylayout/mtk-pmic-keys.kl
chown -R 0:0 /data/adb/modules/lx04-webview/system/usr
chmod 0755 /data/adb/modules/lx04-webview/system/usr /data/adb/modules/lx04-webview/system/usr/keylayout
chmod 0644 /data/adb/modules/lx04-webview/system/usr/keylayout/mtk-kpd.kl /data/adb/modules/lx04-webview/system/usr/keylayout/mtk-pmic-keys.kl
chcon -R u:object_r:system_file:s0 /data/adb/modules/lx04-webview/system/usr 2>/dev/null || true
"

# 5. 写入带前台看门狗 + 防 OOM 保护 + 停用 OTA 引擎的开机守护脚本并立即生效
echo "[5/5] 安装音箱端前台守护看门狗 (/data/adb/service.d/lx04-desk-hub.sh)..."
"$ADB_BIN" -s "$SERIAL" shell "
cat << 'EOF' > /data/adb/service.d/lx04-desk-hub.sh
#!/system/bin/sh
# LX04 Desk Hub boot & foreground watchdog (prevents returning to Xiaomi stock desktop & blocks silent A/B OTA)

i=0
while [ \"\$i\" -lt 90 ]; do
    [ \"\$(getprop sys.boot_completed)\" = \"1\" ] && break
    sleep 1
    i=\$((i + 1))
done
sleep 6

${ADB_TCP_BLOCK}

# 停用 A/B OTA 更新引擎，防止后台偷刷 B 槽并切换启动槽
stop update_engine >/dev/null 2>&1
am force-stop com.xiaomi.mico.romupdate >/dev/null 2>&1

# 禁止原厂自带屏保抢占前台（息屏由电脑端键鼠联动控制）
settings put system screen_off_timeout 2147483647 >/dev/null 2>&1
settings put secure screensaver_enabled 0 >/dev/null 2>&1

# 首次拉起 WallPanel
am start -n xyz.wallpanel.app/.ui.activities.BrowserActivityNative >/dev/null 2>&1

# 杀掉旧看门狗实例（避免重复守护）
PIDFILE=/dev/.lx04_desk_hub_watchdog.pid
if [ -f \"\$PIDFILE\" ]; then
    OLD_PID=\$(cat \"\$PIDFILE\" 2>/dev/null)
    [ -n \"\$OLD_PID\" ] && kill \"\$OLD_PID\" 2>/dev/null
fi

# 后台轻量看门狗：每 12 秒检查一次，仅在亮屏且退回小米原厂桌面时自动拉回 WallPanel
(
    echo \$\$ > \"\$PIDFILE\"
    while true; do
        sleep 12
        # 1. 提高 WallPanel 抗 LMK 杀后台优先级
        WP_PID=\$(pidof xyz.wallpanel.app 2>/dev/null)
        if [ -n \"\$WP_PID\" ] && [ -w \"/proc/\$WP_PID/oom_score_adj\" ]; then
            echo -200 > \"/proc/\$WP_PID/oom_score_adj\" 2>/dev/null
        fi

        # 2. 息屏状态不打扰（避免误唤醒）
        DISP=\$(dumpsys power 2>/dev/null | grep -E 'Display Power: state=|mWakefulness=' | tr '\n' ' ')
        case \"\$DISP\" in
            *'state=OFF'*|*'Asleep'*) continue ;;
        esac

        # 3. 检查前台窗口：若已在 WallPanel 或用户正在使用小爱语音/系统设置/闹钟，则跳过
        FOCUS=\$(dumpsys window windows 2>/dev/null | grep -E 'mCurrentFocus|mFocusedApp' | tr '\n' ' ')
        case \"\$FOCUS\" in
            *'xyz.wallpanel.app'*) continue ;;
            *'Voice'*|*'Speech'*|*'Settings'*|*'Alarm'*|*'Alert'*|*'Dialog'*|*'Permission'*) continue ;;
        esac

        # 4. 退回小米原厂桌面或 WallPanel 崩溃被杀 -> 自动拉回工作台
        am start -n xyz.wallpanel.app/.ui.activities.BrowserActivityNative >/dev/null 2>&1
    done
) >/dev/null 2>&1 &
EOF
chown 0:0 /data/adb/service.d/lx04-desk-hub.sh
chmod 0755 /data/adb/service.d/lx04-desk-hub.sh

# 立即启动新版看门狗与 WallPanel
sh /data/adb/service.d/lx04-desk-hub.sh >/dev/null 2>&1 &
sleep 2
"

echo "=================================================="
echo "  部署完成！WallPanel 地址: ${LAUNCH_URL}"
echo "  已开启：adb_keys 持久化 + 防退回桌面看门狗 + 防 LMK 杀后台"
echo "=================================================="
