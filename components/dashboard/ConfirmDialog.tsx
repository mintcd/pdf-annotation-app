'use client';

import { useEffect } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../design-system/button.ts';

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  busy,
  onCancel,
  onConfirm,
}: {
  readonly title: string;
  readonly message: string;
  readonly confirmLabel: string;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => Promise<void>;
}) {
  useEffect(() => {
    if (busy) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onCancel();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [busy, onCancel]);

  return (
    <div className="dashboard-dialog-layer" role="presentation">
      <button
        type="button"
        tabIndex={-1}
        className="dashboard-dialog-scrim"
        aria-label="Close dialog"
        disabled={busy}
        onClick={onCancel}
      />
      <section
        className="dashboard-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dashboard-confirm-title"
      >
        <h2 id="dashboard-confirm-title">{title}</h2>
        <p>{message}</p>
        <div className="dashboard-dialog-actions">
          <Button variant="ghost" size="small" autoFocus disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="small"
            loading={busy}
            leadingIcon={<Trash2 size={13} aria-hidden="true" />}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </Button>
        </div>
      </section>
    </div>
  );
}
