// Colours from the Curious Learning design system
// (https://claude.ai/artifact/QPz3s3F3vfjqhyanzdvBCz, tokens.json). The
// official brand values are CL Pink, CL Yellow, CL Teal, black and white;
// every other value is one of the system's derived tokens. The comment on
// each line names the token. See constants/theme.ts for type, spacing and
// radii, and UISPEC S8.7 for the usage rules.
//
// Rules that the names below cannot enforce:
// - `secondary` (teal-500) and `accent` (yellow-500) are fills. Never set
//   text in them on white, and never put white on them: put `text` (ink) on
//   them. For teal-coloured text use `secondaryDark` (teal-700).
// - Exception, decided by the product owner on 2026-11-19: small icons, the
//   switch "on" track and the reading-stage chart dot use CL Teal itself on
//   white, although it is 2.9:1 there, just under the system's 3:1 for
//   icons, so that the app shows the official teal.
// - `primary` carries white (`onPrimary`).
const Colors = {
  primary: '#AA0050', // magenta-500 — CL Pink: primary actions, links, the one thing that matters most
  primaryLight: '#F2C4D8', // magenta-200 — selected rows, tags
  primaryDark: '#8A0042', // magenta-700 — pressed / hover
  primaryDeep: '#6E0034', // magenta-900 — text on primaryLight
  primaryWash: '#FBEEF3', // magenta-50 — selected-row and callout wash
  onPrimary: '#FFFFFF', // on-brand
  secondary: '#2AA8A0', // teal-500 — CL Teal: accent fills, charts (ink on it, never white)
  secondaryLight: '#C3E8E5', // teal-200 — info notices, tags
  secondaryDark: '#176560', // teal-700 — teal text; teal fills that carry white
  secondaryWash: '#E8F6F5', // teal-50
  accent: '#F4BF3B', // yellow-500 — CL Yellow: highlights, badges (ink on it, never as text)
  accentLight: '#FAE3A6', // yellow-200
  accentDark: '#7A5A00', // yellow-700 — the only yellow safe for text
  accentWash: '#FEF8E6', // yellow-50
  background: '#F6F3F1', // surface-200 — screen ground behind white cards
  backgroundDark: '#1A1718',
  card: '#FFFFFF', // surface-100
  cardDark: '#3A3536',
  text: '#000000', // ink
  textLight: '#5C5657', // ink-muted — secondary text
  textMuted: '#5C5657', // ink-muted — captions, metadata (4.5:1 on white and on background)
  white: '#FFFFFF',
  black: '#000000',
  border: '#D9D4D3', // border — hairlines, card outlines (decorative)
  borderStrong: '#8C8584', // border-strong — control borders
  borderLight: '#F6F3F1', // surface-200 — quiet fills and dividers
  success: '#176560', // teal-700
  error: '#AA0050', // the system has no red: alerts and destructive actions use CL Pink
  // FTM reader-stage palette (parent-home progress card). They differ in
  // lightness, not hue alone. Emergent is CL Teal (see the exception above).
  ftmStageBeginning: '#5C5657', // ink-muted — Beginning Reader (lvl 1..25)
  ftmStageEmergent: '#2AA8A0', // teal-500 — Emergent Reader (lvl 26..75)
  ftmStageEarly: '#AA0050', // magenta-500 — Early Reader (lvl 76+)
  overlay: 'rgba(0, 0, 0, 0.5)',
  light: {
    text: '#000000',
    background: '#F6F3F1',
    tint: '#AA0050',
    tabIconDefault: '#5C5657',
    tabIconSelected: '#AA0050',
  },
};

export default Colors;
