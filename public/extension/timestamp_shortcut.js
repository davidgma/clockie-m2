(function() {
	// extension-src/shared/constants.js
	/**
	* Clockie m2 — Shared Extension Constants & Static Lookup Tables
	*
	* Purpose:
	* - Single source of truth for storage keys, backup schema IDs, default trigger/colour settings,
	*   physical keyboard shortcut key catalogs (including UK ISO keys), dead-key warnings, and placeholders.
	*/
	var STORAGE_KEY_CONFIG = "snippetConfig";
	var STORAGE_KEY_LEGACY_SHORTCUT = "timestampShortcut";
	var DEFAULT_TRIGGER = Object.freeze({
		enabled: true,
		ctrl: true,
		shift: true,
		alt: false,
		meta: false,
		code: "Comma"
	});
	var DEFAULT_CLOCK_SVG_INNER = "<path d=\"M12 6v6l4 2\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>";
	var SHORTCUT_KEY_GROUPS = [
		{
			label: "Punctuation",
			keys: [
				{
					code: "Comma",
					optionLabel: "Comma (,)",
					shortLabel: ","
				},
				{
					code: "Period",
					optionLabel: "Period (.)",
					shortLabel: "."
				},
				{
					code: "Slash",
					optionLabel: "Slash (/)",
					shortLabel: "/"
				},
				{
					code: "Semicolon",
					optionLabel: "Semicolon (;)",
					shortLabel: ";"
				},
				{
					code: "Quote",
					optionLabel: "Quote (')",
					shortLabel: "'"
				},
				{
					code: "BracketLeft",
					optionLabel: "Left bracket ([)",
					shortLabel: "["
				},
				{
					code: "BracketRight",
					optionLabel: "Right bracket (])",
					shortLabel: "]"
				},
				{
					code: "Minus",
					optionLabel: "Minus (-)",
					shortLabel: "-"
				},
				{
					code: "Equal",
					optionLabel: "Equal (=)",
					shortLabel: "="
				},
				{
					code: "Backquote",
					optionLabel: "Backquote (`)",
					shortLabel: "`"
				},
				{
					code: "Backslash",
					optionLabel: "Hash / Backslash (# / \\)",
					shortLabel: "#"
				},
				{
					code: "IntlBackslash",
					optionLabel: "UK Backslash (\\)",
					shortLabel: "\\"
				}
			]
		},
		{
			label: "Letters",
			keys: Array.from({ length: 26 }, (_, idx) => {
				const letter = String.fromCharCode(65 + idx);
				return {
					code: `Key${letter}`,
					optionLabel: letter,
					shortLabel: letter
				};
			})
		},
		{
			label: "Numbers",
			keys: Array.from({ length: 10 }, (_, idx) => ({
				code: `Digit${idx}`,
				optionLabel: String(idx),
				shortLabel: String(idx)
			}))
		},
		{
			label: "Function keys",
			keys: Array.from({ length: 12 }, (_, idx) => {
				const fn = `F${idx + 1}`;
				return {
					code: fn,
					optionLabel: fn,
					shortLabel: fn
				};
			})
		}
	];
	var SHORT_LABEL_BY_CODE = /* @__PURE__ */ new Map();
	for (const group of SHORTCUT_KEY_GROUPS) for (const item of group.keys) SHORT_LABEL_BY_CODE.set(item.code, item.shortLabel);
	var WEEKDAY_NAMES = [
		"Sunday",
		"Monday",
		"Tuesday",
		"Wednesday",
		"Thursday",
		"Friday",
		"Saturday"
	];
	// extension-src/shared/errors.js
	var ExtensionContextInvalidatedError = class extends Error {
		constructor(message = "Extension context invalidated. Reload the page to reconnect Clockie m2.") {
			super(message);
			this.name = "ExtensionContextInvalidatedError";
			this.code = "EXTENSION_CONTEXT_INVALIDATED";
		}
	};
	/**
	* Detects Chrome's runtime error thrown when an extension is reloaded while a content script or page is open.
	*/
	function isContextInvalidatedError(err) {
		if (!err) return false;
		if (err instanceof ExtensionContextInvalidatedError) return true;
		const msg = String(err.message || err);
		return /Extension context invalidated/i.test(msg);
	}
	// extension-src/shared/trigger.js
	/**
	* Clockie m2 — Global Trigger Shortcut Normalization & Key Matching
	*
	* Purpose:
	* - Normalizes global trigger shortcut settings, formats human-readable shortcut labels,
	*   matches physical KeyboardEvent.code triggers (ignoring IME composition), and flags UK dead keys.
	*/
	/**
	* Normalizes a trigger shortcut object so missing or invalid properties safely fall back to defaults.
	*/
	function normalizeTrigger(raw) {
		if (!raw || typeof raw !== "object") return { ...DEFAULT_TRIGGER };
		const code = typeof raw.code === "string" && SHORT_LABEL_BY_CODE.has(raw.code) ? raw.code : DEFAULT_TRIGGER.code;
		return {
			enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_TRIGGER.enabled,
			ctrl: typeof raw.ctrl === "boolean" ? raw.ctrl : DEFAULT_TRIGGER.ctrl,
			shift: typeof raw.shift === "boolean" ? raw.shift : DEFAULT_TRIGGER.shift,
			alt: typeof raw.alt === "boolean" ? raw.alt : DEFAULT_TRIGGER.alt,
			meta: typeof raw.meta === "boolean" ? raw.meta : DEFAULT_TRIGGER.meta,
			code
		};
	}
	/**
	* Checks whether a KeyboardEvent matches the configured global trigger shortcut.
	* Uses KeyboardEvent.code (physical key) so Shift+Comma consistently matches "Comma".
	*/
	function matchesTriggerEvent(event, cfg) {
		if (!event || !cfg || !cfg.enabled || event.repeat || event.isComposing) return false;
		if (!Boolean(cfg.ctrl || cfg.shift || cfg.alt || cfg.meta)) return false;
		return event.ctrlKey === Boolean(cfg.ctrl) && event.shiftKey === Boolean(cfg.shift) && event.altKey === Boolean(cfg.alt) && event.metaKey === Boolean(cfg.meta) && event.code === cfg.code;
	}
	// extension-src/shared/svg_sanitizer.js
	/**
	* Clockie m2 — SVG & Icon URL Security Sanitizer (Single Source of Truth)
	*
	* Purpose:
	* - Validates external icon URLs and strips executable tags, event handlers, inline styles,
	*   and external URI references from raw SVG markup and Lucide SVG inner fragments.
	*/
	var BLOCKED_SVG_TAGS = /* @__PURE__ */ new Set([
		"script",
		"foreignobject",
		"iframe",
		"object",
		"embed",
		"link",
		"meta",
		"base",
		"style",
		"image",
		"feimage",
		"audio",
		"video",
		"canvas",
		"set",
		"animate",
		"animatemotion",
		"animatetransform"
	]);
	/**
	* Validates and sanitizes an external icon URL (allowing https://, http://, or safe base64 data:image/*).
	*/
	function sanitizeIconUrl(rawUrl) {
		const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
		if (!trimmed) return "";
		if (/^https?:\/\//i.test(trimmed)) return trimmed;
		if (/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,/i.test(trimmed)) return trimmed;
		return "";
	}
	/**
	* Strips dangerous attributes from both the root <svg> and every descendant element,
	* inspecting both localName and full qualified attribute name so prefixed attributes (e.g. x:href) cannot bypass.
	*/
	function cleanElementAttributes(el) {
		const attrs = Array.from(el.attributes || []);
		for (const attr of attrs) {
			const fullName = attr.name.toLowerCase();
			const localName = (attr.localName || attr.name).toLowerCase();
			const val = (attr.value || "").trim();
			if (localName.startsWith("on") || fullName.startsWith("on") || localName === "style") el.removeAttribute(attr.name);
			else if ((localName === "href" || fullName === "xlink:href" || localName === "src") && !/^#/.test(val)) el.removeAttribute(attr.name);
			else if (/javascript:|vbscript:|data:\s*text\/html|expression\s*\(/i.test(val) || /url\s*\(/i.test(val) && !/^url\s*\(\s*#[^)]+\s*\)$/i.test(val)) el.removeAttribute(attr.name);
		}
	}
	function cleanChildNodes(node) {
		const children = Array.from(node.childNodes || []);
		for (const child of children) if (child.nodeType === 1) {
			const tag = child.localName ? child.localName.toLowerCase() : child.nodeName.toLowerCase();
			if (BLOCKED_SVG_TAGS.has(tag)) {
				child.remove();
				continue;
			}
			cleanElementAttributes(child);
			cleanChildNodes(child);
		} else if (child.nodeType === 8) child.remove();
	}
	/**
	* Sanitizes user-supplied raw SVG markup using DOMParser so scripts, event handlers,
	* foreignObject blocks, and external URLs can never execute in extension or webpage DOMs.
	* Returns { valid, svg, error }.
	*/
	function sanitizeRawSvg(rawSvg) {
		const trimmed = typeof rawSvg === "string" ? rawSvg.trim() : "";
		if (!trimmed) return {
			valid: false,
			svg: "",
			error: "Enter SVG markup starting with <svg ...>."
		};
		if (typeof DOMParser === "undefined" || typeof XMLSerializer === "undefined") return {
			valid: false,
			svg: "",
			error: "SVG parser unavailable in this context."
		};
		const doc = new DOMParser().parseFromString(trimmed, "image/svg+xml");
		const parseError = doc.querySelector("parsererror");
		const rootEl = doc.documentElement;
		if (parseError || !rootEl || rootEl.nodeName.toLowerCase() !== "svg") return {
			valid: false,
			svg: "",
			error: "Invalid SVG markup. Make sure it is a well-formed <svg>...</svg> element."
		};
		cleanElementAttributes(rootEl);
		cleanChildNodes(rootEl);
		if (!rootEl.getAttribute("viewBox")) {
			const w = parseFloat(rootEl.getAttribute("width") || "24") || 24;
			const h = parseFloat(rootEl.getAttribute("height") || "24") || 24;
			rootEl.setAttribute("viewBox", `0 0 ${w} ${h}`);
		}
		rootEl.setAttribute("xmlns", "http://www.w3.org/2000/svg");
		rootEl.removeAttribute("width");
		rootEl.removeAttribute("height");
		return {
			valid: true,
			svg: new XMLSerializer().serializeToString(rootEl),
			error: ""
		};
	}
	/**
	* Sanitizes Lucide inner SVG fragments (e.g. <path .../><circle .../>) through sanitizeRawSvg(),
	* preventing untrusted JSON backups from injecting scripts or event handlers via svgInner.
	*/
	function sanitizeLucideSvgInner(rawInner) {
		const trimmed = typeof rawInner === "string" ? rawInner.trim() : "";
		if (!trimmed) return "";
		if (typeof DOMParser === "undefined" || typeof XMLSerializer === "undefined") {
			if (/<script|on[a-z]+\s*=|javascript:|vbscript:|<foreignobject|<image|<feimage|<iframe/i.test(trimmed)) return "";
			return trimmed;
		}
		const sanitized = sanitizeRawSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${trimmed}</svg>`);
		if (!sanitized.valid) return "";
		try {
			const rootEl = new DOMParser().parseFromString(sanitized.svg, "image/svg+xml").documentElement;
			if (!rootEl || rootEl.nodeName.toLowerCase() !== "svg") return "";
			const serializer = new XMLSerializer();
			return Array.from(rootEl.childNodes).map((child) => serializer.serializeToString(child)).join("");
		} catch (err) {
			console.warn("Clockie m2: failed to serialize sanitized Lucide SVG inner markup:", err);
			return "";
		}
	}
	// extension-src/shared/snippet_model.js
	/**
	* Clockie m2 — Snippet Data Normalization & Case-Sensitive Prefix Conflict Analysis
	*
	* Purpose:
	* - Normalizes snippet icons, individual snippet records, and full snippetConfig structures.
	* - Detects exact duplicate follow-on keys and shorter-prefix blocking conflicts across snippets.
	*/
	function generateSnippetId() {
		return `snip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
	}
	function createDefaultTimestampSnippet() {
		return {
			id: "snip_timestamp_default",
			name: "Timestamp",
			keys: "t",
			text: "[Timestamp: {{date}} {{time}}]",
			isDefault: true,
			icon: {
				type: "lucide",
				value: "clock",
				color: "#2563EB",
				svgInner: DEFAULT_CLOCK_SVG_INNER,
				cachedDataUrl: ""
			}
		};
	}
	/**
	* Normalizes a snippet's icon object across all 4 supported modes: emoji, lucide, url, svg.
	*/
	function normalizeIcon(rawIcon) {
		const fallback = {
			type: "emoji",
			value: "✨",
			color: "#2563EB",
			svgInner: "",
			cachedDataUrl: ""
		};
		if (!rawIcon || typeof rawIcon !== "object") return fallback;
		const type = [
			"emoji",
			"lucide",
			"url",
			"svg"
		].includes(rawIcon.type) ? rawIcon.type : "emoji";
		const color = typeof rawIcon.color === "string" && /^#[0-9A-Fa-f]{6}$/.test(rawIcon.color) ? rawIcon.color.toUpperCase() : "#2563EB";
		const value = typeof rawIcon.value === "string" ? rawIcon.value : "";
		const cachedDataUrl = sanitizeIconUrl(rawIcon.cachedDataUrl || "");
		if (type === "lucide") {
			const lucideName = value.trim() || "clock";
			return {
				type: "lucide",
				value: lucideName,
				color,
				svgInner: sanitizeLucideSvgInner(rawIcon.svgInner || "") || (lucideName === "clock" ? "<path d=\"M12 6v6l4 2\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>" : ""),
				cachedDataUrl: ""
			};
		}
		if (type === "url") return {
			type: "url",
			value: sanitizeIconUrl(value),
			color,
			svgInner: "",
			cachedDataUrl
		};
		if (type === "svg") {
			const sanitizedSvg = value ? sanitizeRawSvg(value) : {
				valid: false,
				svg: ""
			};
			return {
				type: "svg",
				value: sanitizedSvg.valid ? sanitizedSvg.svg : "",
				color,
				svgInner: "",
				cachedDataUrl: ""
			};
		}
		return {
			type: "emoji",
			value: value || "✨",
			color,
			svgInner: "",
			cachedDataUrl: ""
		};
	}
	/**
	* Normalizes a single snippet entry and rejects entries with missing name, empty/whitespace-control keys, or empty text.
	*/
	function normalizeSnippet(raw) {
		if (!raw || typeof raw !== "object") return null;
		const name = typeof raw.name === "string" ? raw.name.trim() : "";
		const keys = typeof raw.keys === "string" ? raw.keys : "";
		const text = typeof raw.text === "string" ? raw.text : "";
		if (!name || !keys || /[\r\n\t]/.test(keys) || !text) return null;
		return {
			id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : generateSnippetId(),
			name,
			keys,
			text,
			isDefault: Boolean(raw.isDefault),
			icon: normalizeIcon(raw.icon)
		};
	}
	/**
	* Normalizes the full snippetConfig object and guarantees at most one default snippet.
	* Seeds the default Timestamp snippet if raw.snippets is absent or non-array, while preserving explicit empty arrays.
	*/
	function normalizeSnippetConfig(raw, legacyShortcut) {
		const trigger = normalizeTrigger(raw && raw.trigger ? raw.trigger : legacyShortcut || DEFAULT_TRIGGER);
		let snippets = [];
		if (raw && Array.isArray(raw.snippets)) {
			let seenDefault = false;
			const usedIds = /* @__PURE__ */ new Set();
			for (const item of raw.snippets) {
				const normalized = normalizeSnippet(item);
				if (!normalized) continue;
				if (usedIds.has(normalized.id)) normalized.id = generateSnippetId();
				usedIds.add(normalized.id);
				if (normalized.isDefault) {
					if (seenDefault) normalized.isDefault = false;
					else seenDefault = true;
				}
				snippets.push(normalized);
			}
		} else snippets = [createDefaultTimestampSnippet()];
		return {
			schemaVersion: 1,
			trigger,
			snippets
		};
	}
	// extension-src/content/snippet_config_store.js
	/**
	* Clockie m2 — Content Script Configuration Store (OOP Class)
	*
	* Purpose:
	* - Hydrates snippetConfig from chrome.storage.local inside webpage frames and keeps it live-synced
	*   via chrome.storage.onChanged, with graceful ExtensionContextInvalidatedError handling and dispose().
	*/
	var SnippetConfigStore = class {
		constructor(storageApi = typeof chrome !== "undefined" ? chrome.storage : null) {
			this._storage = storageApi;
			this._config = normalizeSnippetConfig(null);
			this._attached = false;
			this._boundOnChanged = (changes, areaName) => {
				if (areaName !== "local") return;
				if (changes["snippetConfig"]) this._config = normalizeSnippetConfig(changes[STORAGE_KEY_CONFIG].newValue);
				else if (changes["timestampShortcut"]) this._config = {
					...this._config,
					trigger: normalizeTrigger(changes[STORAGE_KEY_LEGACY_SHORTCUT].newValue)
				};
			};
		}
		getConfig() {
			return this._config;
		}
		start() {
			if (!this._storage || !this._storage.local) return;
			try {
				this._storage.local.get([STORAGE_KEY_CONFIG, STORAGE_KEY_LEGACY_SHORTCUT], (stored) => {
					if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.lastError) {
						const rtErr = chrome.runtime.lastError;
						if (!isContextInvalidatedError(rtErr)) console.warn("Clockie m2: failed to load snippetConfig in content script:", rtErr.message);
						return;
					}
					this._config = normalizeSnippetConfig(stored ? stored[STORAGE_KEY_CONFIG] : null, stored ? stored[STORAGE_KEY_LEGACY_SHORTCUT] : null);
				});
				if (!this._attached && this._storage.onChanged) {
					this._storage.onChanged.addListener(this._boundOnChanged);
					this._attached = true;
				}
			} catch (err) {
				if (!isContextInvalidatedError(err)) console.warn("Clockie m2: content script storage initialization error:", err);
			}
		}
		dispose() {
			if (this._attached && this._storage && this._storage.onChanged) {
				try {
					this._storage.onChanged.removeListener(this._boundOnChanged);
				} catch (err) {
					if (!isContextInvalidatedError(err)) console.warn("Clockie m2: error removing content script storage listener:", err);
				}
				this._attached = false;
			}
		}
	};
	// extension-src/shared/placeholders.js
	/**
	* Clockie m2 — Dynamic Placeholder Resolution & Live Preview Formatting
	*
	* Purpose:
	* - Expands {{timestamp}}, {{date}}, {{time}}, {{day}}, and {{clipboard}} in a single regex pass
	*   so special replace tokens ($&, $$) or placeholder strings inside clipboard contents are never corrupted.
	*/
	function pad2(num) {
		return String(num).padStart(2, "0");
	}
	function getDateTimeParts(now = /* @__PURE__ */ new Date()) {
		const day = pad2(now.getDate());
		const month = pad2(now.getMonth() + 1);
		const year = now.getFullYear();
		const hours = pad2(now.getHours());
		const minutes = pad2(now.getMinutes());
		const seconds = pad2(now.getSeconds());
		const dateStr = `${day}/${month}/${year}`;
		const timeStr = `${hours}:${minutes}:${seconds}`;
		return {
			date: dateStr,
			time: timeStr,
			day: WEEKDAY_NAMES[now.getDay()],
			timestamp: `[Timestamp: ${dateStr} ${timeStr}]`
		};
	}
	/**
	* Single-pass placeholder substitution using a callback replacer so clipboard text is inserted literally.
	*/
	function applyPlaceholderTokens(raw, values) {
		return raw.replace(/\{\{(timestamp|date|time|day|clipboard)\}\}/g, (_match, key) => {
			return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : _match;
		});
	}
	/**
	* Resolves dynamic placeholders inside snippet text, optionally reading the system clipboard.
	*/
	async function resolveSnippetText(templateText, options = {}) {
		const raw = typeof templateText === "string" ? templateText : "";
		const parts = getDateTimeParts(options.now || /* @__PURE__ */ new Date());
		let clipboardValue = "";
		if (raw.includes("{{clipboard}}")) {
			if (typeof options.clipboardOverride === "string") clipboardValue = options.clipboardOverride;
			else if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.readText) try {
				clipboardValue = await navigator.clipboard.readText();
			} catch (err) {
				console.warn("Clockie m2: clipboard read unavailable while resolving {{clipboard}}:", err);
				clipboardValue = "";
			}
		}
		return applyPlaceholderTokens(raw, {
			timestamp: parts.timestamp,
			date: parts.date,
			time: parts.time,
			day: parts.day,
			clipboard: clipboardValue
		});
	}
	/**
	* Synchronous preview formatter for the Snippet Manager and picker modal (substitutes a sample clipboard label).
	*/
	function previewSnippetTextSync(templateText, now = /* @__PURE__ */ new Date()) {
		const raw = typeof templateText === "string" ? templateText : "";
		const parts = getDateTimeParts(now);
		return applyPlaceholderTokens(raw, {
			timestamp: parts.timestamp,
			date: parts.date,
			time: parts.time,
			day: parts.day,
			clipboard: "[clipboard text]"
		});
	}
	// extension-src/content/snippet_text_inserter.js
	/**
	* Clockie m2 — Webpage Editor Focus Capture, Text Insertion & Clipboard Toast Service (OOP Class)
	*
	* Purpose:
	* - Captures focused inputs, Shadow DOM editors, contenteditable nodes, and Google Docs' hidden typing iframe
	*   before the picker opens, inserts resolved snippet text cleanly (with React native setter and Google Docs
	*   synthetic paste support), and falls back to clipboard copy + Shadow DOM corner toast with timer cleanup.
	*/
	var TEXT_INPUT_TYPES = /* @__PURE__ */ new Set([
		"",
		"text",
		"search",
		"url",
		"tel",
		"email",
		"password"
	]);
	var TOAST_HOST_ID = "clockie-m2-clipboard-toast-host";
	var SnippetTextInserter = class {
		constructor() {
			this._toastDismissTimer = null;
			this._toastRemoveTimer = null;
			this._activeToastHost = null;
		}
		/**
		* Returns the top-level same-origin Document when accessible so overlays triggered from hidden
		* iframes (such as Google Docs' 1x1 .docs-texteventtarget-iframe) remain visible on screen.
		*/
		getVisibleOverlayDocument() {
			try {
				if (window.top && window.top.document && window.top.document.body) return window.top.document;
			} catch {}
			return document;
		}
		_getDeepActiveElement(rootDoc = document) {
			let active = rootDoc.activeElement;
			while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
			return active;
		}
		_isTextControl(el) {
			if (!el || el.disabled || el.readOnly) return false;
			if (el instanceof HTMLTextAreaElement) return true;
			if (el instanceof HTMLInputElement) {
				const inputType = (el.getAttribute("type") || "text").toLowerCase();
				return TEXT_INPUT_TYPES.has(inputType);
			}
			return false;
		}
		_getGoogleDocsEditorContext() {
			try {
				if (window.frameElement && window.frameElement.classList && window.frameElement.classList.contains("docs-texteventtarget-iframe")) {
					const editable = document.querySelector("[contenteditable=\"true\"]") || document.activeElement || document.body;
					if (editable) return {
						doc: document,
						editable
					};
				}
			} catch {}
			if (window.location.hostname === "docs.google.com" && window.location.pathname.startsWith("/document/")) {
				const iframe = document.querySelector("iframe.docs-texteventtarget-iframe");
				if (iframe && iframe.contentDocument) {
					const iframeDoc = iframe.contentDocument;
					const editable = iframeDoc.querySelector("[contenteditable=\"true\"]") || iframeDoc.activeElement || iframeDoc.body;
					if (editable) return {
						doc: iframeDoc,
						editable
					};
				}
			}
			return null;
		}
		_getSelectionForElement(el) {
			try {
				const rootNode = el && typeof el.getRootNode === "function" ? el.getRootNode() : null;
				if (rootNode && typeof rootNode.getSelection === "function") return rootNode.getSelection();
			} catch {}
			return window.getSelection();
		}
		captureInsertionContext() {
			const activeEl = this._getDeepActiveElement(document);
			if (this._isTextControl(activeEl)) return {
				kind: "textControl",
				el: activeEl,
				start: typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : activeEl.value.length,
				end: typeof activeEl.selectionEnd === "number" ? activeEl.selectionEnd : activeEl.value.length
			};
			const docsCtx = this._getGoogleDocsEditorContext();
			if (docsCtx) return {
				kind: "gdocs",
				docsCtx
			};
			if (activeEl && activeEl.isContentEditable) {
				let savedRange = null;
				try {
					const sel = this._getSelectionForElement(activeEl);
					if (sel && sel.rangeCount > 0) savedRange = sel.getRangeAt(0).cloneRange();
				} catch {
					savedRange = null;
				}
				return {
					kind: "contentEditable",
					el: activeEl,
					range: savedRange
				};
			}
			return { kind: "clipboard" };
		}
		restoreFocusOnly(ctx) {
			if (!ctx) return;
			try {
				if (ctx.kind === "textControl" && ctx.el && ctx.el.isConnected) {
					ctx.el.focus();
					if (typeof ctx.el.setSelectionRange === "function") ctx.el.setSelectionRange(ctx.start, ctx.end);
				} else if (ctx.kind === "gdocs" && ctx.docsCtx && ctx.docsCtx.editable) ctx.docsCtx.editable.focus();
				else if (ctx.kind === "contentEditable" && ctx.el && ctx.el.isConnected) {
					ctx.el.focus();
					if (ctx.range) {
						const sel = this._getSelectionForElement(ctx.el);
						if (sel) {
							sel.removeAllRanges();
							sel.addRange(ctx.range);
						}
					}
				}
			} catch (err) {
				console.warn("Clockie m2: unable to restore focus after modal close:", err);
			}
		}
		_dispatchSyntheticInputEvent(target, insertedText) {
			try {
				const inputEvent = new InputEvent("input", {
					bubbles: true,
					composed: true,
					inputType: "insertText",
					data: insertedText
				});
				target.dispatchEvent(inputEvent);
			} catch {
				target.dispatchEvent(new Event("input", {
					bubbles: true,
					composed: true
				}));
			}
		}
		_insertIntoGoogleDocs(docsCtx, text) {
			const { doc, editable } = docsCtx;
			if (typeof editable.focus === "function") editable.focus();
			try {
				const dataTransfer = new DataTransfer();
				dataTransfer.setData("text/plain", text);
				const pasteEvent = new ClipboardEvent("paste", {
					clipboardData: dataTransfer,
					bubbles: true,
					cancelable: true,
					composed: true
				});
				editable.dispatchEvent(pasteEvent);
				if (pasteEvent.defaultPrevented) return true;
			} catch (err) {
				console.warn("Clockie m2: synthetic paste into Google Docs fell back to execCommand:", err);
			}
			try {
				if (doc.execCommand("insertText", false, text)) return true;
			} catch (err) {
				console.warn("Clockie m2: execCommand insertText failed in Google Docs:", err);
			}
			return false;
		}
		_insertIntoTextControl(ctx, text) {
			const el = ctx.el;
			if (!el || !el.isConnected) return false;
			el.focus();
			const beforeValue = el.value;
			const start = Math.min(ctx.start, beforeValue.length);
			const end = Math.min(ctx.end, beforeValue.length);
			if (typeof el.setSelectionRange === "function") try {
				el.setSelectionRange(start, end);
			} catch {}
			let execApplied = false;
			try {
				execApplied = document.execCommand("insertText", false, text);
			} catch {
				execApplied = false;
			}
			const unchanged = el.value === beforeValue && el.selectionStart === start;
			if (!execApplied || unchanged) {
				const nextValue = beforeValue.slice(0, start) + text + beforeValue.slice(end);
				const nextPos = start + text.length;
				const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
				const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
				if (typeof nativeSetter === "function") {
					nativeSetter.call(el, nextValue);
					if (typeof el.setSelectionRange === "function") try {
						el.setSelectionRange(nextPos, nextPos);
					} catch {}
				} else if (typeof el.setRangeText === "function") el.setRangeText(text, start, end, "end");
				else {
					el.value = nextValue;
					el.selectionStart = nextPos;
					el.selectionEnd = nextPos;
				}
				this._dispatchSyntheticInputEvent(el, text);
			}
			return true;
		}
		_insertIntoContentEditable(ctx, text) {
			const el = ctx.el;
			if (!el || !el.isConnected) return false;
			el.focus();
			const selection = this._getSelectionForElement(el);
			if (selection) {
				if (ctx.range && el.contains(ctx.range.commonAncestorContainer)) {
					selection.removeAllRanges();
					selection.addRange(ctx.range);
				} else if (selection.rangeCount === 0 || !el.contains(selection.anchorNode)) {
					const range = document.createRange();
					range.selectNodeContents(el);
					range.collapse(false);
					selection.removeAllRanges();
					selection.addRange(range);
				}
			}
			let execApplied = false;
			try {
				execApplied = document.execCommand("insertText", false, text);
			} catch {
				execApplied = false;
			}
			if (!execApplied && selection && selection.rangeCount > 0) {
				const range = selection.getRangeAt(0);
				range.deleteContents();
				const lines = text.split("\n");
				const frag = document.createDocumentFragment();
				let lastNode = null;
				lines.forEach((line, idx) => {
					if (idx > 0) {
						const br = document.createElement("br");
						frag.appendChild(br);
						lastNode = br;
					}
					const tn = document.createTextNode(line);
					frag.appendChild(tn);
					lastNode = tn;
				});
				range.insertNode(frag);
				if (lastNode) {
					range.setStartAfter(lastNode);
					range.collapse(true);
					selection.removeAllRanges();
					selection.addRange(range);
				}
				this._dispatchSyntheticInputEvent(el, text);
			}
			return true;
		}
		async _readClipboardWithFallback() {
			if (navigator.clipboard && typeof navigator.clipboard.readText === "function") try {
				return await navigator.clipboard.readText();
			} catch {}
			try {
				const topWin = this.getVisibleOverlayDocument().defaultView;
				if (topWin && topWin !== window && topWin.navigator?.clipboard?.readText) return await topWin.navigator.clipboard.readText();
			} catch (err) {
				console.warn("Clockie m2: clipboard read permission unavailable:", err);
			}
			return "";
		}
		async _copyTextToClipboard(text) {
			if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") try {
				await navigator.clipboard.writeText(text);
				return true;
			} catch {}
			const targetDoc = this.getVisibleOverlayDocument();
			if (!targetDoc.body) return false;
			const previousFocus = targetDoc.activeElement;
			const tempTextarea = targetDoc.createElement("textarea");
			tempTextarea.value = text;
			tempTextarea.setAttribute("readonly", "");
			tempTextarea.style.position = "fixed";
			tempTextarea.style.top = "-9999px";
			tempTextarea.style.left = "-9999px";
			tempTextarea.style.opacity = "0";
			targetDoc.body.appendChild(tempTextarea);
			tempTextarea.focus();
			tempTextarea.select();
			let copied = false;
			try {
				copied = targetDoc.execCommand("copy");
			} catch (err) {
				console.warn("Clockie m2: fallback execCommand(\"copy\") failed:", err);
				copied = false;
			}
			tempTextarea.remove();
			if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
			return copied;
		}
		showClipboardToast(snippetName, copiedText) {
			const targetDoc = this.getVisibleOverlayDocument();
			if (!targetDoc.body) return;
			this._clearToast();
			const existing = targetDoc.getElementById(TOAST_HOST_ID);
			if (existing) existing.remove();
			const host = targetDoc.createElement("div");
			host.id = TOAST_HOST_ID;
			host.style.position = "fixed";
			host.style.right = "16px";
			host.style.bottom = "16px";
			host.style.zIndex = "2147483647";
			const shadow = host.attachShadow({ mode: "open" });
			const style = targetDoc.createElement("style");
			style.textContent = `
      .toast {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        max-width: 420px;
        padding: 9px 13px;
        border: 1px solid #16a34a;
        border-radius: 8px;
        background-color: #ffffff;
        color: #0f172a;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12.5px;
        font-weight: 400;
        font-style: normal;
        letter-spacing: normal;
        text-align: left;
        text-transform: none;
        line-height: 1.4;
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.18);
        user-select: text;
        opacity: 1;
        transition: opacity 0.25s ease;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: #16a34a;
        flex-shrink: 0;
      }
      .code {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `;
			const toast = targetDoc.createElement("div");
			toast.className = "toast";
			toast.setAttribute("role", "status");
			const dot = targetDoc.createElement("span");
			dot.className = "dot";
			const label = targetDoc.createElement("span");
			label.textContent = `Copied (${snippetName}): `;
			const preview = targetDoc.createElement("span");
			preview.className = "code";
			const oneLine = copiedText.replace(/\s+/g, " ").trim();
			preview.textContent = oneLine.length > 60 ? `${oneLine.slice(0, 57)}...` : oneLine;
			toast.appendChild(dot);
			toast.appendChild(label);
			toast.appendChild(preview);
			shadow.appendChild(style);
			shadow.appendChild(toast);
			targetDoc.body.appendChild(host);
			this._activeToastHost = host;
			this._toastDismissTimer = setTimeout(() => {
				this._toastDismissTimer = null;
				toast.style.opacity = "0";
				this._toastRemoveTimer = setTimeout(() => {
					this._toastRemoveTimer = null;
					if (host.parentNode) host.remove();
					if (this._activeToastHost === host) this._activeToastHost = null;
				}, 260);
			}, 2400);
		}
		async insertChosenSnippet(snippet, savedCtx) {
			const resolveOpts = {};
			if (typeof snippet.text === "string" && snippet.text.includes("{{clipboard}}")) resolveOpts.clipboardOverride = await this._readClipboardWithFallback();
			const resolvedText = await resolveSnippetText(snippet.text, resolveOpts);
			await new Promise((resolve) => setTimeout(resolve, 10));
			let inserted = false;
			if (savedCtx && savedCtx.kind === "textControl") inserted = this._insertIntoTextControl(savedCtx, resolvedText);
			else if (savedCtx && savedCtx.kind === "gdocs") inserted = this._insertIntoGoogleDocs(savedCtx.docsCtx, resolvedText);
			else if (savedCtx && savedCtx.kind === "contentEditable") inserted = this._insertIntoContentEditable(savedCtx, resolvedText);
			if (!inserted) {
				if (await this._copyTextToClipboard(resolvedText)) this.showClipboardToast(snippet.name, resolvedText);
			}
		}
		_clearToast() {
			if (this._toastDismissTimer !== null) {
				clearTimeout(this._toastDismissTimer);
				this._toastDismissTimer = null;
			}
			if (this._toastRemoveTimer !== null) {
				clearTimeout(this._toastRemoveTimer);
				this._toastRemoveTimer = null;
			}
			if (this._activeToastHost && this._activeToastHost.parentNode) this._activeToastHost.remove();
			this._activeToastHost = null;
		}
		dispose() {
			this._clearToast();
		}
	};
	// extension-src/shared/icon_renderer.js
	/**
	* Clockie m2 — Safe DOM Icon Renderer (Emoji, Lucide, Raw SVG & External URL)
	*
	* Purpose:
	* - Renders any normalized snippet icon into a clean DOM node on any target Document
	*   (extension pages or Shadow DOM overlays mounted in host webpages) using sanitized SVG markup.
	*/
	function renderIconElement(doc, rawIcon, sizePx = 20) {
		const icon = normalizeIcon(rawIcon);
		const wrapper = doc.createElement("span");
		wrapper.style.display = "inline-flex";
		wrapper.style.alignItems = "center";
		wrapper.style.justifyContent = "center";
		wrapper.style.width = `${sizePx}px`;
		wrapper.style.height = `${sizePx}px`;
		wrapper.style.flexShrink = "0";
		wrapper.style.lineHeight = "1";
		if (icon.type === "emoji") {
			wrapper.textContent = icon.value || "✨";
			wrapper.style.fontSize = `${Math.round(sizePx * .88)}px`;
			return wrapper;
		}
		if (icon.type === "lucide") {
			const inner = icon.svgInner || "<path d=\"M12 6v6l4 2\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>";
			const sanitized = sanitizeRawSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${icon.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`);
			if (sanitized.valid) try {
				const svgEl = new DOMParser().parseFromString(sanitized.svg, "image/svg+xml").documentElement;
				if (svgEl && svgEl.nodeName.toLowerCase() === "svg") {
					svgEl.setAttribute("width", String(sizePx));
					svgEl.setAttribute("height", String(sizePx));
					svgEl.style.display = "block";
					wrapper.appendChild(doc.importNode(svgEl, true));
					return wrapper;
				}
			} catch (err) {
				console.warn("Clockie m2: failed to render Lucide icon SVG:", err);
			}
			wrapper.textContent = "•";
			return wrapper;
		}
		if (icon.type === "svg") {
			const sanitized = sanitizeRawSvg(icon.value);
			if (sanitized.valid) try {
				const svgEl = new DOMParser().parseFromString(sanitized.svg, "image/svg+xml").documentElement;
				if (svgEl && svgEl.nodeName.toLowerCase() === "svg") {
					svgEl.setAttribute("width", String(sizePx));
					svgEl.setAttribute("height", String(sizePx));
					svgEl.style.display = "block";
					wrapper.appendChild(doc.importNode(svgEl, true));
					return wrapper;
				}
			} catch (err) {
				console.warn("Clockie m2: failed to render custom SVG icon:", err);
			}
			wrapper.textContent = "◇";
			wrapper.style.color = "#64748b";
			return wrapper;
		}
		if (icon.type === "url") {
			const src = icon.cachedDataUrl || icon.value;
			if (src) {
				const img = doc.createElement("img");
				img.src = src;
				img.alt = "";
				img.width = sizePx;
				img.height = sizePx;
				img.style.width = `${sizePx}px`;
				img.style.height = `${sizePx}px`;
				img.style.objectFit = "contain";
				img.style.display = "block";
				img.addEventListener("error", () => {
					wrapper.textContent = "🖼";
					wrapper.style.fontSize = `${Math.round(sizePx * .8)}px`;
				});
				wrapper.appendChild(img);
				return wrapper;
			}
			wrapper.textContent = "🖼";
			wrapper.style.fontSize = `${Math.round(sizePx * .8)}px`;
			return wrapper;
		}
		wrapper.textContent = "✨";
		return wrapper;
	}
	// extension-src/content/snippet_picker_styles.js
	/**
	* Clockie m2 — Shadow DOM Snippet Picker Stylesheet
	*
	* Purpose:
	* - Provides the isolated CSS rules injected into the SnippetPickerOverlay Shadow DOM so page styles
	*   cannot bleed into the modal, preserving selectable text and blue/green/red accents.
	*/
	var MODAL_CSS = `
  * { box-sizing: border-box; }
  .backdrop {
    position: fixed;
    inset: 0;
    background-color: rgba(15, 23, 42, 0.44);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 13.5px;
    font-weight: 400;
    font-style: normal;
    letter-spacing: normal;
    text-align: left;
    text-transform: none;
    line-height: 1.45;
    color: #0f172a;
    user-select: text;
  }
  .card {
    width: 100%;
    max-width: 640px;
    max-height: min(82vh, 660px);
    background-color: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 12px;
    box-shadow: 0 20px 50px rgba(15, 23, 42, 0.28);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .header {
    padding: 12px 16px;
    background-color: #f8fafc;
    border-bottom: 1px solid #e2e8f0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
  }
  .header-left { display: flex; align-items: center; gap: 10px; }
  .title { margin: 0; font-size: 15px; font-weight: 600; color: #0f172a; }
  .buffer-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    border-radius: 6px;
    border: 1px solid #93c5fd;
    background-color: #eff6ff;
    color: #1d4ed8;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12.5px;
    font-weight: 600;
  }
  .buffer-badge.is-empty {
    border-color: #cbd5e1;
    background-color: #ffffff;
    color: #64748b;
    font-family: inherit;
    font-weight: 500;
  }
  .buffer-badge.is-nomatch {
    border-color: #fca5a5;
    background-color: #fef2f2;
    color: #b91c1c;
  }
  .header-actions { display: flex; align-items: center; gap: 7px; }
  .btn {
    padding: 5px 10px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    background-color: #ffffff;
    color: #0f172a;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .btn:hover { background-color: #eff6ff; border-color: #2563eb; }
  .btn.is-active { border-color: #2563eb; background-color: #2563eb; color: #ffffff; }
  .list-body {
    flex: 1;
    overflow-y: auto;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .row-wrap {
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    background-color: #ffffff;
    overflow: hidden;
    transition: border-color 0.1s ease, background-color 0.1s ease;
  }
  .row-wrap:hover { border-color: #93c5fd; background-color: #f8fafc; }
  .row-wrap.is-highlighted { border-color: #2563eb; background-color: #eff6ff; }
  .row-wrap.is-default-ready { border-color: #86efac; background-color: #f0fdf4; }
  .row-main {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 11px;
    cursor: pointer;
  }
  .row-name {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    font-size: 13.5px;
    color: #0f172a;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .default-badge {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 5px;
    border: 1px solid #86efac;
    background-color: #dcfce7;
    color: #15803d;
    flex-shrink: 0;
  }
  .key-badge {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12.5px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 6px;
    border: 1px solid #cbd5e1;
    background-color: #f8fafc;
    color: #0f172a;
    flex-shrink: 0;
  }
  .key-matched { color: #2563eb; text-decoration: underline; }
  .expand-btn {
    width: 26px;
    height: 26px;
    border: 1px solid #cbd5e1;
    border-radius: 5px;
    background-color: #ffffff;
    color: #334155;
    font-size: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    padding: 0;
  }
  .expand-btn:hover { border-color: #2563eb; color: #2563eb; }
  .preview-drawer {
    padding: 8px 12px 10px 41px;
    border-top: 1px solid #e2e8f0;
    background-color: #f8fafc;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    color: #1e293b;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .empty-state {
    padding: 22px 14px;
    text-align: center;
    border: 1px solid #fca5a5;
    border-radius: 8px;
    background-color: #fef2f2;
    color: #991b1b;
    font-size: 13px;
  }
  .empty-state.is-neutral {
    border-color: #e2e8f0;
    background-color: #f8fafc;
    color: #475569;
  }
  .footer {
    padding: 8px 16px;
    background-color: #f8fafc;
    border-top: 1px solid #e2e8f0;
    font-size: 12px;
    color: #475569;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }
`;
	// extension-src/content/snippet_picker_overlay.js
	/**
	* Clockie m2 — Shadow DOM Snippet Picker Overlay (OOP Class)
	*
	* Purpose:
	* - Renders the isolated in-page snippet picker modal on the top visible document, handles unlimited
	*   case-sensitive follow-on key sequences (with Backspace narrowing/widening, Enter default/exact selection,
	*   Arrow navigation with scrollIntoView, Escape cancel, expandable previews), and cleans up listeners via dispose().
	*/
	var MODAL_HOST_ID = "clockie-m2-snippet-picker-host";
	var MODIFIER_ONLY_KEYS = /* @__PURE__ */ new Set([
		"Shift",
		"Control",
		"Alt",
		"Meta",
		"CapsLock",
		"NumLock",
		"ScrollLock",
		"AltGraph",
		"OS",
		"Process"
	]);
	var SnippetPickerOverlay = class {
		constructor({ configStore, textInserter }) {
			this._configStore = configStore;
			this._textInserter = textInserter;
			this._activeModal = null;
		}
		isOpen() {
			return Boolean(this._activeModal);
		}
		close(shouldRestoreFocus = false) {
			if (!this._activeModal) return;
			const modal = this._activeModal;
			this._activeModal = null;
			for (const win of modal.listeningWindows) try {
				win.removeEventListener("keydown", modal.onKeyDown, true);
			} catch {}
			if (modal.host && modal.host.parentNode) modal.host.remove();
			if (shouldRestoreFocus) this._textInserter.restoreFocusOnly(modal.savedCtx);
		}
		open(savedCtx) {
			this.close(false);
			const targetDoc = this._textInserter.getVisibleOverlayDocument();
			if (!targetDoc.body) return;
			const existingHost = targetDoc.getElementById(MODAL_HOST_ID);
			if (existingHost) {
				existingHost.dispatchEvent(new CustomEvent("clockie-m2-force-close"));
				if (existingHost.parentNode) existingHost.remove();
			}
			const host = targetDoc.createElement("div");
			host.id = MODAL_HOST_ID;
			host.style.position = "fixed";
			host.style.inset = "0";
			host.style.zIndex = "2147483647";
			host.addEventListener("clockie-m2-force-close", () => {
				this.close(false);
			});
			const shadow = host.attachShadow({ mode: "open" });
			const style = targetDoc.createElement("style");
			style.textContent = MODAL_CSS;
			const backdrop = targetDoc.createElement("div");
			backdrop.className = "backdrop";
			const card = targetDoc.createElement("div");
			card.className = "card";
			card.setAttribute("role", "dialog");
			card.setAttribute("aria-modal", "true");
			card.setAttribute("aria-label", "Clockie m2 snippet picker");
			const header = targetDoc.createElement("div");
			header.className = "header";
			const headerLeft = targetDoc.createElement("div");
			headerLeft.className = "header-left";
			const title = targetDoc.createElement("h2");
			title.className = "title";
			title.textContent = "Insert snippet";
			const bufferBadge = targetDoc.createElement("span");
			bufferBadge.className = "buffer-badge is-empty";
			bufferBadge.textContent = "Waiting for key...";
			headerLeft.appendChild(title);
			headerLeft.appendChild(bufferBadge);
			const headerActions = targetDoc.createElement("div");
			headerActions.className = "header-actions";
			const showAllTextBtn = targetDoc.createElement("button");
			showAllTextBtn.type = "button";
			showAllTextBtn.className = "btn";
			showAllTextBtn.textContent = "Show text";
			const cancelBtn = targetDoc.createElement("button");
			cancelBtn.type = "button";
			cancelBtn.className = "btn";
			cancelBtn.textContent = "Cancel (Esc)";
			headerActions.appendChild(showAllTextBtn);
			headerActions.appendChild(cancelBtn);
			header.appendChild(headerLeft);
			header.appendChild(headerActions);
			const listBody = targetDoc.createElement("div");
			listBody.className = "list-body";
			const snippets = this._configStore.getConfig().snippets;
			const footer = targetDoc.createElement("div");
			footer.className = "footer";
			const defaultSnip = snippets.find((s) => s.isDefault);
			footer.textContent = defaultSnip ? `Type follow-on keys · Enter inserts "${defaultSnip.name}" · Backspace undoes · Click a row or Esc to cancel` : "Type follow-on keys · Arrow keys + Enter or click a row · Backspace undoes · Esc to cancel";
			card.appendChild(header);
			card.appendChild(listBody);
			card.appendChild(footer);
			backdrop.appendChild(card);
			shadow.appendChild(style);
			shadow.appendChild(backdrop);
			const state = {
				typedBuffer: "",
				highlightedIndex: -1,
				showAllText: false,
				expandedIds: /* @__PURE__ */ new Set(),
				matchingSnippets: [...snippets],
				savedCtx,
				host,
				listeningWindows: [],
				onKeyDown: null
			};
			const triggerSnippet = (snippet) => {
				this.close(false);
				this._textInserter.insertChosenSnippet(snippet, savedCtx);
			};
			const renderList = (options = {}) => {
				const { preserveScroll = true, scrollHighlighted = false } = options;
				const prevScrollTop = listBody.scrollTop;
				const allSnippets = this._configStore.getConfig().snippets;
				const buf = state.typedBuffer;
				state.matchingSnippets = buf ? allSnippets.filter((s) => s.keys.startsWith(buf)) : [...allSnippets];
				if (state.highlightedIndex >= state.matchingSnippets.length) state.highlightedIndex = state.matchingSnippets.length - 1;
				bufferBadge.classList.remove("is-empty", "is-nomatch");
				if (!buf) {
					bufferBadge.classList.add("is-empty");
					bufferBadge.textContent = "Type follow-on key...";
				} else if (state.matchingSnippets.length === 0) {
					bufferBadge.classList.add("is-nomatch");
					bufferBadge.textContent = `Typed: ${buf} (no match)`;
				} else bufferBadge.textContent = `Typed: ${buf}`;
				showAllTextBtn.classList.toggle("is-active", state.showAllText);
				showAllTextBtn.textContent = state.showAllText ? "Hide text" : "Show text";
				listBody.innerHTML = "";
				if (allSnippets.length === 0) {
					const empty = targetDoc.createElement("div");
					empty.className = "empty-state is-neutral";
					empty.textContent = "No snippets configured yet. Open Clockie m2 → Snippets to add your first snippet.";
					listBody.appendChild(empty);
					return;
				}
				if (state.matchingSnippets.length === 0) {
					const noMatch = targetDoc.createElement("div");
					noMatch.className = "empty-state";
					noMatch.textContent = `No snippet starts with "${buf}". Press Backspace to delete a character or Escape to cancel.`;
					listBody.appendChild(noMatch);
					return;
				}
				let highlightedRowEl = null;
				state.matchingSnippets.forEach((snip, idx) => {
					const rowWrap = targetDoc.createElement("div");
					rowWrap.className = "row-wrap";
					if (idx === state.highlightedIndex) {
						rowWrap.classList.add("is-highlighted");
						highlightedRowEl = rowWrap;
					} else if (!buf && state.highlightedIndex === -1 && snip.isDefault) rowWrap.classList.add("is-default-ready");
					const rowMain = targetDoc.createElement("div");
					rowMain.className = "row-main";
					rowMain.appendChild(renderIconElement(targetDoc, snip.icon, 20));
					const nameEl = targetDoc.createElement("span");
					nameEl.className = "row-name";
					nameEl.textContent = snip.name;
					rowMain.appendChild(nameEl);
					if (snip.isDefault) {
						const defBadge = targetDoc.createElement("span");
						defBadge.className = "default-badge";
						defBadge.textContent = "Enter";
						defBadge.title = "Default snippet on Enter";
						rowMain.appendChild(defBadge);
					}
					const keyBadge = targetDoc.createElement("span");
					keyBadge.className = "key-badge";
					if (buf && snip.keys.startsWith(buf)) {
						const matchedSpan = targetDoc.createElement("span");
						matchedSpan.className = "key-matched";
						matchedSpan.textContent = snip.keys.slice(0, buf.length);
						keyBadge.appendChild(matchedSpan);
						keyBadge.appendChild(targetDoc.createTextNode(snip.keys.slice(buf.length)));
					} else keyBadge.textContent = snip.keys;
					rowMain.appendChild(keyBadge);
					const isExpanded = state.showAllText || state.expandedIds.has(snip.id);
					const expandBtn = targetDoc.createElement("button");
					expandBtn.type = "button";
					expandBtn.className = "expand-btn";
					expandBtn.textContent = isExpanded ? "▾" : "▸";
					expandBtn.title = isExpanded ? "Hide snippet text" : "Preview snippet text";
					expandBtn.setAttribute("aria-expanded", String(isExpanded));
					expandBtn.addEventListener("click", (ev) => {
						ev.stopPropagation();
						if (state.showAllText) {
							state.showAllText = false;
							state.expandedIds = new Set(state.matchingSnippets.filter((item) => item.id !== snip.id).map((item) => item.id));
						} else if (state.expandedIds.has(snip.id)) state.expandedIds.delete(snip.id);
						else state.expandedIds.add(snip.id);
						renderList({ preserveScroll: true });
					});
					rowMain.appendChild(expandBtn);
					rowMain.addEventListener("click", () => triggerSnippet(snip));
					rowWrap.appendChild(rowMain);
					if (isExpanded) {
						const drawer = targetDoc.createElement("div");
						drawer.className = "preview-drawer";
						drawer.textContent = previewSnippetTextSync(snip.text);
						rowWrap.appendChild(drawer);
					}
					listBody.appendChild(rowWrap);
				});
				if (preserveScroll) listBody.scrollTop = prevScrollTop;
				if (scrollHighlighted && highlightedRowEl && typeof highlightedRowEl.scrollIntoView === "function") highlightedRowEl.scrollIntoView({ block: "nearest" });
			};
			state.onKeyDown = (event) => {
				if (!this._activeModal) return;
				event.preventDefault();
				event.stopPropagation();
				event.stopImmediatePropagation();
				if (MODIFIER_ONLY_KEYS.has(event.key) || event.key === "Dead") return;
				if (event.key === "Escape") {
					this.close(true);
					return;
				}
				if (event.key === "Backspace") {
					if (state.typedBuffer.length > 0) {
						state.typedBuffer = state.typedBuffer.slice(0, -1);
						state.highlightedIndex = -1;
						renderList({ preserveScroll: false });
					}
					return;
				}
				if (event.key === "ArrowDown") {
					if (state.matchingSnippets.length > 0) {
						state.highlightedIndex = (state.highlightedIndex + 1) % state.matchingSnippets.length;
						renderList({
							preserveScroll: true,
							scrollHighlighted: true
						});
					}
					return;
				}
				if (event.key === "ArrowUp") {
					if (state.matchingSnippets.length > 0) {
						state.highlightedIndex = state.highlightedIndex <= 0 ? state.matchingSnippets.length - 1 : state.highlightedIndex - 1;
						renderList({
							preserveScroll: true,
							scrollHighlighted: true
						});
					}
					return;
				}
				if (event.key === "Enter") {
					if (state.highlightedIndex >= 0 && state.highlightedIndex < state.matchingSnippets.length) {
						triggerSnippet(state.matchingSnippets[state.highlightedIndex]);
						return;
					}
					if (state.typedBuffer === "") {
						const def = this._configStore.getConfig().snippets.find((s) => s.isDefault);
						if (def) {
							triggerSnippet(def);
							return;
						}
						if (state.matchingSnippets.length === 1) triggerSnippet(state.matchingSnippets[0]);
						return;
					}
					const exact = state.matchingSnippets.find((s) => s.keys === state.typedBuffer);
					if (exact) {
						triggerSnippet(exact);
						return;
					}
					if (state.matchingSnippets.length === 1) triggerSnippet(state.matchingSnippets[0]);
					return;
				}
				const isAltGraph = typeof event.getModifierState === "function" && event.getModifierState("AltGraph") || event.ctrlKey && event.altKey && !event.metaKey;
				if (event.metaKey || !isAltGraph && (event.ctrlKey || event.altKey)) return;
				if (typeof event.key === "string" && event.key.length === 1) {
					state.typedBuffer += event.key;
					state.highlightedIndex = -1;
					const exact = this._configStore.getConfig().snippets.filter((s) => s.keys.startsWith(state.typedBuffer)).find((s) => s.keys === state.typedBuffer);
					if (exact) {
						triggerSnippet(exact);
						return;
					}
					renderList();
				}
			};
			showAllTextBtn.addEventListener("click", () => {
				state.showAllText = !state.showAllText;
				if (!state.showAllText) state.expandedIds.clear();
				renderList();
			});
			cancelBtn.addEventListener("click", () => this.close(true));
			backdrop.addEventListener("click", (event) => {
				if (event.target === backdrop) this.close(true);
			});
			window.addEventListener("keydown", state.onKeyDown, true);
			state.listeningWindows.push(window);
			if (targetDoc.defaultView && targetDoc.defaultView !== window) try {
				targetDoc.defaultView.addEventListener("keydown", state.onKeyDown, true);
				state.listeningWindows.push(targetDoc.defaultView);
			} catch {}
			this._activeModal = state;
			renderList();
			targetDoc.body.appendChild(host);
		}
		dispose() {
			this.close(false);
		}
	};
	// extension-src/content/shortcut_trigger_controller.js
	/**
	* Clockie m2 — Global Capture-Phase Trigger Controller (OOP Class)
	*
	* Purpose:
	* - Registers a capture-phase keydown listener at document_start to preempt web app shortcuts (including Google Docs),
	*   enforces the cross-frame single-modal guard, and coordinates focus capture with the SnippetPickerOverlay.
	*/
	var ShortcutTriggerController = class {
		constructor({ configStore, textInserter, pickerOverlay }) {
			this._configStore = configStore;
			this._textInserter = textInserter;
			this._pickerOverlay = pickerOverlay;
			this._attached = false;
			this._boundKeyDown = (event) => {
				if (this._pickerOverlay.isOpen()) return;
				if (!matchesTriggerEvent(event, this._configStore.getConfig().trigger)) return;
				event.preventDefault();
				event.stopPropagation();
				event.stopImmediatePropagation();
				const visibleDoc = this._textInserter.getVisibleOverlayDocument();
				if (visibleDoc && visibleDoc.getElementById("clockie-m2-snippet-picker-host")) return;
				const savedCtx = this._textInserter.captureInsertionContext();
				this._pickerOverlay.open(savedCtx);
			};
		}
		start() {
			if (this._attached) return;
			window.addEventListener("keydown", this._boundKeyDown, true);
			this._attached = true;
		}
		dispose() {
			if (this._attached) {
				window.removeEventListener("keydown", this._boundKeyDown, true);
				this._attached = false;
			}
		}
	};
	// extension-src/content/timestamp_shortcut_entry.js
	/**
	* Clockie m2 — Content Script Composition Root
	*
	* Purpose:
	* - Wires SnippetConfigStore, SnippetTextInserter, SnippetPickerOverlay, and ShortcutTriggerController
	*   into a single self-contained classic IIFE bundle emitted to public/extension/timestamp_shortcut.js.
	*/
	function createContentScriptServices() {
		const configStore = new SnippetConfigStore();
		const textInserter = new SnippetTextInserter();
		const pickerOverlay = new SnippetPickerOverlay({
			configStore,
			textInserter
		});
		return {
			configStore,
			textInserter,
			pickerOverlay,
			triggerController: new ShortcutTriggerController({
				configStore,
				textInserter,
				pickerOverlay
			})
		};
	}
	var { configStore, textInserter, pickerOverlay, triggerController } = createContentScriptServices();
	triggerController.start();
	configStore.start();
	window.addEventListener("pagehide", () => {
		triggerController.dispose();
		pickerOverlay.dispose();
		textInserter.dispose();
		configStore.dispose();
	});
})();
