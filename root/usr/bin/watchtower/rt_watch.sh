#!/bin/sh
# Lightweight real-time log watcher for Watchtower

LOCK="/tmp/watchtower/rt_trigger.lock.d"
FIFO="/tmp/watchtower/rt_logread.fifo"
LOGREAD_PID=""
mkdir -p /tmp/watchtower

_log() {
	local dbg=$(uci -q get watchtower.watchtower.debuglevel)
	[ "$dbg" = "0" ] && return
	local clean=$(printf "%s" "$1" | LC_ALL=C tr -cd '\11\40-\176')
	logger -t watchtower -p daemon.info "[RT] $clean"
}

_cleanup() {
	[ -n "$LOGREAD_PID" ] && kill "$LOGREAD_PID" 2>/dev/null
	rm -rf "$FIFO" "$LOCK"
	exit 0
}

trap _cleanup TERM INT EXIT

rm -rf "$FIFO" "$LOCK"
mkfifo "$FIFO" || exit 1

_log "Real-time watcher started"

logread -f </dev/null >"$FIFO" 2>/dev/null &
LOGREAD_PID=$!

while IFS= read -r line; do
	[ "$(uci -q get watchtower.watchtower.watchtower_enable)" = "1" ] || continue
	[ "$(uci -q get watchtower.watchtower.realtime_enable)" = "1" ] || continue

	case "$line" in
		*" watchtower: "*|*" watchtower["*) continue ;;
		*"Password auth succeeded"*|*"Pubkey auth succeeded"*|*"accepted login"*|*"Bad password attempt"*|*"failed login"*|*"Login attempt for nonexistent user from"*)
			w1=$(uci -q get watchtower.watchtower.web_logged)
			w2=$(uci -q get watchtower.watchtower.ssh_logged)
			w3=$(uci -q get watchtower.watchtower.web_login_failed)
			w4=$(uci -q get watchtower.watchtower.ssh_login_failed)
			[ "$w1" = "1" ] || [ "$w2" = "1" ] || [ "$w3" = "1" ] || [ "$w4" = "1" ] || continue
			echo "$line" >> /tmp/watchtower/login_monitor
			if mkdir "$LOCK" 2>/dev/null; then
				_log "Triggered by: $line"
				(
					while [ -s /tmp/watchtower/login_monitor ]; do
						/usr/bin/watchtower/watchtower event_iface "rt" </dev/null >/dev/null 2>&1
						sleep 2
					done
					rmdir "$LOCK" 2>/dev/null
				) &
			fi
			;;
	esac
done < "$FIFO"
