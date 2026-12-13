import React, { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, RefreshCw, Trash2, X } from 'lucide-react';
import { isImeComposing } from './canvasKeyboard';
import { useLanguage } from '../i18n';

export interface ConfirmDialogSpec {
  title: string;
  description: string;
  metaChips?: string[];
  hint?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'warning' | 'danger' | 'primary';
  onConfirm: () => void | Promise<void>;
}

interface ConfirmDialogProps {
  spec: ConfirmDialogSpec | null;
  onCancel: () => void;
}

export function ConfirmDialog({ spec, onCancel }: ConfirmDialogProps) {
  const { t } = useLanguage();
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  const onCancelRef = useRef(onCancel);
  useLayoutEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (!spec) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const target = spec.tone === 'danger' ? cancelBtnRef.current : confirmBtnRef.current;
    const rafId = window.requestAnimationFrame(() => target?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancelRef.current();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        event.stopPropagation();
        const focusable = [
          ...dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ];
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !dialogRef.current.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKeyDown, true);
      if (prevFocus && typeof prevFocus.focus === 'function') {
        prevFocus.focus();
      }
    };
  }, [spec]);

  if (!spec || typeof document === 'undefined') return null;

  const tone = spec.tone ?? 'warning';
  const Icon = tone === 'danger' ? Trash2 : tone === 'primary' ? RefreshCw : AlertTriangle;
  const confirmClass =
    tone === 'danger' ? 'fg-btn fg-btn-danger' : 'fg-btn fg-btn-primary';

  const dialog = (
    <div
      className="fg-confirm-backdrop"
      role="presentation"
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        className={`fg-confirm-dialog tone-${tone}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="fg-confirm-header">
          <div className={`fg-confirm-icon tone-${tone}`} aria-hidden="true">
            <Icon size={17} />
          </div>
          <div className="fg-confirm-heading">
            <h3 id={titleId}>{spec.title}</h3>
            {spec.metaChips && spec.metaChips.length > 0 && (
              <div className="fg-confirm-chips">
                {spec.metaChips.map((chip) => (
                  <span key={chip} className="fg-confirm-chip">
                    {chip}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            className="fg-confirm-close"
            onClick={onCancel}
            aria-label={t('Đóng hộp thoại xác nhận', 'Close confirmation dialog')}
          >
            <X size={15} />
          </button>
        </div>

        <p id={descId} className="fg-confirm-desc">
          {spec.description}
        </p>

        {spec.hint && (
          <div className="fg-confirm-hint">
            <span>{spec.hint}</span>
          </div>
        )}

        <div className="fg-confirm-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="fg-btn fg-confirm-cancel"
            onClick={onCancel}
          >
            {spec.cancelLabel ?? t('Hủy', 'Cancel')}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            className={`${confirmClass} fg-confirm-submit`}
            onClick={() => {
              const fn = spec.onConfirm;
              onCancel();
              void Promise.resolve().then(() => fn()).catch((err) => {
                console.error('[ConfirmDialog] onConfirm failed:', err);
              });
            }}
          >
            {spec.confirmLabel ?? t('Xác nhận', 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(dialog, document.body);
}
