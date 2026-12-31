// Choosing up to three languages at once (UISPEC S1.1, S6.1; DEVSPEC §14.1).
//
// The language screen is a tick list: the parent ticks up to three
// languages, in order, then taps Continue (onboarding) or Save (Settings).
// These helpers are pure so the rules can be tested without React:
// which row is ticked, what a tap does, and which slot changes a Save needs.
import {
  MANIFEST_SLOT_KINDS,
  type ManifestSlotKind,
  type ManifestSlotSelection,
} from './manifestSlots';

/** A family may choose at most this many languages (one per slot). */
export const MAX_CHOSEN_LANGUAGES = MANIFEST_SLOT_KINDS.length;

/** One ticked row, in the order it was ticked. */
export interface LanguageChoice {
  /** The name shown on the row (listing name or manifest display name). */
  label: string;
  selection: ManifestSlotSelection;
}

/** Two selections name the same content: same manifest, bucket and delivery. */
export function sameSelection(
  a: ManifestSlotSelection | null | undefined,
  b: ManifestSlotSelection | null | undefined,
): boolean {
  if (!a || !b) return false;
  return (
    a.manifestId === b.manifestId &&
    a.source === b.source &&
    a.delivery === b.delivery
  );
}

/**
 * A tap on a row: an already-ticked row is unticked; another row is added at
 * the end while fewer than `max` are ticked, and ignored once `max` are.
 */
export function toggleLanguageChoice(
  chosen: LanguageChoice[],
  choice: LanguageChoice,
  max: number = MAX_CHOSEN_LANGUAGES,
): LanguageChoice[] {
  const at = chosen.findIndex((c) => sameSelection(c.selection, choice.selection));
  if (at >= 0) return chosen.filter((_, i) => i !== at);
  if (chosen.length >= max) return chosen;
  return [...chosen, choice];
}

/** The ticked choices the slots hold now, first slot first. */
export function choicesFromSlots(
  slots: Record<ManifestSlotKind, ManifestSlotSelection | null>,
  labelOf: (selection: ManifestSlotSelection) => string,
): LanguageChoice[] {
  return MANIFEST_SLOT_KINDS.flatMap((kind) => {
    const selection = slots[kind];
    return selection ? [{ label: labelOf(selection), selection }] : [];
  });
}

export interface SlotChange {
  kind: ManifestSlotKind;
  selection: ManifestSlotSelection | null;
}

export interface LanguageSavePlan {
  /** Slot replacements to run, in this order. Empty when nothing changed. */
  changes: SlotChange[];
  /** Languages that will be downloaded or taken from the phone. */
  added: ManifestSlotSelection[];
  /** Languages whose games and books will be removed from the phone. */
  removed: ManifestSlotSelection[];
}

/**
 * Which slot replacements turn the current slots into the chosen languages.
 *
 * Languages that stay keep their order and move up to fill any gap; new
 * languages follow, in the order they were ticked. Slots are changed first
 * slot first, so a language that moves up is set in its new slot before its
 * old slot changes: its files are shared by both for a moment and are never
 * removed (DEVSPEC §14.2). An empty list changes nothing.
 */
export function planLanguageSave(
  slots: Record<ManifestSlotKind, ManifestSlotSelection | null>,
  chosen: ManifestSlotSelection[],
): LanguageSavePlan {
  if (chosen.length === 0) return { changes: [], added: [], removed: [] };
  const current = MANIFEST_SLOT_KINDS.map((kind) => slots[kind]).filter(
    (s): s is ManifestSlotSelection => !!s,
  );
  const kept = current.filter((s) => chosen.some((c) => sameSelection(c, s)));
  const added = chosen.filter((c) => !current.some((s) => sameSelection(s, c)));
  const removed = current.filter((s) => !chosen.some((c) => sameSelection(c, s)));
  const target = [...kept, ...added].slice(0, MANIFEST_SLOT_KINDS.length);
  const changes: SlotChange[] = [];
  MANIFEST_SLOT_KINDS.forEach((kind, i) => {
    const next = target[i] ?? null;
    const now = slots[kind];
    if (next === null && now === null) return;
    if (sameSelection(next, now)) return;
    changes.push({ kind, selection: next });
  });
  return { changes, added, removed };
}

/** "Language <index> of <total>: <name>" on the download screen. */
export interface InstallStep {
  index: number;
  total: number;
  name: string;
}

/**
 * Run the slot changes of a plan one after another. Only the languages that
 * download are numbered; a removal is quick. Stops at the first failure.
 */
export async function runSlotChanges(
  changes: SlotChange[],
  replaceSlot: (kind: ManifestSlotKind, selection: ManifestSlotSelection | null) => Promise<void>,
  showStep: (step: InstallStep | null) => void,
): Promise<void> {
  const total = changes.filter((change) => change.selection).length;
  let index = 0;
  try {
    for (const { kind, selection } of changes) {
      showStep(
        selection
          ? { index: ++index, total, name: selection.displayName || selection.language }
          : null,
      );
      await replaceSlot(kind, selection);
    }
  } finally {
    showStep(null);
  }
}
