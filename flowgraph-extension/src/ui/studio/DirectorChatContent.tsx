import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Check, Maximize2, X } from 'lucide-react';
import {
  normalizeDirectorOutput,
  parseDirectorText,
  directorTableCells,
  normalizeDirectorStreamText,
  type DirectorTextBlock,
} from './directorOutput';
import { isImeComposing } from './canvasKeyboard';
import { useLanguage } from '../i18n';

function inlineText(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60|\*[^*\n]+\*)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**'))
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('\x60') && part.endsWith('\x60'))
      return <code key={index} className="director-chat-inline-code">{part.slice(1, -1)}</code>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

function DirectorCodeBlock({ code, language }: { code: string; language?: string }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);
  const copy = async () => {
    if (timer.current) clearTimeout(timer.current);
    try { await navigator.clipboard.writeText(code); if (!mounted.current) return; setStatus('copied'); }
    catch { if (!mounted.current) return; setStatus('error'); }
    timer.current = setTimeout(() => setStatus('idle'), 2300);
  };
  return <div className="director-code-card"><div className="director-code-toolbar"><span>{language || t('Mã', 'Code')}</span><button type="button" aria-label={t('Sao chép mã', 'Copy code')} data-copy-state={status} onClick={() => void copy()}>{status === 'copied' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}<span>{status === 'copied' ? t('Đã sao chép', 'Copied') : status === 'error' ? t('Sao chép thất bại', 'Copy failed') : t('Sao chép', 'Copy')}</span></button></div><pre className="director-chat-code" tabIndex={0}><code>{code}</code></pre></div>;
}

function DirectorTableBlock({ lines, allowExpand = true }: { lines: string[]; allowExpand?: boolean }) {
  const { t } = useLanguage();
  const headers = directorTableCells(lines[0] ?? '');
  const rows = lines.slice(1).map((row) => directorTableCells(row));
  const isWide = headers.length >= 4;
  const canExpand = allowExpand && (headers.length >= 4 || lines.length > 5);
  const [expanded, setExpanded] = useState(false);
  const isModalOpen = expanded && canExpand;
  const expandBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const backdropPressRef = useRef(true);

  const closeModal = useCallback(() => {
    setExpanded(false);
    window.requestAnimationFrame(() => expandBtnRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!isModalOpen) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeModal();
        return;
      }
      if (event.key === 'Tab' && modalRef.current) {
        const focusable = [
          ...modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ];
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !modalRef.current.contains(active)) {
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
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isModalOpen, closeModal]);

  return (
    <div className="director-chat-table-card">
      {canExpand && (
        <div className="director-table-toolbar">
          <span className="director-table-toolbar-meta">
            {t('{rows} dòng · {cols} cột', '{rows} rows · {cols} cols', { rows: rows.length, cols: headers.length })}
          </span>
          <button
            ref={expandBtnRef}
            type="button"
            className="director-table-expand-btn"
            aria-label={t('Mở rộng bảng', 'Expand table')}
            onClick={() => setExpanded(true)}
          >
            <Maximize2 size={12} aria-hidden="true" />
            <span>{t('Mở rộng bảng', 'Expand table')}</span>
          </button>
        </div>
      )}
      <div className="director-chat-table-wrap" tabIndex={0} role="region" aria-label={t('Bảng dữ liệu', 'Data table')}>
        <table className="director-chat-table" data-wide-table={isWide ? 'true' : undefined}>
          <thead>
            <tr>
              {headers.map((c, i) => (
                <th key={i} scope="col">{inlineText(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((cells, i) => (
              <tr key={i}>
                {cells.map((c, j) => (
                  <td key={j} data-col-label={headers[j] || ''}>{inlineText(c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="director-table-modal-backdrop"
          onMouseDown={(event) => {
            backdropPressRef.current = event.target === event.currentTarget;
          }}
          onClick={(event) => {
            const shouldClose = backdropPressRef.current && event.target === event.currentTarget;
            backdropPressRef.current = true;
            if (shouldClose) closeModal();
          }}
        >
          <div
            ref={modalRef}
            className="director-table-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t('Bảng phân cảnh chi tiết', 'Detailed scene table')}
          >
            <div className="director-table-modal-header">
              <div className="director-table-modal-title">
                <strong>{t('Bảng phân cảnh chi tiết', 'Detailed scene table')}</strong>
                <span>{t('{rows} dòng · {cols} cột', '{rows} rows · {cols} cols', { rows: rows.length, cols: headers.length })}</span>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                className="director-table-modal-close"
                aria-label={t('Đóng bảng chi tiết', 'Close detailed table')}
                title={t('Đóng (Esc)', 'Close (Esc)')}
                onClick={closeModal}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="director-table-modal-body" tabIndex={0} role="region" aria-label={t('Nội dung bảng chi tiết', 'Detailed table content')}>
              <table className="director-chat-table director-table-modal-table">
                <thead>
                  <tr>
                    {headers.map((c, i) => (
                      <th key={i} scope="col">{inlineText(c)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((cells, i) => (
                    <tr key={i}>
                      {cells.map((c, j) => (
                        <td key={j} data-col-label={headers[j] || ''}>{inlineText(c)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

function renderDirectorBlocks(blocks: DirectorTextBlock[], allowTableExpand: boolean): React.ReactNode {
  return blocks.map((block, index) => (
    block.kind === 'heading'
      ? <strong className="director-chat-heading" key={index}>{inlineText(block.lines.join(' '))}</strong>
      : block.kind === 'table'
        ? <DirectorTableBlock key={index} lines={block.lines} allowExpand={allowTableExpand} />
      : block.kind === 'divider'
        ? <hr key={index} className="director-chat-divider" />
      : block.kind === 'quote'
        ? <blockquote key={index} className="director-chat-quote">{inlineText(block.lines.join('\n'))}</blockquote>
      : block.kind === 'ordered'
        ? <ol className="director-chat-list director-chat-ordered" key={index}>{block.lines.map((line, i) => <li key={i}>{inlineText(line)}</li>)}</ol>
      : block.kind === 'list'
        ? <ul className="director-chat-list" key={index}>{block.lines.map((line, i) => <li key={i}>{inlineText(line)}</li>)}</ul>
      : block.kind === 'code'
        ? <DirectorCodeBlock key={index} code={block.lines.join('\n')} language={block.language} />
        : <p className="director-chat-paragraph" key={index}>{inlineText(block.lines.join('\n'))}</p>
  ));
}

export const DirectorChatContent = React.memo(function DirectorChatContent({ text, error = false, streaming = false }: { text: string; error?: boolean; streaming?: boolean }) {
  const { lang, t } = useLanguage();
  if (streaming) {
    const streamText = normalizeDirectorStreamText(text);
    const streamBlocks = parseDirectorText(streamText);
    return (
      <div className="director-chat-streaming-text" aria-label={t('Phản hồi đang truyền', 'Streaming response')}>
        {streamBlocks.length > 0 ? renderDirectorBlocks(streamBlocks, false) : streamText}
        <span className="director-stream-caret" aria-hidden="true" />
      </div>
    );
  }
  const blocks = parseDirectorText(normalizeDirectorOutput(text, error, lang));
  return <div className="director-chat-formatted">{renderDirectorBlocks(blocks, true)}</div>;
});