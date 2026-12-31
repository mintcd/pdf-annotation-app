'use client';

import { Check, Edit2, LogOut, Plus, Trash2, User, X } from 'lucide-react';
import { type CSSProperties, type FormEvent, useEffect, useState } from 'react';
import { Badge, type BadgeTone } from '../design-system/badge.ts';
import { Button } from '../design-system/button.ts';
import { IconButton } from '../design-system/icon-button.ts';
import {
  FALLBACK_HIGHLIGHT_COLOR,
  SETTINGS_COLOR_GRID,
  normalizeHexColor,
  validateHighlightColorInput,
  type HighlightColor,
} from '../../core/domain/highlightColors.ts';

export function DashboardSettingsWindow({
  accountLabel,
  signOutError,
  signingOut,
  syncInfo,
  highlightColors,
  highlightColorsLoading,
  highlightColorError,
  onClose,
  onSignOut,
  onSaveHighlightColor,
  onDeleteHighlightColor,
}: {
  readonly accountLabel: string;
  readonly signOutError: string | null;
  readonly signingOut: boolean;
  readonly syncInfo: { readonly label: string; readonly tone: BadgeTone };
  readonly highlightColors: readonly HighlightColor[];
  readonly highlightColorsLoading: boolean;
  readonly highlightColorError: string | null;
  readonly onClose: () => void;
  readonly onSignOut: () => void;
  readonly onSaveHighlightColor: (input: HighlightColor, previousColor?: string) => Promise<void>;
  readonly onDeleteHighlightColor: (color: string) => Promise<void>;
}) {
  const [draftColor, setDraftColor] = useState(FALLBACK_HIGHLIGHT_COLOR);
  const [draftSemantics, setDraftSemantics] = useState('');
  const [editingColor, setEditingColor] = useState<string | null>(null);
  const [busyColor, setBusyColor] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const normalizedDraftColor = normalizeHexColor(draftColor);
  const previewColor = normalizedDraftColor ?? FALLBACK_HIGHLIGHT_COLOR;
  const isEditing = editingColor !== null;
  const deleteDisabled = highlightColors.length <= 1 || busyColor !== null;

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const resetDraft = () => {
    setDraftColor(FALLBACK_HIGHLIGHT_COLOR);
    setDraftSemantics('');
    setEditingColor(null);
    setFormError(null);
  };

  const editColor = (color: HighlightColor) => {
    setDraftColor(color.color);
    setDraftSemantics(color.semantics);
    setEditingColor(color.color);
    setFormError(null);
  };

  const submitColor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const validated = validateHighlightColorInput(
      { color: draftColor, semantics: draftSemantics },
      highlightColors,
      editingColor,
    );
    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }

    setBusyColor(editingColor ?? validated.color);
    setFormError(null);
    try {
      await onSaveHighlightColor(
        { color: validated.color, semantics: validated.semantics },
        editingColor ?? undefined,
      );
      resetDraft();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to save color.');
    } finally {
      setBusyColor(null);
    }
  };

  const deleteColor = async (color: string) => {
    if (deleteDisabled) return;

    setBusyColor(color);
    setFormError(null);
    try {
      await onDeleteHighlightColor(color);
      if (editingColor === color) resetDraft();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to delete color.');
    } finally {
      setBusyColor(null);
    }
  };

  return (
    <>
      <button
        type="button"
        className="dashboard-settings-scrim"
        aria-label="Close settings"
        onClick={onClose}
      />
      <div
        className="dashboard-settings-window"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dashboard-settings-title"
      >
        <header className="dashboard-settings-window-header">
          <div>
            <h2 id="dashboard-settings-title" className="dashboard-settings-window-title">Settings</h2>
            <p className="dashboard-settings-window-subtitle">Dashboard</p>
          </div>
          <IconButton
            className="dashboard-settings-close"
            label="Close settings"
            size="small"
            title="Close"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </IconButton>
        </header>

        <section className="dashboard-settings-account" aria-label="Account">
          <div className="dashboard-settings-user">
            <User aria-hidden="true" />
            <span>
              <span className="dashboard-settings-label">Signed in</span>
              <span className="dashboard-settings-value">{accountLabel}</span>
            </span>
          </div>
          <div className="dashboard-settings-sync">
            <Badge tone={syncInfo.tone} size="small" dot>Sync · {syncInfo.label}</Badge>
          </div>
          <Button
            variant="secondary"
            size="small"
            fullWidth
            loading={signingOut}
            leadingIcon={<LogOut aria-hidden="true" />}
            onClick={onSignOut}
          >
            Logout
          </Button>
          {signOutError && (
            <p className="dashboard-sign-out-error dashboard-settings-error" role="alert">
              {signOutError}
            </p>
          )}
        </section>

        <section className="dashboard-settings-colors" aria-labelledby="dashboard-settings-colors-title">
          <div className="dashboard-settings-section-heading">
            <h3 id="dashboard-settings-colors-title">Highlight colors</h3>
            <span>{highlightColors.length}</span>
          </div>

          <div className="dashboard-settings-color-list" aria-busy={highlightColorsLoading}>
            {highlightColorsLoading ? (
              <p className="dashboard-settings-muted">Loading colors...</p>
            ) : highlightColors.length === 0 ? (
              <p className="dashboard-settings-muted">No colors saved.</p>
            ) : (
              highlightColors.map((color) => (
                <div key={color.color} className="dashboard-settings-color-row">
                  <span
                    className="dashboard-settings-color-swatch"
                    style={{ '--highlight-color': color.color } as CSSProperties}
                    aria-hidden="true"
                  />
                  <span className="dashboard-settings-color-copy">
                    <span className="dashboard-settings-color-name">{color.semantics}</span>
                    <span className="dashboard-settings-color-hex">{color.color}</span>
                  </span>
                  <IconButton
                    className="dashboard-settings-row-action"
                    label={`Edit ${color.semantics}`}
                    title="Edit"
                    size="small"
                    disabled={busyColor !== null}
                    onClick={() => editColor(color)}
                  >
                    <Edit2 aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    className="dashboard-settings-row-action"
                    label={`Delete ${color.semantics}`}
                    title={highlightColors.length <= 1 ? 'Keep at least one color' : 'Delete'}
                    size="small"
                    disabled={deleteDisabled}
                    onClick={() => void deleteColor(color.color)}
                  >
                    <Trash2 aria-hidden="true" />
                  </IconButton>
                </div>
              ))
            )}
          </div>

          <form className="dashboard-settings-color-form" onSubmit={(event) => void submitColor(event)}>
            <div className="dashboard-settings-picker-grid" role="grid" aria-label="Color choices">
              {SETTINGS_COLOR_GRID.map((color) => {
                const selected = normalizedDraftColor === color;
                return (
                  <button
                    key={color}
                    type="button"
                    className={`dashboard-settings-picker-swatch${selected ? ' is-selected' : ''}`}
                    style={{ '--highlight-color': color } as CSSProperties}
                    aria-label={`Choose ${color}`}
                    aria-pressed={selected}
                    onClick={() => setDraftColor(color)}
                  >
                    {selected && <Check aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <div className="dashboard-settings-color-fields">
              <label className="dashboard-settings-field dashboard-settings-color-field">
                <span>Color</span>
                <span className="dashboard-settings-hex-row">
                  <input
                    type="color"
                    className="dashboard-settings-native-color"
                    value={previewColor}
                    aria-label="Pick highlight color"
                    onChange={(event) => setDraftColor(event.target.value)}
                  />
                  <input
                    className="dashboard-input dashboard-settings-hex-input"
                    value={draftColor}
                    placeholder="#87ceeb"
                    spellCheck={false}
                    aria-invalid={normalizedDraftColor === null}
                    onBlur={() => {
                      if (normalizedDraftColor) setDraftColor(normalizedDraftColor);
                    }}
                    onChange={(event) => setDraftColor(event.target.value)}
                  />
                </span>
              </label>

              <label className="dashboard-settings-field">
                <span>Semantics</span>
                <input
                  className="dashboard-input dashboard-settings-text-input"
                  value={draftSemantics}
                  placeholder="Reference"
                  onChange={(event) => setDraftSemantics(event.target.value)}
                />
              </label>
            </div>

            {(formError || highlightColorError) && (
              <p className="dashboard-settings-error" role="alert">
                {formError || highlightColorError}
              </p>
            )}

            <div className="dashboard-settings-actions">
              {isEditing && (
                <Button
                  variant="secondary"
                  size="small"
                  disabled={busyColor !== null}
                  leadingIcon={<X aria-hidden="true" />}
                  onClick={resetDraft}
                >
                  Cancel
                </Button>
              )}
              <Button
                type="submit"
                size="small"
                loading={busyColor !== null}
                leadingIcon={isEditing ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
              >
                {isEditing ? 'Save color' : 'Add color'}
              </Button>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
