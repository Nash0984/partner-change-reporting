// Asks for the reason before a record stops counting. The record stays in the case history.
import {useState} from 'react';
import {ConfirmDialog, Field, Notice} from '../components';
import {responseError} from '../useRemote';

export type Replacement = {
  title: string;
  description: string;
  confirmLabel: string;
  /** What the page says afterwards. */
  done: string;
  save: (reason: string) => Promise<void>;
};

export function ReplaceRecordDialog({
  replacement,
  onSaved,
  onFailed,
  onClose,
}: {
  replacement: Replacement;
  onSaved: (message: string) => void;
  /** Some of several records may have changed before the failure. */
  onFailed: () => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setError('');
    try {
      await replacement.save(reason.trim());
      onSaved(replacement.done);
    } catch (e) {
      setError(responseError(e));
      setBusy(false);
      onFailed();
    }
  }
  return (
    <ConfirmDialog
      title={replacement.title}
      description={replacement.description}
      confirmLabel={busy ? 'Saving…' : replacement.confirmLabel}
      danger={false}
      confirmDisabled={busy || !reason.trim()}
      onCancel={() => {
        if (!busy) onClose();
      }}
      onConfirm={() => void save()}
    >
      {error && <Notice tone="error">{error}</Notice>}
      <Field
        label="Reason (required)"
        hint="It stays in the case history. Do not put a Social Security number here."
      >
        <textarea
          value={reason}
          onChange={e => setReason(e.target.value)}
          maxLength={500}
          rows={3}
          required
          data-testid="input-replace-reason"
        />
      </Field>
    </ConfirmDialog>
  );
}
