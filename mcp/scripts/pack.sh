#!/usr/bin/env bash
# Builds mcp/dist/gtm-pulse.mcpb (a Claude Desktop extension) with the latest engine run bundled.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$(mktemp -d)"
mkdir -p "$BUILD/server" "$BUILD/data" "$HERE/dist"
cp "$HERE/manifest.json" "$HERE/icon.png" "$HERE/package.json" "$BUILD/"
cp "$HERE/server/"*.js "$BUILD/server/"
cp "$HERE/../app/fixtures/run.json" "$BUILD/data/run.json"
cp "$HERE/../LICENSE" "$BUILD/LICENSE"
(cd "$BUILD" && npm install --omit=dev --no-audit --no-fund --ignore-scripts >/dev/null)
npx -y @anthropic-ai/mcpb@2.1.2 validate "$BUILD/manifest.json"
npx -y @anthropic-ai/mcpb@2.1.2 pack "$BUILD" "$HERE/dist/gtm-pulse.mcpb"
rm -rf "$BUILD"
