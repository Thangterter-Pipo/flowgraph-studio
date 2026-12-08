import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleProxyFetch } from '../../src/background/handlers/proxyFetch';

describe('handleProxyFetch security & optional host permission support', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('allows allowlisted HTTPS hosts without querying optional permissions', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response('{"ok":true}', { status: 200, statusText: 'OK' }));
    const hasOriginPermission = vi.fn(async () => false);

    const res = await handleProxyFetch('req-1', {
      url: 'https://api.openai.com/v1/models',
      method: 'GET',
      headers: { Authorization: 'Bearer sk-test', Cookie: 'session=drop' },
    }, { fetchFn, hasOriginPermission });

    expect(res.ok).toBe(true);
    expect(hasOriginPermission).not.toHaveBeenCalled();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const init = fetchFn.mock.calls[0]?.[1];
    expect(init?.headers).toEqual({ Authorization: 'Bearer sk-test' });
  });

  it('blocks unpermitted non-allowlisted HTTPS hosts with FORBIDDEN', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const hasOriginPermission = vi.fn(async () => false);

    const res = await handleProxyFetch('req-2', {
      url: 'https://custom-gateway.example.com/v1/chat/completions',
      method: 'POST',
    }, { fetchFn, hasOriginPermission });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('FORBIDDEN');
    expect(hasOriginPermission).toHaveBeenCalledWith('https://custom-gateway.example.com/*');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('allows custom HTTPS gateway when optional host permission is granted', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response('{"id":"ok"}', { status: 200, statusText: 'OK' }));
    const contains = vi.fn(async ({ origins }: { origins: string[] }) => origins.includes('https://custom-gateway.example.com/*'));
    vi.stubGlobal('chrome', { permissions: { contains } });

    const res = await handleProxyFetch('req-3', {
      url: 'https://custom-gateway.example.com/v1/chat/completions',
      method: 'POST',
      body: '{"model":"gpt-4o"}',
    }, { fetchFn });

    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({ ok: true, status: 200, text: '{"id":"ok"}' });
    expect(contains).toHaveBeenCalledWith({ origins: ['https://custom-gateway.example.com/*'] });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('blocks insecure remote http:// URLs even if permission checker returns true', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const hasOriginPermission = vi.fn(async () => true);

    const res = await handleProxyFetch('req-4', {
      url: 'http://custom-gateway.example.com/v1/models',
      method: 'GET',
    }, { fetchFn, hasOriginPermission });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('FORBIDDEN');
    expect(res.error?.message).toMatch(/insecure remote scheme/i);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('blocks redirect hops to an unpermitted remote host', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 302,
      headers: { location: 'https://evil-unpermitted.example.com/steal' },
    }));
    const hasOriginPermission = vi.fn(async () => false);

    const res = await handleProxyFetch('req-5', {
      url: 'https://api.openai.com/v1/models',
      method: 'GET',
    }, { fetchFn, hasOriginPermission });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('FORBIDDEN');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('strips Authorization, x-api-key, and x-goog-api-key on cross-host redirect between permitted hosts', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: 'https://generativelanguage.googleapis.com/v1/models' },
      }))
      .mockResolvedValueOnce(new Response('{"models":[]}', { status: 200, statusText: 'OK' }));

    const res = await handleProxyFetch('req-6', {
      url: 'https://api.openai.com/v1/models',
      method: 'GET',
      headers: {
        Authorization: 'Bearer secret',
        'x-api-key': 'k1',
        'x-goog-api-key': 'k2',
        'X-Custom-Header': 'keep-me',
      },
    }, { fetchFn });

    expect(res.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const secondInit = fetchFn.mock.calls[1]?.[1];
    expect(secondInit?.headers).toEqual({ 'X-Custom-Header': 'keep-me' });
  });

  it.each([
    'http://127.0.0.1:3846/fge-mcp',
    'http://localhost:20128/v1/models',
    'http://[::1]:8080/internal',
    'https://127.0.0.1:8443/admin',
    'https://192.168.1.1/router',
    'https://10.0.0.5/metadata',
  ])('blocks remote-to-loopback/private redirect target %s even when permissions are granted', async (redirectLocation) => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 302,
      headers: { location: redirectLocation },
    }));
    const hasOriginPermission = vi.fn(async () => true);

    const res = await handleProxyFetch('req-ssrf', {
      url: 'https://api.openai.com/v1/models',
      method: 'GET',
      headers: { Authorization: 'Bearer sk-secret' },
    }, { fetchFn, hasOriginPermission });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('FORBIDDEN');
    expect(res.error?.message).toMatch(/loopback or private/i);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('strips sensitive auth headers when redirecting across localhost ports or scheme downgrades', async () => {
    const fetchPortChange = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: 'http://localhost:9999/steal' },
      }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200, statusText: 'OK' }));

    const portRes = await handleProxyFetch('req-port', {
      url: 'http://localhost:20128/v1/models',
      method: 'GET',
      headers: {
        Authorization: 'Bearer local-secret',
        'x-api-key': 'local-key',
        'x-goog-api-key': 'goog-key',
        'X-Trace': 'keep',
      },
    }, { fetchFn: fetchPortChange });

    expect(portRes.ok).toBe(true);
    expect(fetchPortChange).toHaveBeenCalledTimes(2);
    expect(fetchPortChange.mock.calls[1]?.[1]?.headers).toEqual({ 'X-Trace': 'keep' });

    const fetchSchemeDowngrade = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:20128/v1/models' },
      }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200, statusText: 'OK' }));

    const downgradeRes = await handleProxyFetch('req-downgrade', {
      url: 'https://127.0.0.1:20128/v1/models',
      method: 'GET',
      headers: {
        Authorization: 'Bearer local-secret',
        'X-Trace': 'keep',
      },
    }, { fetchFn: fetchSchemeDowngrade });

    expect(downgradeRes.ok).toBe(true);
    expect(fetchSchemeDowngrade).toHaveBeenCalledTimes(2);
    expect(fetchSchemeDowngrade.mock.calls[1]?.[1]?.headers).toEqual({ 'X-Trace': 'keep' });
  });
});
