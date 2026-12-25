#!/bin/sh
# Watchtower OUI Manager: initial built-in DB + configurable update/cache policies

BUILTIN_GZ="/usr/bin/watchtower/api/oui_builtin.tsv.gz"
DEFAULT_IEEE_URL="https://standards-oui.ieee.org/oui/oui.txt"
TMP_DIR="/tmp/watchtower"
LITE_REGEX='apple|xiaomi|huawei|honor|oppo|vivo|oneplus|realme|samsung|sony|lg |lenovo|dell|hp |hewlett|asus|tp-link|tplink|mercusys|mercury|tenda|netgear|d-link|dlink|linksys|cisco|aruba|ubiquiti|mikrotik|intel|realtek|broadcom|qualcomm|mediatek|vmware|proxmox|qemu|raspberry|espressif|tuya|google|amazon|microsoft|nintendo|valve|synology|qnap|hikvision|dahua|epson|canon|brother|anker|roborock|dreame|zhejiang|hangzhou|zte|nokia|motorola|htc|meizu|buffalo|belkin|feixun|phicomm|h3c|fiberhome|hisense|tcl|hiwifi|router_unkown|start_net|smartisan|ubq|ibm|oracle|nvidia|amd|gigabyte|msi|asrock|supermicro|acer'

mkdir -p "$TMP_DIR"

_load_cfg() {
	OUI_MODE=$(uci -q get watchtower.watchtower.oui_data)
	OUI_RAM=$(uci -q get watchtower.watchtower.oui_dir)
	OUI_CYCLE=$(uci -q get watchtower.watchtower.oui_update_cycle)
	OUI_SOURCE=$(uci -q get watchtower.watchtower.oui_source)
	OUI_CUSTOM_URL=$(uci -q get watchtower.watchtower.oui_custom_url)
	OUI_DBG=$(uci -q get watchtower.watchtower.debuglevel)

	[ -z "$OUI_MODE" ] && OUI_MODE="0"
	[ -z "$OUI_CYCLE" ] && OUI_CYCLE="30"
	[ -z "$OUI_SOURCE" ] && OUI_SOURCE="ieee"

	if [ "$OUI_RAM" = "1" ]; then
		DB_FILE="${TMP_DIR}/oui_db.tsv"
		CACHE_FILE="${TMP_DIR}/oui_cache.tsv"
		META_FILE="${TMP_DIR}/oui_meta"
	else
		DB_FILE="/usr/bin/watchtower/api/oui_db.tsv"
		CACHE_FILE="/usr/bin/watchtower/api/oui_cache.tsv"
		META_FILE="/usr/bin/watchtower/api/oui_meta"
	fi
}

_oui_log() {
	[ "$OUI_DBG" = "0" ] && return 0
	local prio="daemon.info"
	case "$1" in
		*"[Error]"*) prio="daemon.err" ;;
		*"[Warn]"*) prio="daemon.warn" ;;
	esac
	local clean
	clean=$(printf "%s" "$1" | LC_ALL=C tr -cd '\11\40-\176')
	[ -n "$clean" ] && logger -t watchtower -p "$prio" "[OUI] $clean"
}

_lock() {
	local ldir="${TMP_DIR}/oui_${1}.lock.d" tries=0
	while ! mkdir "$ldir" 2>/dev/null; do
		tries=$((tries + 1))
		if [ "$tries" -ge 150 ]; then
			rm -rf "$ldir" 2>/dev/null
			tries=0
		fi
		sleep 0.1
	done
}

_unlock() {
	rmdir "${TMP_DIR}/oui_${1}.lock.d" 2>/dev/null
}

_mac_prefix() {
	printf "%s" "$1" | tr -cd '0-9a-fA-F' | tr 'a-f' 'A-F' | cut -c1-6
}

_is_local_admin() {
	case "$(printf "%s" "$1" | cut -c2)" in
		2|3|6|7|A|B|E|F) return 0 ;;
	esac
	return 1
}

_fmt_vendor() {
	printf "%s" "$1" | tr -s '\t\r\n' '   ' | sed 's/^[ ]*//;s/[ ]*$//'
}

