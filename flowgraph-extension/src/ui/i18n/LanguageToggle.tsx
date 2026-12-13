import React from 'react';
import type { AppLanguage } from './i18n';
import { useLanguage } from './useLanguage';

export interface LanguageToggleProps {
  compact?: boolean;
  className?: string;
  ariaLabel?: string;
  value?: AppLanguage;
  onChange?: (lang: AppLanguage) => void;
}

const LANGUAGE_OPTIONS: ReadonlyArray<{
  code: AppLanguage;
  label: string;
  titleVi: string;
  titleEn: string;
}> = [
  { code: 'vi', label: 'VI', titleVi: 'Tiếng Việt', titleEn: 'Vietnamese' },
  { code: 'en', label: 'EN', titleVi: 'Tiếng Anh', titleEn: 'English' },
];

export function LanguageToggle({
  compact = false,
  className,
  ariaLabel,
  value,
  onChange,
}: LanguageToggleProps) {
  const { lang: currentLang, setLang, t } = useLanguage();
  const activeLang = value ?? currentLang;
  const resolvedAriaLabel = ariaLabel ?? t('Ngôn ngữ giao diện', 'Interface language');
  const rootClassName = [
    'fg-lang-toggle',
    compact ? 'fg-lang-toggle-compact' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const handleSelect = (next: AppLanguage) => {
    setLang(next);
    onChange?.(next);
  };

  return (
    <div
      role="group"
      aria-label={resolvedAriaLabel}
      className={rootClassName}
      data-compact={compact ? 'true' : undefined}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        padding: compact ? 2 : 3,
        borderRadius: 999,
        border: '1px solid var(--fg-lang-border, var(--line, var(--sp-border, rgba(148, 163, 184, 0.28))))',
        background: 'var(--fg-lang-bg, var(--panel-2, var(--sp-card-bg, rgba(148, 163, 184, 0.1))))',
        flexShrink: 0,
      }}
    >
      {LANGUAGE_OPTIONS.map((opt) => {
        const active = activeLang === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            className={`fg-lang-toggle-btn${active ? ' active is-active' : ''}`}
            aria-pressed={active}
            data-lang={opt.code}
            title={t(opt.titleVi, opt.titleEn)}
            onClick={() => handleSelect(opt.code)}
            style={{
              appearance: 'none',
              border: 'none',
              borderRadius: 999,
              padding: compact ? '2px 7px' : '4px 10px',
              minHeight: compact ? 22 : 26,
              fontSize: compact ? 11 : 12,
              fontWeight: 600,
              letterSpacing: '0.02em',
              lineHeight: 1.1,
              cursor: 'pointer',
              background: active
                ? 'var(--fg-lang-active-bg, var(--cta-bg, var(--sp-primary, #315fc3)))'
                : 'transparent',
              color: active
                ? 'var(--fg-lang-active-color, var(--cta-text, #ffffff))'
                : 'var(--fg-lang-color, var(--text-muted, var(--sp-text-muted, inherit)))',
              transition: 'background-color 140ms ease, color 140ms ease',
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
