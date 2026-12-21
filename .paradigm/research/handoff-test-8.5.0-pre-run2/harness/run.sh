#!/bin/bash
# usage: run.sh <run-name> <model> <source-project-dir> <prompt-file> [max-turns]
set -u
ROOT=${ROOT:?set ROOT to the test folder}; H=$ROOT
NAME=$1; MODEL=$2; SRC=$3; PROMPT=$4; TURNS=${5:-40}
R=$H/runs/$NAME
[ -e "$R" ] && { echo "run dir exists: $R" >&2; exit 2; }
mkdir -p "$R" "$H/learn/$NAME"
cp -R "$SRC" "$R/proj"
rm -rf "$R/proj/.paradigm/.sessions" "$R/proj/.paradigm/events"
cat > "$R/mcp.json" <<J
{"mcpServers":{"paradigm":{"command":"$H/bin/paradigm-mcp","args":["$R/proj"],"env":{"HOME":"$H/fakehome","PARADIGM_LEARNING_HOME":"$H/learn/$NAME","PATH":"$H/bin:/opt/homebrew/bin:/usr/bin:/bin"}}}}
J
cd "$R/proj" || exit 2
export PARADIGM_LEARNING_HOME="$H/learn/$NAME"
export HANDOFF_SHIM_LOG="$R/shim.log"
export PATH="$H/bin:$PATH"
date -u +%s > "$R/start"
claude -p "$(cat "$PROMPT")" \
  --model "$MODEL" \
  --setting-sources project --strict-mcp-config --mcp-config "$R/mcp.json" \
  --permission-mode acceptEdits --allowedTools Bash Edit Write Read Glob Grep mcp__paradigm \
  --disallowedTools CronCreate CronDelete CronList RemoteTrigger PushNotification WebSearch WebFetch SavePlugin ScheduleWakeup SendMessage Workflow EnterWorktree ExitWorktree \
  --max-turns "$TURNS" --no-session-persistence \
  --output-format stream-json --verbose --include-hook-events \
  > "$R/transcript.jsonl" 2> "$R/stderr.txt" < /dev/null
echo $? > "$R/exit"
date -u +%s > "$R/end"
git -C "$R/proj" status --short > "$R/git-status.txt" 2>&1
git -C "$R/proj" diff HEAD > "$R/diff.patch" 2>&1
echo "done $NAME exit=$(cat "$R/exit") secs=$(( $(cat "$R/end") - $(cat "$R/start") ))"
