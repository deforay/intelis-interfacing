#!/bin/bash

# Stop at the first error, so that nothing is built with the wrong Node.js
set -euo pipefail

# Install fnm if it is missing. To use a newer version, change the version and
# both checksums. The release page of fnm on GitHub shows them.
FNM_VERSION=1.39.0
FNM_DIR="$HOME/.local/share/fnm"
export PATH="$FNM_DIR:$PATH"
if ! command -v fnm &>/dev/null; then
    echo "fnm not found. Installing fnm $FNM_VERSION..."
    case "$(uname -s) $(uname -m)" in
        "Linux x86_64") FNM_FILE=fnm-linux.zip; FNM_SHA256=7807664f39d39fc518da1c35ba0181e4b3267603c4b1dedeb4b5fc6ae440a224 ;;
        "Linux aarch64") FNM_FILE=fnm-arm64.zip; FNM_SHA256=4eaff58b2c5bf30d0934027572dd0b5bbb60d2a1af309230b53662d4b1d45599 ;;
        *) echo "This script can install fnm only on Linux. Install fnm yourself, then run the script again." >&2; exit 1 ;;
    esac
    FNM_DOWNLOAD="$(mktemp -d)"
    curl --proto '=https' -fsSL -o "$FNM_DOWNLOAD/$FNM_FILE" "https://github.com/Schniz/fnm/releases/download/v$FNM_VERSION/$FNM_FILE"
    echo "$FNM_SHA256  $FNM_DOWNLOAD/$FNM_FILE" | sha256sum --check
    mkdir -p "$FNM_DIR"
    unzip -o -q "$FNM_DOWNLOAD/$FNM_FILE" -d "$FNM_DIR"
    chmod +x "$FNM_DIR/fnm"
    rm -r "$FNM_DOWNLOAD"
fi
fnm --version
eval "$(fnm env --shell bash)"

# Navigate to home directory
cd ~

# Remove old application directory if exists
sudo rm -rf intelis-interfacing

# Clone repository
echo "Cloning repository..."
git clone https://github.com/deforay/intelis-interfacing
cd intelis-interfacing/

# Install and use the Node.js version in .nvmrc
echo "Installing and activating Node.js $(cat .nvmrc)..."
fnm install
fnm use
node -v

# Install dependencies (npm ci automatically deletes node_modules first)
echo "Installing dependencies..."
npm ci

# Rebuild native modules for current platform
echo "Rebuilding native modules..."
npm run postinstall

# Build electron application
echo "Building electron application..."
npm run electron:build

echo "Build process completed successfully!"
echo "Changing to release directory..."
cd release/

# List the built packages
echo "Built packages:"
ls -lh
