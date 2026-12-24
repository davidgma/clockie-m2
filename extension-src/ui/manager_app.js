/**
 * Clockie m2 — Full-Screen Snippet Manager Composition Root
 *
 * Purpose:
 * - Wires SnippetStorageService, H2ExtensionBridgeClient, and all 5 Snippet Manager UI controllers
 *   once inside createManagerServices(), manages shared feedback banners, modal focus restore,
 *   cross-tab storage synchronization, and pagehide disposal.
 */

import {
  STORAGE_KEY_CONFIG,
  STORAGE_KEY_H2_LAST_LOCATION,
  STORAGE_KEY_SPLITTER_WIDTH,
  STORAGE_KEY_USE_H2_BRIDGE,
} from '../shared/constants.js';
import { generateSnippetId, normalizeSnippetConfig } from '../shared/snippet_model.js';
import { formatTriggerCombo } from '../shared/trigger.js';
import { H2ExtensionBridgeClient } from '../services/h2_bridge_client.js';
import { SnippetStorageService } from '../services/storage_service.js';
import { CloudBackupController } from './cloud_backup_modal.js';
import { IconPickerController } from './icon_picker_controller.js';
import { SnippetEditorController } from './snippet_editor_view.js';
import { SnippetListController } from './snippet_list_view.js';
import { TriggerSettingsController } from './trigger_settings_bar.js';

