// Onboarding resume levels (DEVSPEC §5.2). Pure, so it is unit-tested.
//
// First-run onboarding is at most two screens: the language screen (only
// when the build presets no primary language), then the journey, which is
// the first child's avatar screen.

/** Top-level onboarding step shown by app/onboarding.tsx. */
export type OnboardingStep = 'primary' | 'journey';

// The persisted onboarding level (see AppContext ONBOARDING_LEVEL_KEY) records
// the screen the user last reached, so a remount mid-flight (e.g. Android
// recreating the activity) resumes there instead of restarting onboarding.
//
// Levels written by app versions that had more journey screens (the
// five-screen journey, then the reminder screen) still resolve: they all
// resume on the avatar screen, the only journey screen left.
const JOURNEY_LEVELS = new Set(['promise', 'social_proof', 'commitment', 'reminder', 'avatar']);

/** Map a persisted onboarding level to the top-level onboarding Step. */
export function stepForLevel(level: string): OnboardingStep | null {
  if (!level) return null;
  if (level === 'primary') return 'primary';
  if (JOURNEY_LEVELS.has(level) || level.startsWith('journey_')) {
    return 'journey';
  }
  return null;
}
