#!/bin/sh
# Lightweight real-time log watcher for Watchtower

LOGFILE="/tmp/watchtower/watchtower.log"
LOCK="/tmp/watchtower/rt_event.lock"
mkdir -p /tmp/watchtower

_log() {
	local dbg=$(uci -q get watchtower.watchtower.debuglevel)
	[ "$dbg" = "0" ] && return
	local clean=$(printf "%s" "$1" | LC_ALL=C tr -cd '\11\40-\176')
	echo "$(date '+%Y-%m-%d %H:%M:%S') [RT] $clean" >> "$LOGFILE"
}

_log "Real-time watcher started"

logread -f 2>/dev/null | while IFS= read -r line; do
	[ "$(uci -q get watchtower.watchtower.watchtower_enable)" = "1" ] || continue
	[ "$(uci -q get watchtower.watchtower.realtime_enable)" = "1" ] || continue

	case "$line" in
		*"Password auth succeeded"*|*"Pubkey auth succeeded"*|*"accepted login"*|*"Bad password attempt"*|*"failed login"*)
			if [ ! -f "$LOCK" ]; then
				touch "$LOCK"
				_log "Triggered by: $line"
				echo "$line" >> /tmp/watchtower/login_monitor
				(
					/usr/bin/watchtower/watchtower event_iface "rt" >/dev/null 2>&1
					sleep 15
					rm -f "$LOCK"
				) &
			fi
			;;
	esac
done
