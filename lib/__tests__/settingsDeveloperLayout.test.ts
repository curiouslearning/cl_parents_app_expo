import fs from 'fs';
import path from 'path';

describe('Developer settings layout', () => {
  const settingsSource = fs.readFileSync(
    path.join(__dirname, '../../app/settings.tsx'),
    'utf8',
  );

  const unlockedDeveloperStart = settingsSource.indexOf('{devUnlocked && (');
  const unlockedDeveloperEnd = settingsSource.indexOf(
    '{/* Developer PIN unlock modal',
    unlockedDeveloperStart,
  );
  const unlockedDeveloperRender = settingsSource.slice(
    unlockedDeveloperStart,
    unlockedDeveloperEnd,
  );

  const subsectionHeading = (label: string) =>
    new RegExp(
      `<Text style=\\{\\[styles\\.devSubsectionTitle, \\{ marginTop: 16 \\}\\]\\}>\\s*${label}\\s*</Text>`,
    );

  const subsection = (label: string, nextLabel?: string) => {
    const startMatch = subsectionHeading(label).exec(unlockedDeveloperRender);
    expect(startMatch).not.toBeNull();

    const start = startMatch!.index + startMatch![0].length;
    if (!nextLabel) return unlockedDeveloperRender.slice(start);

    const remainder = unlockedDeveloperRender.slice(start);
    const endMatch = subsectionHeading(nextLabel).exec(remainder);
    expect(endMatch).not.toBeNull();
    return remainder.slice(0, endMatch!.index);
  };

  const expectBoundaries = (
    label: string,
    nextLabel: string | undefined,
    firstControl: string,
    lastControl: string,
  ) => {
    const source = subsection(label, nextLabel);
    const first = source.indexOf(firstControl);
    const last = source.indexOf(lastControl);

    expect(first).toBeGreaterThanOrEqual(0);
    expect(last).toBeGreaterThanOrEqual(first);
  };

  const developerSubsections = [
    {
      label: 'Debug',
      firstControl: '>Simulate Content HTTP 429</Text>',
      lastControl: '>Block Outside Traffic</Text>',
    },
    {
      label: 'Replacement Recovery \\(QA\\)',
      firstControl: '>Simulate Storage Full</Text>',
      lastControl: 'testID="manifest-slots-raw"',
    },
    {
      label: 'Install Attribution',
      firstControl: '>Install source</Text>',
      lastControl: 'describeCampaign(installReferrer)',
    },
    {
      label: 'Crash Reporting',
      firstControl: 'testID="crash-test-nonfatal"',
      lastControl: 'testID="crash-test-fatal"',
    },
    {
      label: 'WebView',
      firstControl: 'Remote (non-offline) game plays go through the WebView',
      lastControl: 'testID="clear-webview-cache"',
    },
    {
      label: 'Ad Conversion Milestones',
      firstControl: 'MILESTONE_DEFS.map',
      lastControl: 'Reset fired milestones (QA)',
    },
    {
      label: 'Data Pipeline',
      firstControl: '>Reporting</Text>',
      lastControl: 'pipelineRecent.map',
    },
    {
      label: 'App Log',
      firstControl: 'onPress={handleToggleAppLog}',
      lastControl: 'onPress={handleClearAppLog}',
    },
  ];

  test('keeps the top-level Developer controls in order above Debug', () => {
    expect(unlockedDeveloperRender.match(/>Server-Free<\/Text>/g)).toHaveLength(1);
    expect(unlockedDeveloperRender.match(/>Content Bucket<\/Text>/g)).toHaveLength(1);
    expect(
      unlockedDeveloperRender.match(/>Alternate Manifests<\/Text>/g),
    ).toHaveLength(1);

    const serverFreeControl = unlockedDeveloperRender.indexOf(
      '>Server-Free</Text>',
    );
    const contentBucketControl = unlockedDeveloperRender.indexOf(
      '>Content Bucket</Text>',
    );
    const alternateManifestsControl = unlockedDeveloperRender.indexOf(
      '>Alternate Manifests</Text>',
    );
    const debugHeading = unlockedDeveloperRender.indexOf('>Debug</Text>');

    expect(serverFreeControl).toBeGreaterThanOrEqual(0);
    expect(contentBucketControl).toBeGreaterThan(serverFreeControl);
    expect(alternateManifestsControl).toBeGreaterThan(contentBucketControl);
    expect(debugHeading).toBeGreaterThan(alternateManifestsControl);
  });

  test('renders the HTTP 429 control once at the start of Debug with its wiring intact', () => {
    expect(unlockedDeveloperStart).toBeGreaterThanOrEqual(0);
    expect(unlockedDeveloperEnd).toBeGreaterThan(unlockedDeveloperStart);

    expect(
      unlockedDeveloperRender.match(/>Simulate Content HTTP 429</g),
    ).toHaveLength(1);

    const debugHeading = unlockedDeveloperRender.indexOf('>Debug</Text>');
    const content429Control = unlockedDeveloperRender.indexOf(
      '>Simulate Content HTTP 429</Text>',
    );
    const establishedDebugControl = unlockedDeveloperRender.indexOf(
      '>Data Sync Debug</Text>',
    );

    expect(debugHeading).toBeGreaterThanOrEqual(0);
    expect(content429Control).toBeGreaterThan(debugHeading);
    expect(establishedDebugControl).toBeGreaterThan(content429Control);

    const content429Switch = unlockedDeveloperRender.match(
      /<Switch\s+value=\{content429Armed\}\s+onValueChange=\{handleToggleContent429\}[\s\S]*?testID="simulate-content-429-toggle"\s*\/>/g,
    );
    expect(content429Switch).toHaveLength(1);
  });

  test('keeps every Developer subsection between its established boundary controls', () => {
    developerSubsections.forEach((definition, index) => {
      expectBoundaries(
        definition.label,
        developerSubsections[index + 1]?.label,
        definition.firstControl,
        definition.lastControl,
      );
    });
  });

  test('renders each established Developer subsection heading exactly once', () => {
    for (const { label } of developerSubsections) {
      const matches = unlockedDeveloperRender.match(
        new RegExp(subsectionHeading(label).source, 'g'),
      );
      expect(matches).toHaveLength(1);
    }
  });

  test('does not duplicate high-risk Developer QA controls', () => {
    const uniqueQaControls = [
      'testID="simulate-content-429-toggle"',
      'testID="simulate-disk-full-toggle"',
      'testID="disarm-checkpoint"',
      'testID="crash-test-nonfatal"',
      'testID="crash-test-fatal"',
      'testID="clear-webview-cache"',
      'Reset fired milestones (QA)',
    ];

    for (const control of uniqueQaControls) {
      expect(unlockedDeveloperRender.split(control)).toHaveLength(2);
    }
  });
});
