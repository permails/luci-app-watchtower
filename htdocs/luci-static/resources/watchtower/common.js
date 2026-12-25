// Author: permails <logo@permails.com>
'use strict';
'require baseclass';
'require fs';
'require rpc';
'require session';
'require uci';
'require ui';

var callServiceList = rpc.declare({
	object: 'service',
	method: 'list',
	params: [ 'name' ],
	expect: { '': {} },
	reject: true
});

var callSetInitAction = rpc.declare({
	object: 'luci',
	method: 'setInitAction',
	params: [ 'name', 'action' ],
	expect: { result: false },
	reject: true
});

var _tabResetBound = false;

function _bindTabReset() {
	if (typeof document === 'undefined') return;
	if (!_tabResetBound) {
		_tabResetBound = true;
		document.addEventListener('click', function (ev) {
			var link = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
			if (!link || link.closest('ul.cbi-tabmenu')) return;
			var href = link.getAttribute('href') || '';
			if (!href || href === '#' || href.indexOf('javascript:') === 0) return;
			if (link.closest('#maincontent ul.tabs, .nav, .main-left, header, .pb-card-foot')) {
				try { session.setLocalData('tab', null); } catch (e) {}
			}
		}, true);
	}
	window.setTimeout(function () {
		if (!document.querySelector('#maincontent [data-tab], ul.cbi-tabmenu')) {
			try { session.setLocalData('tab', null); } catch (e) {}
		}
	}, 0);
}

function _ensureStyles() {
	if (typeof document === 'undefined' || !document.head || document.getElementById('pb_common_styles')) {
		return;
	}
	var styleEl = document.createElement('style');
	styleEl.id = 'pb_common_styles';
	styleEl.textContent = _STYLE_LINES.join('\n');
	document.head.appendChild(styleEl);
}

