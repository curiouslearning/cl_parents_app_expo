import { readFileSync } from 'fs';
import { join } from 'path';

// DEVSPEC §7D.6 (issue #26): a coach link acts once. The plugin edits the
// MainActivity that prebuild generates; what the edit does on a phone is
// checked by hand (TESTSPEC §10.30).
const root = join(__dirname, '..', '..');
const { addLaunchLinkOnce } = jest.requireActual<{
  addLaunchLinkOnce: (source: string) => string;
}>('../../plugins/withLaunchLinkOnce.js');

const GENERATED = `class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    SplashScreenManager.registerOnActivity(this)
    super.onCreate(null)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"
}
`;

describe('withLaunchLinkOnce', () => {
  const edited = addLaunchLinkOnce(GENERATED);

  it('drops an old coach link before React Native reads the intent', () => {
    const drop = edited.indexOf('if (reopened && isCoachLink(intent.data))');
    expect(drop).toBeGreaterThan(0);
    expect(drop).toBeLessThan(edited.indexOf('super.onCreate(null)'));
    expect(edited).toContain('savedInstanceState != null');
    expect(edited).toContain('FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY');
  });

  it('tells a coach link from a language link on the same path by the coach id', () => {
    const source = /Regex\("([^"]+)", RegexOption\.IGNORE_CASE\)/.exec(edited)?.[1];
    expect(source).toBeDefined();
    const hasCoachId = (link: string) => new RegExp(source!, 'i').test(link);
    const page = 'https://crparentcontent.curiouslearning.net/coach';
    expect(hasCoachId(`${page}?c=ng-0417&l=hausa#n=Amina&p=%2B2348012345678`)).toBe(true);
    expect(hasCoachId(`${page}?l=hausa&C=ng-0417`)).toBe(true);
    expect(hasCoachId(`${page}#n=Amina&c=ng-0417`)).toBe(true);
    expect(hasCoachId('curiouslearningparent://coach?c=ng-0417')).toBe(true);
    expect(hasCoachId(`${page}?manifests=a,b,c`)).toBe(false);
    expect(hasCoachId(`${page}?manifests=abc=&utm_campaign=kano`)).toBe(false);
  });

  it('keeps the newest link as the one that opened the app', () => {
    expect(edited).toContain('if (intent.data != null) setIntent(intent)');
    expect(edited).toContain('super.onNewIntent(intent)');
  });

  it('gives the same result when applied twice and with Windows line endings', () => {
    expect(addLaunchLinkOnce(edited)).toBe(edited);
    expect(addLaunchLinkOnce(GENERATED.replace(/\n/g, '\r\n'))).toBe(edited);
  });

  it('stops the build when the generated file has changed shape', () => {
    expect(() => addLaunchLinkOnce('class MainActivity')).toThrow('withLaunchLinkOnce');
    expect(() =>
      addLaunchLinkOnce(GENERATED.replace('super.onCreate(null)', 'super.onCreate(savedInstanceState)')),
    ).toThrow('withLaunchLinkOnce');
  });

  it('is listed in app.json', () => {
    const { expo } = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
    expect(expo.plugins).toContain('./plugins/withLaunchLinkOnce.js');
  });
});
