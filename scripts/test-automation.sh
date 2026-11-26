#!/usr/bin/env bash
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$project_dir"
arduino_user_dir="$(arduino-cli config get directories.user)"
mkdir -p .arduino-build/tests
g++ -std=c++11 -Wall -Wextra -Werror -Ishared/SmartRoomAutomation/src -I"$arduino_user_dir/libraries/ArduinoJson/src" firmware/test/automation.cpp -o .arduino-build/tests/automation
.arduino-build/tests/automation
