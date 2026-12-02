import React, { useEffect, useId, useState } from 'react';
import { DEVELOPER_MODE_KEY } from '../../shared/devDiagnostics';

export function DeveloperModeToggle() {
  const helpId = useId();
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    let alive = true;
    let changed = false;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (alive && area === 'local' && Object.hasOwn(changes, DEVELOPER_MODE_KEY)) {
        changed = true;
        setEnabled(changes[DEVELOPER_MODE_KEY].newValue === true);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    void chrome.storage.local.get(DEVELOPER_MODE_KEY).then((data) => {
      if (alive) { if (!changed) setEnabled(data[DEVELOPER_MODE_KEY] === true); setReady(true); }
    }).catch(() => { if (alive) setStatus('Không đọc được tùy chọn developer mode.'); });
    return () => { alive = false; chrome.storage.onChanged.removeListener(listener); };
  }, []);
  return (
    <div className="form-group">
      <div className="checkbox-row">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={enabled}
            disabled={!ready}
            aria-describedby={helpId}
            onChange={(event) => {
              const value = event.target.checked;
              setReady(false);
              void chrome.storage.local.set({ [DEVELOPER_MODE_KEY]: value }).then(() => {
                setEnabled(value); setStatus('');
              }).catch(() => setStatus('Không lưu được tùy chọn developer mode.'))
                .finally(() => setReady(true));
            }}
          />
          <span>Developer mode — gửi mã lỗi kỹ thuật đến listener cục bộ (mặc định tắt).</span>
        </label>
      </div>
      <small
        id={helpId}
        className="input-hint"
        style={{ paddingInlineStart: 26, lineHeight: 1.5, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}
      >
        <span role="status" aria-live="polite" style={{ fontWeight: 600 }}>
          {enabled ? 'Đã bật gửi best-effort' : 'Đang tắt — không gửi lỗi mới'}
        </span>
        ; listener 127.0.0.1:3081 chưa xác nhận kết nối hoặc lưu log. Cần chạy listener riêng với đúng extension ID, không tunnel. Khi offline, log có thể bị bỏ sau tối đa hai lần thử. Không gửi prompt hoặc media.
      </small>
      {status && (
        <span role="status" className="input-hint" style={{ paddingInlineStart: 26, color: 'var(--danger-text, #f87171)' }}>
          {status}
        </span>
      )}
    </div>
  );
}
