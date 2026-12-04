#!/bin/zsh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/../.."

echo "Starting FilePreview Tauri desktop app..."
echo "Vite frontend port: 1422"

RELEASE_BUNDLE_ID="dev.local.filepreview"
DEV_BUNDLE_ID="dev.local.filepreview.dev"
DEV_CONFIG="src-tauri/tauri.dev.conf.json"

close_running_app() {
  local bundle_id="$1"
  if ! osascript -e "application id \"$bundle_id\" is running" 2>/dev/null | grep -q true; then
    return 0
  fi

  echo "Closing FilePreview instance ($bundle_id)..."
  osascript -e "tell application id \"$bundle_id\" to quit" >/dev/null 2>&1 || true

  for _ in {1..20}; do
    if ! osascript -e "application id \"$bundle_id\" is running" 2>/dev/null | grep -q true; then
      return 0
    fi
    sleep 0.25
  done

  echo "FilePreview is still running ($bundle_id). Please close it and run this script again."
  return 1
}

close_running_app "$RELEASE_BUNDLE_ID" || exit 1
close_running_app "$DEV_BUNDLE_ID" || exit 1

if [[ -x /opt/homebrew/bin/brew ]]; then
  eval "$(/opt/homebrew/bin/brew shellenv)"
elif [[ -x /usr/local/bin/brew ]]; then
  eval "$(/usr/local/bin/brew shellenv)"
fi

if [[ -f "$HOME/.cargo/env" ]]; then
  # rustup 安装的 cargo 在 Finder 启动时通常不在 PATH 里。
  source "$HOME/.cargo/env"
fi

npm run dev:desktop -- --config "$DEV_CONFIG"
command_exit_code=$?

echo
echo "Desktop development process has stopped. Press Return to close."
read -r
exit "$command_exit_code"
