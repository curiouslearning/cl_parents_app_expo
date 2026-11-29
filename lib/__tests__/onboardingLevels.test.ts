/** Onboarding resume levels (DEVSPEC §5.2; TESTSPEC §3.24). */
import { stepForLevel } from '../onboardingLevels';

describe('stepForLevel', () => {
  it('starts from the beginning when nothing was stored', () => {
    expect(stepForLevel('')).toBeNull();
    expect(stepForLevel('all')).toBeNull();
    expect(stepForLevel('unknown')).toBeNull();
  });

  it('resumes on the language screen or on the avatar screen', () => {
    expect(stepForLevel('primary')).toBe('primary');
    expect(stepForLevel('avatar')).toBe('journey');
  });

  it('still resolves levels written when the journey had more screens', () => {
    for (const level of ['promise', 'social_proof', 'commitment', 'reminder', 'journey_3']) {
      expect(stepForLevel(level)).toBe('journey');
    }
  });
});
