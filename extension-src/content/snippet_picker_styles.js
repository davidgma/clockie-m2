/**
 * Clockie m2 — Shadow DOM Snippet Picker Stylesheet
 *
 * Purpose:
 * - Provides the isolated CSS rules injected into the SnippetPickerOverlay Shadow DOM so page styles
 *   cannot bleed into the modal, preserving selectable text and blue/green/red accents.
 */

export const MODAL_CSS = `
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