_lookup_tsv() {
	local file="$1" prefix="$2"
	[ -s "$file" ] || return 1
	awk -F '\t' -v p="$prefix" 'toupper($1) == p {print $2; exit}' "$file"
}

_lookup_builtin() {
	local prefix="$1"
	[ -s "$BUILTIN_GZ" ] || return 1
	gzip -dc "$BUILTIN_GZ" 2>/dev/null | awk -F '\t' -v p="$prefix" 'toupper($1) == p {print $2; exit}'
}

_clean_online_resp() {
	local raw
	raw=$(printf "%s" "$1" | tr -d '\r' | head -n1 | sed 's/^[ \t]*//;s/[ \t]*$//')
	[ -n "$raw" ] || return 1
	case "$raw" in
		*"<"*|*">"*|*"{"*|*"}"*|*"*NO COMPANY*"*|*"*PRIVATE*"*|*"Not Found"*|*"error"*|*"Too Many"*) return 1 ;;
	esac
	[ "${#raw}" -gt 80 ] && return 1
	printf "%s" "$raw"
}

_query_online_single() {
	local prefix="$1" resp="" code="" body=""
	resp=$(curl -sS --connect-timeout 4 --max-time 6 -w "\n%{http_code}" "https://api.maclookup.app/v2/macs/${prefix}/company/name" 2>/dev/null)
	code=$(printf "%s" "$resp" | tail -n1)
	body=$(printf "%s" "$resp" | sed '$d')
	if [ "$code" = "200" ]; then
		_clean_online_resp "$body" && return 0
	fi

	resp=$(curl -sS --connect-timeout 4 --max-time 6 -w "\n%{http_code}" "https://api.macvendors.com/${prefix}" 2>/dev/null)
	code=$(printf "%s" "$resp" | tail -n1)
	body=$(printf "%s" "$resp" | sed '$d')
	if [ "$code" = "200" ]; then
		_clean_online_resp "$body" && return 0
	fi
	return 1
}

cmd_lookup() {
	_load_cfg
	[ -z "$OUI_MODE" ] || [ "$OUI_MODE" = "off" ] && return 0
	local prefix vendor=""
	prefix=$(_mac_prefix "$1")
	[ "${#prefix}" -eq 6 ] || return 0

	vendor=$(_lookup_tsv "$DB_FILE" "$prefix")
	if [ -z "$vendor" ]; then
		vendor=$(_lookup_tsv "$CACHE_FILE" "$prefix")
	fi
	if [ -z "$vendor" ]; then
		vendor=$(_lookup_builtin "$prefix")
	fi
	if [ -z "$vendor" ] && [ "$OUI_MODE" = "3" ] && ! _is_local_admin "$prefix"; then
		_lock cache
		vendor=$(_lookup_tsv "$CACHE_FILE" "$prefix")
		if [ -z "$vendor" ]; then
			vendor=$(_query_online_single "$prefix")
			if [ -n "$vendor" ]; then
				mkdir -p "$(dirname "$CACHE_FILE")"
				printf "%s\t%s\n" "$prefix" "$vendor" >> "$CACHE_FILE"
			fi
		fi
		_unlock cache
	fi

	[ -n "$vendor" ] && _fmt_vendor "$vendor"
}

