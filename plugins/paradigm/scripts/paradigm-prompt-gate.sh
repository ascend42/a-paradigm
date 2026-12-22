#!/bin/sh
# Paradigm Claude Code UserPromptSubmit — retired in 8.5.0 (kept as a no-op).
# It used to classify each prompt and inject a team-orchestration directive.
# The reminder now goes out with the ledger slice on the session's first source
# edit (paradigm-team-gate.sh, PreToolUse), and no `eligible` row is written.
# The file stays because settings.json / hooks.json entries written by older
# versions still call it; `paradigm hooks install` removes those entries.
#
# Hook type: UserPromptSubmit
# Exit 0 = always; no output.

cat >/dev/null 2>&1
exit 0
