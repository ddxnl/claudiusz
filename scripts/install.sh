#!/bin/sh
# One-line installer for the Forms Solver native host (the "Subskrypcja" backend).
# Usage: curl -fsSL https://raw.githubusercontent.com/ddxnl/claudiusz/main/scripts/install.sh | sh
set -e
command -v node >/dev/null 2>&1 || { echo "Potrzebny Node.js (https://nodejs.org)." >&2; exit 1; }
dir="$HOME/.forms-solver"
mkdir -p "$dir"
# The project archive of the latest release (see .github/workflows/release.yml).
curl -fsSL https://github.com/ddxnl/claudiusz/releases/latest/download/forms-solver.tar.gz | tar -xz -C "$dir" --strip-components=1
node "$dir/scripts/install-host.mjs"
echo "Gotowe. Przeładuj rozszerzenie i otwórz popup ponownie."
