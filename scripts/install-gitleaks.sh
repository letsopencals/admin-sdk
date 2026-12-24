#!/usr/bin/env bash
# Installs a pinned gitleaks on a GitHub Linux runner, after checking its SHA-256.
set -euo pipefail

VERSION=8.30.1
SHA256=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb

cd "$RUNNER_TEMP"
curl -fsSL -o gitleaks.tar.gz "https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/gitleaks_${VERSION}_linux_x64.tar.gz"
echo "$SHA256  gitleaks.tar.gz" | sha256sum -c -
mkdir -p gitleaks-bin
tar -xzf gitleaks.tar.gz -C gitleaks-bin gitleaks
echo "$RUNNER_TEMP/gitleaks-bin" >> "$GITHUB_PATH"
