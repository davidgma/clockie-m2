/**
 * Clockie m2 — Webpage Editor Focus Capture, Text Insertion & Clipboard Toast Service (OOP Class)
 *
 * Purpose:
 * - Captures focused inputs, Shadow DOM editors, contenteditable nodes, and Google Docs' hidden typing iframe
 *   before the picker opens, inserts resolved snippet text cleanly (with React native setter and Google Docs
 *   synthetic paste support), and falls back to clipboard copy + Shadow DOM corner toast with timer cleanup.
 */

import { resolveSnippetText } from '../shared/placeholders.js';

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'url', 'tel', 'email', 'password']);
export const TOAST_HOST_ID = 'clockie-m2-clipboard-toast-host';

export class SnippetTextInserter {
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
      if (window.top && window.top.document && window.top.document.body) {
        return window.top.document;
      }
    } catch {
      // Cross-origin parent frame: fall back to current document.
    }
    return document;
  }

  _getDeepActiveElement(rootDoc = document) {
    let active = rootDoc.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  _isTextControl(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el instanceof HTMLTextAreaElement) return true;
    if (el instanceof HTMLInputElement) {
      const inputType = (el.getAttribute('type') || 'text').toLowerCase();
      return TEXT_INPUT_TYPES.has(inputType);
    }
    return false;
  }

  _getGoogleDocsEditorContext() {
    try {
      if (
        window.frameElement &&
        window.frameElement.classList &&
        window.frameElement.classList.contains('docs-texteventtarget-iframe')
      ) {
        const editable =
          document.querySelector('[contenteditable="true"]') ||
          document.activeElement ||
          document.body;
        if (editable) {
          return { doc: document, editable };
        }
      }
    } catch {
      // Cross-origin frameElement access is expected on isolated iframes.
    }

    if (
      window.location.hostname === 'docs.google.com' &&
      window.location.pathname.startsWith('/document/')
    ) {
      const iframe = document.querySelector('iframe.docs-texteventtarget-iframe');
      if (iframe && iframe.contentDocument) {
        const iframeDoc = iframe.contentDocument;
        const editable =
          iframeDoc.querySelector('[contenteditable="true"]') ||
          iframeDoc.activeElement ||
          iframeDoc.body;
        if (editable) {
          return { doc: iframeDoc, editable };
        }
      }
    }

    return null;
  }

  _getSelectionForElement(el) {
    try {
      const rootNode = el && typeof el.getRootNode === 'function' ? el.getRootNode() : null;
      if (rootNode && typeof rootNode.getSelection === 'function') {
        return rootNode.getSelection();
      }
    } catch {
      // Fall back to window.getSelection().
    }
    return window.getSelection();
  }

  captureInsertionContext() {
    const activeEl = this._getDeepActiveElement(document);

    if (this._isTextControl(activeEl)) {
      return {
        kind: 'textControl',
        el: activeEl,
        start: typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : activeEl.value.length,
        end: typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : activeEl.value.length,
      };
    }

    const docsCtx = this._getGoogleDocsEditorContext();
    if (docsCtx) {
      return { kind: 'gdocs', docsCtx };
    }

    if (activeEl && activeEl.isContentEditable) {
      let savedRange = null;
      try {
        const sel = this._getSelectionForElement(activeEl);
        if (sel && sel.rangeCount > 0) {
          savedRange = sel.getRangeAt(0).cloneRange();
        }
      } catch {
        savedRange = null;
      }
      return { kind: 'contentEditable', el: activeEl, range: savedRange };
    }

    return { kind: 'clipboard' };
  }

  restoreFocusOnly(ctx) {
    if (!ctx) return;
    try {
      if (ctx.kind === 'textControl' && ctx.el && ctx.el.isConnected) {
        ctx.el.focus();
        if (typeof ctx.el.setSelectionRange === 'function') {
          ctx.el.setSelectionRange(ctx.start, ctx.end);
        }
      } else if (ctx.kind === 'gdocs' && ctx.docsCtx && ctx.docsCtx.editable) {
        ctx.docsCtx.editable.focus();
      } else if (ctx.kind === 'contentEditable' && ctx.el && ctx.el.isConnected) {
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
      console.warn('Clockie m2: unable to restore focus after modal close:', err);
    }
  }

  _dispatchSyntheticInputEvent(target, insertedText) {
    try {
      const inputEvent = new InputEvent('input', {
        bubbles: true,
        composed: true,
        inputType: 'insertText',
        data: insertedText,
      });
      target.dispatchEvent(inputEvent);
    } catch {
      target.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    }
  }

  _insertIntoGoogleDocs(docsCtx, text) {
    const { doc, editable } = docsCtx;
    if (typeof editable.focus === 'function') {
      editable.focus();
    }

    try {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', text);
      const pasteEvent = new ClipboardEvent('paste', {
        clipboardData: dataTransfer,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      editable.dispatchEvent(pasteEvent);
      if (pasteEvent.defaultPrevented) {
        return true;
      }
    } catch (err) {
      console.warn('Clockie m2: synthetic paste into Google Docs fell back to execCommand:', err);
    }

    try {
      if (doc.execCommand('insertText', false, text)) {
        return true;
      }
    } catch (err) {
      console.warn('Clockie m2: execCommand insertText failed in Google Docs:', err);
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

    if (typeof el.setSelectionRange === 'function') {
      try {
        el.setSelectionRange(start, end);
      } catch {
        // Some input types (e.g. email) do not support setSelectionRange.
      }
    }

    let execApplied = false;
    try {
      execApplied = document.execCommand('insertText', false, text);
    } catch {
      execApplied = false;
    }

    const unchanged = el.value === beforeValue && el.selectionStart === start;
    if (!execApplied || unchanged) {
      const nextValue = beforeValue.slice(0, start) + text + beforeValue.slice(end);
      const nextPos = start + text.length;
      // Use the native prototype setter so React-controlled inputs recognize the change.
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (typeof nativeSetter === 'function') {
        nativeSetter.call(el, nextValue);
        if (typeof el.setSelectionRange === 'function') {
          try {
            el.setSelectionRange(nextPos, nextPos);
          } catch {
            // Input type does not support selection range.
          }
        }
      } else if (typeof el.setRangeText === 'function') {
        el.setRangeText(text, start, end, 'end');
      } else {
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
      execApplied = document.execCommand('insertText', false, text);
    } catch {
      execApplied = false;
    }

    if (!execApplied && selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.deleteContents();

      const lines = text.split('\n');
      const frag = document.createDocumentFragment();
      let lastNode = null;
      lines.forEach((line, idx) => {
        if (idx > 0) {
          const br = document.createElement('br');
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
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      try {
        return await navigator.clipboard.readText();
      } catch {
        // Hidden iframe may lack focus for navigator.clipboard.readText().
      }
    }
    try {
      const topWin = this.getVisibleOverlayDocument().defaultView;
      if (topWin && topWin !== window && topWin.navigator?.clipboard?.readText) {
        return await topWin.navigator.clipboard.readText();
      }
    } catch (err) {
      console.warn('Clockie m2: clipboard read permission unavailable:', err);
    }
    return '';
  }

  async _copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to legacy hidden-textarea copy below.
      }
    }

    const targetDoc = this.getVisibleOverlayDocument();
    if (!targetDoc.body) return false;

    const previousFocus = targetDoc.activeElement;
    const tempTextarea = targetDoc.createElement('textarea');
    tempTextarea.value = text;
    tempTextarea.setAttribute('readonly', '');
    tempTextarea.style.position = 'fixed';
    tempTextarea.style.top = '-9999px';
    tempTextarea.style.left = '-9999px';
    tempTextarea.style.opacity = '0';

    targetDoc.body.appendChild(tempTextarea);
    tempTextarea.focus();
    tempTextarea.select();

    let copied = false;
    try {
      copied = targetDoc.execCommand('copy');
    } catch (err) {
      console.warn('Clockie m2: fallback execCommand("copy") failed:', err);
      copied = false;
    }

    tempTextarea.remove();
    if (previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus();
    }
    return copied;
  }

  showClipboardToast(snippetName, copiedText) {
    const targetDoc = this.getVisibleOverlayDocument();
    if (!targetDoc.body) return;

    this._clearToast();

    const existing = targetDoc.getElementById(TOAST_HOST_ID);
    if (existing) existing.remove();

    const host = targetDoc.createElement('div');
    host.id = TOAST_HOST_ID;
    host.style.position = 'fixed';
    host.style.right = '16px';
    host.style.bottom = '16px';
    host.style.zIndex = '2147483647';

    const shadow = host.attachShadow({ mode: 'open' });
    const style = targetDoc.createElement('style');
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

    const toast = targetDoc.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');

    const dot = targetDoc.createElement('span');
    dot.className = 'dot';

    const label = targetDoc.createElement('span');
    label.textContent = `Copied (${snippetName}): `;

    const preview = targetDoc.createElement('span');
    preview.className = 'code';
    const oneLine = copiedText.replace(/\s+/g, ' ').trim();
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
      toast.style.opacity = '0';
      this._toastRemoveTimer = setTimeout(() => {
        this._toastRemoveTimer = null;
        if (host.parentNode) host.remove();
        if (this._activeToastHost === host) this._activeToastHost = null;
      }, 260);
    }, 2400);
  }

  async insertChosenSnippet(snippet, savedCtx) {
    const resolveOpts = {};
    if (typeof snippet.text === 'string' && snippet.text.includes('{{clipboard}}')) {
      resolveOpts.clipboardOverride = await this._readClipboardWithFallback();
    }
    const resolvedText = await resolveSnippetText(snippet.text, resolveOpts);

    // Allow browser focus to settle cleanly for one tick after modal teardown.
    await new Promise((resolve) => setTimeout(resolve, 10));

    let inserted = false;
    if (savedCtx && savedCtx.kind === 'textControl') {
      inserted = this._insertIntoTextControl(savedCtx, resolvedText);
    } else if (savedCtx && savedCtx.kind === 'gdocs') {
      inserted = this._insertIntoGoogleDocs(savedCtx.docsCtx, resolvedText);
    } else if (savedCtx && savedCtx.kind === 'contentEditable') {
      inserted = this._insertIntoContentEditable(savedCtx, resolvedText);
    }

    if (!inserted) {
      const copied = await this._copyTextToClipboard(resolvedText);
      if (copied) {
        this.showClipboardToast(snippet.name, resolvedText);
      }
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
    if (this._activeToastHost && this._activeToastHost.parentNode) {
      this._activeToastHost.remove();
    }
    this._activeToastHost = null;
  }

  dispose() {
    this._clearToast();
  }
}
