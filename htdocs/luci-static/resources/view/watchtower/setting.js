// Author: permails <logo@permails.com>
'use strict';
'require dom';
'require form';
'require fs';
'require rpc';
'require ui';
'require uci';
'require view';
'require watchtower.common as common';

var callHostHints = rpc.declare({
	object: 'luci-rpc',
	method: 'getHostHints',
	expect: { '': {} }
});

var callNetworkDevices = rpc.declare({
	object: 'luci-rpc',
	method: 'getNetworkDevices',
	expect: { '': {} }
});

return view.extend({
	load: function () {
		return Promise.all([
			callHostHints(),
			callNetworkDevices(),
			common.readFile('/usr/bin/watchtower/api/diy.json'),
			common.readFile('/usr/bin/watchtower/api/ipv4.list'),
			common.readFile('/usr/bin/watchtower/api/ipv6.list'),
			common.readFile('/usr/bin/watchtower/api/known_macs'),
			fs.exec_direct('/usr/bin/watchtower/oui.sh', ['status']).catch(function () { return '{}'; }),
			uci.load('watchtower')
		]);
	},

	render: function (data) {
		var hosts = data[0] || {};
		var devices = data[1] || {};
		var diyJsonContent = data[2] || '';
		var ipv4ListContent = data[3] || '';
		var ipv6ListContent = data[4] || '';
		var knownMacsContent = data[5] || '';
		var ouiStatus = {};
		try { ouiStatus = JSON.parse(data[6] || '{}') || {}; } catch (e) { ouiStatus = {}; }

		var m, s, o;

		m = new form.Map('watchtower', _('Settings'),
			_('Configure push channels, notification triggers, schedules, Do Not Disturb rules, and advanced options.'));

		s = m.section(form.NamedSection, 'watchtower', 'watchtower');
		s.anonymous = true;
		s.addremove = false;

		s.tab('basic', _('Basic Settings'));
		s.tab('realtime', _('Instant Push'));
		s.tab('crontab', _('Scheduled Push'));
		s.tab('disturb', _('Do Not Disturb (DND)'));
		s.tab('advanced', _('Advanced Settings'));

		var groupHeaders = {};
		function markGroup(opt, title, desc) {
			if (opt && opt.option) {
				groupHeaders[opt.option] = { title: title, desc: desc || '' };
			}
			return opt;
		}

		var MAC_RE = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/;
		function isEmptyVal(v) {
			return v == null || String(v).trim() === '';
		}
		function validateHttpUrl(section_id, value, prefix) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v))
				return _('Must be a valid http:// or https:// URL without spaces.');
			if (prefix && v.indexOf(prefix) !== 0)
				return _('Must start with %s').format(prefix);
			return true;
		}
		function validateUrlList(section_id, value) {
			if (isEmptyVal(value)) return true;
			var lines = String(value).replace(/\r\n/g, '\n').split('\n');
			for (var i = 0; i < lines.length; i++) {
				var line = lines[i].trim();
				if (!line) continue;
				if (!/^https?:\/\/[^\s]+$/i.test(line))
					return _('Line %d is not a valid http(s) URL.').format(i + 1);
			}
			return true;
		}
		function validateEmail(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
				return _('Must be a valid email address.');
			return true;
		}
		function validateNoSpaces(section_id, value) {
			if (isEmptyVal(value)) return true;
			if (/\s/.test(String(value)))
				return _('Must not contain spaces or line breaks.');
			return true;
		}
		function validateWebhookKey(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (/\s/.test(String(value)))
				return _('Must not contain spaces or line breaks.');
			if (/^https?:\/\//i.test(v))
				return _('Enter only the key/token suffix, not the full URL.');
			return true;
		}
		function validateTgToken(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (!/^\d+:[A-Za-z0-9_-]{10,}$/.test(v))
				return _('Format must be BotID:Secret (e.g. 123456:ABC...).');
			return true;
		}
		function validateTgChatId(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (!/^(-?\d+|@[A-Za-z0-9_]{3,})$/.test(v))
				return _('Must be a numeric ID or @channel username.');
			return true;
		}
		function validateBarkLevel(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (v !== 'active' && v !== 'timeSensitive' && v !== 'passive')
				return _('Must be active, timeSensitive, or passive.');
			return true;
		}
		function validateJsonText(section_id, value) {
			if (isEmptyVal(value)) return true;
			try {
				var obj = JSON.parse(value);
				if (!obj || typeof obj !== 'object' || Array.isArray(obj))
					return _('Custom Push JSON must be a JSON object.');
			} catch (e) {
				return _('Invalid JSON syntax: %s').format(e.message || '');
			}
			return true;
		}
		function validateDeviceAlias(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			var idx = v.indexOf('-');
			if (idx <= 0 || idx >= v.length - 1)
				return _('Format must be MAC-Alias (e.g. AA:BB:CC:DD:EE:FF-MyPhone).');
			var mac = v.slice(0, idx).trim();
			var alias = v.slice(idx + 1).trim();
			if (!MAC_RE.test(mac) || !alias)
				return _('Format must be MAC-Alias (e.g. AA:BB:CC:DD:EE:FF-MyPhone).');
			return true;
		}
		function validateMacGroup(section_id, value) {
			if (isEmptyVal(value)) return true;
			var parts = String(value).trim().split('|');
			for (var i = 0; i < parts.length; i++) {
				if (!MAC_RE.test(parts[i].trim()))
					return _('Must be MAC or MAC|MAC (e.g. AA:BB:CC:DD:EE:FF).');
			}
			return true;
		}
		function validateMacListLines(section_id, value) {
			if (isEmptyVal(value)) return true;
			var lines = String(value).replace(/\r\n/g, '\n').split('\n');
			for (var i = 0; i < lines.length; i++) {
				var line = lines[i].trim();
				if (!line) continue;
				if (!MAC_RE.test(line))
					return _('Line %d is not a valid MAC address.').format(i + 1);
			}
			return true;
		}
		function validatePositiveFloat(section_id, value) {
			if (isEmptyVal(value)) return true;
			var n = Number(value);
			if (!isFinite(n) || n <= 0)
				return _('Must be greater than 0.');
			return true;
		}
		function validateSingleLine(section_id, value) {
			if (isEmptyVal(value)) return true;
			if (/[\r\n\0]/.test(String(value)))
				return _('Must be a single line without line breaks.');
			return true;
		}

		/* ================= Basic Settings Tab ================= */
		o = markGroup(
			s.taboption('basic', form.ListValue, 'jsonpath', _('Push Mode')),
			_('Push Channel & Test'),
			_('Select notification service and configure credentials.')
		);
		o.default = '/usr/bin/watchtower/api/telegram.json';
		o.rmempty = false;
		o.value('/usr/bin/watchtower/api/telegram.json', _('Telegram Bot'));
		o.value('/usr/bin/watchtower/api/discord.json', _('Discord'));
		o.value('/usr/bin/watchtower/api/ntfy.json', _('ntfy'));
		o.value('/usr/bin/watchtower/api/smtp.json', _('Email (SMTP)'));
		o.value('/usr/bin/watchtower/api/slack.json', _('Slack'));
		o.value('/usr/bin/watchtower/api/mattermost.json', _('Mattermost'));
		o.value('/usr/bin/watchtower/api/bark.json', _('Bark'));
		o.value('/usr/bin/watchtower/api/dingding.json', _('DingTalk'));
		o.value('/usr/bin/watchtower/api/ent_wechat.json', _('WeCom'));
		o.value('/usr/bin/watchtower/api/feishu.json', _('Feishu'));
		o.value('/usr/bin/watchtower/api/diy.json', _('Custom Push'));

		/* Discord */
		o = s.taboption('basic', form.Value, 'discord_webhook', _('Discord Webhook URL'),
			_('Starts with https://discord.com/api/webhooks/'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/discord.json');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v, 'https://discord.com/api/webhooks/'); };

		/* ntfy */
		o = s.taboption('basic', form.Value, 'ntfy_server', _('ntfy Server URL'),
			_('Defaults to https://ntfy.sh'));
		o.default = 'https://ntfy.sh';
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/ntfy.json');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v); };

		o = s.taboption('basic', form.Value, 'ntfy_topic', _('ntfy Topic'));
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/ntfy.json');
		o.validate = validateNoSpaces;

		/* Email (SMTP) */
		o = s.taboption('basic', form.Value, 'smtp_server', _('SMTP Server'),
			_('SMTP server hostname, e.g. smtp.gmail.com or smtp.qq.com'));
		o.datatype = 'host';
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/smtp.json');

		o = s.taboption('basic', form.Value, 'smtp_port', _('SMTP Port'));
		o.default = '465';
		o.datatype = 'port';
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/smtp.json');

		o = s.taboption('basic', form.ListValue, 'smtp_tls', _('Encryption'));
		o.default = 'ssl';
		o.value('ssl', _('SSL/TLS (Port 465)'));
		o.value('starttls', _('STARTTLS (Port 587)'));
		o.value('none', _('None (Port 25)'));
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/smtp.json');

		o = s.taboption('basic', form.Value, 'smtp_user', _('SMTP Username'),
			_('Email account username used for SMTP authentication.'));
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/smtp.json');
		o.validate = validateNoSpaces;

		o = s.taboption('basic', form.Value, 'smtp_pass', _('SMTP Password / App Password'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/smtp.json');

		o = s.taboption('basic', form.Value, 'smtp_from', _('Sender Address'),
			_('Optional, defaults to SMTP Username if left blank.'));
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/smtp.json');
		o.validate = validateEmail;

		o = s.taboption('basic', form.Value, 'smtp_to', _('Recipient Address'),
			_('Destination email address to receive alerts.'));
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/smtp.json');
		o.validate = validateEmail;

		/* Telegram */
		o = s.taboption('basic', form.Value, 'tg_token', _('Telegram Bot Token'),
			_('Created via @BotFather'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/telegram.json');
		o.validate = validateTgToken;

		o = s.taboption('basic', form.Value, 'tg_chatid', _('Telegram Chat ID'),
			_('User ID or group ID'));
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/telegram.json');
		o.validate = validateTgChatId;

		/* Slack */
		o = s.taboption('basic', form.Value, 'slack_webhook', _('Slack Webhook URL'),
			_('Starts with https://hooks.slack.com/services/'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/slack.json');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v, 'https://hooks.slack.com/services/'); };

		/* Mattermost */
		o = s.taboption('basic', form.Value, 'mattermost_webhook', _('Mattermost Webhook URL'),
			_('Starts with https://your-mattermost/hooks/'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/mattermost.json');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v); };

		/* DingTalk */
		o = s.taboption('basic', form.Value, 'dd_webhook', _('Webhook'),
			_('Enter only the value after access_token='));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/dingding.json');
		o.validate = validateWebhookKey;

		/* WeCom */
		o = s.taboption('basic', form.Value, 'we_webhook', _('Webhook'),
			_('Enter only the value after key='));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/ent_wechat.json');
		o.validate = validateWebhookKey;

		/* Feishu */
		o = s.taboption('basic', form.Value, 'fs_webhook', _('WebHook'),
			_('Enter only the value after /hook/'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/feishu.json');
		o.validate = validateWebhookKey;

		/* Bark */
		o = s.taboption('basic', form.Value, 'bark_token', _('Bark Token'),
			_('Device key from the Bark app'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');
		o.validate = validateNoSpaces;

		o = s.taboption('basic', form.Flag, 'bark_srv_enable', _('Self-hosted Bark Server'));
		o.default = '0';
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');

		o = s.taboption('basic', form.Value, 'bark_srv', _('Bark Server'),
			_('e.g. https://your.domain:port'));
		o.rmempty = true;
		o.depends('bark_srv_enable', '1');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v); };

		o = s.taboption('basic', form.Value, 'bark_sound', _('Bark Sound'),
			_('e.g. silence.caf'));
		o.rmempty = true;
		o.default = 'silence.caf';
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');
		o.validate = validateNoSpaces;

		o = s.taboption('basic', form.Flag, 'bark_icon_enable', _('Bark Notification Icon'));
		o.default = '0';
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');

		o = s.taboption('basic', form.Value, 'bark_icon', _('Bark Icon'),
			_('Icon image URL (iOS 15+)'));
		o.rmempty = true;
		o.default = 'http://day.app/assets/images/avatar.jpg';
		o.depends('bark_icon_enable', '1');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v); };

		o = s.taboption('basic', form.Value, 'bark_level', _('Bark Level'),
			_('active | timeSensitive | passive'));
		o.rmempty = true;
		o.default = 'active';
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');
		o.validate = validateBarkLevel;

		/* DIY Custom JSON */
		o = s.taboption('basic', form.TextValue, 'diy_json', _('Custom Push'));
		o.rows = 18;
		o.wrap = 'off';
		o.depends('jsonpath', '/usr/bin/watchtower/api/diy.json');
		o.validate = validateJsonText;
		o.cfgvalue = function () {
			return diyJsonContent;
		};
		o.write = function (section_id, formvalue) {
			return fs.write('/usr/bin/watchtower/api/diy.json', (formvalue || '').replace(/\r\n/g, '\n'));
		};

		/* Send Test Button */
		o = s.taboption('basic', form.Button, '_test_send', _('Send Test'));
		o.inputtitle = _('Send');
		o.inputstyle = 'apply';
		o.onclick = function (ev) {
			var btn = ev.currentTarget;
			if (btn) btn.disabled = true;
			return m.save().then(function () {
				return common.applyUciQuiet(10);
			}).then(function () {
				ui.showModal(_('Sending Test Message'), [
					E('p', { 'class': 'spinning' }, _('Push test message is being sent...'))
				]);
				return fs.exec('/usr/bin/watchtower/watchtower', ['test']).then(function (res) {
					ui.hideModal();
					if (res && res.code === 0) {
						common.showToast(_('Test message sent.'), 'info');
					} else {
						common.showToast(_('Test message failed. Please check the Log page for details.'), 'error');
					}
				}).catch(function (err) {
					ui.hideModal();
					common.showToast(String(err || _('Test message failed.')), 'error');
				});
			}).catch(function (err) {
				common.showToast(String(err || _('Save failed. Please check your settings.')), 'error');
			}).finally(function () {
				if (btn) btn.disabled = false;
			});
		};

		o = markGroup(
			s.taboption('basic', form.Value, 'device_name', _('Local Device Name')),
			_('Device Identity & General'),
			_('Configure device name, polling interval, logging, and aliases.')
		);
		o.rmempty = true;
		o.description = _('Shown in alert titles to identify this router.');

		o = s.taboption('basic', form.Value, 'sleeptime', _('Detection Interval'));
		o.rmempty = true;
		o.default = '60';
		o.datatype = 'and(uinteger,min(10))';
		o.description = _('Polling interval in seconds (min 10).');

		o = s.taboption('basic', form.Flag, 'debuglevel', _('Enable Logging'));
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('basic', form.DynamicList, 'device_aliases', _('Device Alias'));
		o.rmempty = true;
		o.placeholder = 'AA:BB:CC:DD:EE:FF-MyPhone';
		o.description = _('Format: MAC-Alias (e.g. AA:BB:CC:DD:EE:FF-MyPhone)');
		o.validate = validateDeviceAlias;

		o = markGroup(
			s.taboption('basic', form.ListValue, 'oui_data', _('MAC Device Info Database')),
			_('MAC Vendor Database (OUI)'),
			_('Select OUI lookup mode and update policy.')
		);
		o.rmempty = false;
		o.default = '0';
		o.value('off', _('Disable'));
		o.value('0', _('Built-in Initial DB'));
		o.value('1', _('Auto-Updated Lite DB'));
		o.value('2', _('Auto-Updated Full DB'));
		o.value('3', _('Built-in + On-Demand Cache'));

		o = s.taboption('basic', form.ListValue, 'oui_update_cycle', _('OUI Update Policy'));
		o.default = '30';
		o.rmempty = false;
		o.depends('oui_data', '1');
		o.depends('oui_data', '2');
		o.value('0', _('Manual Only'));
		o.value('7', _('Every 7 Days'));
		o.value('30', _('Every 30 Days'));
		o.value('startup', _('On Service Start'));

		o = s.taboption('basic', form.ListValue, 'oui_source', _('OUI Data Source'));
		o.default = 'ieee';
		o.rmempty = false;
		o.depends('oui_data', '1');
		o.depends('oui_data', '2');
		o.value('ieee', _('Official IEEE'));
		o.value('custom', _('Custom URL'));

		o = s.taboption('basic', form.Value, 'oui_custom_url', _('Custom OUI URL'));
		o.rmempty = true;
		o.placeholder = 'https://standards-oui.ieee.org/oui/oui.txt';
		o.depends('oui_source', 'custom');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v); };

		o = s.taboption('basic', form.Flag, 'oui_dir', _('Download to RAM'));
		o.default = '0';
		o.rmempty = true;
		o.depends('oui_data', '1');
		o.depends('oui_data', '2');
		o.depends('oui_data', '3');
		o.description = _('Store in /tmp; cleared on reboot.');

		var ouiTableEl = E('table', { 'class': 'table', 'id': 'watchtower_oui_table' });

		function renderOuiTable(st) {
			var cur = st || {};
			var builtinCnt = cur.builtin_count || 0;
			var isUpdated = !!cur.db_exists;
			var activeCnt = isUpdated ? (cur.db_count || 0) : builtinCnt;
			var cacheCnt = cur.cache_count || 0;
			var scopeLabel = cur.db_scope === '2' ? _('Full') : (cur.db_scope === '1' ? _('Lite') : '');

			var updBtn = E('button', {
				'type': 'button',
				'class': 'cbi-button ' + (isUpdated ? 'cbi-button-neutral' : 'cbi-button-action'),
				'click': function (ev) {
					var btn = ev.currentTarget;
					btn.disabled = true;
					return m.save().then(function () {
						return common.applyUciQuiet(10);
					}).then(function () {
						ui.showModal(_('Updating OUI Database'), [
							E('p', { 'class': 'spinning' }, _('Downloading and parsing OUI data...'))
						]);
						return fs.exec('/usr/bin/watchtower/oui.sh', ['update-bg']).then(function () {
							var tries = 0;
							function pollUpd() {
								return new Promise(function (resolve) {
									window.setTimeout(resolve, tries === 0 ? 1200 : 2000);
								}).then(function () {
									return fs.exec_direct('/usr/bin/watchtower/oui.sh', ['status']);
								}).then(function (raw) {
									var next = {};
									try { next = JSON.parse(raw || '{}') || {}; } catch (e) {}
									tries++;
									if (next.updating && tries < 90) {
										return pollUpd();
									}
									ouiStatus = next;
									renderOuiTable(ouiStatus);
									ui.hideModal();
									if (next.last_error) {
										common.showToast(_('Failed to update OUI database. Please check Log.'), 'error');
									} else if (next.updating) {
										common.showToast(_('OUI update is still running in background.'), 'info');
									} else {
										common.showToast(_('OUI database updated.'), 'info');
									}
								});
							}
							return pollUpd();
						}).catch(function (err) {
							ui.hideModal();
							common.showToast(String(err || _('OUI update failed.')), 'error');
						});
					}).finally(function () {
						btn.disabled = false;
					});
				}
			}, isUpdated ? _('Re-update') : _('Update Now'));

			var resetDbBtn = isUpdated ? E('button', {
				'type': 'button',
				'class': 'cbi-button cbi-button-neutral',
				'click': function (ev) {
					var btn = ev.currentTarget;
					btn.disabled = true;
					return fs.exec('/usr/bin/watchtower/oui.sh', ['reset-db']).then(function () {
						common.showToast(_('Restored to built-in initial database.'), 'info');
						return fs.exec_direct('/usr/bin/watchtower/oui.sh', ['status']).then(function (raw) {
							try { ouiStatus = JSON.parse(raw || '{}') || {}; } catch (e) {}
							renderOuiTable(ouiStatus);
						});
					}).finally(function () {
						btn.disabled = false;
					});
				}
			}, _('Restore Initial')) : null;

			var clrCacheBtn = E('button', {
				'type': 'button',
				'class': 'cbi-button cbi-button-neutral',
				'disabled': (cacheCnt > 0) ? null : 'disabled',
				'click': function (ev) {
					var btn = ev.currentTarget;
					btn.disabled = true;
					return fs.exec('/usr/bin/watchtower/oui.sh', ['clear-cache']).then(function () {
						common.showToast(_('Cleared online query cache.'), 'info');
						return fs.exec_direct('/usr/bin/watchtower/oui.sh', ['status']).then(function (raw) {
							try { ouiStatus = JSON.parse(raw || '{}') || {}; } catch (e) {}
							renderOuiTable(ouiStatus);
						});
					}).finally(function () {
						btn.disabled = false;
					});
				}
			}, _('Clear Cache'));

			var localMetaParts = [];
			if (scopeLabel) localMetaParts.push(scopeLabel);
			if (cur.db_mtime) localMetaParts.push(cur.db_mtime);

			var dbStatusNodes = isUpdated
				? [
					E('span', { 'class': 'pb-tag pb-tag-ok', 'style': 'margin-right: 8px;' }, _('Updated')),
					E('span', { 'class': 'pb-muted' }, localMetaParts.join(' · '))
				]
				: [
					E('span', { 'class': 'pb-tag pb-tag-ok' }, _('Built-in Initial'))
				];

			var dbActions = resetDbBtn ? [ updBtn, resetDbBtn ] : [ updBtn ];

			dom.content(ouiTableEl, [
				E('tr', { 'class': 'tr table-titles' }, [
					E('th', { 'class': 'th' }, _('Database')),
					E('th', { 'class': 'th' }, _('Entries')),
					E('th', { 'class': 'th' }, _('Status')),
					E('th', { 'class': 'th', 'style': 'text-align: right;' }, _('Action'))
				]),
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td pb-nowrap', 'data-title': _('Database') }, [ E('strong', {}, _('Local Vendor DB')) ]),
					E('td', { 'class': 'td pb-nowrap', 'data-title': _('Entries') }, activeCnt + _(' entries')),
					E('td', { 'class': 'td', 'data-title': _('Status') }, dbStatusNodes),
					E('td', { 'class': 'td cbi-section-actions', 'data-title': _('Action') }, [
						E('div', { 'style': 'display: inline-flex; flex-wrap: nowrap; gap: 6px; justify-content: flex-end;' }, dbActions)
					])
				]),
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td pb-nowrap', 'data-title': _('Database') }, [ E('strong', {}, _('Online Query Cache')) ]),
					E('td', { 'class': 'td pb-nowrap', 'data-title': _('Entries') }, cacheCnt + _(' entries')),
					E('td', { 'class': 'td', 'data-title': _('Status') }, [
						E('span', { 'class': 'pb-tag ' + (cacheCnt > 0 ? 'pb-tag-info' : 'pb-tag-muted') }, cacheCnt > 0 ? _('Cached') : _('Empty'))
					]),
					E('td', { 'class': 'td cbi-section-actions', 'data-title': _('Action') }, [ clrCacheBtn ])
				])
			]);
		}

		renderOuiTable(ouiStatus);

		/* ================= Instant Push Tab ================= */
		o = s.taboption('realtime', form.Flag, 'realtime_enable', _('Instant Event Push'));
		o.default = '0';
		o.rmempty = false;
		o.renderWidget = function (section_id, option_index, cfgvalue) {
			var isChecked = (cfgvalue != null ? cfgvalue : this.default) === '1';
			var cbid = this.cbid(section_id);
			var badge = E('span', {
				'class': 'pb-dot ' + (isChecked ? 'pb-dot-ok' : 'pb-dot-muted')
			}, isChecked ? _('Enabled') : _('Disabled'));

			var chk = E('input', {
				'type': 'checkbox',
				'id': cbid,
				'name': cbid,
				'value': '1',
				'style': 'width: 18px; height: 18px; margin: 0; accent-color: var(--primary-color-high); cursor: pointer;',
				'change': function () {
					var on = !!chk.checked;
					badge.className = 'pb-dot ' + (on ? 'pb-dot-ok' : 'pb-dot-muted');
					badge.textContent = on ? _('Enabled') : _('Disabled');
				}
			});
			if (isChecked) chk.checked = true;

			var rtDesc = _('WAN IP and Web/SSH login events push immediately; device online/offline checks follow the polling interval.');

			return E('div', { 'class': 'pb-rt-master' }, [
				E('div', { 'class': 'pb-rt-master-info' }, [
					E('div', { 'class': 'pb-rt-master-title' }, [
						E('span', {}, _('Instant Event Push')),
						badge
					]),
					E('div', { 'class': 'pb-rt-master-desc' }, rtDesc)
				]),
				E('label', {
					'for': cbid,
					'style': 'display: inline-flex; align-items: center; gap: 8px; cursor: pointer; user-select: none; font-size: 13px; font-weight: 600; color: var(--text-color-high); margin: 0;'
				}, [ chk, _('Enable') ])
			]);
		};
		o.formvalue = function (section_id) {
			var el = document.getElementById(this.cbid(section_id));
			return (el && el.checked) ? '1' : '0';
		};

		o = markGroup(
			s.taboption('realtime', form.ListValue, 'watchtower_ipv4', _('IPv4 Change Notification')),
			_('Public IP Change Alerts'),
			_('Monitor WAN IPv4 / IPv6 address changes.')
		);
		o.rmempty = true;
		o.default = '';
		o.value('', _('Disable'));
		o.value('1', _('Get via Interface'));
		o.value('2', _('Get via URL'));

		o = s.taboption('realtime', form.ListValue, 'ipv4_interface', _('Interface Name'));
		o.rmempty = true;
		o.depends('watchtower_ipv4', '1');
		o.description = _('Default: wan');
		for (var dev in devices) {
			if (dev !== 'lo' && !dev.match(/^ifb.*/)) {
				o.value(dev, dev);
			}
		}

		o = s.taboption('realtime', form.TextValue, 'ipv4_list', _('IPv4 API List'));
		o.rows = 8;
		o.wrap = 'soft';
		o.depends('watchtower_ipv4', '2');
		o.description = _('One API URL per line, queried randomly.');
		o.validate = validateUrlList;
		o.cfgvalue = function () {
			return ipv4ListContent;
		};
		o.write = function (section_id, formvalue) {
			return fs.write('/usr/bin/watchtower/api/ipv4.list', (formvalue || '').replace(/\r\n/g, '\n'));
		};

		o = s.taboption('realtime', form.ListValue, 'watchtower_ipv6', _('IPv6 Change Notification'));
		o.rmempty = true;
		o.default = '0';
		o.value('0', _('Disable'));
		o.value('1', _('Get via Interface'));
		o.value('2', _('Get via URL'));

		o = s.taboption('realtime', form.ListValue, 'ipv6_interface', _('Interface Name'));
		o.rmempty = true;
		o.depends('watchtower_ipv6', '1');
		o.description = _('Default: wan');
		for (var dev in devices) {
			if (dev !== 'lo' && !dev.match(/^ifb.*/)) {
				o.value(dev, dev);
			}
		}

		o = s.taboption('realtime', form.TextValue, 'ipv6_list', _('IPv6 API List'));
		o.rows = 8;
		o.wrap = 'soft';
		o.depends('watchtower_ipv6', '2');
		o.description = _('One API URL per line, queried randomly.');
		o.validate = validateUrlList;
		o.cfgvalue = function () {
			return ipv6ListContent;
		};
		o.write = function (section_id, formvalue) {
			return fs.write('/usr/bin/watchtower/api/ipv6.list', (formvalue || '').replace(/\r\n/g, '\n'));
		};

		o = markGroup(
			s.taboption('realtime', form.Flag, 'web_logged', _('Web Login Alert')),
			_('Router Login & Security Alerts'),
			_('Alert on Web/SSH logins and failed attempts.')
		);
		o.default = '0';
		o.rmempty = true;

		o = s.taboption('realtime', form.Flag, 'ssh_logged', _('SSH Login Alert'));
		o.default = '0';
		o.rmempty = true;

		o = s.taboption('realtime', form.Flag, 'web_login_failed', _('Web Error Attempt Alert'));
		o.default = '0';
		o.rmempty = true;

		o = s.taboption('realtime', form.Flag, 'ssh_login_failed', _('SSH Error Attempt Alert'));
		o.default = '0';
		o.rmempty = true;

		o = s.taboption('realtime', form.Value, 'login_max_num', _('Max Failed Login Attempts'));
		o.default = '3';
		o.datatype = 'and(uinteger,min(1))';
		o.depends('web_login_failed', '1');
		o.depends('ssh_login_failed', '1');
		o.description = _('Push Alert After Exceeding Limit');

		o = s.taboption('realtime', form.DynamicList, 'ip_white_list', _('IP Whitelist'));
		o.datatype = 'ipaddr';
		o.rmempty = true;
		o.depends('web_logged', '1');
		o.depends('ssh_logged', '1');
		o.depends('web_login_failed', '1');
		o.depends('ssh_login_failed', '1');
		o.description = _('Ignore whitelist login alerts. Mask notation not supported.');
		for (var mac in hosts) {
			var hip = common.getHostIPv4(hosts[mac]);
			if (hip) {
				o.value(hip, hip + (hosts[mac].name ? ' (' + hosts[mac].name + ')' : ''));
			}
		}

		o = markGroup(
			s.taboption('realtime', form.Flag, 'watchtower_up', _('Device Online Notification')),
			_('Client Online / Offline Alerts'),
			_('Monitor LAN client status with blacklist/whitelist filters.')
		);
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('realtime', form.DynamicList, 'new_device_blacklist', _('1. Device Blacklist (Always Notify)'));
		o.datatype = 'macaddr';
		o.rmempty = true;
		o.depends('watchtower_up', '1');
		for (var mac in hosts) {
			var hname = hosts[mac].name || common.getHostIPv4(hosts[mac]) || '';
			o.value(mac, hname ? mac + ' (' + hname + ')' : mac);
		}

		o = s.taboption('realtime', form.DynamicList, 'new_device_whitelist', _('2. Device Whitelist (Always Ignore)'));
		o.datatype = 'macaddr';
		o.rmempty = true;
		o.depends('watchtower_up', '1');
		for (var mac in hosts) {
			var hname = hosts[mac].name || common.getHostIPv4(hosts[mac]) || '';
			o.value(mac, hname ? mac + ' (' + hname + ')' : mac);
		}

		o = s.taboption('realtime', form.ListValue, 'new_device_filter', _('3. Other Devices Policy'));
		o.default = '';
		o.rmempty = true;
		o.depends('watchtower_up', '1');
		o.value('', _('Notify All Other Devices'));
		o.value('unknown', _('Notify Unknown (First-Seen) Devices Only'));
		o.value('blacklist', _('Do Not Notify Other Devices (Blacklist Only)'));

		o = s.taboption('realtime', form.TextValue, 'known_macs', _('Known Devices Record'));
		o.rows = 6;
		o.wrap = 'soft';
		o.depends('new_device_filter', 'unknown');
		o.description = _('Known MACs for "Unknown Only" mode, one per line.');
		o.validate = validateMacListLines;
		o.cfgvalue = function () {
			return knownMacsContent;
		};
		o.write = function (section_id, formvalue) {
			return fs.write('/usr/bin/watchtower/api/known_macs', (formvalue || '').replace(/\r\n/g, '\n'));
		};

		o = s.taboption('realtime', form.Flag, 'watchtower_down', _('Device Offline Notification'));
		o.default = '1';
		o.rmempty = false;

		/* ================= Scheduled Push Tab ================= */
		o = markGroup(
			s.taboption('crontab', form.Flag, 'cpuload_enable', _('CPU Load Alert')),
			_('System Load & Temperature Alerts'),
			_('Alert when CPU load or temperature exceeds thresholds.')
		);
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('crontab', form.Value, 'cpuload', _('CPU Load Alarm Threshold'));
		o.default = '2';
		o.datatype = 'ufloat';
		o.rmempty = true;
		o.depends('cpuload_enable', '1');
		o.validate = validatePositiveFloat;

		o = s.taboption('crontab', form.Flag, 'temperature_enable', _('CPU Temperature Alert'));
		o.default = '0';
		o.rmempty = false;

		o = s.taboption('crontab', form.Value, 'temperature', _('Temperature Alarm Threshold'));
		o.rmempty = true;
		o.default = '80';
		o.datatype = 'range(1, 150)';
		o.depends('temperature_enable', '1');
		o.description = _('Alerts after 5 mins continuous exceedance (max 1/hour).');

		o = markGroup(
			s.taboption('crontab', form.ListValue, 'crontab', _('Cron Settings')),
			_('Scheduled Status Reports'),
			_('Send periodic system status and client reports.')
		);
		o.rmempty = true;
		o.default = '';
		o.value('', _('Disable'));
		o.value('1', _('Scheduled Sending'));
		o.value('2', _('Interval Sending'));

		o = s.taboption('crontab', form.ListValue, 'regular_time', _('Send Time'));
		o.rmempty = false;
		for (var t = 0; t <= 23; t++) {
			o.value(t, _('Every day at %s o\'clock').format(t));
		}
		o.default = '8';
		o.datatype = 'uinteger';
		o.depends('crontab', '1');

		o = s.taboption('crontab', form.ListValue, 'interval_time', _('Send Interval'));
		o.rmempty = false;
		for (var t = 1; t <= 23; t++) {
			o.value(t, _('%s Hours').format(t));
		}
		o.default = '6';
		o.datatype = 'uinteger';
		o.depends('crontab', '2');
		o.description = _('Sends every * hours starting from 00:00');

		o = s.taboption('crontab', form.Flag, 'router_status', _('System Status'));
		o.default = '1';
		o.rmempty = false;
		o.depends('crontab', '1');
		o.depends('crontab', '2');

		o = s.taboption('crontab', form.Flag, 'router_temp', _('Device Temperature'));
		o.default = '1';
		o.rmempty = false;
		o.depends('crontab', '1');
		o.depends('crontab', '2');

		o = s.taboption('crontab', form.Flag, 'router_wan', _('WAN Info'));
		o.default = '1';
		o.rmempty = false;
		o.depends('crontab', '1');
		o.depends('crontab', '2');

		o = s.taboption('crontab', form.Flag, 'client_list', _('Client List'));
		o.default = '1';
		o.rmempty = false;
		o.depends('crontab', '1');
		o.depends('crontab', '2');

		o = markGroup(
			s.taboption('crontab', form.Value, 'google_check_timeout', _('Global Internet Detection Timeout')),
			_('Connectivity Check & Manual Trigger'),
			_('Configure connectivity timeout and send a report on demand.')
		);
		o.rmempty = true;
		o.default = '10';
		o.datatype = 'and(uinteger,min(3))';
		o.description = _('Timeout in seconds.');

		o = s.taboption('crontab', form.Button, '_send_manual', _('Send Manually'));
		o.inputtitle = _('Send');
		o.inputstyle = 'apply';
		o.depends('crontab', '1');
		o.depends('crontab', '2');
		o.onclick = function (ev) {
			var btn = ev.currentTarget;
			var okMsg = _('Scheduled report sent.');
			var errMsg = _('Scheduled report failed. Please check the Log page for details.');
			if (btn) btn.disabled = true;
			return m.save().then(function () {
				return common.applyUciQuiet(10);
			}).then(function () {
				ui.showModal(_('Sending Scheduled Report'), [
					E('p', { 'class': 'spinning' }, _('Manual status report is being sent...'))
				]);
				return fs.exec('/usr/bin/watchtower/watchtower', ['send', 'manual']).then(function (res) {
					ui.hideModal();
					if (res && res.code === 0) {
						common.showToast(okMsg, 'info');
					} else {
						common.showToast(errMsg, 'error');
					}
				}).catch(function (err) {
					ui.hideModal();
					common.showToast(String(err || errMsg), 'error');
				});
			}).catch(function (err) {
				common.showToast(String(err || _('Save failed. Please check your settings.')), 'error');
			}).finally(function () {
				if (btn) btn.disabled = false;
			});
		};

		/* ================= DND Tab ================= */
		o = markGroup(
			s.taboption('disturb', form.ListValue, 'watchtower_sheep', _('DND Time Settings')),
			_('Quiet Hours Schedule'),
			_('Pause alerts during configured quiet hours.')
		);
		o.default = '';
		o.rmempty = true;
		o.value('', _('Disable'));
		o.value('1', _('Mode 1: Script Suspended'));
		o.value('2', _('Mode 2: Silent Mode'));
		o.description = _('Mode 1 pauses all checks; Mode 2 checks silently.');

		o = s.taboption('disturb', form.ListValue, 'starttime', _('DND Start Time'));
		o.rmempty = false;
		for (var t = 0; t <= 23; t++) {
			o.value(t, _('Every day at %s o\'clock').format(t));
		}
		o.default = '0';
		o.datatype = 'uinteger';
		o.depends('watchtower_sheep', '1');
		o.depends('watchtower_sheep', '2');

		o = s.taboption('disturb', form.ListValue, 'endtime', _('DND End Time'));
		o.rmempty = false;
		for (var t = 0; t <= 23; t++) {
			o.value(t, _('Every day at %s o\'clock').format(t));
		}
		o.default = '8';
		o.datatype = 'uinteger';
		o.depends('watchtower_sheep', '1');
		o.depends('watchtower_sheep', '2');

		o = markGroup(
			s.taboption('disturb', form.ListValue, 'macmechanism', _('MAC Filter')),
			_('Device Notification Filter (Rule 1)'),
			_('Filter device alerts by MAC list or interface.')
		);
		o.default = '';
		o.value('', _('Disable'));
		o.value('allow', _('Ignore Listed Devices'));
		o.value('block', _('Notify only listed devices'));
		o.value('interface', _('Notify only this interface\'s devices'));
		o.rmempty = true;

		o = s.taboption('disturb', form.DynamicList, 'watchtower_whitelist', _('Ignore List'));
		o.rmempty = true;
		o.depends('macmechanism', 'allow');
		o.description = _('Use MAC|MAC to group multiple MACs as one user.');
		o.validate = validateMacGroup;
		for (var mac in hosts) {
			var hname = hosts[mac].name || common.getHostIPv4(hosts[mac]) || '';
			o.value(mac, hname ? mac + ' (' + hname + ')' : mac);
		}

		o = s.taboption('disturb', form.DynamicList, 'watchtower_blacklist', _('Watchlist'));
		o.rmempty = true;
		o.depends('macmechanism', 'block');
		o.description = _('Use MAC|MAC to group multiple MACs as one user.');
		o.validate = validateMacGroup;
		for (var mac in hosts) {
			var hname = hosts[mac].name || common.getHostIPv4(hosts[mac]) || '';
			o.value(mac, hname ? mac + ' (' + hname + ')' : mac);
		}

		o = s.taboption('disturb', form.ListValue, 'watchtower_interface', _('Interface Name'));
		o.depends('macmechanism', 'interface');
		o.rmempty = true;
		for (var dev in devices) {
			if (dev !== 'lo' && !dev.match(/^ifb.*/)) {
				o.value(dev, dev);
			}
		}

		o = markGroup(
			s.taboption('disturb', form.ListValue, 'macmechanism2', _('MAC Filter 2')),
			_('Presence-Based DND (Rule 2)'),
			_('Silence alerts based on whether key devices are online.')
		);
		o.default = '';
		o.value('', _('Disable'));
		o.value('MAC_online', _('DND when any listed device is online'));
		o.value('MAC_offline', _('DND after all listed devices are offline'));
		o.rmempty = true;

		o = s.taboption('disturb', form.DynamicList, 'MAC_online_list', _('Online DND List'));
		o.datatype = 'macaddr';
		o.rmempty = true;
		o.depends('macmechanism2', 'MAC_online');
		for (var mac in hosts) {
			var hname = hosts[mac].name || common.getHostIPv4(hosts[mac]) || '';
			o.value(mac, hname ? mac + ' (' + hname + ')' : mac);
		}

		o = s.taboption('disturb', form.DynamicList, 'MAC_offline_list', _('DND List for Any Offline'));
		o.datatype = 'macaddr';
		o.rmempty = true;
		o.depends('macmechanism2', 'MAC_offline');
		for (var mac in hosts) {
			var hname = hosts[mac].name || common.getHostIPv4(hosts[mac]) || '';
			o.value(mac, hname ? mac + ' (' + hname + ')' : mac);
		}

		/* ================= Advanced Settings Tab ================= */
		o = s.taboption('advanced', form.DummyValue, '_hint_note');
		o.renderWidget = function () {
			return E('div', { 'class': 'pb-note' }, _("Do not modify if you don't understand these options."));
		};

		o = markGroup(
			s.taboption('advanced', form.Value, 'up_timeout', _('Device Online Timeout (s)')),
			_('Client Probing & Concurrency'),
			_('Adjust probe timeouts, retries, and worker threads.')
		);
		o.default = '2';
		o.datatype = 'and(uinteger,min(1))';

		o = s.taboption('advanced', form.Value, 'down_timeout', _('Device Offline Timeout (s)'));
		o.default = '20';
		o.datatype = 'and(uinteger,min(1))';

		o = s.taboption('advanced', form.Value, 'timeout_retry_count', _('Offline Detection Count'));
		o.default = '2';
		o.datatype = 'and(uinteger,min(1))';
		o.description = _('Increase if Wi-Fi sleep causes false offline alerts.');

		o = s.taboption('advanced', form.Value, 'thread_num', _('Max Concurrent Threads'));
		o.default = '3';
		o.datatype = 'range(1, 32)';

		o = markGroup(
			s.taboption('advanced', form.Value, 'soc_code', _('Temperature Sensor Mode')),
			_('Temperature Sensor & PVE Host'),
			_('Select sensor mode or configure PVE SSH access.')
		);
		o.default = '';
		o.rmempty = true;
		o.value('', _('Auto (CPU / SoC Priority)'));
		o.value('max', _('Auto (Highest Chip Temperature)'));
		o.value('pve', _('PVE Virtual Machine'));
		o.description = _('You can also enter a custom command returning a number.');
		o.validate = validateSingleLine;

		o = s.taboption('advanced', form.Value, 'pve_host', _('Host Address'));
		o.datatype = 'host';
		o.rmempty = true;
		o.default = '10.0.0.2';
		o.description = _('Requires SSH key authentication on the PVE host.');
		o.depends('soc_code', 'pve');

		o = s.taboption('advanced', form.Value, 'pve_port', _('SSH Port'));
		o.datatype = 'port';
		o.rmempty = true;
		o.default = '22';
		o.depends('soc_code', 'pve');

		o = s.taboption('advanced', form.Button, '_soc_test', _('Test Temperature Command'));
		o.inputtitle = _('Output Info');
		o.inputstyle = 'apply';
		o.onclick = function (ev) {
			var btn = ev.currentTarget;
			if (btn) btn.disabled = true;
			return m.save().then(function () {
				return common.applyUciQuiet(10);
			}).then(function () {
				ui.showModal(_('Testing Temperature Command'), [
					E('p', { 'class': 'spinning' }, _('Reading device temperature sensors...'))
				]);
				return fs.exec('/usr/bin/watchtower/watchtower', ['soc']).then(function () {
					return Promise.all([
						common.readFile('/tmp/watchtower/soc_tmp'),
						common.readFile('/tmp/watchtower/soc_detail')
					]).then(function (res) {
						var output = (res[0] || '').trim();
						var detail = (res[1] || '').trim();
						var nodes = [
							E('div', { 'class': 'pb-note ' + (output ? 'pb-note-info' : '') },
								output ? (_('Primary Sensor Value: ') + output + ' ℃') : _('No temperature output returned. Please check sensor command.'))
						];
						if (detail) {
							nodes.push(E('pre', {
								'style': 'margin: 10px 0 0 0; padding: 10px 12px; border-radius: 6px; font-size: 12px; line-height: 1.5; border: 1px solid var(--border-color-low); background: var(--background-color-medium); overflow: auto;'
							}, detail));
						}
						nodes.push(E('div', { 'class': 'button-row right' }, [
							E('button', {
								'class': 'cbi-button cbi-button-neutral',
								'click': ui.hideModal
							}, _('Close'))
						]));
						ui.showModal(_('Temperature Sensor Output'), nodes);
					});
				}).catch(function (err) {
					ui.showModal(_('Error'), [
						E('div', { 'class': 'pb-note pb-note-err' }, _('Failed to test temperature command: ') + err.message),
						E('div', { 'class': 'button-row right' }, [
							E('button', {
								'class': 'cbi-button cbi-button-neutral',
								'click': ui.hideModal
							}, _('Close'))
						])
					]);
				}).finally(function () {
					if (btn) btn.disabled = false;
				});
			});
		};

		o = markGroup(
			s.taboption('advanced', form.Flag, 'err_enable', _('Unattended Tasks')),
			_('Unattended Recovery Tasks'),
			_('Auto-redial or reboot on network loss or uptime limits.')
		);
		o.default = '0';
		o.rmempty = true;
		o.description = _('Please ensure configurations are correct to avoid unexpected reboots.');

		o = s.taboption('advanced', form.Flag, 'err_sheep_enable', _('Redial only during DND'));
		o.default = '0';
		o.rmempty = true;
		o.depends('err_enable', '1');

		o = s.taboption('advanced', form.DynamicList, 'err_device_aliases', _('Watchlist'));
		o.datatype = 'macaddr';
		o.rmempty = true;
		o.description = _('Executes only when all listed devices are offline.');
		o.depends('err_enable', '1');
		for (var mac in hosts) {
			var hname = hosts[mac].name || common.getHostIPv4(hosts[mac]) || '';
			o.value(mac, hname ? mac + ' (' + hname + ')' : mac);
		}

		o = s.taboption('advanced', form.ListValue, 'network_err_event', _('When Network Disconnected'));
		o.default = '';
		o.depends('err_enable', '1');
		o.value('', _('No Action'));
		o.value('1', _('Reboot Router'));
		o.value('2', _('Redial'));
		o.description = _('Options 1 and 2 will not alter configurations (max 2 retries). Please use with caution.');

		o = s.taboption('advanced', form.ListValue, 'system_time_event', _('Scheduled Reboot'));
		o.default = '';
		o.depends('err_enable', '1');
		o.value('', _('No Action'));
		o.value('1', _('Reboot Router'));
		o.value('2', _('Redial'));

		o = s.taboption('advanced', form.Value, 'autoreboot_time', _('System Uptime Greater Than'));
		o.rmempty = true;
		o.default = '24';
		o.datatype = 'and(uinteger,min(1))';
		o.depends('system_time_event', '1');
		o.description = _('Unit is hours');

		o = s.taboption('advanced', form.Value, 'network_restart_time', _('Network Uptime Greater Than'));
		o.rmempty = true;
		o.default = '24';
		o.datatype = 'and(uinteger,min(1))';
		o.depends('system_time_event', '2');
		o.description = _('Unit is hours');

		o = s.taboption('advanced', form.Flag, 'public_ip_event', _('Redial to get Public IP'));
		o.default = '0';
		o.rmempty = true;
		o.depends('err_enable', '1');
		o.description = _('Not applicable for CGNAT environments.');

		o = s.taboption('advanced', form.Value, 'public_ip_retry_count', _('Max Daily Retries'));
		o.rmempty = true;
		o.default = '10';
		o.datatype = 'and(uinteger,min(1))';
		o.depends('public_ip_event', '1');

		function enhanceMap(mapNode) {
			common.injectStyles();
			if (!mapNode.querySelector('.pb-title-box')) {
				var h2 = mapNode.querySelector(':scope > h2');
				var descr = mapNode.querySelector(':scope > .cbi-map-descr');
				if (h2) {
					h2.classList.add('pb-page-title');
					var titleBox = E('div', { 'class': 'pb-title-box' }, descr ? [h2, descr] : [h2]);
					mapNode.insertBefore(titleBox, mapNode.firstChild);
				}
			}
			var descs = mapNode.querySelectorAll('.cbi-value-description');
			for (var d = 0; d < descs.length; d++) {
				var desc = descs[d];
				while (desc.firstChild && ((desc.firstChild.nodeType === 1 && desc.firstChild.tagName === 'BR') || (desc.firstChild.nodeType === 3 && !desc.firstChild.nodeValue.trim()))) {
					desc.removeChild(desc.firstChild);
				}
				while (desc.lastChild && ((desc.lastChild.nodeType === 1 && desc.lastChild.tagName === 'BR') || (desc.lastChild.nodeType === 3 && !desc.lastChild.nodeValue.trim()))) {
					desc.removeChild(desc.lastChild);
				}
			}
			function extractOptName(el) {
				var df = el.getAttribute ? (el.getAttribute('data-field') || '') : '';
				if (df) {
					var parts = df.split('.');
					if (parts.length > 0) return parts[parts.length - 1];
				}
				var id = el.id || '';
				var prefix = 'cbi-watchtower-watchtower-';
				return id.indexOf(prefix) === 0 ? id.slice(prefix.length) : id;
			}
			var tabs = mapNode.querySelectorAll('div[data-tab]');
			for (var t = 0; t < tabs.length; t++) {
				var tabEl = tabs[t];
				if (tabEl.querySelector(':scope > .pb-outer-box')) continue;
				var tabName = tabEl.getAttribute('data-tab');
				var children = Array.prototype.slice.call(tabEl.children);
				if (!children.length) continue;

				var group = E('div', { 'class': 'pb-tab-grouped' });
				var currentBody = null;

				function startCard(title, desc) {
					var headChildren = [ E('div', { 'class': 'pb-form-card-title' }, title) ];
					if (desc) headChildren.push(E('div', { 'class': 'pb-form-card-desc' }, desc));
					var body = E('div', { 'class': 'pb-form-card-body' });
					group.appendChild(E('div', { 'class': 'pb-form-card' }, [
						E('div', { 'class': 'pb-form-card-head' }, headChildren),
						body
					]));
					return body;
				}

				for (var i = 0; i < children.length; i++) {
					var el = children[i];
					var optName = extractOptName(el);
					var noteEl = el.classList && el.classList.contains('cbi-value') ? el.querySelector(':scope > .cbi-value-field > .pb-note, :scope > .pb-note') : null;
					if (noteEl && optName === '_hint_note') {
						noteEl.style.margin = '0';
						group.appendChild(noteEl);
						if (el.parentNode) el.parentNode.removeChild(el);
						currentBody = null;
					} else if (optName === 'realtime_enable') {
						group.appendChild(E('div', { 'class': 'pb-form-card pb-master-card' }, [ el ]));
						currentBody = null;
					} else if (groupHeaders[optName]) {
						currentBody = startCard(groupHeaders[optName].title, groupHeaders[optName].desc);
						currentBody.appendChild(el);
					} else {
						if (!currentBody) {
							currentBody = E('div', { 'class': 'pb-form-card-body' });
							group.appendChild(E('div', { 'class': 'pb-form-card' }, [ currentBody ]));
						}
						currentBody.appendChild(el);
					}
				}

				if (tabName === 'basic') {
					tabEl.appendChild(E('div', { 'class': 'pb-outer-box', 'style': 'margin-bottom: 16px;' }, [ group ]));
					tabEl.appendChild(E('div', { 'class': 'pb-tables-box', 'style': 'margin-bottom: 0;' }, [
						E('div', { 'class': 'pb-header-bar' }, [
							E('div', { 'class': 'pb-panel-head', 'style': 'margin-bottom: 0 !important;' }, [
								E('span', {}, _('OUI Vendor Database')),
								E('span', { 'class': 'pb-count-pill' }, '2')
							])
						]),
						E('div', { 'class': 'pb-panel-body', 'tabindex': '0', 'role': 'region', 'aria-label': _('OUI Vendor Database') }, [
							ouiTableEl
						])
					]));
				} else {
					tabEl.appendChild(E('div', { 'class': 'pb-outer-box' }, [ group ]));
				}
			}
			return mapNode;
		}

		var origRenderContents = m.renderContents.bind(m);
		m.renderContents = function () {
			return origRenderContents().then(enhanceMap);
		};

		return m.render();
	}
});
