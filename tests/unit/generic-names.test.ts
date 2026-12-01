import { describe, expect, it } from 'vitest';
import { isGenericName } from '../../src/shared/generic-names';

describe('isGenericName', () => {
  it('flags names made only of genre, mood and filler words', () => {
    for (const name of ['lofi', 'lofi chill', 'the cozy lofi', 'soul tunes', 'country blues', 'hip hop lofi', 'Study Music']) {
      expect(isGenericName(name)).toBe(true);
    }
  });

  it('keeps names with a word of their own', () => {
    for (const name of ['breaking rust', 'the velvet sundown', 'lofi phantom', 'aventhis', 'neon static', '']) {
      expect(isGenericName(name)).toBe(false);
    }
  });
});
