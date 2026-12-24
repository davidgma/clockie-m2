/**
 * Clockie m2 — Snippet Sidebar List & Resizable Splitter Controller (Snippet Manager UI)
 *
 * Purpose:
 * - Renders the searchable left-panel snippet list with icons, badges, and red prefix-conflict warnings,
 *   and manages the accessible mouse/keyboard resizable splitter bar with persisted width and dispose().
 */

import { STORAGE_KEY_SPLITTER_WIDTH } from '../shared/constants.js';
import { renderIconElement } from '../shared/icon_renderer.js';
import { analyzeKeyConflicts, formatConflictSummary } from '../shared/snippet_model.js';

export class SnippetListController {
  constructor({ elements, storageService, getState, onSelectSnippet }) {
    this._els = elements;
    this._storage = storageService;
    this._getState = getState;
    this._onSelectSnippet = onSelectSnippet;
    this._dragging = false;

    this._boundMouseMove = (event) => {
      if (!this._dragging) return;
      this.applySplitterWidth(event.clientX);
    };
    this._boundStopDrag = () => this._stopDrag(true);
  }

  init() {
    this._els.sidebarSearchInput.addEventListener('input', () => this.render());

    this._els.splitterHandle.addEventListener('mousedown', (event) => {
      event.preventDefault(); // Prevents drag-selection while keeping all text selectable.
      this._dragging = true;
      this._els.splitterHandle.classList.add('is-dragging');
    });

    window.addEventListener('mousemove', this._boundMouseMove);
    window.addEventListener('mouseup', this._boundStopDrag);
    window.addEventListener('blur', this._boundStopDrag);

    this._els.splitterHandle.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const current = Math.round(this._els.sidebarPanel.getBoundingClientRect().width);
      const next = this.applySplitterWidth(current + (event.key === 'ArrowRight' ? 20 : -20));
      this._storage.setValue(STORAGE_KEY_SPLITTER_WIDTH, next).catch((err) => {
        console.warn('Clockie m2: failed to persist splitter width:', err);
      });
    });
  }

  applySplitterWidth(widthPx) {
    const clamped = Math.max(240, Math.min(560, Math.round(widthPx)));
    this._els.sidebarPanel.style.width = `${clamped}px`;
    this._els.splitterHandle.setAttribute('aria-valuenow', String(clamped));
    return clamped;
  }

  _stopDrag(persist) {
    if (!this._dragging) return;
    this._dragging = false;
    this._els.splitterHandle.classList.remove('is-dragging');
    if (persist) {
      const finalWidth = this.applySplitterWidth(
        this._els.sidebarPanel.getBoundingClientRect().width,
      );
      this._storage.setValue(STORAGE_KEY_SPLITTER_WIDTH, finalWidth).catch((err) => {
        console.warn('Clockie m2: failed to persist splitter width:', err);
      });
    }
  }

  render() {
    const { config, selectedSnippetId, isCreatingNew } = this._getState();
    const query = this._els.sidebarSearchInput.value.trim().toLowerCase();
    const conflictMap = analyzeKeyConflicts(config.snippets);

    let conflictCount = 0;
    for (const info of conflictMap.values()) {
      if (info.hasConflict) conflictCount++;
    }

    if (conflictCount > 0) {
      this._els.sidebarConflictBanner.textContent = `${conflictCount} snippet${conflictCount === 1 ? '' : 's'} highlighted in red have overlapping or duplicate follow-on keys (a shorter sequence blocks longer ones).`;
      this._els.sidebarConflictBanner.hidden = false;
    } else {
      this._els.sidebarConflictBanner.hidden = true;
    }

    const total = config.snippets.length;
    this._els.snippetCountLabel.textContent = `${total} ${total === 1 ? 'snippet' : 'snippets'}`;

    const filtered = config.snippets.filter((snip) => {
      if (!query) return true;
      return (
        snip.name.toLowerCase().includes(query) ||
        snip.keys.toLowerCase().includes(query) ||
        snip.text.toLowerCase().includes(query)
      );
    });

    this._els.snippetList.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-list-msg';
      empty.textContent =
        config.snippets.length === 0
          ? 'No snippets yet. Click "+ Add new snippet" to create your first one.'
          : 'No snippets match your search.';
      this._els.snippetList.appendChild(empty);
      return;
    }

    for (const snip of filtered) {
      const conflictInfo = conflictMap.get(snip.id);
      const hasConflict = Boolean(conflictInfo && conflictInfo.hasConflict);

      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'snippet-row';
      row.setAttribute('role', 'option');
      const isSelected = !isCreatingNew && snip.id === selectedSnippetId;
      row.setAttribute('aria-selected', String(isSelected));
      if (isSelected) row.classList.add('is-selected');
      if (hasConflict) row.classList.add('has-conflict');

      const mainLine = document.createElement('div');
      mainLine.className = 'snippet-row-main';
      mainLine.appendChild(renderIconElement(document, snip.icon, 20));

      const nameEl = document.createElement('span');
      nameEl.className = 'snippet-row-name';
      nameEl.textContent = snip.name;
      mainLine.appendChild(nameEl);

      if (snip.isDefault) {
        const defTag = document.createElement('span');
        defTag.className = 'default-tag';
        defTag.textContent = 'Default';
        defTag.title = 'Triggered on Enter when no keys are typed';
        mainLine.appendChild(defTag);
      }

      const keyBadge = document.createElement('span');
      keyBadge.className = 'snippet-key-badge';
      keyBadge.textContent = snip.keys || '—';
      keyBadge.title = `Follow-on keys: ${snip.keys}`;
      mainLine.appendChild(keyBadge);

      row.appendChild(mainLine);

      if (hasConflict) {
        const conflictNote = document.createElement('div');
        conflictNote.className = 'snippet-row-conflict';
        conflictNote.textContent = formatConflictSummary(conflictInfo);
        row.appendChild(conflictNote);
      }

      row.addEventListener('click', () => {
        if (!isCreatingNew && snip.id === selectedSnippetId) return;
        this._onSelectSnippet(snip.id);
      });

      this._els.snippetList.appendChild(row);
    }
  }

  dispose() {
    window.removeEventListener('mousemove', this._boundMouseMove);
    window.removeEventListener('mouseup', this._boundStopDrag);
    window.removeEventListener('blur', this._boundStopDrag);
  }
}
