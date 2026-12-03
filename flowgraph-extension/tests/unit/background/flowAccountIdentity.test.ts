// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { readFlowAccountIdentity } from '../../../src/background/handlers/accountAndProjects';

describe('readFlowAccountIdentity', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('extracts email and name from Google Account aria-label on anchor', () => {
    document.body.innerHTML = '<a href="#acct" aria-label="Google Account: Duc (dlduc@example.com)">Avatar</a>';
    expect(readFlowAccountIdentity()).toEqual({
      email: 'dlduc@example.com',
      name: 'Duc',
    });
  });

  it('extracts email and name from Vietnamese avatar button aria-label', () => {
    document.body.innerHTML = '<button type="button" aria-label="Tài khoản Google: A (a@b.co)">A</button>';
    expect(readFlowAccountIdentity()).toEqual({
      email: 'a@b.co',
      name: 'A',
    });
  });

  it('extracts email when present only in img[alt]', () => {
    document.body.innerHTML = '<img src="avatar.png" alt="avatar.user@example.net" />';
    expect(readFlowAccountIdentity()).toEqual({
      email: 'avatar.user@example.net',
      name: undefined,
    });
  });

  it('returns null when no email exists in matching DOM elements', () => {
    document.body.innerHTML = '<button aria-label="Flow Music">Music</button><a aria-label="Settings">Settings</a>';
    expect(readFlowAccountIdentity()).toBeNull();
  });

  it('prioritizes Google or Tài khoản label over earlier unrelated email attributes', () => {
    document.body.innerHTML = [
      '<a href="#support" aria-label="Contact support@example.org">Support</a>',
      '<button type="button" aria-label="Google Account: Primary User (primary@example.com)">Profile</button>',
    ].join('');
    expect(readFlowAccountIdentity()).toEqual({
      email: 'primary@example.com',
      name: 'Primary User',
    });
  });
});
