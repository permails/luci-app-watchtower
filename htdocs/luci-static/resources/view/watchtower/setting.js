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

		var isZh = /^(zh|zh-cn|zh_cn|zh-hans)/i.test((L.env && L.env.lang) || document.documentElement.lang || '');
		function tr(en, zh) {
			var t = _(en);
			return (t === en && isZh && zh) ? zh : t;
		}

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
				return tr('Must be a valid http:// or https:// URL without spaces.', '必须是以 http:// 或 https:// 开头的有效地址且不能含空格');
			if (prefix && v.indexOf(prefix) !== 0)
				return tr('Must start with %s', '必须以 %s 开头').format(prefix);
			return true;
		}
		function validateUrlList(section_id, value) {
			if (isEmptyVal(value)) return true;
			var lines = String(value).replace(/\r\n/g, '\n').split('\n');
			for (var i = 0; i < lines.length; i++) {
				var line = lines[i].trim();
				if (!line) continue;
				if (!/^https?:\/\/[^\s]+$/i.test(line))
					return tr('Line %d is not a valid http(s) URL.', '第 %d 行不是有效的 http(s) URL').format(i + 1);
			}
			return true;
		}
		function validateEmail(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
				return tr('Must be a valid email address.', '请输入有效的邮箱地址');
			return true;
		}
		function validateNoSpaces(section_id, value) {
			if (isEmptyVal(value)) return true;
			if (/\s/.test(String(value)))
				return tr('Must not contain spaces or line breaks.', '不能包含空格或换行符');
			return true;
		}
		function validateWebhookKey(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (/\s/.test(String(value)))
				return tr('Must not contain spaces or line breaks.', '不能包含空格或换行符');
			if (/^https?:\/\//i.test(v))
				return tr('Enter only the key/token suffix, not the full URL.', '仅填写末尾密钥部分，无需包含前缀 URL');
			return true;
		}
		function validateTgToken(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (!/^\d+:[A-Za-z0-9_-]{10,}$/.test(v))
				return tr('Format must be BotID:Secret (e.g. 123456:ABC...).', '格式须为 数字ID:密钥（如 123456:ABC...）');
			return true;
		}
		function validateTgChatId(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (!/^(-?\d+|@[A-Za-z0-9_]{3,})$/.test(v))
				return tr('Must be a numeric ID or @channel username.', '须为数字 ID（个人/群组）或 @频道名');
			return true;
		}
		function validateBarkLevel(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			if (v !== 'active' && v !== 'timeSensitive' && v !== 'passive')
				return tr('Must be active, timeSensitive, or passive.', '仅支持 active、timeSensitive 或 passive');
			return true;
		}
		function validateJsonText(section_id, value) {
			if (isEmptyVal(value)) return true;
			try {
				var obj = JSON.parse(value);
				if (!obj || typeof obj !== 'object' || Array.isArray(obj))
					return tr('Custom Push JSON must be a JSON object.', '自定义推送模板必须是 JSON 对象');
			} catch (e) {
				return tr('Invalid JSON syntax: %s', 'JSON 语法错误：%s').format(e.message || '');
			}
			return true;
		}
		function validateDeviceAlias(section_id, value) {
			if (isEmptyVal(value)) return true;
			var v = String(value).trim();
			var idx = v.indexOf('-');
			if (idx <= 0 || idx >= v.length - 1)
				return tr('Format must be MAC-Alias (e.g. AA:BB:CC:DD:EE:FF-MyPhone).', '格式须为 MAC-别名（如 AA:BB:CC:DD:EE:FF-我的手机）');
			var mac = v.slice(0, idx).trim();
			var alias = v.slice(idx + 1).trim();
			if (!MAC_RE.test(mac) || !alias)
				return tr('Format must be MAC-Alias (e.g. AA:BB:CC:DD:EE:FF-MyPhone).', '格式须为 MAC-别名（如 AA:BB:CC:DD:EE:FF-我的手机）');
			return true;
		}
		function validateMacGroup(section_id, value) {
			if (isEmptyVal(value)) return true;
			var parts = String(value).trim().split('|');
			for (var i = 0; i < parts.length; i++) {
				if (!MAC_RE.test(parts[i].trim()))
					return tr('Must be MAC or MAC|MAC (e.g. AA:BB:CC:DD:EE:FF).', '格式须为 MAC 或 MAC|MAC（如 AA:BB:CC:DD:EE:FF）');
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
					return tr('Line %d is not a valid MAC address.', '第 %d 行不是有效的 MAC 地址').format(i + 1);
			}
			return true;
		}
		function validatePositiveFloat(section_id, value) {
			if (isEmptyVal(value)) return true;
			var n = Number(value);
			if (!isFinite(n) || n <= 0)
				return tr('Must be greater than 0.', '必须大于 0');
			return true;
		}
		function validateSingleLine(section_id, value) {
			if (isEmptyVal(value)) return true;
			if (/[\r\n\0]/.test(String(value)))
				return tr('Must be a single line without line breaks.', '不能包含换行符');
			return true;
		}

		/* ================= Basic Settings Tab ================= */
		o = markGroup(
			s.taboption('basic', form.ListValue, 'jsonpath', _('Push Mode')),
			tr('Push Channel & Test', '推送通道与测试'),
			tr('Select notification service and configure credentials.', '选择消息推送服务并填写对应凭证。')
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
			tr('Starts with https://discord.com/api/webhooks/', '以 https://discord.com/api/webhooks/ 开头'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/discord.json');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v, 'https://discord.com/api/webhooks/'); };

		/* ntfy */
		o = s.taboption('basic', form.Value, 'ntfy_server', _('ntfy Server URL'),
			tr('Defaults to https://ntfy.sh', '默认 https://ntfy.sh，可填自建地址'));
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
			tr('Created via @BotFather', '通过 @BotFather 创建获取'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/telegram.json');
		o.validate = validateTgToken;

		o = s.taboption('basic', form.Value, 'tg_chatid', _('Telegram Chat ID'),
			tr('User ID or group ID', '可填写用户 ID 或群组 ID'));
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/telegram.json');
		o.validate = validateTgChatId;

		/* Slack */
		o = s.taboption('basic', form.Value, 'slack_webhook', _('Slack Webhook URL'),
			tr('Starts with https://hooks.slack.com/services/', '以 https://hooks.slack.com/services/ 开头'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/slack.json');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v, 'https://hooks.slack.com/services/'); };

		/* Mattermost */
		o = s.taboption('basic', form.Value, 'mattermost_webhook', _('Mattermost Webhook URL'),
			tr('Starts with https://your-mattermost/hooks/', '以 https://你的域名/hooks/ 开头'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/mattermost.json');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v); };

		/* DingTalk */
		o = s.taboption('basic', form.Value, 'dd_webhook', _('Webhook'),
			tr('Enter only the value after access_token=', '仅填写 access_token= 后的密钥部分'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/dingding.json');
		o.validate = validateWebhookKey;

		/* WeCom */
		o = s.taboption('basic', form.Value, 'we_webhook', _('Webhook'),
			tr('Enter only the value after key=', '仅填写 key= 后的密钥部分'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/ent_wechat.json');
		o.validate = validateWebhookKey;

		/* Feishu */
		o = s.taboption('basic', form.Value, 'fs_webhook', _('WebHook'),
			tr('Enter only the value after /hook/', '仅填写 /hook/ 后的密钥部分'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/feishu.json');
		o.validate = validateWebhookKey;

		/* Bark */
		o = s.taboption('basic', form.Value, 'bark_token', _('Bark Token'),
			tr('Device key from the Bark app', 'Bark 客户端获取的推送密钥'));
		o.password = true;
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');
		o.validate = validateNoSpaces;

		o = s.taboption('basic', form.Flag, 'bark_srv_enable', _('Self-hosted Bark Server'));
		o.default = '0';
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');

		o = s.taboption('basic', form.Value, 'bark_srv', _('Bark Server'),
			tr('e.g. https://your.domain:port', '例如 https://your.domain:port'));
		o.rmempty = true;
		o.depends('bark_srv_enable', '1');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v); };

		o = s.taboption('basic', form.Value, 'bark_sound', _('Bark Sound'),
			tr('e.g. silence.caf', '例如 silence.caf'));
		o.rmempty = true;
		o.default = 'silence.caf';
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');
		o.validate = validateNoSpaces;

		o = s.taboption('basic', form.Flag, 'bark_icon_enable', _('Bark Notification Icon'));
		o.default = '0';
		o.rmempty = true;
		o.depends('jsonpath', '/usr/bin/watchtower/api/bark.json');

		o = s.taboption('basic', form.Value, 'bark_icon', _('Bark Icon'),
			tr('Icon image URL (iOS 15+)', '推送图标 URL（需 iOS 15+）'));
		o.rmempty = true;
		o.default = 'http://day.app/assets/images/avatar.jpg';
		o.depends('bark_icon_enable', '1');
		o.validate = function (s_id, v) { return validateHttpUrl(s_id, v); };

		o = s.taboption('basic', form.Value, 'bark_level', _('Bark Level'),
			tr('active | timeSensitive | passive', '可选 active（默认）/ timeSensitive（专注模式可见）/ passive（静默）'));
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
						common.showToast(tr('Test message sent.', '测试消息已发送。'), 'info');
					} else {
						common.showToast(tr('Test message failed. Please check the Log page for details.', '测试消息发送失败，请前往日志页面查看详情。'), 'error');
					}
				}).catch(function (err) {
					ui.hideModal();
					common.showToast(String(err || tr('Test message failed.', '测试消息发送失败。')), 'error');
				});
			}).catch(function (err) {
				common.showToast(String(err || tr('Save failed. Please check your settings.', '保存失败，请检查配置项。')), 'error');
			}).finally(function () {
				if (btn) btn.disabled = false;
			});
		};

		o = markGroup(
			s.taboption('basic', form.Value, 'device_name', _('Local Device Name')),
			tr('Device Identity & General', '本机识别与常规设置'),
			tr('Configure device name, polling interval, logging, and aliases.', '配置本机名称、检测间隔、运行日志与设备别名。')
		);
		o.rmempty = true;
		o.description = tr('Shown in alert titles to identify this router.', '显示在推送标题中以区分来源设备');

		o = s.taboption('basic', form.Value, 'sleeptime', _('Detection Interval'));
		o.rmempty = true;
		o.default = '60';
		o.datatype = 'and(uinteger,min(10))';
		o.description = tr('Polling interval in seconds (min 10).', '单位：秒（最小 10），越短响应越快、占用略高');

		o = s.taboption('basic', form.Flag, 'debuglevel', _('Enable Logging'));
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('basic', form.DynamicList, 'device_aliases', _('Device Alias'));
		o.rmempty = true;
		o.placeholder = 'AA:BB:CC:DD:EE:FF-MyPhone';
		o.description = tr('Format: MAC-Alias (e.g. AA:BB:CC:DD:EE:FF-MyPhone)', '格式：MAC-别名，如 AA:BB:CC:DD:EE:FF-我的手机');
		o.validate = validateDeviceAlias;

		o = markGroup(
			s.taboption('basic', form.ListValue, 'oui_data', _('MAC Device Info Database')),
			tr('MAC Vendor Database (OUI)', 'MAC 厂商识别策略'),
			tr('Select OUI lookup mode and update policy.', '选择 MAC 厂商识别模式与自动更新策略。')
		);
		o.rmempty = false;
		o.default = '0';
		o.value('off', tr('Disable', '禁用'));
		o.value('0', tr('Built-in Initial DB', '内置初始库'));
		o.value('1', tr('Auto-Updated Lite DB', '自动更新精简库'));
		o.value('2', tr('Auto-Updated Full DB', '自动更新完整库'));
		o.value('3', tr('Built-in + On-Demand Cache', '内置初始库 + 按需联网缓存'));

		o = s.taboption('basic', form.ListValue, 'oui_update_cycle', tr('OUI Update Policy', 'OUI 更新策略'));
		o.default = '30';
		o.rmempty = false;
		o.depends('oui_data', '1');
		o.depends('oui_data', '2');
		o.value('0', tr('Manual Only', '仅手动更新'));
		o.value('7', tr('Every 7 Days', '每 7 天'));
		o.value('30', tr('Every 30 Days', '每 30 天'));
		o.value('startup', tr('On Service Start', '启动服务时'));

		o = s.taboption('basic', form.ListValue, 'oui_source', tr('OUI Data Source', 'OUI 更新源'));
		o.default = 'ieee';
		o.rmempty = false;
		o.depends('oui_data', '1');
		o.depends('oui_data', '2');
		o.value('ieee', tr('Official IEEE', 'IEEE 官方源'));
		o.value('custom', tr('Custom URL', '自定义 URL'));

		o = s.taboption('basic', form.Value, 'oui_custom_url', tr('Custom OUI URL', '自定义 OUI 地址'));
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
		o.description = tr('Store in /tmp; cleared on reboot.', '保存在 /tmp，重启后清空');

		var ouiTableEl = E('table', { 'class': 'table', 'id': 'watchtower_oui_table' });

		function renderOuiTable(st) {
			var cur = st || {};
			var builtinCnt = cur.builtin_count || 0;
			var isUpdated = !!cur.db_exists;
			var activeCnt = isUpdated ? (cur.db_count || 0) : builtinCnt;
			var cacheCnt = cur.cache_count || 0;
			var scopeLabel = cur.db_scope === '2' ? tr('Full', '完整库') : (cur.db_scope === '1' ? tr('Lite', '精简库') : '');

			var updBtn = E('button', {
				'type': 'button',
				'class': 'cbi-button ' + (isUpdated ? 'cbi-button-neutral' : 'cbi-button-action'),
				'click': function (ev) {
					var btn = ev.currentTarget;
					btn.disabled = true;
					return m.save().then(function () {
						return common.applyUciQuiet(10);
					}).then(function () {
						ui.showModal(tr('Updating OUI Database', '正在更新 OUI 数据库'), [
							E('p', { 'class': 'spinning' }, tr('Downloading and parsing OUI data...', '正在下载并解析 OUI 厂商库...'))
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
										common.showToast(tr('Failed to update OUI database. Please check Log.', 'OUI 数据库更新失败，请查看日志。'), 'error');
									} else if (next.updating) {
										common.showToast(tr('OUI update is still running in background.', 'OUI 更新仍在后台进行，请稍后刷新。'), 'info');
									} else {
										common.showToast(tr('OUI database updated.', 'OUI 数据库已更新。'), 'info');
									}
								});
							}
							return pollUpd();
						}).catch(function (err) {
							ui.hideModal();
							common.showToast(String(err || tr('OUI update failed.', 'OUI 更新失败。')), 'error');
						});
					}).finally(function () {
						btn.disabled = false;
					});
				}
			}, isUpdated ? tr('Re-update', '重新更新') : tr('Update Now', '立即更新'));

			var resetDbBtn = isUpdated ? E('button', {
				'type': 'button',
				'class': 'cbi-button cbi-button-neutral',
				'click': function (ev) {
					var btn = ev.currentTarget;
					btn.disabled = true;
					return fs.exec('/usr/bin/watchtower/oui.sh', ['reset-db']).then(function () {
						common.showToast(tr('Restored to built-in initial database.', '已恢复内置初始库。'), 'info');
						return fs.exec_direct('/usr/bin/watchtower/oui.sh', ['status']).then(function (raw) {
							try { ouiStatus = JSON.parse(raw || '{}') || {}; } catch (e) {}
							renderOuiTable(ouiStatus);
						});
					}).finally(function () {
						btn.disabled = false;
					});
				}
			}, tr('Restore Initial', '恢复初始')) : null;

			var clrCacheBtn = E('button', {
				'type': 'button',
				'class': 'cbi-button cbi-button-neutral',
				'disabled': (cacheCnt > 0) ? null : 'disabled',
				'click': function (ev) {
					var btn = ev.currentTarget;
					btn.disabled = true;
					return fs.exec('/usr/bin/watchtower/oui.sh', ['clear-cache']).then(function () {
						common.showToast(tr('Cleared online query cache.', '已清理在线查询缓存。'), 'info');
						return fs.exec_direct('/usr/bin/watchtower/oui.sh', ['status']).then(function (raw) {
							try { ouiStatus = JSON.parse(raw || '{}') || {}; } catch (e) {}
							renderOuiTable(ouiStatus);
						});
					}).finally(function () {
						btn.disabled = false;
					});
				}
			}, tr('Clear Cache', '清理缓存'));

			var localMetaParts = [];
			if (scopeLabel) localMetaParts.push(scopeLabel);
			if (cur.db_mtime) localMetaParts.push(cur.db_mtime);

			var dbStatusNodes = isUpdated
				? [
					E('span', { 'class': 'pb-tag pb-tag-ok', 'style': 'margin-right: 8px;' }, tr('Updated', '已更新')),
					E('span', { 'class': 'pb-muted' }, localMetaParts.join(' · '))
				]
				: [
					E('span', { 'class': 'pb-tag pb-tag-ok' }, tr('Built-in Initial', '内置初始'))
				];

			var dbActions = resetDbBtn ? [ updBtn, resetDbBtn ] : [ updBtn ];

			dom.content(ouiTableEl, [
				E('tr', { 'class': 'tr table-titles' }, [
					E('th', { 'class': 'th' }, tr('Database', '项目')),
					E('th', { 'class': 'th' }, tr('Entries', '规则条数')),
					E('th', { 'class': 'th' }, tr('Status', '状态')),
					E('th', { 'class': 'th', 'style': 'text-align: right;' }, tr('Action', '操作'))
				]),
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td pb-nowrap', 'data-title': tr('Database', '项目') }, [ E('strong', {}, tr('Local Vendor DB', '本地厂商库')) ]),
					E('td', { 'class': 'td pb-nowrap', 'data-title': tr('Entries', '规则条数') }, activeCnt + tr(' entries', ' 条')),
					E('td', { 'class': 'td', 'data-title': tr('Status', '状态') }, dbStatusNodes),
					E('td', { 'class': 'td cbi-section-actions', 'data-title': tr('Action', '操作') }, [
						E('div', { 'style': 'display: inline-flex; flex-wrap: nowrap; gap: 6px; justify-content: flex-end;' }, dbActions)
					])
				]),
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td pb-nowrap', 'data-title': tr('Database', '项目') }, [ E('strong', {}, tr('Online Query Cache', '在线查询缓存')) ]),
					E('td', { 'class': 'td pb-nowrap', 'data-title': tr('Entries', '规则条数') }, cacheCnt + tr(' entries', ' 条')),
					E('td', { 'class': 'td', 'data-title': tr('Status', '状态') }, [
						E('span', { 'class': 'pb-tag ' + (cacheCnt > 0 ? 'pb-tag-info' : 'pb-tag-muted') }, cacheCnt > 0 ? tr('Cached', '已缓存') : tr('Empty', '空'))
					]),
					E('td', { 'class': 'td cbi-section-actions', 'data-title': tr('Action', '操作') }, [ clrCacheBtn ])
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

			var rtDesc = tr(
				'WAN IP and Web/SSH login events push immediately; device online/offline checks follow the polling interval.',
				'WAN IP 变动与 Web/SSH 登录即时推送；设备上下线按检测间隔检测。'
			);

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
			tr('Public IP Change Alerts', '公网 IP 变动推送'),
			tr('Monitor WAN IPv4 / IPv6 address changes.', '监控 WAN 口 IPv4 / IPv6 变动并推送通知。')
		);
		o.rmempty = true;
		o.default = '';
		o.value('', _('Disable'));
		o.value('1', _('Get via Interface'));
		o.value('2', _('Get via URL'));

		o = s.taboption('realtime', form.ListValue, 'ipv4_interface', _('Interface Name'));
		o.rmempty = true;
		o.depends('watchtower_ipv4', '1');
		o.description = tr('Default: wan', '多 WAN 时手动指定，默认选 wan');
		for (var dev in devices) {
			if (dev !== 'lo' && !dev.match(/^ifb.*/)) {
				o.value(dev, dev);
			}
		}

		o = s.taboption('realtime', form.TextValue, 'ipv4_list', _('IPv4 API List'));
		o.rows = 8;
		o.wrap = 'soft';
		o.depends('watchtower_ipv4', '2');
		o.description = tr('One API URL per line, queried randomly.', '每行一个接口地址，随机选用');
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
		o.description = tr('Default: wan', '多 WAN 时手动指定，默认选 wan');
		for (var dev in devices) {
			if (dev !== 'lo' && !dev.match(/^ifb.*/)) {
				o.value(dev, dev);
			}
		}

		o = s.taboption('realtime', form.TextValue, 'ipv6_list', _('IPv6 API List'));
		o.rows = 8;
		o.wrap = 'soft';
		o.depends('watchtower_ipv6', '2');
		o.description = tr('One API URL per line, queried randomly.', '每行一个接口地址，随机选用');
		o.validate = validateUrlList;
		o.cfgvalue = function () {
			return ipv6ListContent;
		};
		o.write = function (section_id, formvalue) {
			return fs.write('/usr/bin/watchtower/api/ipv6.list', (formvalue || '').replace(/\r\n/g, '\n'));
		};

		o = markGroup(
			s.taboption('realtime', form.Flag, 'web_logged', _('Web Login Alert')),
			tr('Router Login & Security Alerts', '路由登录与安全提醒'),
			tr('Alert on Web/SSH logins and failed attempts.', '监控 Web 与 SSH 登录及失败尝试，支持 IP 白名单。')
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

		var ipWhitelistDesc = _('Ignore whitelist login alerts. Mask notation not supported.');
		if (ipWhitelistDesc === 'Ignore whitelist login alerts. Mask notation not supported.' && /^(zh|zh-cn|zh_cn|zh-hans)/i.test((L.env && L.env.lang) || document.documentElement.lang || ''))
			ipWhitelistDesc = '忽略白名单登录提醒，暂不支持掩码位表示';
		o = s.taboption('realtime', form.DynamicList, 'ip_white_list', _('IP Whitelist'));
		o.datatype = 'ipaddr';
		o.rmempty = true;
		o.depends('web_logged', '1');
		o.depends('ssh_logged', '1');
		o.depends('web_login_failed', '1');
		o.depends('ssh_login_failed', '1');
		o.description = ipWhitelistDesc;
		for (var mac in hosts) {
			var hip = common.getHostIPv4(hosts[mac]);
			if (hip) {
				o.value(hip, hip + (hosts[mac].name ? ' (' + hosts[mac].name + ')' : ''));
			}
		}

		o = markGroup(
			s.taboption('realtime', form.Flag, 'watchtower_up', _('Device Online Notification')),
			tr('Client Online / Offline Alerts', '终端设备上下线通知'),
			tr('Monitor LAN client status with blacklist/whitelist filters.', '监测终端上下线并支持黑白名单过滤。')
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
		o.description = tr('Known MACs for "Unknown Only" mode, one per line.', '已记录过的 MAC 列表（每行一个），清空可重新触发首次上线通知');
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
			tr('System Load & Temperature Alerts', '系统负载与温度告警'),
			tr('Alert when CPU load or temperature exceeds thresholds.', 'CPU 负载或温度超阈值时推送告警。')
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
		o.description = tr('Alerts after 5 mins continuous exceedance (max 1/hour).', '连续超阈值 5 分钟后告警，每小时最多 1 次');

		o = markGroup(
			s.taboption('crontab', form.ListValue, 'crontab', _('Cron Settings')),
			tr('Scheduled Status Reports', '定时状态报告'),
			tr('Send periodic system status and client reports.', '定时推送路由状态与在线终端报告。')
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
		o.description = _('<br/>Sends every * hours starting from 00:00');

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
			tr('Connectivity Check & Manual Trigger', '外网探测与手动测试'),
			tr('Configure connectivity timeout and send a report on demand.', '设置外网探测超时并支持手动推送一次报告。')
		);
		o.rmempty = true;
		o.default = '10';
		o.datatype = 'and(uinteger,min(3))';
		o.description = tr('Timeout in seconds.', '单位：秒');

		o = s.taboption('crontab', form.Button, '_send_manual', _('Send Manually'));
		o.inputtitle = _('Send');
		o.inputstyle = 'apply';
		o.depends('crontab', '1');
		o.depends('crontab', '2');
		o.onclick = function (ev) {
			var btn = ev.currentTarget;
			var isZh = /^(zh|zh-cn|zh_cn|zh-hans)/i.test((L.env && L.env.lang) || document.documentElement.lang || '');
			var okMsg = _('Scheduled report sent.');
			if (okMsg === 'Scheduled report sent.' && isZh) okMsg = '定时状态报告已发送。';
			var errMsg = _('Scheduled report failed. Please check the Log page for details.');
			if (errMsg === 'Scheduled report failed. Please check the Log page for details.' && isZh) errMsg = '定时状态报告发送失败，请检查设置或查看运行日志。';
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
				common.showToast(String(err || tr('Save failed. Please check your settings.', '保存失败，请检查配置项。')), 'error');
			}).finally(function () {
				if (btn) btn.disabled = false;
			});
		};

		/* ================= DND Tab ================= */
		o = markGroup(
			s.taboption('disturb', form.ListValue, 'watchtower_sheep', _('DND Time Settings')),
			tr('Quiet Hours Schedule', '时段免打扰'),
			tr('Pause alerts during configured quiet hours.', '在指定时段内暂停消息推送。')
		);
		o.default = '';
		o.rmempty = true;
		o.value('', _('Disable'));
		o.value('1', _('Mode 1: Script Suspended'));
		o.value('2', _('Mode 2: Silent Mode'));
		o.description = tr('Mode 1 pauses all checks; Mode 2 checks silently.', '模式 1 暂停全部检测；模式 2 仅静默推送');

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
			tr('Device Notification Filter (Rule 1)', '设备上下线过滤（规则一）'),
			tr('Filter device alerts by MAC list or interface.', '按 MAC 列表或接口过滤设备上下线推送。')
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
		o.description = tr('Use MAC|MAC to group multiple MACs as one user.', '支持用 MAC|MAC 绑定多设备为同一用户，全离线后才推送');
		o.validate = validateMacGroup;
		for (var mac in hosts) {
			var hname = hosts[mac].name || common.getHostIPv4(hosts[mac]) || '';
			o.value(mac, hname ? mac + ' (' + hname + ')' : mac);
		}

		o = s.taboption('disturb', form.DynamicList, 'watchtower_blacklist', _('Watchlist'));
		o.rmempty = true;
		o.depends('macmechanism', 'block');
		o.description = tr('Use MAC|MAC to group multiple MACs as one user.', '支持用 MAC|MAC 绑定多设备为同一用户，全离线后才推送');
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
			tr('Presence-Based DND (Rule 2)', '条件联动免打扰（规则二）'),
			tr('Silence alerts based on whether key devices are online.', '按关键设备在线/离线状态自动静默推送。')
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
			tr('Client Probing & Concurrency', '终端探测与并发参数'),
			tr('Adjust probe timeouts, retries, and worker threads.', '调整设备上下线探测超时、重试次数与并发线程。')
		);
		o.default = '2';
		o.datatype = 'and(uinteger,min(1))';

		o = s.taboption('advanced', form.Value, 'down_timeout', _('Device Offline Timeout (s)'));
		o.default = '20';
		o.datatype = 'and(uinteger,min(1))';

		o = s.taboption('advanced', form.Value, 'timeout_retry_count', _('Offline Detection Count'));
		o.default = '2';
		o.datatype = 'and(uinteger,min(1))';
		o.description = tr('Increase if Wi-Fi sleep causes false offline alerts.', '设备休眠易误报离线时可适当调大');

		o = s.taboption('advanced', form.Value, 'thread_num', _('Max Concurrent Threads'));
		o.default = '3';
		o.datatype = 'range(1, 32)';

		o = markGroup(
			s.taboption('advanced', form.Value, 'soc_code', _('Temperature Sensor Mode')),
			tr('Temperature Sensor & PVE Host', '温度传感器与 PVE 采集'),
			tr('Select sensor mode or configure PVE SSH access.', '选择温度采集方式或配置 PVE SSH 参数。')
		);
		o.default = '';
		o.rmempty = true;
		o.value('', _('Auto (CPU / SoC Priority)'));
		o.value('max', _('Auto (Highest Chip Temperature)'));
		o.value('pve', _('PVE Virtual Machine'));
		o.description = tr('You can also enter a custom command returning a number.', '也可直接填写返回温度数字的自定义命令');
		o.validate = validateSingleLine;

		o = s.taboption('advanced', form.Value, 'pve_host', _('Host Address'));
		o.datatype = 'host';
		o.rmempty = true;
		o.default = '10.0.0.2';
		o.description = tr('Requires SSH key authentication on the PVE host.', '需已配置 PVE 主机 SSH 免密登录');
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
			tr('Unattended Recovery Tasks', '无人值守自动恢复'),
			tr('Auto-redial or reboot on network loss or uptime limits.', '断网或运行时长超限后按条件自动重拨/重启。')
		);
		o.default = '0';
		o.rmempty = true;
		o.description = _('Please ensure configurations are correct to avoid unexpected reboots.');

		o = s.taboption('advanced', form.Flag, 'err_sheep_enable', _('Redial only during DND'));
		o.default = '0';
		o.rmempty = true;
		o.depends('err_enable', '1');

		var errWatchlistDesc = _('Executes only when all listed devices are offline.');
		if (errWatchlistDesc === 'Executes only when all listed devices are offline.' && /^(zh|zh-cn|zh_cn|zh-hans)/i.test((L.env && L.env.lang) || document.documentElement.lang || ''))
			errWatchlistDesc = '仅在所有关注设备均离线时执行。';
		o = s.taboption('advanced', form.DynamicList, 'err_device_aliases', _('Watchlist'));
		o.datatype = 'macaddr';
		o.rmempty = true;
		o.description = errWatchlistDesc;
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
		o.description = tr(
			'Options 1 and 2 will not alter configurations (max 2 retries). Please use with caution.',
			'选项 1 和 2 不会修改路由器网络配置（最多重试 2 次），请谨慎使用。'
		);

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
		o.description = tr('Not applicable for CGNAT environments.', '不适用于运营商 CGNAT 环境');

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
								E('span', {}, tr('OUI Vendor Database', 'OUI 厂商数据库')),
								E('span', { 'class': 'pb-count-pill' }, '2')
							])
						]),
						E('div', { 'class': 'pb-panel-body', 'tabindex': '0', 'role': 'region', 'aria-label': tr('OUI Vendor Database', 'OUI 厂商数据库') }, [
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
