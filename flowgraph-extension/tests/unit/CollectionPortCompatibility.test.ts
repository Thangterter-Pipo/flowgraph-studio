import { describe, expect, it } from 'vitest';
import { portTypesCompatible } from '../../src/ui/studio/ports';

describe('collection port compatibility', () => {
  it('does not coerce IMAGE_LIST into scalar IMAGE or generic ANY ports', () => {
    expect(portTypesCompatible('IMAGE_LIST', 'IMAGE')).toBe(false);
    expect(portTypesCompatible('IMAGE_LIST', 'ANY')).toBe(false);
  });

  it('accepts only an explicit IMAGE_LIST destination for a collection', () => {
    expect(portTypesCompatible('IMAGE_LIST', 'IMAGE_LIST')).toBe(true);
    expect(portTypesCompatible('ANY', 'IMAGE_LIST')).toBe(false);
  });
});
