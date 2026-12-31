'use client';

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
  return (
    <div className="dashboard-dialog-layer" role="presentation">
      <button
        type="button"
        className="dashboard-dialog-scrim"
        aria-label="Cancel"
        disabled={busy}
        onClick={onCancel}
      />
      <section
        className="dashboard-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dashboard-confirm-title"
      >
        <h2 id="dashboard-confirm-title">{title}</h2>
        <p>{message}</p>
        <div className="dashboard-dialog-actions">
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={busy}
            leadingIcon={<Trash2 aria-hidden="true" />}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </Button>
        </div>
      </section>
    </div>
  );
}
