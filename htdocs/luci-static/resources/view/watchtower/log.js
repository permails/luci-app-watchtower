// Author: permails <logo@permails.com>
'use strict';
'require fs';
'require poll';
'require rpc';
'require view';
'require watchtower.common as common';

var callLogRead = rpc.declare({
	object: 'log',
	method: 'read',
	params: [ 'lines', 'stream', 'oneshot' ],
	expect: { log: [] }
});

var SEVERITY_NAMES = [ 'EMERG', 'ALERT', 'CRIT', 'ERR', 'WARN', 'NOTICE', 'INFO', 'DEBUG' ];

function formatTimestamp(tsVal) {
	if (!tsVal) return '';
	var ts = tsVal < 1e12 ? tsVal * 1000 : tsVal;
	var d = new Date(ts);
	if (isNaN(d.getTime())) return '';
	var pad = function (n) { return (n < 10 ? '0' : '') + n; };
	return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
		pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function readWatchtowerLogs() {
	return callLogRead(1000, false, true).then(function (entries) {
		var lines = [];
		for (var i = 0; i < (entries || []).length; i++) {
			var e = entries[i];
			var msg = (e && e.msg) ? String(e.msg) : '';
			if (!/^watchtower(?:\[\d+\])?:/i.test(msg)) continue;
			var body = msg.replace(/^watchtower(?:\[\d+\])?:\s*/i, '');
			var sev = (typeof e.priority === 'number') ? (SEVERITY_NAMES[e.priority % 8] || 'INFO') : 'INFO';
			var ts = formatTimestamp(e.time);
			lines.push((ts ? ts + ' ' : '') + '[' + sev + '] ' + body);
		}
		return lines;
	}).catch(function () {
		return fs.exec_direct('/sbin/logread', [ '-e', 'watchtower' ]).then(function (raw) {
			var rows = (raw || '').replace(/\r\n/g, '\n').split('\n');
			var out = [];
			for (var i = 0; i < rows.length; i++) {
				var line = rows[i].trim();
				if (!line) continue;
				var sev = 'INFO';
				if (/\b(?:daemon|user|authpriv)\.(?:err|crit|alert|emerg)\b/i.test(line)) sev = 'ERR';
				else if (/\b(?:daemon|user|authpriv)\.warn\b/i.test(line)) sev = 'WARN';
				else if (/\b(?:daemon|user|authpriv)\.notice\b/i.test(line)) sev = 'NOTICE';
				else if (/\b(?:daemon|user|authpriv)\.debug\b/i.test(line)) sev = 'DEBUG';
				line = line.replace(/\s+(?:daemon|user|authpriv|local\d+)\.\w+\s+watchtower(?:\[\d+\])?:\s*/i, ' [' + sev + '] ');
				out.push(line);
			}
			return out;
		});
	});
}

return view.extend({
	load: function () {
		return readWatchtowerLogs().then(function (lines) {
			return { lines: lines, error: null };
		}).catch(function (err) {
			return { lines: [], error: err || new Error('Log read failed') };
		});
	},

	render: function (logState) {
		var initial = Array.isArray(logState) ? { lines: logState, error: null } : (logState || { lines: [], error: null });
		var lines = Array.isArray(initial.lines) ? initial.lines : [];
		var loadError = !!initial.error;
		var filterText = '';
		var filterLevel = '';
		var pollInFlight = false;
		var reqGate = common.createRequestGate();

		var countPill = E('span', { 'class': 'pb-count-pill' }, '0');
		var logTextarea = E('textarea', {
			'id': 'watchtower_log_textarea',
			'class': 'pb-log-textarea',
			'wrap': 'off',
			'readonly': 'readonly'
		});

		var autoRefreshCheckbox = E('input', {
			'type': 'checkbox',
			'id': 'watchtower_auto_refresh',
			'checked': 'checked'
		});

		var levelSelect = E('select', {
			'aria-label': _('Log Level'),
			'change': function (ev) {
				filterLevel = ev.target.value || '';
				renderLog(false);
			}
		}, [
			E('option', { 'value': '' }, _('All Levels')),
			E('option', { 'value': 'ERR' }, 'ERR'),
			E('option', { 'value': 'WARN' }, 'WARN'),
			E('option', { 'value': 'NOTICE' }, 'NOTICE'),
			E('option', { 'value': 'INFO' }, 'INFO'),
			E('option', { 'value': 'DEBUG' }, 'DEBUG')
		]);

		var filterInput = E('input', {
			'type': 'text',
			'placeholder': _('Filter log lines...'),
			'input': function (ev) {
				filterText = (ev.target.value || '').trim().toLowerCase();
				renderLog(false);
			}
		});

		function isNearBottom() {
			return (logTextarea.scrollHeight - logTextarea.scrollTop - logTextarea.clientHeight) < 24;
		}

		function scrollBottom() {
			logTextarea.scrollTop = logTextarea.scrollHeight;
		}

		function matchesLevel(line, level) {
			if (!level) return true;
			if (level === 'ERR') {
				return /\[(?:EMERG|ALERT|CRIT|ERR)\]/.test(line);
			}
			return line.indexOf('[' + level + ']') !== -1;
		}

		function renderLog(forceScroll) {
			var wasAtBottom = forceScroll || isNearBottom();
			var matched = lines.filter(function (line) {
				if (!matchesLevel(line, filterLevel))
					return false;
				if (filterText && line.toLowerCase().indexOf(filterText) === -1)
					return false;
				return true;
			});

			countPill.textContent = (filterText || filterLevel)
				? (matched.length + ' / ' + lines.length)
				: String(lines.length);

			if (loadError && lines.length === 0) {
				logTextarea.value = _('Failed to load logs. Retrying automatically...');
			} else if (lines.length === 0) {
				logTextarea.value = _('Log is empty.');
			} else if (matched.length === 0) {
				logTextarea.value = _('No matching log entries.');
			} else {
				logTextarea.value = matched.join('\n');
			}

			if (wasAtBottom) {
				scrollBottom();
			}
		}

		var refreshBtn = E('button', {
			'type': 'button',
			'class': 'cbi-button cbi-button-action',
			'click': function (ev) {
				var btn = ev.currentTarget;
				var orig = btn.textContent;
				var ticket = reqGate.next();
				btn.disabled = true;
				btn.textContent = _('Refreshing...');
				readWatchtowerLogs().then(function (nextLines) {
					if (!reqGate.isLatest(ticket)) return;
					loadError = false;
					lines = Array.isArray(nextLines) ? nextLines : [];
					renderLog(false);
				}).catch(function () {
					if (!reqGate.isLatest(ticket)) return;
					loadError = true;
					renderLog(false);
					common.showToast(_('Failed to refresh logs. Retrying automatically.'), 'error');
				}).finally(function () {
					btn.disabled = false;
					btn.textContent = orig;
				});
			}
		}, _('Refresh'));

		var topBtn = E('button', {
			'type': 'button',
			'class': 'cbi-button cbi-button-neutral',
			'click': function () {
				logTextarea.scrollTop = 0;
			}
		}, _('Top'));

		var bottomBtn = E('button', {
			'type': 'button',
			'class': 'cbi-button cbi-button-neutral',
			'click': scrollBottom
		}, _('Bottom'));

		renderLog(true);
		window.setTimeout(scrollBottom, 80);

		poll.add(function () {
			if (!autoRefreshCheckbox.checked || document.hidden || pollInFlight || !document.getElementById('watchtower_log_textarea'))
				return;
			pollInFlight = true;
			var ticket = reqGate.next();
			return readWatchtowerLogs().then(function (nextLines) {
				if (!reqGate.isLatest(ticket)) return;
				loadError = false;
				lines = Array.isArray(nextLines) ? nextLines : [];
				renderLog(false);
			}).catch(function () {
				if (!reqGate.isLatest(ticket)) return;
				if (!loadError) {
					loadError = true;
					renderLog(false);
					common.showToast(_('Failed to refresh logs. Retrying automatically.'), 'error');
				}
			}).finally(function () {
				pollInFlight = false;
			});
		}, 5);

		return E('div', { 'class': 'cbi-map' }, [
			common.injectStyles(),
			E('div', { 'class': 'pb-title-box' }, [
				E('h2', { 'class': 'pb-page-title', 'name': 'content' }, _('Watchtower Log')),
				E('div', { 'class': 'cbi-map-descr' }, _('Displays real-time logs and status records produced by Watchtower.'))
			]),
			E('div', { 'class': 'pb-panel' }, [
				E('div', { 'class': 'pb-log-card' }, [
					E('div', { 'class': 'pb-log-head' }, [
						E('div', { 'class': 'pb-header-title' }, [
							E('h3', {}, _('Runtime Log')),
							countPill
						]),
						E('div', { 'class': 'pb-toolbar' }, [
							levelSelect,
							filterInput,
							E('label', { 'class': 'pb-log-check', 'for': 'watchtower_auto_refresh' }, [
								autoRefreshCheckbox,
								_('Auto Refresh')
							]),
							topBtn,
							bottomBtn,
							refreshBtn
						])
					]),
					E('div', { 'class': 'pb-log-body' }, [logTextarea])
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