cmd_update() {
	_load_cfg
	local force=0 is_startup=0 target_mode="$OUI_MODE" arg
	for arg in "$@"; do
		case "$arg" in
			--force) force=1 ;;
			--startup) is_startup=1 ;;
			--mode=1) target_mode="1" ;;
			--mode=2) target_mode="2" ;;
		esac
	done

	if [ "$target_mode" != "1" ] && [ "$target_mode" != "2" ]; then
		if [ "$force" -eq 1 ]; then
			target_mode="1"
		else
			return 0
		fi
	fi

	if [ "$force" -eq 0 ] && [ -s "$DB_FILE" ]; then
		local existing_rows
		existing_rows=$(wc -l < "$DB_FILE" 2>/dev/null || echo 0)
		if [ "$existing_rows" -ge 10 ]; then
			case "$OUI_CYCLE" in
				0) return 0 ;;
				startup) [ "$is_startup" -eq 0 ] && return 0 ;;
				*)
					if [ "$OUI_CYCLE" -gt 0 ] 2>/dev/null; then
						local mtime now
						mtime=$(date -r "$DB_FILE" +%s 2>/dev/null || echo 0)
						now=$(date +%s)
						if [ "$mtime" -gt 0 ] && [ $((now - mtime)) -lt $((OUI_CYCLE * 86400)) ]; then
							return 0
						fi
					fi
					;;
			esac
		fi
	fi

	local src_url="$DEFAULT_IEEE_URL"
	if [ "$OUI_SOURCE" = "custom" ] && [ -n "$OUI_CUSTOM_URL" ]; then
		src_url="$OUI_CUSTOM_URL"
	fi

	_lock update
	local raw_tmp="${TMP_DIR}/oui_raw.$$"
	local out_tmp="${TMP_DIR}/oui_out.$$"
	local err_file="${TMP_DIR}/oui_last_err"
	rm -f "$raw_tmp" "$out_tmp" "$err_file"

	_oui_log "Downloading OUI database from ${src_url}"
	if ! curl -fsSL --connect-timeout 10 --max-time 120 -o "$raw_tmp" "$src_url" 2>/dev/null; then
		if ! wget -q -t 2 -T 30 -O "$raw_tmp" "$src_url" 2>/dev/null; then
			rm -f "$raw_tmp" "$out_tmp"
			echo "download_failed" > "$err_file"
			_unlock update
			_oui_log "[Error] Failed to download OUI database"
			return 1
		fi
	fi

	awk -v mode="$target_mode" -v re="$LITE_REGEX" '
		function emit(p, v) {
			if (p !~ /^[0-9A-F]{6}$/ || v == "") return
			if (mode == "1" && tolower(v) !~ re) return
			print p "\t" v
		}
		/\(base 16\)/ {
			p = toupper($1)
			sub(/\r$/, "")
			sub(/^[^)]*\)[ \t]+/, "")
			gsub(/[ \t]+/, " ")
			sub(/^[ \t]+|[ \t]+$/, "")
			emit(p, $0)
			next
		}
		/^[0-9A-Fa-f]{6}\t/ {
			sub(/\r$/, "")
			p = toupper(substr($0, 1, 6))
			v = substr($0, 8)
			gsub(/[ \t]+/, " ", v)
			sub(/^[ \t]+|[ \t]+$/, "", v)
			emit(p, v)
		}
	' "$raw_tmp" > "$out_tmp"
	rm -f "$raw_tmp"

	local count min_rows=10
	count=$(wc -l < "$out_tmp" 2>/dev/null || echo 0)
	[ "$OUI_SOURCE" = "custom" ] && min_rows=1
	if [ "$count" -lt "$min_rows" ]; then
		rm -f "$out_tmp"
		echo "parse_invalid" > "$err_file"
		_unlock update
		_oui_log "[Error] Parsed OUI data invalid (${count} entries)"
		return 1
	fi

	mkdir -p "$(dirname "$DB_FILE")"
	mv -f "$out_tmp" "$DB_FILE"
	local now_str
	now_str=$(date "+%Y-%m-%d %H:%M:%S")
	printf "updated_at=%s\ncount=%s\nscope=%s\nsource=%s\n" "$now_str" "$count" "$target_mode" "$src_url" > "$META_FILE"
	_unlock update
	_oui_log "OUI database updated (${count} entries, scope=${target_mode})"
	return 0
}

cmd_auto() {
	_load_cfg
	[ "$OUI_MODE" = "1" ] || [ "$OUI_MODE" = "2" ] || return 0
	cmd_update "$@"
}

cmd_reset_db() {
	rm -f \
		/usr/bin/watchtower/api/oui_db.tsv \
		/usr/bin/watchtower/api/oui_meta \
		/usr/bin/watchtower/oui_base.txt \
		"${TMP_DIR}/oui_db.tsv" \
		"${TMP_DIR}/oui_meta" \
		"${TMP_DIR}/oui_base.txt" \
		"${TMP_DIR}/oui_last_err" >/dev/null 2>&1
	_load_cfg
	_oui_log "Restored local OUI DB to built-in baseline"
	return 0
}

cmd_clear_cache() {
	rm -f \
		/usr/bin/watchtower/api/oui_cache.tsv \
		"${TMP_DIR}/oui_cache.tsv" >/dev/null 2>&1
	_load_cfg
	_oui_log "Cleared OUI online query cache"
	return 0
}

