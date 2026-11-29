// Type, spacing and radii from the Curious Learning design system
// (https://claude.ai/artifact/QPz3s3F3vfjqhyanzdvBCz). Colours are in
// constants/colors.ts.
//
// FONTS. The brand faces are Century Gothic Bold (headings) and Trebuchet MS
// (body). Both are licensed system fonts that Android phones do not have, so
// the app bundles open-licensed stand-ins. To switch to the real faces (or to
// another stand-in), change the names here and the font list in
// app/_layout.tsx; nothing else names a font.
//
// The heading stand-in must cover the Hausa (ɓ ɗ ƙ ƴ), Yoruba (ẹ ọ ṣ) and
// Igbo (ị ọ ụ ṅ) letters, because the interface is translated into those
// languages. Jost, the first choice, has none of them; Montserrat has all.
export const Fonts = {
  /** Headings, buttons, eyebrow labels. */
  heading: 'Montserrat_700Bold',
  /** Body text. */
  body: 'FiraSans_400Regular',
  bodyMedium: 'FiraSans_500Medium',
  bodySemibold: 'FiraSans_600SemiBold',
  bodyBold: 'FiraSans_700Bold',
} as const;

/** 4-point spacing scale (space-1 … space-16). */
export const Space = {
  s1: 4,
  s2: 8,
  s3: 12,
  s4: 16,
  s6: 24,
  s8: 32,
  s12: 48,
  s16: 64,
} as const;

export const Radius = {
  /** Tags, small inputs. */
  sm: 4,
  /** Buttons, inputs, cards: the default. */
  md: 8,
  /** Large cards, image and illustration frames. */
  lg: 16,
  /** Pills, avatars, round badges. */
  pill: 9999,
} as const;

/** The system's type scale, for new screens. */
export const Type = {
  h1: { fontFamily: Fonts.heading, fontSize: 36, lineHeight: 42 },
  h2: { fontFamily: Fonts.heading, fontSize: 28, lineHeight: 34 },
  h3: { fontFamily: Fonts.heading, fontSize: 22, lineHeight: 28 },
  eyebrow: {
    fontFamily: Fonts.heading,
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: 0.84, // 0.06em
    textTransform: 'uppercase' as const,
  },
  bodyLg: { fontFamily: Fonts.body, fontSize: 18, lineHeight: 28 },
  body: { fontFamily: Fonts.body, fontSize: 16, lineHeight: 24 },
  small: { fontFamily: Fonts.body, fontSize: 14, lineHeight: 20 },
} as const;
