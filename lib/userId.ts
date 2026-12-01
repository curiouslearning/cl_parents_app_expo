import { readOrCreatePersistedId } from './persistedId';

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

let _crUserId: string | null = null;
let _crUserIdLoading: Promise<string> | null = null;

/**
 * Returns the persisted cr_user_id, creating and saving one if this is the
 * first launch. This ID is never regenerated — it identifies the installation.
 *
 * Callers that arrive together (several start at a cold launch) share one
 * read-or-create, so they all get the same id. It never returns an id it did
 * not save: on a storage failure it retries, then throws (DEVSPEC §3.1).
 */
export function getOrCreateCrUserId(): Promise<string> {
  if (_crUserId) return Promise.resolve(_crUserId);
  if (!_crUserIdLoading) {
    const loading = readOrCreatePersistedId(USER_ID_KEY, generateCrUserId).then(
      (id) => {
        _crUserId = id;
        _crUserIdLoading = null;
        return id;
      },
      (e) => {
        // Not cached: the next caller tries storage again.
        _crUserIdLoading = null;
        throw e;
      },
    );
    _crUserIdLoading = loading;
  }
  return _crUserIdLoading;
}
