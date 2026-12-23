// Which language each child plays in (DEVSPEC §7A.5, PRD R-22).
//
// The parent chooses up to three languages for the phone; each child plays in
// one of them. The child changes it with the globe on child home, the parent
// in Settings. A choice names the language's manifest, not its slot: a slot's
// content moves when the parent removes or reorders languages.
//
// Kept under its own key so the shape of `@cr_children_v1` does not change.

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MANIFEST_SLOT_KINDS,
  type ManifestSlotKind,
  type ManifestSlotSelection,
} from './manifestSlots';

export const CHILD_LANGUAGES_KEY = '@cr_child_languages_v1';

export interface ChildLanguageChoice {
  manifestId: string | null;
  source: string;
  displayName: string;
}

/** Child id → the language that child plays in. */
export type ChildLanguages = Record<string, ChildLanguageChoice>;

export type SlotSelections = Record<ManifestSlotKind, ManifestSlotSelection | null>;

export function childLanguageChoice(selection: ManifestSlotSelection): ChildLanguageChoice {
  return {
    manifestId: selection.manifestId ?? null,
    source: selection.source,
    displayName: selection.displayName,
  };
}

/**
 * The slot holding a child's language now: the same manifest in the same
 * bucket, then the same manifest, then the same name. A child with no choice,
 * or whose language is no longer on the phone, plays in the first language.
 */
export function slotForChildLanguage(
  choice: ChildLanguageChoice | undefined,
  slots: SlotSelections,
): ManifestSlotKind {
  if (!choice) return 'primary';
  const find = (match: (s: ManifestSlotSelection) => boolean) =>
    MANIFEST_SLOT_KINDS.find((kind) => {
      const selection = slots[kind];
      return !!selection && match(selection);
    });
  const { manifestId, source, displayName } = choice;
  return (
    (manifestId
      ? (find((s) => s.manifestId === manifestId && s.source === source) ??
        find((s) => s.manifestId === manifestId))
      : undefined) ??
    find((s) => s.displayName === displayName) ??
    'primary'
  );
}

/**
 * First start with per-child languages: every child keeps the one language
 * the phone was set to. Children on the first language need no entry.
 */
export function seedChildLanguages(
  childIds: string[],
  activeSlot: ManifestSlotKind,
  slots: SlotSelections,
): ChildLanguages {
  const selection = slots[activeSlot];
  if (activeSlot === 'primary' || !selection) return {};
  return Object.fromEntries(childIds.map((id) => [id, childLanguageChoice(selection)]));
}

/** Stored text → choices. Null when nothing (readable) is stored. */
export function parseChildLanguages(raw: string | null): ChildLanguages | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out: ChildLanguages = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      const v = value as Partial<ChildLanguageChoice> | null;
      if (typeof v?.displayName !== 'string') continue;
      out[id] = {
        manifestId: typeof v.manifestId === 'string' ? v.manifestId : null,
        source: typeof v.source === 'string' ? v.source : 'PUBLIC',
        displayName: v.displayName,
      };
    }
    return out;
  } catch {
    return null;
  }
}

/** Null when nothing is stored yet; throws when storage cannot be read. */
export async function loadChildLanguages(): Promise<ChildLanguages | null> {
  return parseChildLanguages(await AsyncStorage.getItem(CHILD_LANGUAGES_KEY));
}

// Writes run one after another, so quick changes cannot land out of order.
let _writes: Promise<void> = Promise.resolve();

export function saveChildLanguages(value: ChildLanguages): Promise<void> {
  const text = JSON.stringify(value);
  _writes = _writes.then(() =>
    AsyncStorage.setItem(CHILD_LANGUAGES_KEY, text).catch((e) => {
      console.warn('[childLanguages] save failed:', e);
    }),
  );
  return _writes;
}