cmd_clear() {
	rm -f \
		/usr/bin/watchtower/api/oui_db.tsv \
		/usr/bin/watchtower/api/oui_cache.tsv \
		/usr/bin/watchtower/api/oui_meta \
		/usr/bin/watchtower/oui_base.txt \
		"${TMP_DIR}/oui_db.tsv" \
		"${TMP_DIR}/oui_cache.tsv" \
		"${TMP_DIR}/oui_meta" \
		"${TMP_DIR}/oui_base.txt" \
		"${TMP_DIR}/oui_last_err" >/dev/null 2>&1
	_load_cfg
	_oui_log "Cleared local OUI updated DB and online cache"
	return 0
}

cmd_status() {
	_load_cfg
	local builtin_count=0 count_cache="${TMP_DIR}/oui_builtin.count"
	if [ -s "$BUILTIN_GZ" ]; then
		if [ -s "$count_cache" ]; then
			builtin_count=$(cat "$count_cache" 2>/dev/null | tr -d ' ')
		else
			builtin_count=$(gzip -dc "$BUILTIN_GZ" 2>/dev/null | wc -l | tr -d ' ')
			echo "$builtin_count" > "$count_cache"
		fi
	fi

	local db_exists=false db_count=0 db_size=0 db_mtime="" db_scope="" cache_count=0 updating=false last_error=""
	[ -d "${TMP_DIR}/oui_update.lock.d" ] && updating=true
	[ -s "${TMP_DIR}/oui_last_err" ] && last_error=$(cat "${TMP_DIR}/oui_last_err" 2>/dev/null)
	if [ -s "$DB_FILE" ]; then
		db_exists=true
		db_count=$(wc -l < "$DB_FILE" 2>/dev/null | tr -d ' ')
		db_size=$(wc -c < "$DB_FILE" 2>/dev/null | tr -d ' ')
		db_mtime=$(date -r "$DB_FILE" "+%Y-%m-%d %H:%M:%S" 2>/dev/null || echo "")
		if [ -s "$META_FILE" ]; then
			db_scope=$(awk -F '=' '$1=="scope"{print $2; exit}' "$META_FILE" 2>/dev/null)
		fi
	fi
	if [ -s "$CACHE_FILE" ]; then
		cache_count=$(wc -l < "$CACHE_FILE" 2>/dev/null | tr -d ' ')
	fi

	/usr/bin/jq -n \
		--arg mode "${OUI_MODE:-}" \
		--arg storage "${OUI_RAM:-0}" \
		--arg cycle "${OUI_CYCLE}" \
		--arg source "${OUI_SOURCE}" \
		--arg db_path "$DB_FILE" \
		--arg db_mtime "$db_mtime" \
		--arg db_scope "$db_scope" \
		--arg last_error "$last_error" \
		--argjson builtin_count "${builtin_count:-0}" \
		--argjson db_exists "$db_exists" \
		--argjson db_count "${db_count:-0}" \
		--argjson db_size "${db_size:-0}" \
		--argjson cache_count "${cache_count:-0}" \
		--argjson updating "$updating" \
		'{
			mode: $mode,
			storage: $storage,
			cycle: $cycle,
			source: $source,
			builtin_count: $builtin_count,
			db_path: $db_path,
			db_exists: $db_exists,
			db_count: $db_count,
			db_size: $db_size,
			db_mtime: $db_mtime,
			db_scope: $db_scope,
			cache_count: $cache_count,
			updating: $updating,
			last_error: $last_error
		}'
}

case "$1" in
	lookup) cmd_lookup "$2" ;;
	update) shift; cmd_update "$@" ;;
	update-bg) shift; ( cmd_update --force "$@" ) </dev/null >/dev/null 2>&1 & ;;
	auto) shift; cmd_auto "$@" ;;
	reset-db) cmd_reset_db ;;
	clear-cache) cmd_clear_cache ;;
	clear) cmd_clear ;;
	status) cmd_status ;;
	*) echo "Usage: $0 {lookup <mac>|update [--force]|update-bg|auto|reset-db|clear-cache|clear|status}" >&2; exit 1 ;;
esac
