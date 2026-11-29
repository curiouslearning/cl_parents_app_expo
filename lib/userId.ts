import AsyncStorage from '@react-native-async-storage/async-storage';

const USER_ID_KEY = '@curious_reader_cr_user_id';

// Replicates the original CRcontainer generatePseudoId():
//   new BigInteger(130, random).toString(32) — a 26-char base-32 random string
//   followed by a date stamp: YEAR + MONTH + DAY + HOUR + MINUTE + SECOND
//   (no leading zeros, matching Java's Calendar.get() output)
function generateCrUserId(): string {
  const base32 = '0123456789abcdefghijklmnopqrstuv';
  let random = '';
  for (let i = 0; i < 26; i++) {
    random += base32[Math.floor(Math.random() * 32)];
  }
  const d = new Date();
  const datePart =
    `${d.getFullYear()}` +
    `${d.getMonth() + 1}` +       // no leading zero, matches Java Calendar.MONTH+1
    `${d.getDate()}` +             // no leading zero
    `${d.getHours()}` +            // no leading zero
    `${d.getMinutes()}` +          // no leading zero
    `${d.getSeconds()}`;           // no leading zero
  return random + datePart;
}

/**
 * Returns the persisted cr_user_id, creating and saving one if this is the
 * first launch. This ID is never regenerated — it identifies the installation.
 */
export async function getOrCreateCrUserId(): Promise<string> {
  try {
    const stored = await AsyncStorage.getItem(USER_ID_KEY);
    if (stored) return stored;
    const id = generateCrUserId();
    await AsyncStorage.setItem(USER_ID_KEY, id);
    return id;
  } catch {
    // If storage is unavailable, return a session-only id (won't persist)
    return generateCrUserId();
  }
}
