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
				line = line.replace(/\s+(?:daemon|user|authpriv|local\d+)\.\w+\s+watchtower(?:\[\d+\])?:\s*/i, ' [' + sev + '] ');
				out.push(line);
			}
			return out;
		}).catch(function () {
			return [];
		});
	});
}

return view.extend({
	load: function () {
		return readWatchtowerLogs();
	},

	render: function (logLines) {
		var isZh = /^(zh|zh-cn|zh_cn|zh-hans)/i.test((L.env && L.env.lang) || document.documentElement.lang || '');
		function tr(en, zh) {
			var t = _(en);
			if (t === en && isZh && zh) return zh;
			return isZh ? t.replace(/\bWatchtower\b/gi, '守望哨') : t;
		}
		var lines = Array.isArray(logLines) ? logLines : [];
		var filterText = '';
		var filterLevel = '';
		var pollInFlight = false;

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
			'aria-label': tr('Log Level', '日志级别'),
			'change': function (ev) {
				filterLevel = ev.target.value || '';
				renderLog(false);
			}
		}, [
			E('option', { 'value': '' }, tr('All Levels', '全部级别')),
			E('option', { 'value': 'ERR' }, 'ERR'),
			E('option', { 'value': 'WARN' }, 'WARN'),
			E('option', { 'value': 'INFO' }, 'INFO')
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

		function renderLog(forceScroll) {
			var wasAtBottom = forceScroll || isNearBottom();
			var matched = lines.filter(function (line) {
				if (filterLevel && line.indexOf('[' + filterLevel + ']') === -1)
					return false;
				if (filterText && line.toLowerCase().indexOf(filterText) === -1)
					return false;
				return true;
			});

			countPill.textContent = (filterText || filterLevel)
				? (matched.length + ' / ' + lines.length)
				: String(lines.length);

			if (lines.length === 0) {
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
				btn.disabled = true;
				btn.textContent = _('Refreshing...');
				readWatchtowerLogs().then(function (nextLines) {
					lines = Array.isArray(nextLines) ? nextLines : [];
					renderLog(false);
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
			return readWatchtowerLogs().then(function (nextLines) {
				lines = Array.isArray(nextLines) ? nextLines : [];
				renderLog(false);
			}).finally(function () {
				pollInFlight = false;
			});
		}, 5);

		return E('div', { 'class': 'cbi-map' }, [
			common.injectStyles(),
			E('div', { 'class': 'pb-title-box' }, [
				E('h2', { 'class': 'pb-page-title', 'name': 'content' }, tr('Watchtower Log', '守望哨日志')),
				E('div', { 'class': 'cbi-map-descr' }, tr('Displays real-time logs and status records produced by Watchtower.', '展示守望哨实时产生的运行日志与状态记录。'))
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
