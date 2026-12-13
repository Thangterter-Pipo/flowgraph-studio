import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Image as ImageIcon, Play, RotateCcw, Square } from 'lucide-react';
import { isImeComposing } from './canvasKeyboard';
import { t as translate, useLanguage } from '../i18n';

interface Props {
  running: boolean;
  disabled: boolean;
  menuOpen: boolean;
  onMenuChange: (open: boolean) => void;
  onContinue: () => void;
  onRunKeyframes?: () => void;
  onRestart: () => void;
  onStop: () => void;
}

function RunModeMenuPortal({
  locked,
  menuOpen,
  onMenuChange,
  onRunKeyframes,
  onRestart,
}: Pick<Props, 'menuOpen' | 'onMenuChange' | 'onRunKeyframes' | 'onRestart'> & { locked: boolean }) {
  const { t } = useLanguage();
  const isMenuVisible = menuOpen && !locked;
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onMenuChangeRef = useRef(onMenuChange);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number }>({ top: 52, right: 12 });

  useLayoutEffect(() => {
    onMenuChangeRef.current = onMenuChange;
  }, [onMenuChange]);

  useEffect(() => {
    if (locked && menuOpen) {
      onMenuChangeRef.current(false);
    }
  }, [locked, menuOpen]);

  useLayoutEffect(() => {
    if (!isMenuVisible) return;
    const syncPosition = () => {
      const groupEl = anchorRef.current?.closest<HTMLElement>('[role="group"]') ?? anchorRef.current?.parentElement;
      const rect = groupEl?.getBoundingClientRect();
      if (!rect) return;
      const vw = window.innerWidth || document.documentElement?.clientWidth || 0;
      setMenuPos({
        top: Math.max(8, Math.round(rect.bottom + 6)),
        right: Math.max(8, Math.round(vw - rect.right)),
      });
    };
    syncPosition();
    window.addEventListener('resize', syncPosition, { passive: true });
    window.addEventListener('scroll', syncPosition, true);
    return () => {
      window.removeEventListener('resize', syncPosition);
      window.removeEventListener('scroll', syncPosition, true);
    };
  }, [isMenuVisible]);

  useEffect(() => {
    if (!isMenuVisible) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      const groupEl = anchorRef.current?.closest('[role="group"]') ?? anchorRef.current?.parentElement;
      if (groupEl?.contains(target) || menuRef.current?.contains(target)) return;
      onMenuChangeRef.current(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onMenuChangeRef.current(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isMenuVisible]);

  const handleMenuBlur = (event: React.FocusEvent) => {
    const related = event.relatedTarget as Node | null;
    const groupEl = anchorRef.current?.closest('[role="group"]') ?? anchorRef.current?.parentElement;
    if (related && (groupEl?.contains(related) || menuRef.current?.contains(related))) return;
    onMenuChange(false);
  };

  return (
    <>
      <span ref={anchorRef} aria-hidden="true" style={{ display: 'none' }} />
      {isMenuVisible && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('Tùy chọn chạy', 'Run options')}
          className="run-mode-menu"
          onBlur={handleMenuBlur}
          style={{
            position: 'fixed',
            top: menuPos.top,
            right: menuPos.right,
            zIndex: 1200,
            borderRadius: 8,
            padding: 4,
            whiteSpace: 'nowrap',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {onRunKeyframes && (
            <button
              type="button"
              role="menuitem"
              className="fg-btn run-keyframes-btn"
              onClick={() => { onMenuChange(false); onRunKeyframes(); }}
            >
              <ImageIcon size={14} aria-hidden="true" /> {t('Tạo ảnh Keyframe trước (Duyệt ảnh)', 'Create Keyframe images first (Review images)')}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="fg-btn run-restart-btn"
            onClick={() => { onMenuChange(false); onRestart(); }}
          >
            <RotateCcw size={14} aria-hidden="true" /> {t('Chạy lại từ đầu', 'Restart from beginning')}
          </button>
        </div>,
        document.body,
      )}
    </>
  );
}

function renderRunModeControl(props: Props, tr: typeof translate, canPortal: boolean) {
  const locked = props.running || props.disabled;
  const isMenuVisible = props.menuOpen && !locked;

  return (
    <>
      <div
        role="group"
        aria-label={tr('Chạy workflow', 'Run workflow')}
        style={{ display: 'inline-flex', position: 'relative' }}
        onBlur={(event) => {
          const related = event.relatedTarget as HTMLElement | null;
          if (related && (event.currentTarget.contains(related) || related.closest?.('.run-mode-menu'))) return;
          props.onMenuChange(false);
        }}
        onKeyDown={(event) => {
          if (isImeComposing(event)) return;
          if (event.key === 'Escape' && props.menuOpen) {
            event.preventDefault();
            event.stopPropagation();
            props.onMenuChange(false);
          }
        }}
      >
        <button
          type="button"
          className="fg-btn fg-btn-primary"
          style={{ borderRadius: '8px 0 0 8px' }}
          disabled={locked}
          onClick={props.onContinue}
          aria-label={tr('Chạy', 'Run')}
          title={tr('Chạy', 'Run')}
        >
          <Play size={14} aria-hidden="true" />
          <span className="run-btn-text"> {tr('Chạy', 'Run')}</span>
        </button>
        <button
          type="button"
          className="fg-btn fg-btn-primary"
          style={{ borderRadius: '0 8px 8px 0', borderLeft: '1px solid rgba(255,255,255,.3)', padding: '0 8px' }}
          disabled={locked}
          aria-label={tr('Tùy chọn chạy', 'Run options')}
          aria-haspopup="menu"
          aria-expanded={isMenuVisible}
          onClick={() => props.onMenuChange(!props.menuOpen)}
        >
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        {canPortal ? (
          <RunModeMenuPortal
            locked={locked}
            menuOpen={props.menuOpen}
            onMenuChange={props.onMenuChange}
            onRunKeyframes={props.onRunKeyframes}
            onRestart={props.onRestart}
          />
        ) : isMenuVisible ? (
          <div
            role="menu"
            aria-label={tr('Tùy chọn chạy', 'Run options')}
            className="run-mode-menu"
            style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 1200, borderRadius: 8, padding: 4, whiteSpace: 'nowrap', display: 'flex', flexDirection: 'column', gap: 2 }}
          >
            {props.onRunKeyframes && (
              <button
                type="button"
                role="menuitem"
                className="fg-btn run-keyframes-btn"
                onClick={() => { props.onMenuChange(false); props.onRunKeyframes?.(); }}
              >
                <ImageIcon size={14} aria-hidden="true" /> {tr('Tạo ảnh Keyframe trước (Duyệt ảnh)', 'Create Keyframe images first (Review images)')}
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="fg-btn run-restart-btn"
              onClick={() => { props.onMenuChange(false); props.onRestart(); }}
            >
              <RotateCcw size={14} aria-hidden="true" /> {tr('Chạy lại từ đầu', 'Restart from beginning')}
            </button>
          </div>
        ) : null}
      </div>
      {props.running && (
        <button type="button" className="fg-btn fg-btn-danger" onClick={props.onStop} aria-label={tr('Dừng workflow', 'Stop workflow')}>
          <Square size={13} aria-hidden="true" /> {tr('Dừng workflow', 'Stop workflow')}
        </button>
      )}
    </>
  );
}

function RunModeControlInteractive(props: Props) {
  const { t } = useLanguage();
  return renderRunModeControl(props, t, true);
}

export function RunModeControl(props: Props) {
  const canPortal = typeof document !== 'undefined';
  if (canPortal) {
    return <RunModeControlInteractive {...props} />;
  }
  return renderRunModeControl(props, translate, false);
}
