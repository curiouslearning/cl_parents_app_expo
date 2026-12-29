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
//                coach link is dropped. Other links are kept: a language link
//                (§5.4) must still finish an onboarding that was cut short. Its
//                https form shares the /coach path, so the coach id (`c`)
//                is what tells the two apart.
//   onNewIntent  a newer link replaces the old one, so Linking.getInitialURL()
//                returns the link that was tapped last.
const { withMainActivity } = require('expo/config-plugins');

const MARKER = '// cr-launch-link-once';
const ON_CREATE = 'super.onCreate(null)';
const COMPONENT_NAME = /\n  \/\*\*\n(?:   \*[^\n]*\n)+  override fun getMainComponentName\(\)/;

const DROP_OLD_LINK = `${MARKER}
    val reopened = savedInstanceState != null ||
        (intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
    if (reopened && isCoachLink(intent.data)) {
      intent = android.content.Intent(android.content.Intent.ACTION_MAIN)
    }
    `;

const METHODS = `
  override fun onNewIntent(intent: android.content.Intent) {
    if (intent.data != null) setIntent(intent)
    super.onNewIntent(intent)
  }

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
