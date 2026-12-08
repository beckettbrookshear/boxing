#!/usr/bin/env bash
# Helps an Xbox controller work over Bluetooth on Linux (made for the Mac mini's
# old Broadcom Bluetooth 4.0 chip, but works on other machines too).
#
#   tools/xbox-bluetooth.sh            check what's wrong (changes nothing)
#   tools/xbox-bluetooth.sh reconnect  unstick a controller that says "connected"
#                                      but doesn't work (no password needed)
#   tools/xbox-bluetooth.sh fix        fix the usual causes (asks for your password)
#   tools/xbox-bluetooth.sh pair       pair a controller (re-pairs a broken one;
#                                      a working one stays, so this adds player 2)
#   tools/xbox-bluetooth.sh watch      keep running and unstick controllers by itself
#   tools/xbox-bluetooth.sh install    run "watch" automatically every time you log in
#   tools/xbox-bluetooth.sh uninstall  stop doing that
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

# Addresses of all Xbox controllers Bluetooth knows about, one per line.
controller_macs() {
  bluetoothctl devices 2>/dev/null | awk '/Xbox/ {print $2}'
}
# The first one, or empty.
controller_mac() { controller_macs | head -1; }

# Is there a working gamepad device for any controller right now?
gamepad_present() { grep -qi 'Name=.*Xbox' /proc/bus/input/devices 2>/dev/null; }
# ...for this controller? (Bluetooth gamepads list the controller's address as "Uniq")
gamepad_for() { grep -qi "^U: Uniq=$1\$" /proc/bus/input/devices 2>/dev/null; }
is_connected() { bluetoothctl info "$1" 2>/dev/null | grep -q 'Connected: yes'; }

# Bluetooth says "connected" but Linux made no gamepad: a leftover link from when
# the controller slept, or a half-finished connection. Dropping it lets the
# controller connect properly the next time the Xbox button is pressed.
unstick() { # unstick <mac>
  bluetoothctl disconnect "$1" >/dev/null 2>&1
  sleep 2
  bluetoothctl --timeout 10 connect "$1" >/dev/null 2>&1
}

reconnect() {
  local macs; macs=$(controller_macs)
  [ -n "$macs" ] || { bad "No Xbox controller is paired. Run: $0 pair"; exit 1; }
  local mac
  for mac in $macs; do
    if gamepad_for "$mac"; then good "$mac is working"; continue; fi
    if is_connected "$mac"; then
      say "$mac says connected but isn't working. Unsticking it…"
      unstick "$mac"
    fi
  done
  gamepad_present && { good "Controller is working! Open the game and press a button."; return 0; }
  say "Press the Xbox button on the controller (once, don't hold it)."
  wait_for_gamepad 30 || {
    say "Still not working? Try:  $0 fix   (or pair it again:  $0 pair)"
    exit 1
  }
}

watch() {
  say "Watching Xbox controllers. Stuck ones get unstuck automatically. (Ctrl+C to stop)"
  declare -A since=() tried=()
  local mac now
  while true; do
    now=$(date +%s)
    for mac in $(controller_macs); do
      if is_connected "$mac" && ! gamepad_for "$mac"; then
        # Give a fresh connection a few seconds to become a gamepad first,
        # and don't retry the same controller more than every 30 seconds.
        [ -n "${since[$mac]:-}" ] || since[$mac]=$now
        if [ $((now - since[$mac])) -ge 8 ] && [ $((now - ${tried[$mac]:-0})) -ge 30 ]; then
          say "$(date +%T) $mac is stuck (connected, no gamepad). Unsticking."
          tried[$mac]=$now
          unstick "$mac"
          gamepad_for "$mac" && say "$(date +%T) $mac is working again."
        fi
      else
        unset "since[$mac]"
      fi
    done
    sleep 3
  done
}

SERVICE=xbox-bluetooth-watch.service
install_watch() {
  local dir="$HOME/.config/systemd/user" self; self=$(readlink -f "$0")
  mkdir -p "$dir"
  cat >"$dir/$SERVICE" <<EOF
[Unit]
Description=Unstick Xbox controllers on Bluetooth
After=bluetooth.target

[Service]
ExecStart=/usr/bin/env bash "$self" watch
Restart=on-failure
RestartSec=10

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now "$SERVICE" && good "Installed. Stuck controllers now get fixed automatically, even after a restart."
  info "See what it did:  journalctl --user -u $SERVICE"
}
uninstall_watch() {
  systemctl --user disable --now "$SERVICE" 2>/dev/null
  rm -f "$HOME/.config/systemd/user/$SERVICE"
  systemctl --user daemon-reload
  good "Removed the automatic watcher."
}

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
      bad "Says connected, but there is NO gamepad device. It's stuck. Run: $0 reconnect"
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

  local macs mac; macs=$(controller_macs)
  if [ -n "$macs" ]; then
    say "3. Clearing Bluetooth's saved copy of the controller(s)…"
    for mac in $macs; do sudo sh -c "rm -f /var/lib/bluetooth/*/cache/$mac"; done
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
  # Forget controllers that aren't working (re-pairing fixes them); keep working
  # ones, so pairing a second controller for 2-player doesn't drop the first.
  local old keep=""
  for old in $(controller_macs); do
    if gamepad_for "$old"; then
      keep="$keep $old"
      info "Keeping $old (it's working)"
    else
      say "Forgetting the old pairing ($old)…"
      bluetoothctl remove "$old" >/dev/null 2>&1
    fi
  done
  sleep 1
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
    mac=$(controller_macs | grep -vxF -f <(printf '%s\n' none $keep) | head -1)   # a controller we aren't keeping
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
  # BlueZ only pairs when an "agent" is there to approve it, and the agent
  # lives as long as its bluetoothctl session. So pair, trust and connect in ONE
  # session that has an agent, answering "yes" if it asks to authorize.
  # (Extra "yes" lines when nothing was asked are just ignored.)
  {
    echo "agent NoInputNoOutput"; sleep 0.5
    echo "default-agent"; sleep 0.5
    echo "pair $mac"
    for _ in $(seq 12); do sleep 1; echo "yes"; done
    echo "trust $mac"; sleep 1
    echo "connect $mac"
    for _ in $(seq 6); do sleep 1; echo "yes"; done
    echo "quit"
  } | bluetoothctl >/dev/null 2>&1
  kill "$scan" 2>/dev/null
  printf 'Waiting for the controller'
  for _ in $(seq 20); do gamepad_for "$mac" && break; printf '.'; sleep 1; done
  printf '\n'
  if gamepad_for "$mac"; then good "Controller is working! Open the game and press a button."; else
    bad "It paired but isn't showing up as a gamepad yet."
    say "Try:  $0 fix   and then press the Xbox button."
    exit 1
  fi
}

case "${1:-check}" in
  check|status) check ;;
  reconnect)    reconnect ;;
  fix)          fix ;;
  pair)         pair ;;
  watch)        watch ;;
  install)      install_watch ;;
  uninstall)    uninstall_watch ;;
  -h|--help|help) sed -n '2,/^[^#]/p' "$0" | sed '$d; s/^# \{0,1\}//' ;;
  *) say "Unknown command '$1'. Use: check, reconnect, fix, pair, watch, install or uninstall"; exit 1 ;;
esac
