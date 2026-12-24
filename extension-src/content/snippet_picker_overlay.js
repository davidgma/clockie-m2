/**
 * Clockie m2 — Shadow DOM Snippet Picker Overlay (OOP Class)
 *
 * Purpose:
 * - Renders the isolated in-page snippet picker modal on the top visible document, handles unlimited
 *   case-sensitive follow-on key sequences (with Backspace narrowing/widening, Enter default/exact selection,
 *   Arrow navigation with scrollIntoView, Escape cancel, expandable previews), and cleans up listeners via dispose().
 */

import { renderIconElement } from '../shared/icon_renderer.js';
import { previewSnippetTextSync } from '../shared/placeholders.js';
import { MODAL_CSS } from './snippet_picker_styles.js';

export const MODAL_HOST_ID = 'clockie-m2-snippet-picker-host';

const MODIFIER_ONLY_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'AltGraph',
  'OS',
  'Process',
]);

export class SnippetPickerOverlay {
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

    for (const win of modal.listeningWindows) {
      try {
        win.removeEventListener('keydown', modal.onKeyDown, true);
      } catch {
        // Ignore if a listening iframe already navigated away.
      }
    }

    if (modal.host && modal.host.parentNode) {
      modal.host.remove();
    }

    if (shouldRestoreFocus) {
      this._textInserter.restoreFocusOnly(modal.savedCtx);
    }
  }

  open(savedCtx) {
    this.close(false);

    const targetDoc = this._textInserter.getVisibleOverlayDocument();
    if (!targetDoc.body) return;

    const existingHost = targetDoc.getElementById(MODAL_HOST_ID);
    if (existingHost) {
      existingHost.dispatchEvent(new CustomEvent('clockie-m2-force-close'));
      if (existingHost.parentNode) existingHost.remove();
    }

    const host = targetDoc.createElement('div');
    host.id = MODAL_HOST_ID;
    host.style.position = 'fixed';
    host.style.inset = '0';
    host.style.zIndex = '2147483647';

    host.addEventListener('clockie-m2-force-close', () => {
      this.close(false);
    });

    const shadow = host.attachShadow({ mode: 'open' });
    const style = targetDoc.createElement('style');
    style.textContent = MODAL_CSS;

    const backdrop = targetDoc.createElement('div');
    backdrop.className = 'backdrop';

    const card = targetDoc.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', 'Clockie m2 snippet picker');

    const header = targetDoc.createElement('div');
    header.className = 'header';

    const headerLeft = targetDoc.createElement('div');
    headerLeft.className = 'header-left';

    const title = targetDoc.createElement('h2');
    title.className = 'title';
    title.textContent = 'Insert snippet';

    const bufferBadge = targetDoc.createElement('span');
    bufferBadge.className = 'buffer-badge is-empty';
    bufferBadge.textContent = 'Waiting for key...';

    headerLeft.appendChild(title);
    headerLeft.appendChild(bufferBadge);

    const headerActions = targetDoc.createElement('div');
    headerActions.className = 'header-actions';

    const showAllTextBtn = targetDoc.createElement('button');
    showAllTextBtn.type = 'button';
    showAllTextBtn.className = 'btn';
    showAllTextBtn.textContent = 'Show text';

    const cancelBtn = targetDoc.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = 'Cancel (Esc)';

    headerActions.appendChild(showAllTextBtn);
    headerActions.appendChild(cancelBtn);

    header.appendChild(headerLeft);
    header.appendChild(headerActions);

    const listBody = targetDoc.createElement('div');
    listBody.className = 'list-body';

    const snippets = this._configStore.getConfig().snippets;
    const footer = targetDoc.createElement('div');
    footer.className = 'footer';
    const defaultSnip = snippets.find((s) => s.isDefault);
    footer.textContent = defaultSnip
      ? `Type follow-on keys · Enter inserts "${defaultSnip.name}" · Backspace undoes · Click a row or Esc to cancel`
      : 'Type follow-on keys · Arrow keys + Enter or click a row · Backspace undoes · Esc to cancel';

    card.appendChild(header);
    card.appendChild(listBody);
    card.appendChild(footer);
    backdrop.appendChild(card);
    shadow.appendChild(style);
    shadow.appendChild(backdrop);

    const state = {
      typedBuffer: '',
      highlightedIndex: -1,
      showAllText: false,
      expandedIds: new Set(),
      matchingSnippets: [...snippets],
      savedCtx,
      host,
      listeningWindows: [],
      onKeyDown: null,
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
      state.matchingSnippets = buf
        ? allSnippets.filter((s) => s.keys.startsWith(buf))
        : [...allSnippets];

      if (state.highlightedIndex >= state.matchingSnippets.length) {
        state.highlightedIndex = state.matchingSnippets.length - 1;
      }

      bufferBadge.classList.remove('is-empty', 'is-nomatch');
      if (!buf) {
        bufferBadge.classList.add('is-empty');
        bufferBadge.textContent = 'Type follow-on key...';
      } else if (state.matchingSnippets.length === 0) {
        bufferBadge.classList.add('is-nomatch');
        bufferBadge.textContent = `Typed: ${buf} (no match)`;
      } else {
        bufferBadge.textContent = `Typed: ${buf}`;
      }

      showAllTextBtn.classList.toggle('is-active', state.showAllText);
      showAllTextBtn.textContent = state.showAllText ? 'Hide text' : 'Show text';

      listBody.innerHTML = '';

      if (allSnippets.length === 0) {
        const empty = targetDoc.createElement('div');
        empty.className = 'empty-state is-neutral';
        empty.textContent =
          'No snippets configured yet. Open Clockie m2 → Snippets to add your first snippet.';
        listBody.appendChild(empty);
        return;
      }

      if (state.matchingSnippets.length === 0) {
        const noMatch = targetDoc.createElement('div');
        noMatch.className = 'empty-state';
        noMatch.textContent = `No snippet starts with "${buf}". Press Backspace to delete a character or Escape to cancel.`;
        listBody.appendChild(noMatch);
        return;
      }

      let highlightedRowEl = null;

      state.matchingSnippets.forEach((snip, idx) => {
        const rowWrap = targetDoc.createElement('div');
        rowWrap.className = 'row-wrap';
        if (idx === state.highlightedIndex) {
          rowWrap.classList.add('is-highlighted');
          highlightedRowEl = rowWrap;
        } else if (!buf && state.highlightedIndex === -1 && snip.isDefault) {
          rowWrap.classList.add('is-default-ready');
        }

        const rowMain = targetDoc.createElement('div');
        rowMain.className = 'row-main';
        rowMain.appendChild(renderIconElement(targetDoc, snip.icon, 20));

        const nameEl = targetDoc.createElement('span');
        nameEl.className = 'row-name';
        nameEl.textContent = snip.name;
        rowMain.appendChild(nameEl);

        if (snip.isDefault) {
          const defBadge = targetDoc.createElement('span');
          defBadge.className = 'default-badge';
          defBadge.textContent = 'Enter';
          defBadge.title = 'Default snippet on Enter';
          rowMain.appendChild(defBadge);
        }

        const keyBadge = targetDoc.createElement('span');
        keyBadge.className = 'key-badge';
        if (buf && snip.keys.startsWith(buf)) {
          const matchedSpan = targetDoc.createElement('span');
          matchedSpan.className = 'key-matched';
          matchedSpan.textContent = snip.keys.slice(0, buf.length);
          keyBadge.appendChild(matchedSpan);
          keyBadge.appendChild(targetDoc.createTextNode(snip.keys.slice(buf.length)));
        } else {
          keyBadge.textContent = snip.keys;
        }
        rowMain.appendChild(keyBadge);

        const isExpanded = state.showAllText || state.expandedIds.has(snip.id);
        const expandBtn = targetDoc.createElement('button');
        expandBtn.type = 'button';
        expandBtn.className = 'expand-btn';
        expandBtn.textContent = isExpanded ? '▾' : '▸';
        expandBtn.title = isExpanded ? 'Hide snippet text' : 'Preview snippet text';
        expandBtn.setAttribute('aria-expanded', String(isExpanded));
        expandBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (state.showAllText) {
            state.showAllText = false;
            state.expandedIds = new Set(
              state.matchingSnippets.filter((item) => item.id !== snip.id).map((item) => item.id),
            );
          } else if (state.expandedIds.has(snip.id)) {
            state.expandedIds.delete(snip.id);
          } else {
            state.expandedIds.add(snip.id);
          }
          renderList({ preserveScroll: true });
        });
        rowMain.appendChild(expandBtn);

        rowMain.addEventListener('click', () => triggerSnippet(snip));
        rowWrap.appendChild(rowMain);

        if (isExpanded) {
          const drawer = targetDoc.createElement('div');
          drawer.className = 'preview-drawer';
          drawer.textContent = previewSnippetTextSync(snip.text);
          rowWrap.appendChild(drawer);
        }

        listBody.appendChild(rowWrap);
      });

      if (preserveScroll) {
        listBody.scrollTop = prevScrollTop;
      }
      if (scrollHighlighted && highlightedRowEl && typeof highlightedRowEl.scrollIntoView === 'function') {
        highlightedRowEl.scrollIntoView({ block: 'nearest' });
      }
    };

    state.onKeyDown = (event) => {
      if (!this._activeModal) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (MODIFIER_ONLY_KEYS.has(event.key) || event.key === 'Dead') return;

      if (event.key === 'Escape') {
        this.close(true);
        return;
      }

      if (event.key === 'Backspace') {
        if (state.typedBuffer.length > 0) {
          state.typedBuffer = state.typedBuffer.slice(0, -1);
          state.highlightedIndex = -1;
          renderList({ preserveScroll: false });
        }
        return;
      }

      if (event.key === 'ArrowDown') {
        if (state.matchingSnippets.length > 0) {
          state.highlightedIndex = (state.highlightedIndex + 1) % state.matchingSnippets.length;
          renderList({ preserveScroll: true, scrollHighlighted: true });
        }
        return;
      }

      if (event.key === 'ArrowUp') {
        if (state.matchingSnippets.length > 0) {
          state.highlightedIndex =
            state.highlightedIndex <= 0
              ? state.matchingSnippets.length - 1
              : state.highlightedIndex - 1;
          renderList({ preserveScroll: true, scrollHighlighted: true });
        }
        return;
      }

      if (event.key === 'Enter') {
        if (
          state.highlightedIndex >= 0 &&
          state.highlightedIndex < state.matchingSnippets.length
        ) {
          triggerSnippet(state.matchingSnippets[state.highlightedIndex]);
          return;
        }
        if (state.typedBuffer === '') {
          const allSnippets = this._configStore.getConfig().snippets;
          const def = allSnippets.find((s) => s.isDefault);
          if (def) {
            triggerSnippet(def);
            return;
          }
          if (state.matchingSnippets.length === 1) {
            triggerSnippet(state.matchingSnippets[0]);
          }
          return;
        }
        const exact = state.matchingSnippets.find((s) => s.keys === state.typedBuffer);
        if (exact) {
          triggerSnippet(exact);
          return;
        }
        if (state.matchingSnippets.length === 1) {
          triggerSnippet(state.matchingSnippets[0]);
        }
        return;
      }

      const isAltGraph =
        (typeof event.getModifierState === 'function' && event.getModifierState('AltGraph')) ||
        (event.ctrlKey && event.altKey && !event.metaKey);

      if (event.metaKey || (!isAltGraph && (event.ctrlKey || event.altKey))) {
        return;
      }

      if (typeof event.key === 'string' && event.key.length === 1) {
        state.typedBuffer += event.key;
        state.highlightedIndex = -1;

        const allSnippets = this._configStore.getConfig().snippets;
        const matching = allSnippets.filter((s) => s.keys.startsWith(state.typedBuffer));
        const exact = matching.find((s) => s.keys === state.typedBuffer);
        if (exact) {
          triggerSnippet(exact);
          return;
        }

        renderList();
      }
    };

    showAllTextBtn.addEventListener('click', () => {
      state.showAllText = !state.showAllText;
      if (!state.showAllText) {
        state.expandedIds.clear();
      }
      renderList();
    });

    cancelBtn.addEventListener('click', () => this.close(true));
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) this.close(true);
    });

    window.addEventListener('keydown', state.onKeyDown, true);
    state.listeningWindows.push(window);
    if (targetDoc.defaultView && targetDoc.defaultView !== window) {
      try {
        targetDoc.defaultView.addEventListener('keydown', state.onKeyDown, true);
        state.listeningWindows.push(targetDoc.defaultView);
      } catch {
        // Cross-origin parent window listener access is safely skipped.
      }
    }

    this._activeModal = state;
    renderList();
    targetDoc.body.appendChild(host);
  }

  dispose() {
    this.close(false);
  }
}