var _STYLE_LINES = [
			/* ===== 1. Top Menu Segmented Control (23.05 Bootstrap + 25.x Light/Dark) ===== */
			'#maincontent ul.tabs {',
			'  display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; margin: 0 0 16px 0;',
			'  border-radius: 8px;',
			'  background: var(--background-color-medium);',
			'  background: color-mix(in srgb, var(--background-color-low) 60%, var(--background-color-high));',
			'  border: 1px solid var(--border-color-low);',
			'  background-image: none; background-size: auto;',
			'}',
			'#maincontent ul.tabs > li {',
			'  height: auto !important; max-width: none; margin: 0 !important;',
			'  border-radius: 6px; border: 1px solid transparent;',
			'  background: transparent; background-image: none;',
			'  color: var(--text-color-medium);',
			'  transition: background 0.15s ease, color 0.15s ease;',
			'}',
			'#maincontent ul.tabs > li > a {',
			'  display: block; padding: 6px 14px; line-height: 1.4; font-size: 13.5px; font-weight: 500;',
			'  border-radius: 6px; background: transparent; background-image: none;',
			'  color: inherit; text-decoration: none;',
			'}',
			'#maincontent ul.tabs > li:not(.active):hover {',
			'  background: var(--background-color-high); background-image: none; color: var(--primary-color-high);',
			'}',
			'#maincontent ul.tabs > li.active {',
			'  background: var(--background-color-high); background-image: none;',
			'  border-color: var(--border-color-low); color: var(--primary-color-high);',
			'  font-weight: 600; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);',
			'}',

			/* ===== 2. Title Card, Page Description & Inline Service Badge ===== */
			'.pb-title-box {',
			'  margin: 0 0 16px 0; padding: 14px 18px;',
			'  border-radius: 10px;',
			'  border: 1px solid var(--border-color-low);',
			'  background: var(--background-color-high);',
			'  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);',
			'}',
			'#maincontent h2.pb-page-title {',
			'  margin: 0 !important; padding: 0; border: none;',
			'  display: flex; align-items: center; flex-wrap: wrap; gap: 10px;',
			'}',
			'#maincontent .pb-title-box .cbi-map-descr {',
			'  margin: 6px 0 0 0; font-size: 12.5px; font-weight: 400;',
			'  line-height: 1.55; color: var(--text-color-medium);',
			'}',
			'#maincontent .cbi-map-descr {',
			'  margin: 4px 0 14px 0; font-size: 12.5px; font-weight: 400;',
			'  line-height: 1.55; color: var(--text-color-medium);',
			'}',

			/* ===== 3. Outer Panels (Overview / Form / Log) ===== */
			'.pb-panel, .pb-tables-box, .pb-outer-box {',
			'  margin: 0 0 16px 0; padding: 18px 20px;',
			'  border-radius: 10px;',
			'  border: 1px solid var(--border-color-low);',
			'  background: var(--background-color-medium);',
			'  background: color-mix(in srgb, var(--background-color-low) 60%, var(--background-color-high));',
			'}',
			'.pb-outer-box { margin-bottom: 0; }',
			'#cbi-watchtower {',
			'  margin: 0; padding: 0; border: none; background: transparent; border-radius: 0;',
			'}',

			/* ===== 4. Header Bar & Toolbar ===== */
			'.pb-header-bar {',
			'  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;',
			'  gap: 10px; margin-bottom: 14px;',
			'}',
			'.pb-header-title {',
			'  display: flex; align-items: center; flex-wrap: wrap; gap: 10px;',
			'}',
			'.pb-header-title h3 {',
			'  margin: 0 !important; padding: 0; font-size: 15px; font-weight: 600;',
			'  color: var(--text-color-high); border: none;',
			'}',
			'.pb-toolbar {',
			'  display: flex; align-items: center; flex-wrap: wrap; gap: 8px;',
			'}',
			'.pb-toolbar input[type="text"], .pb-toolbar select {',
			'  height: 30px; min-height: 30px; padding: 4px 10px;',
			'  font-size: 12.5px; border-radius: 6px; box-sizing: border-box;',
			'  border: 1px solid var(--border-color-medium);',
			'  background: var(--background-color-high); color: var(--text-color-high);',
			'}',
			'.pb-toolbar .cbi-button {',
			'  min-height: 30px; padding: 4px 12px; font-size: 12.5px; border-radius: 6px;',
			'}',
			'.pb-toolbar .cbi-button[disabled] {',
			'  opacity: 0.45; cursor: not-allowed;',
			'}',

			/* ===== 5. Status Dots & Pills ===== */
			'.pb-dot {',
			'  display: inline-flex; align-items: center; gap: 6px;',
			'  padding: 2px 10px; border-radius: 999px;',
			'  font-size: 11.5px; font-weight: 600; line-height: 1.4; white-space: nowrap;',
			'}',
			'.pb-dot::before {',
			'  content: ""; width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0;',
			'  background: currentColor;',
			'}',
			'.pb-dot-ok {',
			'  color: var(--success-color-low);',
			'  background: rgba(var(--success-color-high-rgb, 34, 197, 94), 0.12);',
			'  background: color-mix(in srgb, var(--success-color-high) 12%, transparent);',
			'}',
			'.pb-dot-info {',
			'  color: var(--primary-color-low);',
			'  background: color-mix(in srgb, var(--primary-color-high) 12%, transparent);',
			'}',
			'.pb-dot-warn {',
			'  color: var(--text-color-high);',
			'  background: color-mix(in srgb, var(--warn-color-high) 22%, transparent);',
			'}',
			'.pb-dot-err {',
			'  color: var(--error-color-low);',
			'  background: rgba(var(--error-color-high-rgb, 239, 68, 68), 0.12);',
			'  background: color-mix(in srgb, var(--error-color-high) 12%, transparent);',
			'}',
			'.pb-dot-muted {',
			'  color: var(--text-color-medium);',
			'  background: color-mix(in srgb, var(--background-color-low) 55%, var(--background-color-high));',
			'}',
			':root[data-darkmode="true"] .pb-dot-ok { color: var(--success-color-high); }',
			':root[data-darkmode="true"] .pb-dot-info { color: var(--primary-color-high); }',
			':root[data-darkmode="true"] .pb-dot-warn { color: var(--warn-color-low); }',
			':root[data-darkmode="true"] .pb-dot-err { color: var(--error-color-high); }',

			'.pb-tag {',
			'  display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px;',
			'  font-size: 11.5px; font-weight: 600; white-space: nowrap; line-height: 1.4;',
			'}',
			'.pb-tag-ok {',
			'  color: var(--success-color-low);',
			'  background: rgba(var(--success-color-high-rgb, 34, 197, 94), 0.12);',
			'  background: color-mix(in srgb, var(--success-color-high) 12%, transparent);',
			'}',
			'.pb-tag-info {',
			'  color: var(--primary-color-low);',
			'  background: color-mix(in srgb, var(--primary-color-high) 12%, transparent);',
			'}',
			'.pb-tag-warn {',
			'  color: var(--text-color-high);',
			'  background: color-mix(in srgb, var(--warn-color-high) 22%, transparent);',
			'}',
			'.pb-tag-err {',
			'  color: var(--error-color-low);',
			'  background: rgba(var(--error-color-high-rgb, 239, 68, 68), 0.12);',
			'  background: color-mix(in srgb, var(--error-color-high) 12%, transparent);',
			'}',
			'.pb-tag-muted {',
			'  color: var(--text-color-medium);',
			'  background: var(--background-color-low);',
			'  background: color-mix(in srgb, var(--background-color-low) 60%, var(--background-color-high));',
			'}',
			':root[data-darkmode="true"] .pb-tag-ok { color: var(--success-color-high); }',
			':root[data-darkmode="true"] .pb-tag-info { color: var(--primary-color-high); }',
			':root[data-darkmode="true"] .pb-tag-warn { color: var(--warn-color-low); }',
			':root[data-darkmode="true"] .pb-tag-err { color: var(--error-color-high); }',

			'.pb-count-pill {',
			'  display: inline-flex; align-items: center; justify-content: center;',
			'  padding: 1px 8px; border-radius: 999px;',
			'  font-size: 11px; font-weight: 600; line-height: 1.5;',
			'  background: var(--background-color-high);',
			'  color: var(--primary-color-low);',
			'  border: 1px solid color-mix(in srgb, var(--primary-color-high) 22%, var(--border-color-low));',
			'}',
			':root[data-darkmode="true"] .pb-count-pill { color: var(--primary-color-high); }',

			/* ===== 6. 4-Column Summary Cards ===== */
			'.pb-summary-grid {',
			'  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px;',
			'}',
			'.pb-summary-grid.pb-grid-3 {',
			'  grid-template-columns: repeat(3, minmax(0, 1fr));',
			'}',
			'.pb-card {',
			'  min-height: 90px; padding: 14px 16px; border-radius: 8px; box-sizing: border-box;',
			'  display: flex; flex-direction: column; justify-content: space-between; gap: 6px;',
			'  background: var(--background-color-high);',
			'  border: 1px solid var(--border-color-low);',
			'  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05);',
			'}',
			'.pb-card-ok {',
			'  background: rgba(var(--success-color-high-rgb, 34, 197, 94), 0.05);',
			'  background: color-mix(in srgb, var(--success-color-high) 5%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--success-color-high) 20%, var(--border-color-low));',
			'}',
			'.pb-card-info {',
			'  background: rgba(var(--primary-color-high-rgb, 59, 130, 246), 0.05);',
			'  background: color-mix(in srgb, var(--primary-color-high) 5%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--primary-color-high) 18%, var(--border-color-low));',
			'}',
			'.pb-card-warn {',
			'  background: rgba(var(--warn-color-high-rgb, 245, 158, 11), 0.07);',
			'  background: color-mix(in srgb, var(--warn-color-high) 7%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--warn-color-high) 24%, var(--border-color-low));',
			'}',
			'.pb-card-err {',
			'  background: rgba(var(--error-color-high-rgb, 239, 68, 68), 0.055);',
			'  background: color-mix(in srgb, var(--error-color-high) 5.5%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--error-color-high) 20%, var(--border-color-low));',
			'}',
			'.pb-card-muted {',
			'  background: color-mix(in srgb, var(--background-color-low) 35%, var(--background-color-high));',
			'}',
			'.pb-card-head {',
			'  display: flex; align-items: center; justify-content: space-between; gap: 8px;',
			'}',
			'.pb-card-title {',
			'  font-size: 12px; font-weight: 600; color: var(--text-color-medium);',
			'}',
			'.pb-card-body { display: flex; flex-direction: column; gap: 4px; }',
			'.pb-card-main {',
			'  font-size: 15px; font-weight: 600; line-height: 1.35; text-align: left; color: var(--text-color-high);',
			'  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;',
			'}',
			'.pb-card-foot {',
			'  display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;',
			'}',
			'.pb-card-sub {',
			'  font-size: 12px; color: var(--text-color-medium); line-height: 1.4; min-width: 0;',
			'  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;',
			'}',
			'.pb-card-sub a, .pb-card-action { color: var(--primary-color-low); text-decoration: none; font-size: 12px; font-weight: 500; flex-shrink: 0; white-space: nowrap; }',
			'.pb-card-sub a:hover, .pb-card-action:hover { text-decoration: underline; }',
			':root[data-darkmode="true"] .pb-card-sub a, :root[data-darkmode="true"] .pb-card-action { color: var(--primary-color-high); }',

			/* ===== 7. Note & Unified Three-State Banner + Floating Toast ===== */
			'.pb-note {',
			'  margin-top: 12px; padding: 10px 14px; border-radius: 6px;',
			'  font-size: 12.5px; line-height: 1.45; color: var(--text-color-high);',
			'  background: rgba(var(--warn-color-high-rgb, 245, 158, 11), 0.10);',
			'  background: color-mix(in srgb, var(--warn-color-high) 10%, var(--background-color-high));',
			'  border: 1px solid color-mix(in srgb, var(--warn-color-high) 28%, var(--border-color-low));',
			'  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;',
			'}',
			'.pb-note-info {',
			'  background: rgba(var(--primary-color-high-rgb, 59, 130, 246), 0.08);',
			'  background: color-mix(in srgb, var(--primary-color-high) 8%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--primary-color-high) 24%, var(--border-color-low));',
			'}',
			'.pb-note-err {',
			'  color: var(--error-color-low);',
			'  background: rgba(var(--error-color-high-rgb, 239, 68, 68), 0.10);',
			'  background: color-mix(in srgb, var(--error-color-high) 10%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--error-color-high) 34%, var(--border-color-low));',
			'}',
			':root[data-darkmode="true"] .pb-note-err { color: var(--error-color-high); }',
			'.pb-status-banner {',
			'  margin-top: 12px; padding: 10px 14px; border-radius: 6px;',
			'  font-size: 12.5px; line-height: 1.45;',
			'  display: flex; align-items: center; gap: 10px;',
			'  border: 1px solid var(--border-color-low);',
			'}',
			'.pb-banner-dot {',
			'  width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; background: currentColor;',
			'}',
			'.pb-banner-ok {',
			'  color: var(--success-color-low);',
			'  background: rgba(var(--success-color-high-rgb, 34, 197, 94), 0.10);',
			'  background: color-mix(in srgb, var(--success-color-high) 10%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--success-color-high) 26%, var(--border-color-low));',
			'}',
			'.pb-banner-warn {',
			'  color: var(--text-color-high);',
			'  background: rgba(var(--warn-color-high-rgb, 245, 158, 11), 0.12);',
			'  background: color-mix(in srgb, var(--warn-color-high) 14%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--warn-color-high) 32%, var(--border-color-low));',
			'}',
			'.pb-banner-warn .pb-banner-dot { color: var(--warn-color-high); }',
			'.pb-banner-err {',
			'  color: var(--error-color-low);',
			'  background: rgba(var(--error-color-high-rgb, 239, 68, 68), 0.10);',
			'  background: color-mix(in srgb, var(--error-color-high) 10%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--error-color-high) 32%, var(--border-color-low));',
			'}',
			'.pb-banner-info {',
			'  color: var(--primary-color-low);',
			'  background: rgba(var(--primary-color-high-rgb, 59, 130, 246), 0.09);',
			'  background: color-mix(in srgb, var(--primary-color-high) 9%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--primary-color-high) 26%, var(--border-color-low));',
			'}',
			':root[data-darkmode="true"] .pb-banner-ok { color: var(--success-color-high); }',
			':root[data-darkmode="true"] .pb-banner-warn { color: var(--warn-color-low); }',
			':root[data-darkmode="true"] .pb-banner-err { color: var(--error-color-high); }',
			':root[data-darkmode="true"] .pb-banner-info { color: var(--primary-color-high); }',
			'.pb-toast-wrap {',
			'  position: fixed; top: 18px; right: 18px; z-index: 2100;',
			'  display: flex; flex-direction: column; gap: 8px; max-width: min(360px, calc(100vw - 24px));',
			'  pointer-events: none;',
			'}',
			'.pb-toast {',
			'  pointer-events: auto; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;',
			'  padding: 10px 14px; border-radius: 8px; font-size: 12.5px; line-height: 1.45;',
			'  background: var(--background-color-high); color: var(--text-color-high);',
			'  border: 1px solid var(--border-color-medium);',
			'  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16);',
			'}',
			'.pb-toast-ok { border-color: color-mix(in srgb, var(--success-color-high) 34%, var(--border-color-medium)); }',
			'.pb-toast-info { border-color: color-mix(in srgb, var(--primary-color-high) 34%, var(--border-color-medium)); }',
			'.pb-toast-err { border-color: color-mix(in srgb, var(--error-color-high) 34%, var(--border-color-medium)); }',
			'.pb-toast-close {',
			'  border: none; background: transparent; color: var(--text-color-medium);',
			'  cursor: pointer; font-size: 14px; line-height: 1; padding: 0 2px; flex-shrink: 0;',
			'}',
			'@keyframes pb-shake {',
			'  0%, 100% { transform: translateX(0); }',
			'  20%, 60% { transform: translateX(-5px); }',
			'  40%, 80% { transform: translateX(5px); }',
			'}',
			'.pb-note-shake {',
			'  animation: pb-shake 0.42s ease-in-out;',
			'}',
			'.cbi-value:has(.pb-note) > .cbi-value-title { display: none !important; }',
			'.cbi-value:has(.pb-note) { display: block !important; border-bottom: none !important; padding: 10px 6px 2px 6px !important; background: transparent !important; }',
			'.cbi-value:has(.pb-note) > .cbi-value-field { display: block !important; width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; float: none !important; }',
			'.cbi-value:has(.pb-note) .pb-note { display: block !important; width: 100% !important; box-sizing: border-box !important; margin: 0 !important; }',

			/* ===== 8. Detached Capsule Header + Table Container ===== */
			'.pb-panel-head {',
			'  display: inline-flex; min-width: 176px; height: 36px; box-sizing: border-box;',
			'  align-items: center; justify-content: space-between; gap: 10px;',
			'  margin: 0 0 8px 0 !important; padding: 0 14px;',
			'  border: 1px solid color-mix(in srgb, var(--primary-color-high) 24%, var(--border-color-medium));',
			'  border-radius: 8px;',
			'  background: color-mix(in srgb, var(--primary-color-high) 7%, var(--background-color-high));',
			'  font-size: 13.5px; font-weight: 600; color: var(--primary-color-low);',
			'  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);',
			'}',
			':root[data-darkmode="true"] .pb-panel-head { color: var(--primary-color-high); }',
			'.pb-panel-body {',
			'  border-radius: 8px; border: 1px solid var(--border-color-medium);',
			'  background: var(--background-color-high);',
			'  overflow-x: auto; overflow-y: hidden;',
			'  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);',
			'}',
			'.pb-panel-body > table.table {',
			'  width: 100%; margin: 0 !important; border: none !important;',
			'  border-collapse: collapse; table-layout: auto;',
			'}',
			'.pb-panel-body table.table .tr.table-titles {',
			'  background: color-mix(in srgb, var(--primary-color-high) 2.5%, var(--background-color-high));',
			'  border-bottom: 1px solid color-mix(in srgb, var(--primary-color-high) 14%, var(--border-color-low));',
			'}',
			'.pb-panel-body table.table .th {',
			'  padding: 10px 14px; font-size: 11.5px; font-weight: 600; letter-spacing: 0.02em;',
			'  white-space: nowrap; color: var(--text-color-medium); border: none !important;',
			'  background: transparent; box-sizing: border-box;',
			'}',
			'.pb-panel-body table.table .tr:not(.table-titles) {',
			'  border-bottom: 1px solid var(--border-color-low); background: transparent;',
			'  transition: background 0.12s ease;',
			'}',
			'.pb-panel-body table.table .tr:not(.table-titles):last-child { border-bottom: none; }',
			'.pb-panel-body table.table .tr:not(.table-titles):not(.placeholder):hover {',
			'  background: color-mix(in srgb, var(--primary-color-high) 3%, transparent);',
			'}',
			'.pb-panel-body table.table .td {',
			'  padding: 11px 14px; font-size: 13px; border: none !important;',
			'  vertical-align: middle; box-sizing: border-box; color: var(--text-color-high);',
			'}',
			'.pb-panel-body table.table .td.pb-nowrap { white-space: nowrap; }',
			'.pb-panel-body table.table .td.cbi-section-actions { width: 1%; white-space: nowrap; text-align: right; }',
			'.pb-panel-body table.table .td .pb-ellipsis {',
			'  display: inline-block; max-width: 220px; vertical-align: bottom;',
			'  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;',
			'}',
			'.pb-panel-body table.table .td code {',
			'  font-family: var(--font-mono, monospace); font-size: 12px;',
			'  padding: 2px 6px; border-radius: 4px;',
			'  background: color-mix(in srgb, var(--background-color-low) 55%, var(--background-color-high));',
			'}',
			'.pb-panel-body table.table .tr.placeholder .td {',
			'  height: 52px; padding: 0 16px; text-align: center;',
			'}',
			'.td.pb-muted, .pb-muted {',
			'  color: var(--text-color-medium) !important; font-size: 12.5px; font-weight: 400;',
			'}',

			/* ===== 9. Modernized Form Controls & Inner Tabs (OpenWrt 23.05 + 25.x) ===== */
			'#cbi-watchtower .cbi-section,',
			'#cbi-watchtower .cbi-section-node:has(ul.cbi-tabmenu),',
			'#cbi-watchtower .cbi-section-node:has(.cbi-tabcontainer),',
			'#cbi-watchtower .cbi-section-node:has(div[data-tab]),',
			'#cbi-watchtower .cbi-tabcontainer {',
			'  margin: 0 !important; padding: 0 !important; border: none !important;',
			'  background: transparent !important; box-shadow: none !important;',
			'}',
			'#cbi-watchtower .cbi-section > h3 {',
			'  margin: 0 0 12px 0; padding: 12px 16px;',
			'  font-size: 14.5px; font-weight: 600; color: var(--text-color-high);',
			'  background: var(--background-color-high);',
			'  border: 1px solid var(--border-color-low); border-radius: 8px 8px 0 0;',
			'}',
			'#cbi-watchtower .cbi-section-node:not(:has(ul.cbi-tabmenu)):not(:has(.cbi-tabcontainer)):not(:has(div[data-tab])) {',
			'  background: var(--background-color-high); border-radius: 8px;',
			'  border: 1px solid var(--border-color-low); padding: 6px 16px;',
			'  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);',
			'}',
			'#cbi-watchtower ul.cbi-tabmenu {',
			'  display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; margin: 0 0 16px 0 !important;',
			'  border-radius: 8px; border: 1px solid var(--border-color-low) !important;',
			'  background: var(--background-color-medium) !important;',
			'  background: color-mix(in srgb, var(--background-color-low) 60%, var(--background-color-high)) !important;',
			'  background-image: none !important; background-size: auto !important;',
			'}',
			'#cbi-watchtower ul.cbi-tabmenu > li {',
			'  margin: 0 !important; border-radius: 6px !important; border: 1px solid transparent !important;',
			'  background: transparent !important; background-image: none !important;',
			'}',
			'#cbi-watchtower ul.cbi-tabmenu > li > a {',
			'  display: block; padding: 6px 14px; font-size: 13.5px; font-weight: 500;',
			'  color: var(--text-color-medium); border: none !important; background: transparent !important;',
			'  text-decoration: none; border-radius: 6px;',
			'}',
			'#cbi-watchtower ul.cbi-tabmenu > li:not(.cbi-tab-disabled):hover > a,',
			'#cbi-watchtower ul.cbi-tabmenu > li.cbi-tab > a {',
			'  color: var(--primary-color-high);',
			'}',
			'#cbi-watchtower ul.cbi-tabmenu > li.cbi-tab {',
			'  background: var(--background-color-high) !important;',
			'  border-color: var(--border-color-low) !important;',
			'  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);',
			'}',
			'#cbi-watchtower ul.cbi-tabmenu > li.cbi-tab > a { font-weight: 600; }',
			':root[data-darkmode="true"] #cbi-watchtower ul.cbi-tabmenu > li.cbi-tab > a { color: var(--primary-color-high); }',

			'#cbi-watchtower .cbi-tabcontainer {',
			'  background: transparent !important; border: none !important; padding: 0 !important; box-shadow: none !important;',
			'}',
			'#cbi-watchtower div[data-tab] {',
			'  margin: 0 !important; padding: 0 !important; border: none !important; background: transparent !important; box-shadow: none !important;',
			'}',
			'#cbi-watchtower div[data-tab][data-tab-title]:not([data-tab-active="true"]) {',
			'  height: 0 !important; min-height: 0 !important; overflow: hidden !important;',
			'  padding: 0 !important; margin: 0 !important; border: none !important;',
			'}',
			'.pb-tab-cards {',
			'  background: var(--background-color-high); border-radius: 8px;',
			'  border: 1px solid var(--border-color-medium); padding: 4px 18px;',
			'  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05);',
			'}',
			'.pb-tab-grouped {',
			'  display: flex; flex-direction: column; gap: 14px;',
			'}',
			'.pb-form-card {',
			'  background: var(--background-color-high); border-radius: 8px;',
			'  border: 1px solid var(--border-color-medium); padding: 0; overflow: hidden;',
			'  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05);',
			'}',
			'.pb-form-card-head {',
			'  padding: 12px 18px;',
			'  background: color-mix(in srgb, var(--primary-color-high, #3b82f6) 3%, var(--background-color-high));',
			'  border-bottom: 1px solid var(--border-color-low);',
			'}',
			'.pb-form-card-title {',
			'  font-size: 13.5px; font-weight: 600; color: var(--text-color-high); line-height: 1.4;',
			'}',
			'.pb-form-card-desc {',
			'  font-size: 12px; color: var(--text-color-medium); margin-top: 2px; line-height: 1.45;',
			'}',
			'.pb-form-card-body {',
			'  padding: 2px 18px;',
			'}',
			'.pb-form-card.pb-master-card {',
			'  padding: 14px 18px;',
			'  background: color-mix(in srgb, var(--primary-color-high) 4.5%, var(--background-color-high));',
			'  border-color: color-mix(in srgb, var(--primary-color-high) 26%, var(--border-color-medium));',
			'}',
			'.pb-form-card.pb-master-card > .cbi-value { padding: 0 !important; border: none !important; background: transparent !important; }',
			'.pb-form-card.pb-master-card > .cbi-value > .cbi-value-title { display: none !important; }',
			'.pb-form-card.pb-master-card > .cbi-value > .cbi-value-field { width: 100% !important; margin: 0 !important; padding: 0 !important; }',
			'.pb-rt-master {',
			'  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;',
			'}',
			'.pb-rt-master-info { display: flex; flex-direction: column; gap: 4px; }',
			'.pb-rt-master-title { display: flex; align-items: center; gap: 10px; font-size: 14.5px; font-weight: 600; color: var(--text-color-high); }',
			'.pb-rt-master-desc { font-size: 12px; color: var(--text-color-medium); line-height: 1.45; }',
			'.pb-form-card-body > .cbi-value {',
			'  display: flex !important; align-items: flex-start !important; gap: 14px !important;',
			'  padding: 11px 0 !important; margin: 0 !important; border-bottom: none !important;',
			'  transition: background 0.12s ease;',
			'}',
			'.pb-form-card-body > .cbi-value:has(~ .cbi-value:not([hidden]):not(.hidden)) {',
			'  border-bottom: 1px solid var(--border-color-low) !important;',
			'}',
			'.pb-form-card-body > .cbi-value[hidden],',
			'.pb-form-card-body > .cbi-value.hidden {',
			'  display: none !important;',
			'}',
			'.pb-form-card-body > .cbi-value > label.cbi-value-title {',
			'  float: none !important; flex: 0 0 180px !important; width: 180px !important;',
			'  text-align: left !important; padding: 6px 0 0 0 !important; margin: 0 !important;',
			'  font-weight: 600 !important; font-size: 13px !important; color: var(--text-color-high) !important;',
			'  line-height: 1.45 !important;',
			'}',
			'.pb-form-card-body > .cbi-value:has(> .cbi-value-field > .cbi-checkbox) > label.cbi-value-title {',
			'  padding-top: 2px !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field {',
			'  float: none !important; flex: 1 1 auto !important; min-width: 0 !important; width: auto !important;',
			'  margin: 0 !important; padding: 0 !important; text-align: left !important;',
			'  display: grid !important; grid-template-columns: 260px minmax(0, 1fr) !important;',
			'  align-items: center !important; justify-items: start !important;',
			'  column-gap: 14px !important; row-gap: 6px !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > .cbi-checkbox,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > input[type="checkbox"] {',
			'  margin-top: 0 !important; width: auto !important; justify-self: start;',
			'  display: inline-flex !important; align-items: center;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > .cbi-button {',
			'  width: auto; justify-self: start;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > input.cbi-input-text,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > input.cbi-input-password,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > select.cbi-input-select,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > .cbi-dropdown,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist),',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > input.cbi-input-text,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > input.cbi-input-password,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > select.cbi-input-select,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > .cbi-select,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > .cbi-dropdown {',
			'  width: 260px !important; min-width: 0 !important; max-width: 260px !important; box-sizing: border-box !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field .cbi-select > select {',
			'  width: 100% !important; min-width: 0 !important; max-width: 100% !important; box-sizing: border-box !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field .control-group:not(.add-item) {',
			'  display: flex !important; align-items: stretch !important; gap: 4px !important;',
			'  width: 260px !important; min-width: 0 !important; max-width: 260px !important; box-sizing: border-box !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field .control-group:not(.add-item) > input {',
			'  flex: 1 1 0% !important; width: 0 !important; min-width: 0 !important; max-width: none !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field .control-group:not(.add-item) > button,',
			'.pb-form-card-body > .cbi-value > .cbi-value-field .control-group:not(.add-item) > .cbi-button {',
			'  flex: 0 0 auto !important; margin: 0 !important; padding: 0 10px !important;',
			'  min-height: 34px !important; border-radius: 6px !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field:has(textarea) {',
			'  display: block !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field:has(textarea) > div[id] {',
			'  width: 100% !important; max-width: 680px !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field textarea {',
			'  width: 100% !important; max-width: 680px !important; display: block;',
			'}',
			'.pb-form-card-body .cbi-dynlist {',
			'  width: 260px !important; min-width: 0 !important; max-width: 260px !important;',
			'  box-sizing: border-box !important; margin: 0 !important;',
			'}',
			'.pb-form-card-body .cbi-dynlist > .item {',
			'  white-space: normal !important; overflow-wrap: anywhere;',
			'}',
			'.pb-form-card-body .cbi-dynlist > .add-item {',
			'  display: flex !important; align-items: stretch !important; gap: 4px !important;',
			'  width: 100% !important; max-width: 100% !important; box-sizing: border-box !important;',
			'}',
			'.pb-form-card-body .cbi-dynlist > .add-item > input.cbi-input-text,',
			'.pb-form-card-body .cbi-dynlist > .add-item > .cbi-dropdown {',
			'  flex: 1 1 0% !important; width: 0 !important; min-width: 0 !important; max-width: none !important;',
			'}',
			'.pb-form-card-body .cbi-dynlist > .add-item > .btn,',
			'.pb-form-card-body .cbi-dynlist > .add-item > button {',
			'  flex: 0 0 auto !important; margin: 0 !important; min-height: 34px !important;',
			'}',
			'.pb-form-card-body .cbi-value-description {',
			'  grid-column: 2; justify-self: stretch; min-width: 0 !important;',
			'  margin: 0 !important; padding: 0 !important;',
			'  font-size: 12px !important; line-height: 1.5 !important;',
			'  color: var(--text-color-medium) !important;',
			'  background: none !important; background-image: none !important;',
			'}',
			'.pb-form-card-body > .cbi-value > .cbi-value-field:has(textarea) > .cbi-value-description {',
			'  margin-top: 6px !important;',
			'}',
			'.pb-form-card-body .cbi-value-description::before,',
			'.pb-form-card-body .cbi-value-description::after,',
			'.pb-form-card-body .cbi-value-description > img,',
			'.pb-form-card-body .cbi-value-description > svg,',
			'.pb-form-card-body .cbi-tooltip-icon {',
			'  display: none !important; content: none !important; background: none !important;',
			'}',
			'.pb-form-card > .cbi-value {',
			'  padding: 13px 6px; margin: 0; border-bottom: 1px solid var(--border-color-low);',
			'  transition: background 0.12s ease;',
			'}',
			'.pb-form-card > .cbi-value:last-child { border-bottom: none; }',
			'.pb-form-card > .cbi-value:hover {',
			'  background: color-mix(in srgb, var(--primary-color-high) 2%, transparent);',
			'}',
			'#cbi-watchtower div[data-tab] > .cbi-value,',
			'#cbi-watchtower .cbi-section-node:not(:has(.cbi-tabcontainer)) > .cbi-value {',
			'  padding: 13px 6px; margin: 0; border-bottom: 1px solid var(--border-color-low);',
			'  transition: background 0.12s ease;',
			'}',
			'#cbi-watchtower div[data-tab] > .cbi-value:last-child,',
			'#cbi-watchtower .cbi-section-node:not(:has(.cbi-tabcontainer)) > .cbi-value:last-child {',
			'  border-bottom: none;',
			'}',
			'#cbi-watchtower div[data-tab] > .cbi-value:hover {',
			'  background: color-mix(in srgb, var(--primary-color-high) 2%, transparent);',
			'}',
			'#cbi-watchtower .cbi-value {',
			'  align-items: flex-start;',
			'}',
			'#cbi-watchtower .cbi-value-title {',
			'  padding-top: 7px;',
			'}',
			'#cbi-watchtower .cbi-value-field > input[type="checkbox"],',
			'#cbi-watchtower .cbi-value-field > .cbi-checkbox {',
			'  margin-top: 8px;',
			'}',
			'#cbi-watchtower .cbi-value-description {',
			'  margin: 6px 0 0 1.35em; font-size: 12px; line-height: 1.5; color: var(--text-color-medium);',
			'}',
			'#cbi-watchtower .cbi-value-description:not(:empty)::before {',
			'  top: 0.25em;',
			'}',
			'#cbi-watchtower .cbi-value-description > br:first-child {',
			'  display: none;',
			'}',
			'#cbi-watchtower input[type="text"], #cbi-watchtower input[type="password"], #cbi-watchtower select, #cbi-watchtower textarea {',
			'  border-radius: 6px; border: 1px solid var(--border-color-medium);',
			'  background: var(--background-color-high); color: var(--text-color-high);',
			'  box-sizing: border-box;',
			'}',
			'#cbi-watchtower input[type="text"], #cbi-watchtower input[type="password"], #cbi-watchtower select {',
			'  min-height: 34px; padding: 5px 10px;',
			'}',
			'#cbi-watchtower textarea {',
			'  font-family: var(--font-mono, monospace); font-size: 12px; padding: 8px 10px;',
			'}',
			'#cbi-watchtower .cbi-dropdown {',
			'  min-height: 34px; border-radius: 6px; background-image: none !important;',
			'  border: 1px solid var(--border-color-medium);',
			'}',
			'#cbi-watchtower input:focus, #cbi-watchtower select:focus, #cbi-watchtower textarea:focus, #cbi-watchtower .cbi-dropdown:focus-within {',
			'  outline: none;',
			'  border-color: var(--primary-color-high);',
			'  box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary-color-high) 18%, transparent);',
			'}',
			'#cbi-watchtower input[type="checkbox"] {',
			'  width: 17px; height: 17px; accent-color: var(--primary-color-high); cursor: pointer;',
			'}',
			'#cbi-watchtower .cbi-dynlist > .item {',
			'  border-radius: 6px; padding: 5px 10px; margin-bottom: 6px;',
			'  border: 1px solid var(--border-color-low);',
			'  background: color-mix(in srgb, var(--background-color-low) 40%, var(--background-color-high));',
			'}',
			'#cbi-watchtower ~ .cbi-page-actions {',
			'  margin-top: 16px; padding: 14px 18px; border-radius: 8px;',
			'  background: var(--background-color-high);',
			'  border: 1px solid var(--border-color-low);',
			'  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);',
			'}',

			/* ===== 10. Log Viewer Card ===== */
			'.pb-log-card {',
			'  border-radius: 8px; border: 1px solid var(--border-color-medium);',
			'  background: var(--background-color-high); overflow: hidden;',
			'  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);',
			'}',
			'.pb-log-head {',
			'  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;',
			'  padding: 12px 16px;',
			'  background: color-mix(in srgb, var(--background-color-low) 40%, var(--background-color-high));',
			'  border-bottom: 1px solid var(--border-color-low);',
			'}',
			'.pb-log-body { padding: 14px 16px; }',
			'.pb-log-textarea {',
			'  width: 100%; height: 500px; box-sizing: border-box;',
			'  padding: 12px 14px; border-radius: 6px;',
			'  border: 1px solid var(--border-color-low);',
			'  background: color-mix(in srgb, var(--background-color-low) 30%, var(--background-color-high));',
			'  color: var(--text-color-high);',
			'  font-family: var(--font-mono, monospace); font-size: 12px; line-height: 1.55;',
			'  white-space: pre; overflow: auto; resize: vertical;',
			'}',
			'.pb-log-check {',
			'  display: inline-flex; align-items: center; gap: 6px;',
			'  font-size: 12.5px; color: var(--text-color-high); cursor: pointer; user-select: none;',
			'}',
			'.pb-log-check input[type="checkbox"] {',
			'  width: 16px; height: 16px; accent-color: var(--primary-color-high); margin: 0;',
			'}',

			/* ===== 11. Modal Styling ===== */
			'#modal_overlay > .modal,',
			'#modal_overlay > .modal.cbi-modal {',
			'  border-radius: 10px; padding: 18px 22px 14px 22px; overflow: visible;',
			'  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);',
			'}',
			'#modal_overlay > .modal > h4,',
			'#modal_overlay > .modal.cbi-modal > h4 {',
			'  margin: -18px -22px 16px -22px; padding: 14px 22px;',
			'  width: auto !important; max-width: none !important; box-sizing: border-box;',
			'  border-radius: 10px 10px 0 0;',
			'  background: var(--background-color-medium);',
			'  border-bottom: 1px solid var(--border-color-low);',
			'  font-size: 15px; font-weight: 600;',
			'}',
			'#modal_overlay > .modal > .button-row,',
			'#modal_overlay > .modal.cbi-modal > .button-row {',
			'  margin: 14px -22px -14px -22px; padding: 12px 22px;',
			'  border-radius: 0 0 10px 10px;',
			'  background: var(--background-color-medium);',
			'  border-top: 1px solid var(--border-color-low);',
			'  display: flex; align-items: center; justify-content: flex-end; gap: 8px;',
			'}',

			/* ===== 12. Responsive Breakpoints (860 / 768 / 520) ===== */
			'@media screen and (max-width: 860px) {',
			'  .pb-summary-grid, .pb-summary-grid.pb-grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }',
			'}',
			'@media screen and (max-width: 768px), screen and (max-device-width: 600px) {',
			'  #maincontent ul.tabs > li { flex: 1 1 auto; text-align: center; }',
			'  .pb-panel, .pb-tables-box, .pb-outer-box { padding: 14px 12px; }',
			'  .pb-panel-head { font-size: 13px; }',
			'  .pb-toolbar { width: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }',
			'  .pb-toolbar input[type="text"], .pb-toolbar select { grid-column: 1 / -1; width: 100%; }',
			'  .pb-toolbar input, .pb-toolbar select, #cbi-watchtower input[type="text"], #cbi-watchtower input[type="password"], #cbi-watchtower select {',
			'    font-size: 16px !important; min-height: 36px; box-sizing: border-box;',
			'  }',
			'  .pb-toolbar .cbi-button, #cbi-watchtower .cbi-button { min-height: 36px; }',
			'  .pb-form-card-head { padding: 11px 14px; }',
			'  .pb-form-card-body { padding: 2px 14px; }',
			'  .pb-form-card-body > .cbi-value { flex-direction: column !important; align-items: stretch !important; gap: 6px !important; }',
			'  .pb-form-card-body > .cbi-value > label.cbi-value-title { flex: none !important; width: auto !important; padding-top: 0 !important; }',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field { display: flex !important; flex-direction: column !important; align-items: stretch !important; gap: 6px !important; }',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > input.cbi-input-text,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > input.cbi-input-password,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > select.cbi-input-select,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > .cbi-dropdown,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist),',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > input.cbi-input-text,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > input.cbi-input-password,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > select.cbi-input-select,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > .cbi-select,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field > div[id]:not(.cbi-checkbox):not(.cbi-dynlist) > .cbi-dropdown,',
			'  .pb-form-card-body > .cbi-value > .cbi-value-field .control-group:not(.add-item) {',
			'    width: 100% !important; max-width: 100% !important;',
			'  }',
			'  .pb-form-card-body .cbi-dynlist { width: 100% !important; max-width: 100% !important; }',
			'  .pb-form-card-body .cbi-value-description { grid-column: auto !important; width: 100% !important; }',
			'  .pb-panel-body { border: none; background: transparent; box-shadow: none; overflow: visible; }',
			'  .pb-panel-body table.table .tr.table-titles { display: none !important; }',
			'  .pb-panel-body table.table .tr:not(.table-titles):not(.placeholder) {',
			'    display: flex; flex-wrap: wrap; padding: 10px 12px; gap: 6px 12px;',
			'    margin-bottom: 10px; border-radius: 8px; border: 1px solid var(--border-color-low);',
			'    background: var(--background-color-high); box-shadow: 0 1px 4px rgba(15, 23, 42, 0.04);',
			'  }',
			'  .pb-panel-body table.table .tr:not(.table-titles):not(.placeholder):last-child { margin-bottom: 0; }',
			'  .pb-panel-body table.table .tr:not(.table-titles):not(.placeholder) .td {',
			'    flex: 1 1 calc(50% - 10px); min-width: 0; padding: 4px 0 !important;',
			'    white-space: normal; word-break: break-word;',
			'  }',
			'  .pb-panel-body table.table .td.cbi-section-actions {',
			'    flex: 1 1 100%; width: 100%; text-align: left;',
			'    padding-top: 8px !important; margin-top: 4px;',
			'    border-top: 1px dashed var(--border-color-low) !important;',
			'  }',
			'  .pb-panel-body table.table .td .pb-ellipsis { max-width: none; white-space: normal; word-break: break-word; }',
			'  .pb-panel-body table.table .td[data-title]::before {',
			'    content: attr(data-title); display: block; font-size: 11px; font-weight: 600;',
			'    color: var(--text-color-medium); margin-bottom: 2px;',
			'  }',
			'  #modal_overlay > .modal,',
			'  #modal_overlay > .modal.cbi-modal {',
			'    width: calc(100vw - 20px) !important; margin: 10px auto; padding: 14px 14px 12px 14px;',
			'  }',
			'  #modal_overlay > .modal .cbi-value,',
			'  #modal_overlay > .modal.cbi-modal .cbi-value { display: flex; flex-direction: column; align-items: stretch; gap: 6px; }',
			'  #modal_overlay > .modal .cbi-value-title,',
			'  #modal_overlay > .modal.cbi-modal .cbi-value-title { width: 100% !important; text-align: left !important; }',
			'  #modal_overlay > .modal .cbi-value-field,',
			'  #modal_overlay > .modal.cbi-modal .cbi-value-field { width: 100% !important; margin-left: 0 !important; }',
			'  #modal_overlay > .modal > h4,',
			'  #modal_overlay > .modal.cbi-modal > h4 { margin: -14px -14px 12px -14px; padding: 12px 14px; }',
			'  #modal_overlay > .modal > .button-row,',
			'  #modal_overlay > .modal.cbi-modal > .button-row { margin: 12px -14px -12px -14px; padding: 10px 14px; }',
			'}',
			'@media screen and (max-width: 520px) {',
			'  .pb-summary-grid, .pb-summary-grid.pb-grid-3 { grid-template-columns: 1fr; }',
			'  .pb-card-main { font-size: 14px; }',
			'  .pb-panel-body table.table .tr:not(.table-titles):not(.placeholder) .td { flex: 1 1 100%; }',
			'  #modal_overlay > .modal > .button-row .cbi-button,',
			'  #modal_overlay > .modal.cbi-modal > .button-row .cbi-button { flex: 1 1 auto; }',
			'}'
		];

_ensureStyles();

return baseclass.extend({
	createRequestGate: function () {
		var seq = 0;
		return {
			next: function () {
				seq += 1;
				return seq;
			},
			isLatest: function (ticket) {
				return ticket === seq;
			},
			invalidate: function () {
				seq += 1;
				return seq;
			}
		};
	},

	readFile: function (path) {
		return fs.read(path).then(function (res) {
			if (typeof res === 'string') return res;
			return (res && typeof res.data === 'string') ? res.data : '';
		}).catch(function () {
			return '';
		});
	},

	getServiceDetails: function () {
		return callServiceList('watchtower').then(function (res) {
			var inst = (res && res.watchtower && res.watchtower.instances) || {};
			var mainRunning = !!(inst.main && inst.main.running);
			var rtRunning = !!(inst.rt && inst.rt.running);
			var anyRunning = mainRunning || rtRunning;
			if (!anyRunning) {
				for (var k in inst) {
					if (inst[k] && inst[k].running) { anyRunning = true; break; }
				}
			}
			return { mainRunning: mainRunning, rtRunning: rtRunning, running: mainRunning || anyRunning };
		}).catch(function () {
			return fs.exec_direct('/bin/busybox', ['ps']).then(function (res) {
				if (!res) throw new Error('Empty process list response');
				var main = /\/usr\/bin\/watchtower\/watchtower(?:\s*$)/m.test(res);
				var rt = /\/usr\/bin\/watchtower\/rt_watch\.sh(?:\s*$)/m.test(res);
				return { mainRunning: main, rtRunning: rt, running: main || rt };
			});
		});
	},

	getServiceStatus: function () {
		return this.getServiceDetails().then(function (st) {
			return !!(st && st.running);
		});
	},

	showToast: function (msg, type) {
		if (typeof document === 'undefined' || !document.body) return;
		var wrap = document.getElementById('pb_toast_wrap');
		if (!wrap) {
			wrap = E('div', { 'id': 'pb_toast_wrap', 'class': 'pb-toast-wrap', 'aria-live': 'polite' });
			document.body.appendChild(wrap);
		}
		var cls = type === 'error' ? 'pb-toast-err' : (type === 'info' ? 'pb-toast-ok' : 'pb-toast-info');
		var closeBtn = E('button', {
			'type': 'button',
			'class': 'pb-toast-close',
			'aria-label': _('Close'),
			'click': function () {
				if (toast.parentNode) toast.parentNode.removeChild(toast);
			}
		}, '×');
		var toast = E('div', { 'class': 'pb-toast ' + cls, 'role': 'status' }, [
			E('span', {}, String(msg || '')),
			closeBtn
		]);
		wrap.appendChild(toast);
		window.setTimeout(function () {
			if (toast.parentNode) toast.parentNode.removeChild(toast);
		}, 3800);
	},

	setServiceAction: function (action) {
		return callSetInitAction('watchtower', action).then(function (ok) {
			if (ok === false)
				return fs.exec('/etc/init.d/watchtower', [action]);
			return ok;
		}).catch(function () {
			return fs.exec('/etc/init.d/watchtower', [action]);
		});
	},

	applyUciQuiet: function (timeout) {
		return uci.callApply(timeout || 10, false).catch(function (err) {
			if (!err || !/ubus code 5|No data received/i.test(err.message || ''))
				throw err;
		}).then(function () {
			uci.unload('watchtower');
			return uci.load('watchtower');
		}).then(function () {
			if (ui && ui.changes && typeof ui.changes.init === 'function')
				return ui.changes.init().catch(function () {});
		});
	},

	getHostIPv4: function (hostEntry) {
		if (!hostEntry) return '';
		if (hostEntry.ipv4) return hostEntry.ipv4;
		if (Array.isArray(hostEntry.ipaddrs) && hostEntry.ipaddrs.length > 0)
			return hostEntry.ipaddrs[0] || '';
		return '';
	},

	getRouterTime: function () {
		return fs.exec_direct('/bin/busybox', ['date', '+%s']).then(function (res) {
			var ts = parseInt((res || '').trim(), 10);
			return (ts > 0) ? ts : Math.floor(Date.now() / 1000);
		}).catch(function () {
			return Math.floor(Date.now() / 1000);
		});
	},

	parseClients: function (ipAddressContent, hosts, routerNow) {
		var lines = (ipAddressContent || '').trim().split('\n');
		var clients = [];
		var now = (typeof routerNow === 'number' && routerNow > 0) ? routerNow : Math.floor(Date.now() / 1000);

		for (var i = 0; i < lines.length; i++) {
			var line = lines[i].trim();
			if (!line) continue;
			var parts = (line.indexOf('\t') !== -1) ? line.split('\t') : line.split(/\s+/);
			if (parts.length >= 2) {
				var ip = parts[0] || '';
				var mac = (parts[1] || '').toUpperCase();
				var name = parts[2] || '';
				var upTime = parseInt(parts[3] || '0', 10);
				var iface = parts[4] || '';

				var hostEntry = hosts && (hosts[mac] || hosts[mac.toLowerCase()]);
				if ((!name || name.toLowerCase() === 'unknown' || name === '-') && hostEntry && hostEntry.name) {
					name = hostEntry.name;
				}
				if (name.toLowerCase() === 'unknown' || name === '-') name = '';
				if (iface === '-') iface = '';

				var uptimeSec = (upTime > 0 && now >= upTime) ? (now - upTime) : -1;

				clients.push({
					ip: ip,
					mac: mac,
					name: name || _('Unknown Device'),
					iface: iface,
					uptimeSec: uptimeSec,
					duration: uptimeSec >= 0 ? this.formatDuration(uptimeSec) : ''
				});
			}
		}
		return clients;
	},

	formatDuration: function (seconds) {
		if (isNaN(seconds) || seconds < 0) return '';
		var days = Math.floor(seconds / 86400);
		var hours = Math.floor((seconds % 86400) / 3600);
		var minutes = Math.floor((seconds % 3600) / 60);
		var secs = Math.floor(seconds % 60);

		var res = '';
		if (days > 0) res += days + _('d ');
		if (hours > 0 || days > 0) res += hours + _('h ');
		if (minutes > 0 || hours > 0 || days > 0) res += minutes + _('m ');
		res += secs + _('s');
		return res;
	},

	injectStyles: function () {
		_ensureStyles();
		_bindTabReset();
		return E([]);
	}
});
