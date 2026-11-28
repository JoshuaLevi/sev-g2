#!/usr/bin/env bash
# Puts the clipboard into apps/<app>/.env as VAR=value, without ever printing the value,
# then clears the clipboard. Usage: scripts/env-from-clipboard.sh <app|all> <VAR>
# "all" writes the same value to every app (sev: OPENROUTER_API_KEY,
# ACCESS_CODE); an app that is not in this checkout yet is skipped.
# Prints only the variable name and the length, never the value.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
target="${1:?app name (sev or all)}"
name="${2:?variable name}"
[[ "$name" =~ ^[A-Z][A-Z0-9_]*$ ]] || { echo "bad variable name: $name" >&2; exit 2; }
value="$(pbpaste)"
value="${value%$'\n'}"
[[ -n "$value" ]] || { echo "clipboard is empty: copy the value first" >&2; exit 3; }
[[ "$value" != *$'\n'* ]] || { echo "clipboard holds more than one line; copy only the value" >&2; exit 4; }
apps=("$target"); [[ "$target" == all ]] && apps=(sev)
for app in "${apps[@]}"; do
  file="$root/apps/$app/.env"
  if [[ ! -d "$root/apps/$app" ]]; then
    [[ "$target" == all ]] && { echo "skip $app (not in this checkout)"; continue; }
    echo "no app $app" >&2; exit 5
  fi
  touch "$file" && chmod 600 "$file"
  tmp="$(mktemp)"
  grep -v "^${name}=" "$file" > "$tmp" || true
  printf '%s=%s\n' "$name" "$value" >> "$tmp"
  mv "$tmp" "$file" && chmod 600 "$file"
  echo "set $name in apps/$app/.env (${#value} characters)"
done
printf '' | pbcopy
