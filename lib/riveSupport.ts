/**
 * Lowest Android API level on which the Rive native library loads.
 *
 * The 64-bit librive-android.so uses ELF thread-local storage, which the
 * Android linker supports from Android 10 (API 29). On older versions loading
 * it throws UnsatisfiedLinkError. A try/catch around require() cannot contain
 * that: Metro reports an error thrown while a module loads as fatal, which
 * closes a release build. So the module must not be loaded there at all.
 */
export const RIVE_MIN_ANDROID_API = 29;

/** Whether this OS version can load Rive. `version` is `Platform.Version`. */
export function osSupportsRive(os: string, version: string | number): boolean {
  if (os === 'web') return false;
  if (os === 'android') return Number(version) >= RIVE_MIN_ANDROID_API;
  return true;
}
