import { __setStudyVariantForTests } from '../../study';
import {
  getReportingTarget,
  MAIN_REPORTING_TARGET,
  STUDY_REPORTING_TARGET,
} from '../telemetryConfig';

// The split that keeps study data (which may be linked to an enrolment phone
// number) apart from the main app's data: DEVSPEC §15.1.
describe('getReportingTarget', () => {
  afterEach(() => __setStudyVariantForTests(undefined));

  it('sends a main build to curious-reader-parent, v2 collections, default app', () => {
    __setStudyVariantForTests(null);
    expect(getReportingTarget()).toEqual({
      projectId: 'curious-reader-parent',
      useDefaultApp: true,
      sessionsCollection: 'sessions_v2',
      summaryCollection: 'summary_v2',
    });
  });

  it('sends a study build to crparent-cms, original collections, secondary app', () => {
    __setStudyVariantForTests({
      lang: 'hausa',
      package: 'org.curiouslearningparent.study.hausa',
      appName: 'Curious Reader - Hausa',
      manifest: 'x',
      country: 'NG',
      dialCode: '+234',
      bcp47: 'ha',
      studyId: 's',
    });
    expect(getReportingTarget()).toEqual({
      projectId: 'crparent-cms',
      useDefaultApp: false,
      sessionsCollection: 'user_sessions_data',
      summaryCollection: 'summary_data',
    });
  });

  it('never shares a project or a collection between the two', () => {
    expect(MAIN_REPORTING_TARGET.projectId).not.toBe(STUDY_REPORTING_TARGET.projectId);
    expect(MAIN_REPORTING_TARGET.sessionsCollection).not.toBe(STUDY_REPORTING_TARGET.sessionsCollection);
    expect(MAIN_REPORTING_TARGET.summaryCollection).not.toBe(STUDY_REPORTING_TARGET.summaryCollection);
  });
});
