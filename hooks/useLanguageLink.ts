// A `?manifests=` link on a phone that is already set up (DEVSPEC §5.4,
// UISPEC S0.8): asks the parent once, then adds the languages that are
// missing. Before onboarding is complete, app/onboarding.tsx installs them.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as Linking from 'expo-linking';
import { useAppContext } from '@/lib/AppContext';
import { t } from '@/lib/i18n';
import {
  REOPENED_LINK_PARAM,
  decideLinkOnSetUpPhone,
  parseDeepLinkManifestIds,
} from '@/lib/deepLinkManifests';
import { runSlotChanges, type SlotChange } from '@/lib/languageChoices';
import type { ManifestSlotSelection } from '@/lib/manifestSlots';
import { isPackDownloadAbortError } from '@/lib/packDownload';

export interface LanguageOffer {
  ids: string[];
  /** The link also carried a coach, whose popup has already been shown. */
  withCoach: boolean;
  /** The language list was asked for again because the last request failed. */
  retried?: boolean;
}

/** The manifest IDs of a link the parent opened; none for a link Android replays. */
export function languageIdsOfLink(url: string): string[] {
  try {
    const { queryParams } = Linking.parse(url);
    return queryParams?.[REOPENED_LINK_PARAM] ? [] : parseDeepLinkManifestIds(queryParams);
  } catch {
    return [];
  }
}

const names = (list: ManifestSlotSelection[]) =>
  list.map((selection) => selection.displayName || selection.language).join(', ');

/** Returns `offer(...)`. Mount once, in the root layout. */
export function useLanguageLink(): (offer: LanguageOffer) => void {
  const {
    isLoading,
    isOnboarded,
    effectiveServerFreeMode,
    primaryManifest,
    secondaryManifest,
    tertiaryManifest,
    availableManifests,
    manifestListing,
    retryManifestListing,
    preloadedManifestChoices,
    useCmsBucket,
    replaceManifestSlot,
    setLanguageInstallStep,
    isManifestSlotReplacementActive,
    languageInstallStep,
  } = useAppContext();
  const [pending, setPending] = useState<LanguageOffer | null>(null);

  // The download starts from a popup button, after this render.
  const replaceRef = useRef(replaceManifestSlot);
  useEffect(() => {
    replaceRef.current = replaceManifestSlot;
  }, [replaceManifestSlot]);

  const add = useCallback(
    async (changes: SlotChange[]) => {
      try {
        await runSlotChanges(
          changes,
          (kind, selection) => replaceRef.current(kind, selection),
          setLanguageInstallStep,
        );
      } catch (error) {
        if (isPackDownloadAbortError(error)) return;
        console.warn('[languageLink] adding languages failed:', error);
        Alert.alert(t('lang.linkFailedTitle'), t('lang.linkFailed'));
      }
    },
    [setLanguageInstallStep],
  );

  useEffect(() => {
    if (!pending || isLoading) return;
    if (!isOnboarded) {
      setPending(null); // onboarding reads the link itself
      return;
    }
    // Languages are being changed in Settings: ask when that is done.
    if (isManifestSlotReplacementActive || languageInstallStep) return;
    const decision = decideLinkOnSetUpPhone({
      ids: pending.ids,
      slots: {
        primary: primaryManifest,
        secondary: secondaryManifest,
        tertiary: tertiaryManifest,
      },
      serverFreeMode: effectiveServerFreeMode,
      listingStatus: manifestListing.status,
      listingSource: manifestListing.source,
      activeSource: useCmsBucket ? 'CMS' : 'PUBLIC',
      listing: availableManifests,
      preloaded: preloadedManifestChoices,
    });
    if (decision.action === 'wait') return;
    // The failed request may be old and the phone connected by now.
    if (decision.action === 'offline' && !effectiveServerFreeMode && !pending.retried) {
      setPending({ ...pending, retried: true });
      retryManifestListing();
      return;
    }
    setPending(null);
    switch (decision.action) {
      case 'have':
        if (!pending.withCoach) Alert.alert(t('lang.linkHaveTitle'));
        return;
      case 'offline':
        Alert.alert(t('common.noInternet'), t('common.connect'));
        return;
      case 'unknown':
        Alert.alert(t('lang.linkFailedTitle'), t('lang.linkUnknown'));
        return;
      case 'add': {
        const { added, removed, changes } = decision.plan;
        const note =
          removed.length > 0
            ? t('lang.linkRemoves', { names: names(removed) })
            : t('lang.downloadBody');
        Alert.alert(t('lang.linkTitle'), `${names(added)}\n\n${note}`, [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.download'),
            style: removed.length > 0 ? 'destructive' : 'default',
            onPress: () => void add(changes),
          },
        ]);
      }
    }
  }, [
    add,
    availableManifests,
    effectiveServerFreeMode,
    isLoading,
    isManifestSlotReplacementActive,
    isOnboarded,
    languageInstallStep,
    manifestListing.source,
    manifestListing.status,
    pending,
    preloadedManifestChoices,
    primaryManifest,
    retryManifestListing,
    secondaryManifest,
    tertiaryManifest,
    useCmsBucket,
  ]);

  return useCallback((offer: LanguageOffer) => {
    if (offer.ids.length > 0) setPending(offer);
  }, []);
}
