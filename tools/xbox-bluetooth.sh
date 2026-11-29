#!/usr/bin/env bash
# Helps an Xbox controller work over Bluetooth on Linux (made for the Mac mini's
# old Broadcom Bluetooth 4.0 chip, but works on other machines too).
#
#   tools/xbox-bluetooth.sh          check what's wrong (changes nothing)
#   tools/xbox-bluetooth.sh fix      fix the usual causes (asks for your password)
#   tools/xbox-bluetooth.sh pair     forget the controller and pair it again
#
# What "fix" does:
#   1. Stops the Bluetooth chip from power-saving ("autosuspend"), which makes
#      controllers drop and reconnect over and over.
#   2. Lets the controller re-pair without errors and connect faster
#      (JustWorksRepairing / FastConnectable in /etc/bluetooth/main.conf,
#      backed up to main.conf.bak first), and pins the connection timing
#      Xbox controllers need, so the link doesn't drop every few seconds.
#   3. Deletes Bluetooth's saved copy of the controller's details, so it reads
#      them fresh (an old copy causes "Request attribute has encountered an
#      unlikely error" and no gamepad showing up).
#   4. Restarts Bluetooth.
set -u

say()  { printf '%s\n' "$*"; }
good() { printf '  \033[32m✔\033[0m %s\n' "$*"; }
bad()  { printf '  \033[31m✘\033[0m %s\n' "$*"; PROBLEMS=$((PROBLEMS + 1)); }
info() { printf '  · %s\n' "$*"; }
PROBLEMS=0

need() { command -v "$1" >/dev/null || { say "Missing '$1'. Install it with: sudo apt install ${2:-$1}"; exit 1; }; }
need bluetoothctl bluez

# The paired Xbox controller's address (first one found), or empty.
controller_mac() {
  bluetoothctl devices 2>/dev/null | awk '/Xbox|Controller/ {print $2; exit}'
}

# Is there a working gamepad device for the controller right now?
gamepad_present() { grep -qi 'Name=.*Xbox' /proc/bus/input/devices 2>/dev/null; }

