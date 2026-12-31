// Makes a coach link act once (DEVSPEC §7D.6, issue #26).
//
// Android keeps the link that started the app with the app's task. When it
// closes the app in the background and the parent comes back, the activity is
// created again with that same link, so the app would treat it as a new tap:
// a coach the parent had removed came back, and a parent who had tapped a
// different coach's link got the old coach.
//
// Two changes to the generated MainActivity:
//   onCreate     when the activity is restored, or opened from Recents, an old
//                coach link is dropped. The languages a link names (§5.4) are
//                kept, without the coach, because they must still finish an
//                onboarding that was cut short. `cr_reopened=1` tells the app
//                not to offer them again on a phone that is already set up.
//                A link with neither is left alone.
//   onNewIntent  a newer link replaces the old one, so Linking.getInitialURL()
//                returns the link that was tapped last.
const { withMainActivity } = require('expo/config-plugins');

const MARKER = '// cr-launch-link-once';
const ON_CREATE = 'super.onCreate(null)';
const COMPONENT_NAME = /\n  \/\*\*\n(?:   \*[^\n]*\n)+  override fun getMainComponentName\(\)/;

const DROP_OLD_LINK = `${MARKER}
    val reopened = savedInstanceState != null ||
        (intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
    if (reopened) {
      val languages = linkLanguages(intent.data)
      if (languages != null) {
        intent = android.content.Intent(
            android.content.Intent.ACTION_VIEW,
            android.net.Uri.parse("curiouslearningparent://coach?manifests=" + languages + "&cr_reopened=1"))
      } else if (isCoachLink(intent.data)) {
        intent = android.content.Intent(android.content.Intent.ACTION_MAIN)
      }
    }
    `;

const METHODS = `
  override fun onNewIntent(intent: android.content.Intent) {
    if (intent.data != null) setIntent(intent)
    super.onNewIntent(intent)
  }

  /** The \`manifests\` value of a link, still encoded, or null (lib/deepLinkManifests.ts). */
  private fun linkLanguages(link: android.net.Uri?): String? =
      Regex("^[^#]*[?&]manifests=([^&#]+)").find(link?.toString().orEmpty())?.groupValues?.get(1)

  /**
   * \`https://<host>/coach\`, \`<scheme>://coach\` or \`<scheme>:///coach\` with a coach id
   * (lib/litCoach.ts). Without an id it is a language link (lib/deepLinkManifests.ts).
   */
  private fun isCoachLink(link: android.net.Uri?): Boolean {
    if (link == null) return false
    if (!Regex("[?#&]c=", RegexOption.IGNORE_CASE).containsMatchIn(link.toString())) return false
    val path = link.path.orEmpty().trim('/')
    return path.equals("coach", ignoreCase = true) ||
        (path.isEmpty() && link.host.equals("coach", ignoreCase = true))
  }
`;

/** The generated Kotlin source with both changes; unchanged when already applied. */
function addLaunchLinkOnce(source) {
  // Prebuild on Windows can leave CRLF line endings.
  const text = source.replace(/\r\n/g, '\n');
  if (text.includes(MARKER)) return text;
  if (!text.includes(ON_CREATE) || !COMPONENT_NAME.test(text) || /fun onNewIntent\(/.test(text)) {
    throw new Error('withLaunchLinkOnce: MainActivity.kt has changed shape; update the plugin.');
  }
  return text
    .replace(ON_CREATE, () => DROP_OLD_LINK + ON_CREATE)
    .replace(COMPONENT_NAME, (found) => METHODS + found);
}

module.exports = function withLaunchLinkOnce(config) {
  return withMainActivity(config, (mod) => {
    mod.modResults.contents = addLaunchLinkOnce(mod.modResults.contents);
    return mod;
  });
};
module.exports.addLaunchLinkOnce = addLaunchLinkOnce;
