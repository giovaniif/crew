#!/bin/sh
if [ "${CREW_RTK:-}" != off ]; then
  rtk init -g --agent claude --auto-patch </dev/null >/dev/null 2>&1 || echo "warning: Claude Code was not set up to use rtk"
fi
exec yardd
