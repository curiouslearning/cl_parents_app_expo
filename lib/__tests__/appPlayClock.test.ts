/** Per-app play time: in focus, in the foreground, for whoever opened it (DEVSPEC §7.2). */
import { readFileSync } from 'fs';
import { join } from 'path';
import { createAppPlayClock, type AppPlay } from '../appPlayClock';

const FTM_A: AppPlay = { appId: 1, title: 'Feed The Monster', forParent: false, childId: 'child-a' };
const BOOK_B: AppPlay = { appId: 2, title: 'The Lost Doll', forParent: false, childId: 'child-b' };
const PARENT_APP: AppPlay = { appId: 3, title: 'Parent app', forParent: true, childId: 'parent' };

function setup() {
  const log: [string | null, number, number][] = [];
  const clock = createAppPlayClock((play, seconds) => log.push([play.childId, play.appId, seconds]));
  return { clock, log };
}
const wait = (seconds: number) => jest.advanceTimersByTime(seconds * 1000);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('createAppPlayClock', () => {
  it('records the time since the last tick, then stops with the game', () => {
    const { clock, log } = setup();
    const stop = clock.start(FTM_A);
    wait(10);
    clock.flush();
    wait(4);
    stop();
    wait(60);
    clock.flush();
    expect(log).toEqual([['child-a', 1, 10], ['child-a', 1, 4]]);
  });

  it('adds nothing in the background, even when a tick fires there', () => {
    const { clock, log } = setup();
    clock.start(FTM_A);
    wait(5);
    clock.pause();
    wait(300);
    clock.flush();
    clock.resume();
    wait(7);
    clock.flush();
    expect(log).toEqual([['child-a', 1, 5], ['child-a', 1, 7]]);
  });

  it('adds nothing after a return that closes the game', () => {
    const { clock, log } = setup();
    const stop = clock.start(FTM_A);
    wait(5);
    clock.pause();
    wait(300);
    clock.resume();
    stop();
    wait(60);
    clock.flush();
    expect(log).toEqual([['child-a', 1, 5]]);
  });

  it('does not start in the background', () => {
    const { clock, log } = setup();
    clock.pause();
    clock.start(FTM_A);
    wait(60);
    clock.flush();
    clock.resume();
    wait(3);
    clock.flush();
    expect(log).toEqual([['child-a', 1, 3]]);
  });

  it('keeps each game with whoever opened it, the parent included', () => {
    const { clock, log } = setup();
    const stopA = clock.start(FTM_A);
    wait(6);
    const stopB = clock.start(BOOK_B);
    stopA(); // late: must not stop the second game
    wait(8);
    stopB();
    const stopParent = clock.start(PARENT_APP);
    wait(9);
    stopParent();
    expect(log).toEqual([['child-a', 1, 6], ['child-b', 2, 8], ['parent', 3, 9]]);
  });
});

// The screens have no render tests; these keep the wiring that the clock needs.
describe('leaving a game', () => {
  const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8');

  it('the return from the background closes the game instead of covering it', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("router.dismissTo('/')");
    expect(layout).not.toContain("router.navigate('/')");
  });

  it('the page and its clock exist only while the player is in focus', () => {
    const player = read('app/webview.tsx');
    expect(player).toContain('!orientationReady || !isFocused ?');
    expect(player).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \(appPlay \? startAppPlay\(appPlay\)/);
  });
});
