#!/usr/bin/env bash
# Vercel install step (Amazon Linux 2023 build image).
# Installs Chromium's shared libraries with dnf (Playwright's --with-deps uses
# apt-get, which is not available on Vercel), then project + browser binaries.
set -euo pipefail

dnf install -y \
  nss nspr atk at-spi2-atk at-spi2-core cups-libs dbus-libs libdrm \
  mesa-libgbm glib2 pango cairo alsa-lib libX11 libxcb libXcomposite \
  libXdamage libXext libXfixes libXrandr libxkbcommon fontconfig \
  dejavu-sans-fonts

npm install
npx playwright install chromium
