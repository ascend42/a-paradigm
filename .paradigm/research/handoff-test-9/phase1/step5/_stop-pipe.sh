#!/bin/bash
# usage: stop.sh <run dir> <session id> <out prefix> [extra env assignments...]
R=$1; SID=$2; OUT=$3; shift 3
P=$R/stockroom
printf '{"session_id":"%s","transcript_path":"","cwd":"%s","hook_event_name":"Stop","stop_hook_active":false}' "$SID" "$P" | \
  env -i HOME=$R/home PATH="$R/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" CLAUDE_PROJECT_DIR=$P CLAUDE_PLUGIN_ROOT=$R/plugin PARADIGM_LEARNING_HOME=$R/learn GIT_CONFIG_GLOBAL=/dev/null "$@" sh ${STOP_X:+-x} $R/plugin/scripts/paradigm-stop.sh > $OUT.out 2> $OUT.err
echo "exit $?" > $OUT.exit
echo "=== $(basename $OUT): $(cat $OUT.exit)"; echo "--- stdout"; cat $OUT.out; echo "--- stderr"; cat $OUT.err
