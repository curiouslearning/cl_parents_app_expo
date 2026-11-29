// What happens when a coach link arrives, by scan or by tap (DEVSPEC §7D.3,
// UISPEC S5.3): a phone with no coach takes it; a phone that has a coach
// keeps it and tells the parent to remove that coach first.
import { useCallback, useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { useAppContext } from '@/lib/AppContext';
import { t } from '@/lib/i18n';
import { coachArrival, parseCoachLink } from '@/lib/litCoach';

/**
 * Returns `receive(text)`: true when the text was a coach link (and has been
 * dealt with), false when it was anything else. Call only once
 * `litCoachLoaded` is true, or a stored coach would look like no coach.
 */
export function useCoachArrival(): (text: string) => boolean {
  const { litCoach, setLitCoach } = useAppContext();
  const coachRef = useRef(litCoach);
  useEffect(() => {
    coachRef.current = litCoach;
  }, [litCoach]);

  return useCallback(
    (text: string): boolean => {
      const link = parseCoachLink(text);
      if (!link) return false;
      if (coachArrival(coachRef.current) === 'add') {
        void setLitCoach(link.coach);
        Alert.alert(t('coach.addedTitle'), t('coach.added', { name: link.coach.name }));
      } else {
        Alert.alert(t('coach.title'), t('coach.already'));
      }
      return true;
    },
    [setLitCoach],
  );
}
