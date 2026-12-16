#!/bin/sh
# Box entrypoint. Moves BOX_TOKEN out of the process environment before anything long-lived starts:
# /proc/<pid>/environ of tini and the box-agent is readable by every process of user bibu, including
# the harnesses. The token is handed to the box-agent once through a pipe on fd 3 (BOX_TOKEN_FD=3);
# the agent reads it at startup and closes the descriptor, so the pipe is empty afterwards.
set -eu

if [ -n "${BOX_TOKEN:-}" ]; then
  token="$BOX_TOKEN"
  unset BOX_TOKEN
  export BOX_TOKEN_FD=3
  exec 3<<EOF
$token
EOF
  unset token
fi

exec /usr/bin/tini -- "$@"
