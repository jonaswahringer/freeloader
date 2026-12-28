#!/bin/bash
# Starts the built app with the test driver inside, runs the commands from standard
# input, and prints the answers:
#
#   printf 'wait 2\nopen /a/book.md\nwait 1\nmenus\nquit\n' | device-check/drive.sh
#
# `run` in driver.m lists the commands; `quit` has to be the last. The app gets
# a home folder of its own, or CHECK_HOME, so that a check neither sees nor changes what
# the reader left open. APP names another app to drive.
#
# FILE is a book to start it with, the way a double-click in Finder does. Arguments go
# to the app, and count as settings for this one start:
#   drive.sh -AppleKeyboardUIMode 2 -AppleAccentColor 1
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
app="${APP:-$here/../out/Freeloader Test.app}"
home="${CHECK_HOME:-$(mktemp -d)}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$home/Library/Preferences" "$home/Library/Application Support" "$home/Documents"

clang -fobjc-arc -dynamiclib -O1 -framework AppKit -framework QuartzCore -o "$work/driver.dylib" "$here/driver.m"
cat > "$work/commands"
touch "$work/answers"
# Like Finder does, so that the app comes to the front. A check never takes longer than two minutes.
perl -e 'alarm 120; exec @ARGV' open -n -W --stdin "$work/commands" --stdout "$work/answers" \
  --env "DYLD_INSERT_LIBRARIES=$work/driver.dylib" --env "CFFIXED_USER_HOME=$home" --env "DRIVER=1" -a "$app" ${FILE:+"$FILE"} --args "$@" || pkill -f "$app/Contents/MacOS" || true
grep '^>' "$work/answers"
