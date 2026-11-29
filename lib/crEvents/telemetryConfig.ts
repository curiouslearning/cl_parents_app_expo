// Where usage reporting goes, and the Firebase client config for the STUDY
// builds' reporting project (crparent-cms).
//
// Reporting is split by build type so the two data sets never mix
// (DEVSPEC §15.1):
//
// - MAIN builds (no study variant) report to curious-reader-parent
//   (globallit.org), the project the published app has always used. That is
//   the DEFAULT Firebase app (google-services.json), which also serves
//   Analytics (ad-conversion milestones), Crashlytics and the FB/SKAN path.
//   The published 1.2.0 app still writes its older record format to
//   summary_data / user_sessions_data / user_profiles in that database, so
//   current builds write to summary_v2 / sessions_v2 instead.
// - STUDY builds (World Bank, DEVSPEC §18A) report to crparent-cms through a
//   SECONDARY app named TELEMETRY_APP_NAME, initialised in JS from the values
//   below. Study records may be linked to an enrolment phone number, which is
//   why they are kept in a project nothing else reports to.
//
// The values below are CLIENT identifiers, not secrets (the same values ship
// inside every APK). They come from the Firebase console / `firebase
// apps:sdkconfig` after the Android app registration in crparent-cms. While
// any value is still a placeholder a study build treats reporting as
// unavailable (same gating pattern as the FB SDK placeholder in
// lib/adAttribution.ts), so it never writes anywhere.

import { isStudyBuild } from '../study';

export const TELEMETRY_APP_NAME = 'telemetry';

const PLACEHOLDER = 'PLACEHOLDER';

export const TELEMETRY_FIREBASE_CONFIG = {
  projectId: 'crparent-cms',
  // Android app id from the crparent-cms Firebase app registration
  // (package org.curiouslearningparent.app).
  appId: '1:689488451442:android:b98b93e5476bd6e7ef6feb',
  apiKey: 'AIzaSyA-Mz4NpBgRmSsJojTOr5bqMHJvnCdrFf4',
  messagingSenderId: '689488451442',
  storageBucket: 'crparent-cms.firebasestorage.app',
  // Required by the RN-Firebase initializeApp signature; unused (no RTDB).
  databaseURL: '',
};

/** True once real crparent-cms client config has been filled in above. */
export function isTelemetryConfigured(): boolean {
  return (
    TELEMETRY_FIREBASE_CONFIG.appId !== PLACEHOLDER &&
    TELEMETRY_FIREBASE_CONFIG.apiKey !== PLACEHOLDER
  );
}

/** Where this build's usage records go. */
export interface ReportingTarget {
  /** Firebase project id (for logs and docs; the SDK gets it from the app). */
  projectId: string;
  /** True: the default Firebase app. False: the secondary telemetry app. */
  useDefaultApp: boolean;
  sessionsCollection: string;
  summaryCollection: string;
}

export const MAIN_REPORTING_TARGET: ReportingTarget = {
  projectId: 'curious-reader-parent',
  useDefaultApp: true,
  sessionsCollection: 'sessions_v2',
  summaryCollection: 'summary_v2',
};

export const STUDY_REPORTING_TARGET: ReportingTarget = {
  projectId: TELEMETRY_FIREBASE_CONFIG.projectId,
  useDefaultApp: false,
  sessionsCollection: 'user_sessions_data',
  summaryCollection: 'summary_data',
};

/** Study builds report to crparent-cms; every other build to curious-reader-parent. */
export function getReportingTarget(): ReportingTarget {
  return isStudyBuild() ? STUDY_REPORTING_TARGET : MAIN_REPORTING_TARGET;
}
