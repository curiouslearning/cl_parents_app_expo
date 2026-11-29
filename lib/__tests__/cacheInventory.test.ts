import {
  buildCacheInventoryGroups,
  cacheInventoryIdentity,
  summarizeCacheInventory,
} from '../cacheInventory';
import type { ManifestSlotSelection } from '../manifestSlots';
import type { WebApp } from '../types';

const primary: ManifestSlotSelection = {
  manifestId: 'english-us',
  type: 'language',
  displayName: 'English - US',
  langCode: 'english',
  language: 'English - US',
  delivery: 'remote',
  source: 'PUBLIC',
};

const pilot: ManifestSlotSelection = {
  manifestId: 'pilot-a',
  type: 'other',
  displayName: 'Pilot A',
  langCode: '',
  language: 'Kiswahili',
  delivery: 'remote',
  source: 'CMS',
};

function app(
  appId: number,
  title: string,
  language: string,
  manifestId: string,
  contentSource: 'PUBLIC' | 'CMS',
): WebApp {
  return {
    appId,
    title,
    language,
    manifestId,
    contentSource,
    appUrl: '',
    appIconUrl: '',
    languageInEnglishName: language,
  };
}

test('inventory always exposes stable Primary, Secondary, and Pre-loaded sections', () => {
  const groups = buildCacheInventoryGroups({
    primarySelection: primary,
    primaryApps: [],
    secondarySelection: null,
    secondaryApps: [],
    bundledManifests: [],
    bundledApps: [],
    statusByIdentity: {},
  });
  expect(groups.map((group) => group.title)).toEqual([
    'First language',
    'Second language',
    'On this phone',
  ]);
  for (const group of groups) expect(group.emptyMessage).toBe('Nothing here yet.');
});

test('selected sections retain exact alternate manifest membership and statuses', () => {
  const pilotApp = app(44, 'Pilot-only app', 'Kiswahili', 'pilot-a', 'CMS');
  const identity = cacheInventoryIdentity(pilotApp);
  const groups = buildCacheInventoryGroups({
    primarySelection: primary,
    primaryApps: [app(1, 'English app', 'English - US', 'english-us', 'PUBLIC')],
    secondarySelection: pilot,
    secondaryApps: [pilotApp],
    bundledManifests: [],
    bundledApps: [],
    statusByIdentity: {
      [identity]: 'downloaded',
    },
  });
  expect(groups[1].selectionLabel).toBe('Pilot A');
  expect(groups[1].entries).toHaveLength(1);
  expect(groups[1].entries[0]).toMatchObject({
    appId: 44,
    manifestId: 'pilot-a',
    source: 'CMS',
    availability: 'downloaded',
  });
});

test('pre-loaded membership comes from baked manifest provenance', () => {
  const groups = buildCacheInventoryGroups({
    primarySelection: primary,
    primaryApps: [],
    secondarySelection: null,
    secondaryApps: [],
    bundledManifests: [
      { id: 'english-us', name: 'English - US', type: 'language', source: 'PUBLIC' },
      { id: 'pilot-a', name: 'Pilot A', type: 'other', source: 'CMS' },
    ],
    bundledApps: [
      {
        appId: 1,
        engine: 'ftm',
        langCode: 'english',
        bookSlug: null,
        language: 'English - US',
        title: 'FTM English',
        packIds: ['core', 'lang'],
        manifestId: 'english-us',
        source: 'PUBLIC',
      },
      {
        appId: 44,
        engine: 'ftm',
        langCode: 'swahili',
        bookSlug: null,
        language: 'Kiswahili',
        title: 'Pilot app',
        packIds: ['core', 'pilot'],
        manifestId: 'pilot-a',
        source: 'CMS',
      },
    ],
    statusByIdentity: {},
  });
  expect(groups[2].entries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        appId: 1,
        manifestId: 'english-us',
        manifestName: 'English - US',
        source: 'PUBLIC',
        availability: 'bundled',
      }),
      expect.objectContaining({
        appId: 44,
        manifestId: 'pilot-a',
        manifestName: 'Pilot A',
        source: 'CMS',
        availability: 'bundled',
      }),
    ]),
  );
});

test('summary deduplicates section overlap but preserves same appId from different sources', () => {
  const publicApp = app(1, 'Public app', 'English - US', 'english-us', 'PUBLIC');
  const cmsApp = app(1, 'CMS app', 'English - US', 'pilot-a', 'CMS');
  const publicIdentity = cacheInventoryIdentity(publicApp);
  const cmsIdentity = cacheInventoryIdentity(cmsApp);
  expect(publicIdentity).not.toBe(cmsIdentity);

  const groups = buildCacheInventoryGroups({
    primarySelection: primary,
    primaryApps: [publicApp],
    secondarySelection: pilot,
    secondaryApps: [cmsApp],
    bundledManifests: [
      { id: 'english-us', name: 'English - US', type: 'language', source: 'PUBLIC' },
    ],
    bundledApps: [
      {
        appId: 1,
        engine: 'ftm',
        langCode: 'english',
        bookSlug: null,
        language: 'English - US',
        title: 'Public app',
        packIds: [],
        manifestId: 'english-us',
        source: 'PUBLIC',
      },
    ],
    statusByIdentity: {
      [publicIdentity]: 'downloaded',
      [cmsIdentity]: 'unavailable',
    },
  });

  // PUBLIC app appears in Primary and Pre-loaded but counts once. The CMS
  // app has the same numeric id and counts separately because its provenance differs.
  expect(summarizeCacheInventory(groups)).toEqual({ available: 1, total: 2 });
});

test('same manifest and app ids keep independent source status when icon URLs collide by item key', () => {
  const sharedManifestId = 'ce2b29a5-4317-45ea-9904-2f5fc1622e18';
  const publicApp = {
    ...app(187, '[QA PUBLIC] Word Smash', 'Tinsley Testing', sharedManifestId, 'PUBLIC'),
    appIconUrl: 'https://public.example/static/icons/187.png',
  };
  const cmsApp = {
    ...app(187, '[QA CMS] Word Smash', 'Tinsley Testing', sharedManifestId, 'CMS'),
    appIconUrl: 'https://cms.example/static/icons/187.png',
  };
  const publicSelection = { ...primary, manifestId: sharedManifestId };
  const cmsSelection = { ...pilot, manifestId: sharedManifestId };
  const publicIdentity = cacheInventoryIdentity(publicApp);
  const cmsIdentity = cacheInventoryIdentity(cmsApp);

  const groups = buildCacheInventoryGroups({
    primarySelection: publicSelection,
    primaryApps: [publicApp],
    secondarySelection: cmsSelection,
    secondaryApps: [cmsApp],
    bundledManifests: [],
    bundledApps: [],
    statusByIdentity: {
      [publicIdentity]: 'downloaded',
      [cmsIdentity]: 'unavailable',
    },
  });

  expect(publicIdentity).not.toBe(cmsIdentity);
  expect(groups[0].entries[0]).toMatchObject({
    identity: publicIdentity,
    availability: 'downloaded',
    source: 'PUBLIC',
  });
  expect(groups[1].entries[0]).toMatchObject({
    identity: cmsIdentity,
    availability: 'unavailable',
    source: 'CMS',
  });
  expect(summarizeCacheInventory(groups)).toEqual({ available: 1, total: 2 });
});