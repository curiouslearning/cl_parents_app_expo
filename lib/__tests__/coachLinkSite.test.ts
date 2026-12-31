import { readFileSync } from 'fs';
import { join } from 'path';
import { runInNewContext } from 'vm';
import { parseDeepLinkManifestIds } from '../deepLinkManifests';
import { parseReferrerParams } from '../installReferrer';
import { COACH_LINK_HOST, COACH_LINK_PATH, COACH_LINK_SCHEME, coachLinkFromParams, parseCoachLink } from '../litCoach';

// lib/installReferrer imports the native module; only its parser is used here.
jest.mock('../../modules/installed-app', () => ({}));

// DEVSPEC §7D.6 (issue #61): the app, the landing page and the app-link file
// must name the same package, address and scheme, or a link opens a browser or
// the wrong app.
const root = join(__dirname, '..', '..');
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');
const { expo } = JSON.parse(read('app.json'));
const PACKAGE = 'org.curiouslearning.parent';

/** Runs the landing page's own script and returns what its two links point at. */
function openPage(search: string, hash: string, userAgent = 'Mozilla/5.0 (Linux; Android 16)') {
  const script = /<script>([\s\S]*?)<\/script>/.exec(read('docs', 'coach-link-site', 'coach.html'))![1];
  const elements: Record<string, { className: string; href: string }> = {};
  for (const id of ['android', 'other', 'open', 'store', 'coach-intro', 'coach-help', 'language-intro']) {
    elements[id] = { className: 'hidden', href: '#' };
  }
  runInNewContext(script, {
    location: { search, hash },
    navigator: { userAgent },
    document: { getElementById: (id: string) => elements[id] },
  });
  return elements;
}

/** The link the app receives from an `intent://` link. */
function linkInIntent(href: string): string {
  return href.replace(/^intent:/, `${/;scheme=([^;]+);/.exec(href.replace('#Intent;', ';'))![1]}:`).split('#Intent;')[0];
}

describe('coach link host files', () => {
  it('app.json claims the coach address for the 2.0 package', () => {
    expect(expo.android.package).toBe(PACKAGE);
    expect(expo.scheme).toBe(COACH_LINK_SCHEME);
    expect(expo.android.intentFilters).toEqual([
      {
        action: 'VIEW',
        autoVerify: true,
        data: [{ scheme: 'https', host: COACH_LINK_HOST, pathPrefix: COACH_LINK_PATH }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ]);
  });

  it('the app-link file names the same package and only real or placeholder fingerprints', () => {
    const statements = JSON.parse(read('docs', 'coach-link-site', 'assetlinks.template.json'));
    expect(statements).toHaveLength(1);
    expect(statements[0].relation).toEqual(['delegate_permission/common.handle_all_urls']);
    expect(statements[0].target.namespace).toBe('android_app');
    expect(statements[0].target.package_name).toBe(PACKAGE);
    const prints: string[] = statements[0].target.sha256_cert_fingerprints;
    expect(prints.length).toBeGreaterThan(0);
    for (const print of prints) {
      expect(print).toMatch(/^(([0-9A-F]{2}:){31}[0-9A-F]{2}|REPLACE_WITH_[A-Z0-9_]+)$/);
      // The Android debug key is public: anyone can sign an app with it.
      expect(print).not.toMatch(/^FA:C6:17:45:DC:09:03:78/);
    }
  });

  it('the page opens a coach link in the 2.0 package, or its Play Store listing', () => {
    const page = openPage('?c=ng-0417&l=hausa&utm_campaign=kano', '#n=Amina%20Bello&p=%2B2348012345678');
    const coach = { id: 'ng-0417', name: 'Amina Bello', phone: '+2348012345678' };
    expect(page.android.className).toBe('');
    expect(page.other.className).toBe('hidden');

    expect(page.open.href).toContain(`;package=${PACKAGE};`);
    expect(parseCoachLink(linkInIntent(page.open.href))?.coach).toEqual(coach);

    const store = new URL(page.store.href);
    expect(store.origin + store.pathname).toBe('https://play.google.com/store/apps/details');
    expect(store.searchParams.get('id')).toBe(PACKAGE);
    expect(coachLinkFromParams(parseReferrerParams(store.searchParams.get('referrer')!))).toEqual({
      coach,
      language: 'hausa',
      campaign: 'kano',
    });
    expect(page.open.href).toContain(`S.browser_fallback_url=${encodeURIComponent(page.store.href)};end`);
  });

  it('the page passes a language link to the 2.0 package', () => {
    const link = linkInIntent(openPage('?manifests=id-1,id-2,id-3', '').open.href);
    expect(link.startsWith(`${COACH_LINK_SCHEME}://coach?`)).toBe(true);
    const manifests = new URL(link).searchParams.get('manifests');
    expect(parseDeepLinkManifestIds({ manifests })).toEqual(['id-1', 'id-2', 'id-3']);
    expect(parseCoachLink(link)).toBeNull();
  });

  it.each([1, 2, 3])('the Play Store referrer carries %i language(s) (issue #89)', (count) => {
    const ids = ['id-1', 'id-2', 'id-3'].slice(0, count);
    const page = openPage(`?manifests=${ids.join(',')}`, '');
    const params = parseReferrerParams(new URL(page.store.href).searchParams.get('referrer')!);
    expect(parseDeepLinkManifestIds(params)).toEqual(ids);
    expect(coachLinkFromParams(params)).toBeNull();
    expect(params.utm_medium).toBe('language_link');
    expect(page['language-intro'].className).toBe('');
    expect(page['coach-intro'].className).toBe('hidden');
  });

  it('a coach link with languages carries both to the Play Store', () => {
    const page = openPage('?c=ng-0417&manifests=id-1%2Cid-2', '#n=Amina&p=%2B2348012345678');
    const params = parseReferrerParams(new URL(page.store.href).searchParams.get('referrer')!);
    expect(parseDeepLinkManifestIds(params)).toEqual(['id-1', 'id-2']);
    expect(coachLinkFromParams(params)?.coach.id).toBe('ng-0417');
    expect(params.utm_medium).toBe('coach_link');
    expect(page['coach-intro'].className).toBe('');
  });

  it('the page offers no app link on another kind of phone', () => {
    const page = openPage('?c=ng-0417', '', 'Mozilla/5.0 (iPhone)');
    expect(page.other.className).toBe('');
    expect(page.android.className).toBe('hidden');
    expect(page.open.href).toBe('#');
  });
});