function createManagerServices() {
  const storageService = new SnippetStorageService();
  const h2Client = new H2ExtensionBridgeClient('Clockie m2');

  const appState = {
    config: normalizeSnippetConfig(null),
    selectedSnippetId: null,
    isCreatingNew: false,
  };

  let lastModalOpenerEl = null;
  let feedbackTimer = null;
  const feedbackBanner = document.getElementById('feedbackBanner');

  function showFeedback(message, isError = false) {
    feedbackBanner.textContent = message;
    feedbackBanner.classList.toggle('is-error', isError);
    feedbackBanner.hidden = false;
    if (feedbackTimer !== null) clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      feedbackTimer = null;
      feedbackBanner.hidden = true;
    }, 4000);
  }

  function rememberModalOpener() {
    if (!lastModalOpenerEl && document.activeElement instanceof HTMLElement) {
      lastModalOpenerEl = document.activeElement;
    }
  }

  function restoreModalOpenerFocus() {
    const target = lastModalOpenerEl;
    lastModalOpenerEl = null;
    if (target && target.isConnected && typeof target.focus === 'function') {
      target.focus();
    }
  }

  let snippetListView;
  let snippetEditorView;

  const iconPicker = new IconPickerController({
    elements: {
      iconPreviewSlot: document.getElementById('iconPreviewSlot'),
      iconPreviewLabel: document.getElementById('iconPreviewLabel'),
      editorHeaderIcon: document.getElementById('editorHeaderIcon'),
      iconTabButtons: document.querySelectorAll('[data-icon-tab]'),
      iconPaneEmoji: document.getElementById('iconPaneEmoji'),
      iconPaneLucide: document.getElementById('iconPaneLucide'),
      iconPaneUrl: document.getElementById('iconPaneUrl'),
      iconPaneSvg: document.getElementById('iconPaneSvg'),
      emojiSearchInput: document.getElementById('emojiSearchInput'),
      emojiGroupSelect: document.getElementById('emojiGroupSelect'),
      emojiGrid: document.getElementById('emojiGrid'),
      emojiCountText: document.getElementById('emojiCountText'),
      emojiLoadMoreBtn: document.getElementById('emojiLoadMoreBtn'),
      lucideSearchInput: document.getElementById('lucideSearchInput'),
      lucideColorPicker: document.getElementById('lucideColorPicker'),
      lucideColorHex: document.getElementById('lucideColorHex'),
      lucideSwatchButtons: document.querySelectorAll('[data-lucide-color]'),
      lucideGrid: document.getElementById('lucideGrid'),
      lucideCountText: document.getElementById('lucideCountText'),
      lucideLoadMoreBtn: document.getElementById('lucideLoadMoreBtn'),
      iconUrlInput: document.getElementById('iconUrlInput'),
      cacheIconUrlBtn: document.getElementById('cacheIconUrlBtn'),
      clearIconCacheBtn: document.getElementById('clearIconCacheBtn'),
      iconUrlStatus: document.getElementById('iconUrlStatus'),
      iconRawSvgInput: document.getElementById('iconRawSvgInput'),
      iconSvgStatus: document.getElementById('iconSvgStatus'),
    },
    onDraftChanged: () => snippetEditorView.updateDirtyIndicator(),
  });

  function selectSnippetForEditing(snippetId) {
    const found = appState.config.snippets.find((s) => s.id === snippetId);
    if (!found) {
      appState.selectedSnippetId = null;
      appState.isCreatingNew = false;
      snippetEditorView.showEmptyState();
      snippetListView.render();
      return;
    }
    appState.selectedSnippetId = found.id;
    appState.isCreatingNew = false;
    snippetEditorView.populate(found, false);
    snippetListView.render();
  }

  const triggerSettings = new TriggerSettingsController({
    elements: {
      triggerBadge: document.getElementById('triggerBadge'),
      triggerBadgeText: document.getElementById('triggerBadgeText'),
      editTriggerBtn: document.getElementById('editTriggerBtn'),
      triggerModalBackdrop: document.getElementById('triggerModalBackdrop'),
      triggerEnabledInput: document.getElementById('triggerEnabledInput'),
      triggerEnabledLabel: document.getElementById('triggerEnabledLabel'),
      trigCtrlInput: document.getElementById('trigCtrlInput'),
      trigShiftInput: document.getElementById('trigShiftInput'),
      trigAltInput: document.getElementById('trigAltInput'),
      trigMetaInput: document.getElementById('trigMetaInput'),
      trigKeySelect: document.getElementById('trigKeySelect'),
      trigPreviewText: document.getElementById('trigPreviewText'),
      trigModalError: document.getElementById('trigModalError'),
      trigCancelBtn: document.getElementById('trigCancelBtn'),
      trigSaveBtn: document.getElementById('trigSaveBtn'),
    },
    getConfig: () => appState.config,
    onSaveTrigger: async (trigger) => {
      appState.config = await storageService.saveConfig({ ...appState.config, trigger });
      triggerSettings.renderBadge();
      showFeedback(`Trigger shortcut saved (${formatTriggerCombo(appState.config.trigger)}).`);
    },
    onModalOpen: rememberModalOpener,
    onModalClose: restoreModalOpenerFocus,
  });

  snippetListView = new SnippetListController({
    elements: {
      sidebarPanel: document.getElementById('sidebarPanel'),
      splitterHandle: document.getElementById('splitterHandle'),
      snippetCountLabel: document.getElementById('snippetCountLabel'),
      sidebarSearchInput: document.getElementById('sidebarSearchInput'),
      sidebarConflictBanner: document.getElementById('sidebarConflictBanner'),
      snippetList: document.getElementById('snippetList'),
    },
    storageService,
    getState: () => appState,
    onSelectSnippet: (snippetId) => {
      snippetEditorView.requestNavigation(() => selectSnippetForEditing(snippetId));
    },
  });

  snippetEditorView = new SnippetEditorController({
    elements: {
      addSnippetBtn: document.getElementById('addSnippetBtn'),
      unsavedGuardBar: document.getElementById('unsavedGuardBar'),
      unsavedSaveContinueBtn: document.getElementById('unsavedSaveContinueBtn'),
      unsavedDiscardBtn: document.getElementById('unsavedDiscardBtn'),
      unsavedStayBtn: document.getElementById('unsavedStayBtn'),
      editorEmptyState: document.getElementById('editorEmptyState'),
      editorCard: document.getElementById('editorCard'),
      editorHeading: document.getElementById('editorHeading'),
      snippetNameInput: document.getElementById('snippetNameInput'),
      snippetKeysInput: document.getElementById('snippetKeysInput'),
      snippetDefaultInput: document.getElementById('snippetDefaultInput'),
      snippetTextInput: document.getElementById('snippetTextInput'),
      snippetTextPreview: document.getElementById('snippetTextPreview'),
      draftConflictAlert: document.getElementById('draftConflictAlert'),
      deadKeyAlert: document.getElementById('deadKeyAlert'),
      formErrorAlert: document.getElementById('formErrorAlert'),
      placeholderButtons: document.querySelectorAll('.placeholder-btn'),
      deleteSnippetBtn: document.getElementById('deleteSnippetBtn'),
      deleteConfirmGroup: document.getElementById('deleteConfirmGroup'),
      confirmDeleteBtn: document.getElementById('confirmDeleteBtn'),
      cancelDeleteBtn: document.getElementById('cancelDeleteBtn'),
      unsavedBadge: document.getElementById('unsavedBadge'),
      cancelEditBtn: document.getElementById('cancelEditBtn'),
      saveSnippetBtn: document.getElementById('saveSnippetBtn'),
    },
    iconPicker,
    getState: () => appState,
    onSaveSnippet: async (draft) => {
      const nextSnippets = appState.config.snippets.map((s) => ({
        ...s,
        isDefault: draft.isDefault ? false : s.isDefault,
      }));
      let savedId;
      if (appState.isCreatingNew) {
        savedId = generateSnippetId();
        nextSnippets.push({ id: savedId, ...draft });
      } else {
        savedId = appState.selectedSnippetId;
        const idx = nextSnippets.findIndex((s) => s.id === savedId);
        const updated = { id: savedId, ...draft };
        if (idx >= 0) nextSnippets[idx] = updated;
        else nextSnippets.push(updated);
      }

      appState.config = await storageService.saveConfig({ ...appState.config, snippets: nextSnippets });
      selectSnippetForEditing(savedId);
      showFeedback(`Saved snippet "${draft.name}".`);
    },
    onDeleteSnippet: async (snippetId) => {
      const removed = appState.config.snippets.find((s) => s.id === snippetId);
      const nextSnippets = appState.config.snippets.filter((s) => s.id !== snippetId);
      appState.config = await storageService.saveConfig({ ...appState.config, snippets: nextSnippets });
      selectSnippetForEditing(appState.config.snippets.length > 0 ? appState.config.snippets[0].id : null);
      showFeedback(`Deleted snippet "${removed ? removed.name : ''}".`);
    },
    onCancelEdit: (opts = {}) => {
      if (opts.startNewSnippet) {
        appState.isCreatingNew = true;
        appState.selectedSnippetId = null;
        snippetEditorView.populate(opts.startNewSnippet, true);
        snippetListView.render();
        return;
      }
      if (appState.isCreatingNew) {
        selectSnippetForEditing(appState.config.snippets.length > 0 ? appState.config.snippets[0].id : null);
      } else if (appState.selectedSnippetId) {
        selectSnippetForEditing(appState.selectedSnippetId);
        showFeedback('Unsaved edits discarded.');
      }
    },
    onFeedback: showFeedback,
  });

  const cloudBackup = new CloudBackupController({
    elements: {
      useH2Label: document.getElementById('useH2Label'),
      useH2BridgeInput: document.getElementById('useH2BridgeInput'),
      h2StatusNote: document.getElementById('h2StatusNote'),
      recheckH2Btn: document.getElementById('recheckH2Btn'),
      exportBtn: document.getElementById('exportBtn'),
      importBtn: document.getElementById('importBtn'),
      localImportFileInput: document.getElementById('localImportFileInput'),
      h2AuthBanner: document.getElementById('h2AuthBanner'),
      h2SelfExtensionId: document.getElementById('h2SelfExtensionId'),
      copyExtIdBtn: document.getElementById('copyExtIdBtn'),
      recheckH2BannerBtn: document.getElementById('recheckH2BannerBtn'),
      h2BrowserBackdrop: document.getElementById('h2BrowserBackdrop'),
      h2BrowserTitle: document.getElementById('h2BrowserTitle'),
      h2BrowserCloseBtn: document.getElementById('h2BrowserCloseBtn'),
      h2DriveSelect: document.getElementById('h2DriveSelect'),
      h2UpFolderBtn: document.getElementById('h2UpFolderBtn'),
      h2RefreshFolderBtn: document.getElementById('h2RefreshFolderBtn'),
      h2NewFolderToggleBtn: document.getElementById('h2NewFolderToggleBtn'),
      h2JsonOnlyWrap: document.getElementById('h2JsonOnlyWrap'),
      h2JsonOnlyInput: document.getElementById('h2JsonOnlyInput'),
      h2NewFolderBar: document.getElementById('h2NewFolderBar'),
      h2NewFolderNameInput: document.getElementById('h2NewFolderNameInput'),
      h2CreateFolderConfirmBtn: document.getElementById('h2CreateFolderConfirmBtn'),
      h2CreateFolderCancelBtn: document.getElementById('h2CreateFolderCancelBtn'),
      h2Breadcrumbs: document.getElementById('h2Breadcrumbs'),
      h2FileList: document.getElementById('h2FileList'),
      h2ExportFilenameRow: document.getElementById('h2ExportFilenameRow'),
      h2ExportFileNameInput: document.getElementById('h2ExportFileNameInput'),
      h2OverwriteConfirmBox: document.getElementById('h2OverwriteConfirmBox'),
      h2OverwriteMessage: document.getElementById('h2OverwriteMessage'),
      h2OverwriteConfirmBtn: document.getElementById('h2OverwriteConfirmBtn'),
      h2OverwriteCancelBtn: document.getElementById('h2OverwriteCancelBtn'),
      h2BrowserError: document.getElementById('h2BrowserError'),
      h2BrowserFallbackLocalBtn: document.getElementById('h2BrowserFallbackLocalBtn'),
      h2BrowserCancelBtn: document.getElementById('h2BrowserCancelBtn'),
      h2BrowserActionBtn: document.getElementById('h2BrowserActionBtn'),
      importConfirmBackdrop: document.getElementById('importConfirmBackdrop'),
      importSummaryBox: document.getElementById('importSummaryBox'),
      importModeMerge: document.getElementById('importModeMerge'),
      importModeReplaceCard: document.getElementById('importModeReplaceCard'),
      importModeReplace: document.getElementById('importModeReplace'),
      mergeStrategyRow: document.getElementById('mergeStrategyRow'),
      mergeOverwriteMatchingInput: document.getElementById('mergeOverwriteMatchingInput'),
      importTriggerOptionRow: document.getElementById('importTriggerOptionRow'),
      importTriggerCheckInput: document.getElementById('importTriggerCheckInput'),
      importTriggerCheckLabel: document.getElementById('importTriggerCheckLabel'),
      importConfirmCancelBtn: document.getElementById('importConfirmCancelBtn'),
      importConfirmApplyBtn: document.getElementById('importConfirmApplyBtn'),
    },
    storageService,
    h2Client,
    getConfig: () => appState.config,
    onApplyImportedConfig: async (nextConfig) => {
      appState.config = await storageService.saveConfig(nextConfig);
      triggerSettings.renderBadge();
      selectSnippetForEditing(appState.config.snippets.length > 0 ? appState.config.snippets[0].id : null);
    },
    onFeedback: showFeedback,
    onModalOpen: rememberModalOpener,
    onModalClose: restoreModalOpenerFocus,
  });

  function clearFeedbackTimer() {
    if (feedbackTimer !== null) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
  }

  return {
    appState,
    storageService,
    h2Client,
    iconPicker,
    triggerSettings,
    snippetListView,
    snippetEditorView,
    cloudBackup,
    selectSnippetForEditing,
    showFeedback,
    clearFeedbackTimer,
  };
}

