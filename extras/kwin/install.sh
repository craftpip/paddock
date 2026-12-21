#!/bin/sh
# KDE Plasma on Wayland only, on the PC where the windows open. Run again to update.
set -eu
cd "$(dirname "$0")"
kpackagetool6 --type KWin/Script -u . 2>/dev/null || kpackagetool6 --type KWin/Script -i .
kwriteconfig6 --file kwinrc --group Plugins --key paddock-windowsEnabled true
qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.unloadScript paddock-windows >/dev/null
qdbus6 org.kde.KWin /KWin reconfigure
