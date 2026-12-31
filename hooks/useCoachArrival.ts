// What happens when a coach link arrives, by scan or by tap (DEVSPEC §7D.3,
// UISPEC S5.3): a phone with no coach takes it; a phone that has a coach
// keeps it and tells the parent to remove that coach first.
import { useCallback, useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { useAppContext } from '@/lib/AppContext';
import { t } from '@/lib/i18n';
import { coachArrival, parseCoachLink } from '@/lib/litCoach';

/**
 * Returns `receive(text, onClosed)`: true when the text was a coach link (and has been
 * dealt with), false when it was anything else. Call only once
 * `litCoachLoaded` is true, or a stored coach would look like no coach.
 * `onClosed` runs when the parent closes the popup; Android shows one popup
 * at a time, so anything the link asks next must wait for it.
 */
export function useCoachArrival(): (text: string, onClosed?: () => void) => boolean {
  const { litCoach, setLitCoach } = useAppContext();
  const coachRef = useRef(litCoach);
  useEffect(() => {
    coachRef.current = litCoach;
  }, [litCoach]);

  return useCallback(
    (text: string, onClosed?: () => void): boolean => {
      const link = parseCoachLink(text);
      if (!link) return false;
      const buttons = [{ text: t('common.ok'), onPress: onClosed }];
      if (coachArrival(coachRef.current) === 'add') {
        void setLitCoach(link.coach);
        Alert.alert(t('coach.addedTitle'), t('coach.added', { name: link.coach.name }), buttons);
      } else {
        Alert.alert(t('coach.title'), t('coach.already'), buttons);
      }
      return true;
    },
    [setLitCoach],
  );
}