async function initManager() {
  const {
    appState,
    storageService,
    h2Client,
    iconPicker,
    triggerSettings,
    snippetListView,
    snippetEditorView,
    cloudBackup,
    selectSnippetForEditing,
    showFeedback,
    clearFeedbackTimer,
  } = createManagerServices();

  triggerSettings.init();
  snippetListView.init();
  iconPicker.init();
  snippetEditorView.init();

  const onEscapeKey = (event) => {
    if (event.key !== 'Escape') return;
    if (cloudBackup.isImportModalOpen()) {
      cloudBackup.closeImportModal();
    } else if (cloudBackup.isBrowserModalOpen()) {
      cloudBackup.closeBrowserModal(true);
    } else if (triggerSettings.isOpen()) {
      triggerSettings.close();
    }
  };
  document.addEventListener('keydown', onEscapeKey);

  const [loadedConfig, savedWidth, useH2Pref, lastLoc] = await Promise.all([
    storageService.loadConfig(),
    storageService.getValue(STORAGE_KEY_SPLITTER_WIDTH, 320),
    storageService.getValue(STORAGE_KEY_USE_H2_BRIDGE, true),
    storageService.getValue(STORAGE_KEY_H2_LAST_LOCATION, null),
  ]);

  appState.config = loadedConfig;
  if (Number.isFinite(Number(savedWidth)) && Number(savedWidth) >= 240 && Number(savedWidth) <= 560) {
    snippetListView.applySplitterWidth(Number(savedWidth));
  }

  cloudBackup.init({ useH2Preference: useH2Pref, lastLocation: lastLoc });
  triggerSettings.renderBadge();
  snippetListView.render();

  if (appState.config.snippets.length > 0) {
    selectSnippetForEditing(appState.config.snippets[0].id);
  }

  const unsubscribeStorage = storageService.subscribe((changes) => {
    if (!changes[STORAGE_KEY_CONFIG]) return;
    appState.config = normalizeSnippetConfig(changes[STORAGE_KEY_CONFIG].newValue);
    triggerSettings.renderBadge();

    if (!appState.isCreatingNew && appState.selectedSnippetId) {
      const stillExists = appState.config.snippets.find((s) => s.id === appState.selectedSnippetId);
      if (!stillExists) {
        if (snippetEditorView.isDirty()) {
          appState.isCreatingNew = true;
          appState.selectedSnippetId = null;
          snippetEditorView.markExternallyDeleted();
          showFeedback(
            'This snippet was deleted in another tab — Save to re-create it, or Cancel.',
            true,
          );
        } else {
          selectSnippetForEditing(
            appState.config.snippets.length > 0 ? appState.config.snippets[0].id : null,
          );
          return;
        }
      } else if (!snippetEditorView.isDirty()) {
        selectSnippetForEditing(stillExists.id);
        return;
      }
    }
    snippetListView.render();
  });

  window.addEventListener('pagehide', () => {
    document.removeEventListener('keydown', onEscapeKey);
    unsubscribeStorage();
    clearFeedbackTimer();
    cloudBackup.dispose();
    snippetEditorView.dispose();
    iconPicker.dispose();
    snippetListView.dispose();
    triggerSettings.dispose();
    h2Client.dispose();
    storageService.dispose();
  });

  await Promise.all([iconPicker.loadCatalogs(), cloudBackup.probeBridge()]);
}

initManager();
