import {describe,expect,it} from 'vitest';
import {formatProjectDisplayName,formatProjectCreationDate} from '../../src/ui/projectNameFormat';
describe('Project display formatting without mutating stored names',()=>{
  it('normalizes only recognized Google Flow month/day-time patterns',()=>{
    expect(formatProjectDisplayName('Google Flow – Tháng 11 11 - 10:21')).toBe('Google Flow – 11/11 · 10:21');
    expect(formatProjectDisplayName('Tháng 9 10 - 14:42')).toBe('10/09 · 14:42');
  });
  it('does not modify ordinary titles or invalid dates',()=>{
    expect(formatProjectDisplayName('My custom project - 10:21')).toBe('My custom project - 10:21');
    expect(formatProjectDisplayName('Tháng 15 30 - 10:21')).toBe('Tháng 15 30 - 10:21');
  });
  it('formats timestamps consistently in Vietnamese without changing the original Date',()=>{
    const date = new Date(2026,8,10,14,42);
    expect(formatProjectCreationDate(date)).toBe('10/09/2026');
    expect(date.getHours()).toBe(14);
  });
});