check() {
  say "Bluetooth"
  if systemctl is-active --quiet bluetooth; then good "Bluetooth service is running"; else bad "Bluetooth service is not running (fix: sudo systemctl start bluetooth)"; fi
  if rfkill list bluetooth 2>/dev/null | grep -q 'blocked: yes'; then bad "Bluetooth is switched off (fix: rfkill unblock bluetooth)"; else good "Bluetooth is not blocked"; fi
  if bluetoothctl show 2>/dev/null | grep -q 'Powered: yes'; then good "Adapter is powered on"; else bad "Adapter is off (fix: bluetoothctl power on)"; fi
  local ver; ver=$(hciconfig -a 2>/dev/null | awk -F': ' '/HCI Version/ {print $2; exit}')
  [ -n "$ver" ] && info "Adapter Bluetooth version: ${ver%% (*}"
  case "$ver" in 4.0*|3.*|2.*) info "This is an old chip. If problems keep happening, a cheap USB Bluetooth 5 dongle or a USB cable fixes it for good.";; esac

  local as; as=$(cat /sys/module/btusb/parameters/enable_autosuspend 2>/dev/null)
  if [ "$as" = "Y" ]; then bad "Bluetooth power-saving (autosuspend) is ON. This makes controllers drop out."; else good "Bluetooth power-saving is off"; fi

  say ""; say "Controller"
  local mac; mac=$(controller_mac)
  if [ -z "$mac" ]; then
    bad "No Xbox controller is paired. Run: $0 pair"
  else
    local inf; inf=$(bluetoothctl info "$mac" 2>/dev/null)
    good "Found: $(sed -n 's/^\s*Name: //p' <<<"$inf" | head -1) ($mac)"
    grep -q 'Paired: yes'  <<<"$inf" && good "Paired"  || bad "Not paired"
    grep -q 'Trusted: yes' <<<"$inf" && good "Trusted (reconnects by itself)" || bad "Not trusted (fix: bluetoothctl trust $mac)"
    if grep -q 'Connected: yes' <<<"$inf"; then good "Connected"; else info "Not connected right now (press the Xbox button to wake it)"; fi
    if gamepad_present; then
      good "Linux sees it as a gamepad. It should work in the game."
    elif grep -q 'Connected: yes' <<<"$inf"; then
      bad "Says connected, but there is NO gamepad device. It's stuck. Run: $0 fix"
    fi
    local fw; fw=$(sed -n 's/^\s*Modalias: .*d\([0-9A-Fa-f]*\)$/\1/p' <<<"$inf")
    [ ${#fw} -eq 4 ] && info "Controller firmware: $((10#${fw:0:2})).${fw:2}"
  fi

  # Only count trouble since Bluetooth last started (so it's fresh after "fix")
  local since; since=$(systemctl show bluetooth -p ActiveEnterTimestamp --value 2>/dev/null)
  [ -n "$since" ] || since=$(uptime -s)
  say ""; say "Recent trouble (since Bluetooth started: $since)"
  local loops errs
  loops=$(journalctl -k --since "$since" --no-pager 2>/dev/null | grep -c 'input: Xbox Wireless Controller')
  errs=$(journalctl -u bluetooth --since "$since" --no-pager 2>/dev/null | grep -c 'unlikely error')
  [ "${loops:-0}" -gt 10 ] && bad "The controller connected $loops times. It keeps dropping and reconnecting." || info "Controller connections: ${loops:-0}"
  [ "${errs:-0}" -gt 0 ] && bad "$errs 'unlikely error' messages. Bluetooth's saved copy of the controller is probably stale." || good "No GATT read errors"

  say ""
  if [ "$PROBLEMS" -eq 0 ]; then say "Everything looks OK."; else say "Found $PROBLEMS problem(s). Run:  $0 fix"; fi
}

set_conf() { # set_conf <section> <key> <value>: uncomment or add "key = value" in that section
  local f=/etc/bluetooth/main.conf s=$1 k=$2 v=$3
  if sudo grep -qE "^\s*#?\s*$k\s*=" "$f"; then
    sudo sed -i -E "s|^\s*#?\s*$k\s*=.*|$k = $v|" "$f"
  else
    sudo sed -i "/^\[$s\]/a $k = $v" "$f"
  fi
}

fix() {
  say "This needs your password to change Bluetooth settings."
  sudo -v || exit 1

  say "1. Turning off Bluetooth power-saving…"
  echo 'options btusb enable_autosuspend=N' | sudo tee /etc/modprobe.d/btusb-no-autosuspend.conf >/dev/null
  echo N | sudo tee /sys/module/btusb/parameters/enable_autosuspend >/dev/null 2>&1
  # Also wake the Bluetooth USB device itself right now
  for d in /sys/bus/usb/drivers/btusb/*/; do
    p=$(readlink -f "$d/.." 2>/dev/null)/power/control
    [ -f "$p" ] && echo on | sudo tee "$p" >/dev/null
  done

  say "2. Updating /etc/bluetooth/main.conf (backup: main.conf.bak)…"
  [ -f /etc/bluetooth/main.conf.bak ] || sudo cp /etc/bluetooth/main.conf /etc/bluetooth/main.conf.bak
  set_conf General JustWorksRepairing always
  set_conf General FastConnectable true
  # Xbox controllers want a fast, steady link; old chips drop it after a few
  # seconds unless the connection timing is pinned (units of 1.25 ms).
  set_conf LE MinConnectionInterval 7
  set_conf LE MaxConnectionInterval 9
  set_conf LE ConnectionLatency 0

  local mac; mac=$(controller_mac)
  if [ -n "$mac" ]; then
    say "3. Clearing Bluetooth's saved copy of the controller ($mac)…"
    sudo sh -c "rm -f /var/lib/bluetooth/*/cache/$mac"
  else
    say "3. (No controller paired yet, nothing to clear)"
  fi

  say "4. Restarting Bluetooth…"
  sudo systemctl restart bluetooth
  sleep 3
  bluetoothctl power on >/dev/null 2>&1

  say ""
  say "Done! Press the Xbox button on the controller and wait for the light to stay on."
  wait_for_gamepad 30 || {
    say "Still not working? Pair it fresh:  $0 pair"
    say "(The power-saving fix fully applies after a reboot.)"
  }
}

wait_for_gamepad() { # wait_for_gamepad <seconds>
  printf 'Waiting for the controller'
  for _ in $(seq "$1"); do
    if gamepad_present; then printf '\n'; good "Controller is working! Open the game and press a button."; return 0; fi
    printf '.'; sleep 1
  done
  printf '\n'; return 1
}

pair() {
  local old; old=$(controller_mac)
  if [ -n "$old" ]; then
    say "Forgetting the old pairing ($old)…"
    bluetoothctl remove "$old" >/dev/null 2>&1
    sleep 1
  fi
  say ""
  say "Now put the controller in pairing mode:"
  say "  Turn it on, then HOLD the small pair button on the top (next to the charging port)"
  say "  until the Xbox light flashes FAST."
  say ""
  if [ -t 0 ]; then read -rp "Press Enter when the light is flashing fast… " _; fi
  bluetoothctl power on >/dev/null 2>&1
  bluetoothctl pairable on >/dev/null 2>&1
  printf 'Searching'
  bluetoothctl --timeout 90 scan on >/dev/null 2>&1 &
  local scan=$! mac=""
  for _ in $(seq 90); do
    mac=$(controller_mac)
    [ -n "$mac" ] && break
    printf '.'; sleep 1
  done
  printf '\n'
  if [ -z "$mac" ]; then
    kill "$scan" 2>/dev/null
    bad "Couldn't find the controller. Make sure the light is flashing fast, then run this again."
    exit 1
  fi
  good "Found it: $mac"
  bluetoothctl --timeout 20 pair "$mac" >/dev/null 2>&1
  bluetoothctl trust "$mac" >/dev/null 2>&1
  bluetoothctl --timeout 15 connect "$mac" >/dev/null 2>&1
  kill "$scan" 2>/dev/null
  wait_for_gamepad 20 || {
    bad "It paired but isn't showing up as a gamepad yet."
    say "Try:  $0 fix   and then press the Xbox button."
    exit 1
  }
}

case "${1:-check}" in
  check|status) check ;;
  fix)          fix ;;
  pair)         pair ;;
  -h|--help|help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) say "Unknown command '$1'. Use: check, fix or pair"; exit 1 ;;
esac
