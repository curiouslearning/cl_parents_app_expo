import { osSupportsRive } from '../riveSupport';

describe('osSupportsRive', () => {
  it.each([24, 26, 28])('is false on Android API %i, where the library cannot load', (api) => {
    expect(osSupportsRive('android', api)).toBe(false);
  });

  it.each([29, 36, 37])('is true on Android API %i', (api) => {
    expect(osSupportsRive('android', api)).toBe(true);
  });

  it('is true on iOS, whose version is a string, and false on web', () => {
    expect(osSupportsRive('ios', '16.4')).toBe(true);
    expect(osSupportsRive('web', 0)).toBe(false);
  });
});
