#!/usr/bin/env bash
# Make sure commands run under the Node version pinned in .nvmrc.
#
# Two ways to use it:
#   scripts/ensure-node.sh -- <command> [args...]   # exec the command under the pinned Node
#   . scripts/ensure-node.sh                        # inside a bash script: switch this shell
#
# If the active `node` already matches .nvmrc nothing happens. Otherwise nvm is
# sourced (from $NVM_DIR or ~/.nvm) and the pinned version is activated for this
# process only; the caller's interactive shell is untouched. Without nvm, or
# without the pinned version installed, it fails and says what to run.
#
# The npm scripts in package.json go through this, so `npm test`, `typecheck`,
# and the `*:local` runners run on the
# pinned Node even when the shell defaults to another version. For an ad-hoc
# `node`/`npx` call in a fresh shell, prefix it with `scripts/ensure-node.sh --`.

_ensure_node() {
  local root want have nvm_dir nvm_sh
  root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
  want=$(tr -d '[:space:]' < "$root/.nvmrc")
  have=$( (node --version 2>/dev/null || true) | sed 's/^v//')
  [ "$have" = "$want" ] && return 0

  nvm_dir="${NVM_DIR:-$HOME/.nvm}"
  nvm_sh="$nvm_dir/nvm.sh"
  if [ -s "$nvm_sh" ]; then
    # nvm.sh is not clean under `set -eu`; relax both while it loads.
    local opts="$-"
    set +eu
    export NVM_DIR="$nvm_dir"
    # shellcheck disable=SC1090
    . "$nvm_sh" >/dev/null 2>&1
    nvm use --silent "$want" >/dev/null 2>&1
    local rc=$?
    case "$opts" in *e*) set -e;; esac
    case "$opts" in *u*) set -u;; esac
    have=$( (node --version 2>/dev/null || true) | sed 's/^v//')
    if [ $rc -eq 0 ] && [ "$have" = "$want" ]; then
      echo "ensure-node: using Node v$want (.nvmrc) for this command" >&2
      return 0
    fi
    echo "ensure-node: Node v$want (.nvmrc) is not installed in nvm. Run: nvm install" >&2
    return 1
  fi

  echo "ensure-node: active Node is v${have:-none}; .nvmrc pins v$want and nvm was not found (${nvm_sh})." >&2
  echo "Install nvm (see README.md) or make Node v$want active, then retry." >&2
  return 1
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  set -euo pipefail
  [ "${1:-}" = "--" ] && shift
  [ $# -gt 0 ] || { echo "usage: scripts/ensure-node.sh -- <command> [args...]" >&2; exit 2; }
  _ensure_node
  exec "$@"
else
  _ensure_node
fi
