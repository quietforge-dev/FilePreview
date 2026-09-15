#!/bin/zsh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/../.."

echo "Starting FilePreview Tauri desktop app..."
echo "Vite frontend port: 1422"

if [[ -x /opt/homebrew/bin/brew ]]; then
  eval "$(/opt/homebrew/bin/brew shellenv)"
elif [[ -x /usr/local/bin/brew ]]; then
  eval "$(/usr/local/bin/brew shellenv)"
fi

if [[ -f "$HOME/.cargo/env" ]]; then
  # rustup 安装的 cargo 在 Finder 启动时通常不在 PATH 里。
  source "$HOME/.cargo/env"
fi

npm run dev:desktop
status=$?

echo
echo "Desktop development process has stopped. Press Return to close."
read -r
exit "$status"
