#!/bin/bash
# Screenshots of the demo on a booted simulator: scripts/screenshots.sh <udid> <Switchyard.app> <out dir>
set -euo pipefail
udid=$1 app=$2 out=$3
bundle=sh.giovani.switchyard.mobile
mkdir -p "$out"
xcrun simctl bootstatus "$udid" -b >/dev/null
xcrun simctl install "$udid" "$app"
xcrun simctl status_bar "$udid" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3 || true
shoot() {
  local name=$1 screen=$2
  xcrun simctl launch --terminate-running-process "$udid" "$bundle" -demo -screen "$screen" >/dev/null
  sleep "${3:-7}"
  xcrun simctl io "$udid" screenshot --type=png "$out/$name.png" >/dev/null
}
# A first launch is slow (dyld, Speech, the simulator warming up): not one to keep.
xcrun simctl launch --terminate-running-process "$udid" "$bundle" -demo -screen sessions >/dev/null
sleep 10
for appearance in light dark; do
  xcrun simctl ui "$udid" appearance "$appearance"
  shoot "$appearance-sessions" sessions
  shoot "$appearance-session-running" session:d1
  shoot "$appearance-voice" voice:d4
  shoot "$appearance-slack" slack
  shoot "$appearance-slack-channel" slack:T01/C01
  shoot "$appearance-slack-dm" slack:T01/D01
  shoot "$appearance-agents" agents
  shoot "$appearance-automations" automations
  shoot "$appearance-agent-edit" agent-edit:reviewer
  shoot "$appearance-automation-edit" automation-edit:au1
  shoot "$appearance-work-changes" work:d1:changes
  shoot "$appearance-work-diff" work:d1:diff
  shoot "$appearance-work-pr" work:d1:pr
  shoot "$appearance-work-terminal" work:d1:terminal
  shoot "$appearance-work-processes" work:d1:processes
  if [ "$appearance" = light ]; then
    shoot light-slack-thread slack:T01/C01/1799998500.000100
    shoot light-slack-ios slack:T01/C02
    shoot light-slack-mention slack@:T01/C02
    shoot light-agent-start agent-start:triage
    shoot light-agent-chat session:a1
    shoot light-connect connect
    shoot light-approval session:d2
    shoot light-markdown session:d4
    shoot light-subagent session:d3
    shoot light-failed session:d6
    shoot light-new new
    shoot light-settings settings
    shoot light-work-keys work:d1:keys
  fi
done
xcrun simctl terminate "$udid" "$bundle" || true
ls -la "$out"
