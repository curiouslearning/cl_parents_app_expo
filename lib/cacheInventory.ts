import type { BundledApp, BundledManifestMeta } from './bundledContent';
import type { ManifestSlotSelection } from './manifestSlots';
import type { WebApp } from './types';
import { t } from './i18n';

export type CacheAvailability = 'downloaded' | 'bundled' | 'unavailable';

export interface CacheInventoryEntry {
  identity: string;
  appId: number;
  title: string;
  language: string;
  manifestId: string;
  manifestName: string;
  source: 'PUBLIC' | 'CMS' | 'UNKNOWN';
  availability: CacheAvailability;
}

export interface CacheInventoryGroup {
  kind: 'primary' | 'secondary' | 'tertiary' | 'preloaded';
  title: string; // localised group label (lib/i18n)
  selectionLabel: string | null;
  entries: CacheInventoryEntry[];
  emptyMessage: string;
}

type InventoryStatusMap = Readonly<Record<string, CacheAvailability>>;

export function cacheInventoryIdentity(input: {
  appId: number;
  manifestId?: string | null;
  source?: 'PUBLIC' | 'CMS' | null;
  contentSource?: 'PUBLIC' | 'CMS' | null;
}): string {
  return `${input.source ?? input.contentSource ?? 'UNKNOWN'}:${input.manifestId ?? ''}:${input.appId}`;
}

function selectedEntries(
  selection: ManifestSlotSelection | null,
  apps: WebApp[],
  statusByIdentity: InventoryStatusMap,
): CacheInventoryEntry[] {
  if (!selection) return [];
  return apps.map((app) => {
    const identity = cacheInventoryIdentity({
      appId: app.appId,
      manifestId: app.manifestId || selection.manifestId,
      source: app.contentSource,
    });
    return {
      identity,
      appId: app.appId,
      title: app.title,
      language: app.language,
      manifestId: app.manifestId || selection.manifestId,
      manifestName: selection.displayName,
      source: app.contentSource ?? 'UNKNOWN',
      availability: statusByIdentity[identity] ?? 'unavailable',
    };
  });
}

function preloadedEntries(
  manifests: BundledManifestMeta[],
  apps: BundledApp[],
): CacheInventoryEntry[] {
  const manifestNames = new Map(manifests.map((manifest) => [
    `${manifest.source}:${manifest.id}`,
    manifest.name,
  ]));
  return apps.map((app) => {
    const manifestId = app.manifestId ?? '';
    const source = app.source ?? 'UNKNOWN';
    return {
      identity: cacheInventoryIdentity({
        appId: app.appId,
        manifestId,
        source: app.source,
      }),
      appId: app.appId,
      title: app.title,
      language: app.language,
      manifestId,
      manifestName:
        manifestNames.get(`${source}:${manifestId}`) ??
        app.language ??
        manifestId ??
        'Unknown manifest',
      source,
      availability: 'bundled',
    };
  });
}

/** Build the three stable cache sections from exact slot and APK provenance. */
export function buildCacheInventoryGroups({
  primarySelection,
  primaryApps,
  secondarySelection,
  secondaryApps,
  tertiarySelection = null,
  tertiaryApps = [],
  bundledManifests,
  bundledApps,
  statusByIdentity,
}: {
  primarySelection: ManifestSlotSelection | null;
  primaryApps: WebApp[];
  secondarySelection: ManifestSlotSelection | null;
  secondaryApps: WebApp[];
  /** The third language (DEVSPEC §14.1); its section is shown only when set. */
  tertiarySelection?: ManifestSlotSelection | null;
  tertiaryApps?: WebApp[];
  bundledManifests: BundledManifestMeta[];
  bundledApps: BundledApp[];
  statusByIdentity: InventoryStatusMap;
}): CacheInventoryGroup[] {
  return [
    {
      kind: 'primary',
      title: t('settings.primary'),
      selectionLabel: primarySelection?.displayName ?? null,
      entries: selectedEntries(primarySelection, primaryApps, statusByIdentity),
      emptyMessage: t('settings.nothing'),
    },
    {
      kind: 'secondary',
      title: t('settings.secondary'),
      selectionLabel: secondarySelection?.displayName ?? null,
      entries: selectedEntries(secondarySelection, secondaryApps, statusByIdentity),
      emptyMessage: t('settings.nothing'),
    },
    ...(tertiarySelection
      ? [
          {
            kind: 'tertiary' as const,
            title: t('settings.tertiary'),
            selectionLabel: tertiarySelection.displayName,
            entries: selectedEntries(tertiarySelection, tertiaryApps, statusByIdentity),
            emptyMessage: t('settings.nothing'),
          },
        ]
      : []),
    {
      kind: 'preloaded',
      title: t('settings.preloaded'),
      selectionLabel:
        bundledManifests.length > 0
          ? bundledManifests.map((manifest) => manifest.name).join(', ')
          : null,
      entries: preloadedEntries(bundledManifests, bundledApps),
      emptyMessage: t('settings.nothing'),
    },
  ];
}

const availabilityRank: Record<CacheAvailability, number> = {
  unavailable: 0,
  bundled: 1,
  downloaded: 2,
};

/**
 * Deduplicate rows shared between selected slots and the baked inventory while
 * retaining the strongest availability state for the summary count.
 */
export function summarizeCacheInventory(groups: CacheInventoryGroup[]): {
  available: number;
  total: number;
} {
  const unique = new Map<string, CacheAvailability>();
  for (const group of groups) {
    for (const entry of group.entries) {
      const current = unique.get(entry.identity);
      if (!current || availabilityRank[entry.availability] > availabilityRank[current]) {
        unique.set(entry.identity, entry.availability);
      }
    }
  }
  return {
    available: [...unique.values()].filter((state) => state !== 'unavailable').length,
    total: unique.size,
  };
}