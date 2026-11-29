/** Design tokens (UISPEC S8.7; TESTSPEC §3.25). */
import Colors from '../../constants/colors';
import { Fonts, Radius, Space } from '../../constants/theme';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('brand colours', () => {
  it('uses the three official values', () => {
    expect(Colors.primary).toBe('#AA0050'); // CL Pink
    expect(Colors.accent).toBe('#F4BF3B'); // CL Yellow
    expect(Colors.secondary).toBe('#2AA8A0'); // CL Teal
    expect(Colors.text).toBe('#000000');
    expect(Colors.card).toBe('#FFFFFF');
  });

  it('keeps text at 4.5:1 on the grounds it is used on', () => {
    const pairs: [string, string][] = [
      [Colors.text, Colors.card],
      [Colors.text, Colors.background],
      [Colors.textLight, Colors.card],
      [Colors.textLight, Colors.background],
      [Colors.textMuted, Colors.card],
      [Colors.textMuted, Colors.background],
      [Colors.primary, Colors.card],
      [Colors.primary, Colors.background],
      [Colors.primary, Colors.primaryWash],
      [Colors.onPrimary, Colors.primary],
      [Colors.onPrimary, Colors.primaryDark],
      [Colors.onPrimary, Colors.primaryDeep],
      [Colors.onPrimary, Colors.secondaryDark],
      [Colors.secondaryDark, Colors.card],
      [Colors.success, Colors.card],
      [Colors.error, Colors.card],
      [Colors.accentDark, Colors.card],
      [Colors.text, Colors.accent],
      [Colors.text, Colors.secondary],
      [Colors.primaryDeep, Colors.primaryLight],
    ];
    for (const [fg, bg] of pairs) {
      expect({ fg, bg, ok: contrast(fg, bg) >= 4.5 }).toEqual({ fg, bg, ok: true });
    }
  });

  it('keeps control borders and chart colours at 3:1 on white', () => {
    // ftmStageEmergent is CL Teal by decision (2.9:1): see constants/colors.ts.
    expect(Colors.ftmStageEmergent).toBe(Colors.secondary);
    for (const c of [Colors.borderStrong, Colors.ftmStageBeginning, Colors.ftmStageEarly]) {
      expect({ c, ok: contrast(c, Colors.card) >= 3 }).toEqual({ c, ok: true });
    }
  });

  it('documents why teal and yellow are fills only', () => {
    expect(contrast(Colors.secondary, Colors.card)).toBeLessThan(3);
    expect(contrast(Colors.accent, Colors.card)).toBeLessThan(3);
    expect(contrast(Colors.white, Colors.secondary)).toBeLessThan(3);
  });
});

describe('type, spacing and radii', () => {
  it('names one heading face and one body family', () => {
    expect(Fonts.heading).toMatch(/_700Bold$/);
    for (const f of [Fonts.body, Fonts.bodyMedium, Fonts.bodySemibold, Fonts.bodyBold]) {
      expect(f.startsWith('FiraSans_')).toBe(true);
    }
  });

  it('keeps spacing on the 4-point grid', () => {
    for (const v of Object.values(Space)) expect(v % 4).toBe(0);
  });

  it('matches the system radii', () => {
    expect(Radius).toEqual({ sm: 4, md: 8, lg: 16, pill: 9999 });
  });
});
