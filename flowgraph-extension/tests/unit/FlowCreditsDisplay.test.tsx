// @vitest-environment happy-dom
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  formatCreditsResetLabel,
  parseFlowCreditsBatchexecuteResponse,
} from '../../src/background/flowCreditsRpc';
import { CreditsPill } from '../../src/ui/studio/ProjectGate';
import { SidepanelView } from '../../src/ui/sidepanel/Sidepanel';
import { createSidepanelController } from '../../src/ui/sidepanel/controller';

describe('Google Flow batchexecute nzlxg credits parser', () => {
  it('extracts live credit balance and reset timestamp from nzlxg payload', () => {
    const raw = ")]}'\n\n147\n[[\"wrb.fr\",\"nzlxg\",\"[104,1,2,2,null,104,[1796327426,744343000]]\",null,null,null,\"generic\"],[\"di\",367]]\n25\n[[\"e\",4,null,null,183]]\n";
    const parsed = parseFlowCreditsBatchexecuteResponse(raw);
    expect(parsed).toEqual({
      credits: 104,
      resetAt: new Date(1796327426 * 1000).toISOString(),
    });
    expect(formatCreditsResetLabel(parsed?.resetAt)).toMatch(/^Đặt lại lúc \d{2}:\d{2} · \d{2}\/\d{2}$/);
  });

  it('supports zero balance and rejects null/error or malformed payloads fail-closed', () => {
    const zeroRaw = ")]}'\n[[\"wrb.fr\",\"nzlxg\",\"[0,1,2,2,null,0,[1796327426,0]]\",null,null,null,\"generic\"]]\n";
    expect(parseFlowCreditsBatchexecuteResponse(zeroRaw)?.credits).toBe(0);

    const errRaw = ")]}'\n[[\"wrb.fr\",\"nzlxg\",null,null,null,[3],\"generic\"]]\n";
    expect(parseFlowCreditsBatchexecuteResponse(errRaw)).toBeNull();
    expect(parseFlowCreditsBatchexecuteResponse('')).toBeNull();
    expect(parseFlowCreditsBatchexecuteResponse('<html>login</html>')).toBeNull();
  });
});

describe('FlowGraph UI credits display (Studio + Sidepanel)', () => {
  it('renders dedicated monochrome CreditsPill in Studio without fabricating values', () => {
    const onRefresh = vi.fn();
    const { rerender } = render(
      <CreditsPill
        accountState="CONNECTED"
        credits={{ credits: 104, resetAt: '2026-12-03T19:50:26.000Z' }}
        onRefresh={onRefresh}
      />,
    );
    const btn = screen.getByRole('button', { name: /104 tín dụng Google Flow/i });
    expect(btn.textContent).toContain('104 cr');
    expect(btn.getAttribute('title')).toContain('Đặt lại lúc');
    fireEvent.click(btn);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    rerender(<CreditsPill accountState="CONNECTED" credits={{ error: 'offline' }} onRefresh={onRefresh} />);
    expect(screen.getByRole('button', { name: /chưa xác định/i }).textContent).toContain('— cr');

    rerender(<CreditsPill accountState="DISCONNECTED" credits={{ credits: 104 }} onRefresh={onRefresh} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders real credit balance in SidepanelView when available', async () => {
    const controller = createSidepanelController(
      {
        healthCheck: async () => ({
          account: { state: 'CONNECTED', email: 'artist@example.com' },
          flow: { state: 'READY', projectId: 'project-one-1234' },
          credits: { credits: 104, resetAt: '2026-12-03T19:50:26.000Z' },
        }),
        listProjects: async () => ({
          projects: [{ projectId: 'project-one-1234', projectTitle: 'Aurora' }],
          source: 'runtime',
        }),
        selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
      },
      async () => false,
    );
    await controller.refresh();
    const html = renderToStaticMarkup(
      React.createElement(SidepanelView, {
        state: controller.getSnapshot(),
        controller,
        lastRun: null,
      }),
    );
    expect(html).toContain('104 cr');
    expect(html).toContain('sp-credits-pill');
  });
});
