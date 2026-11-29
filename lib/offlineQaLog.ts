export const OFFLINE_QA_LOG_TAG = '[OfflineQA]';

/**
 * Emits only known local content paths to ReactNativeJS/logcat. Remote URLs are
 * deliberately excluded so credentials or signed query strings cannot leak.
 */
export function logOfflineQaLoadEnd(appId: string, uri: string | undefined): void {
  if (
    !uri?.startsWith('file://') ||
    (!uri.startsWith('file:///android_asset/cr-bundled/') &&
      !uri.includes('/cr-offline/'))
  ) {
    return;
  }
  console.log(
    `${OFFLINE_QA_LOG_TAG} event=local-load-end ${JSON.stringify({ appId, uri })}`,
  );
}