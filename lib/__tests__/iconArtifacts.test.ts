import {
  iconArtifactFor,
  iconArtifactSignature,
  requiredIconArtifactFor,
} from '../iconArtifacts';

describe('manifest icon artifacts', () => {
  it('normalizes the required immutable descriptor', () => {
    const artifact = iconArtifactFor({
      appIconUrl: 'https://old.example/ignored.png',
      iconArtifact: {
        identity: 'icon-v4',
        url: '/static/icons/game.png',
        size: 1234,
        md5: 'ABCDEF',
      },
    });

    expect(artifact).toEqual({
      identity: 'icon-v4',
      url: '/static/icons/game.png',
      size: 1234,
      md5: 'ABCDEF',
    });
    expect(
      iconArtifactSignature({
        iconArtifact: artifact!,
      }),
    ).toBe('icon-v4:1234:abcdef:');
  });

  it('derives a host-independent identity for transitional manifests', () => {
    const publicIcon = iconArtifactSignature({
      appIconUrl: 'https://public.example/static/icons/app.png',
      appIconSize: 42,
      appIconMd5: 'A1',
    });
    const cmsIcon = iconArtifactSignature({
      appIconUrl: 'https://cms.example/static/icons/app.png',
      appIconSize: 42,
      appIconMd5: 'a1',
    });

    expect(publicIcon).toBe(cmsIcon);
    expect(publicIcon).toContain('/static/icons/app.png');
  });

  it('changes identity when icon bytes or publisher identity changes', () => {
    const base = {
      appIconUrl: '/static/icons/app.png',
      appIconSize: 42,
      appIconMd5: 'one',
    };
    expect(iconArtifactSignature(base)).not.toBe(
      iconArtifactSignature({ ...base, appIconMd5: 'two' }),
    );
    expect(iconArtifactSignature(base)).not.toBe(
      iconArtifactSignature({ ...base, appIconIdentity: 'replacement' }),
    );
  });

  it('does not promote a legacy URL-only icon into required content', () => {
    const legacy = { appIconUrl: '/static/icons/legacy.png' };
    expect(iconArtifactFor(legacy)).not.toBeNull();
    expect(requiredIconArtifactFor(legacy)).toBeNull();
    expect(iconArtifactSignature(legacy)).toBe('');
  });
});