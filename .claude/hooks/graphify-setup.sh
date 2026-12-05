#!/usr/bin/env bash
# SessionStart (startup): in Claude Code cloud sessions only, install graphify
# and build graphify-out/ in the background. graphify-out/ is git-ignored, so a
# fresh cloud clone has no graph until this runs (about 20 seconds).
# On a laptop this exits at once: there the git hook keeps the graph fresh.
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
export PATH="$HOME/.local/bin:$PATH"
[ -n "$CLAUDE_ENV_FILE" ] && echo "export PATH=\"$HOME/.local/bin:\$PATH\"" >> "$CLAUDE_ENV_FILE"
nohup bash -c '
  command -v graphify >/dev/null 2>&1 || uv tool install "graphifyy[sql]" \
    || pip install --user -q "graphifyy[sql]"
  graphify update .
' >/tmp/graphify-setup.log 2>&1 </dev/null &
exit 0
