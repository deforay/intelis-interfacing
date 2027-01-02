#!/bin/bash

# Stop at the first error, so that nothing is built with the wrong Node.js
set -euo pipefail

# Install fnm if it is missing
export PATH="$HOME/.local/share/fnm:$PATH"
if ! command -v fnm &>/dev/null; then
    echo "fnm not found. Installing fnm..."
    curl -fsSL https://fnm.vercel.app/install | bash -s -- --install-dir "$HOME/.local/share/fnm" --skip-shell
fi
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
