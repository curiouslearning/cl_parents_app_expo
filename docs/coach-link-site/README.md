# Coach link landing page

The two files a coach link needs on the public content host
(`crparentcontent.curiouslearning.net`). The link format is in
`../coach-link-format.md`. **Neither file is uploaded yet.**

| File here | Upload as | Content type |
|---|---|---|
| `coach.html` | `coach` (no extension, at the top level of the bucket) | `text/html; charset=utf-8` |
| `assetlinks.template.json` | `.well-known/assetlinks.json` | `application/json` |

Before uploading `assetlinks.json`, replace the placeholder with the
SHA-256 fingerprint of the **app signing key**: Play Console, the Parent App,
Test and release, Setup, App signing. Add a second fingerprint for any
build signed with another key (a locally built preview APK is one).

What each does:

- `coach` is what a browser shows when the link does not open the app. It
  offers "Open Curious Reader" (opens the app if installed, otherwise the
  Play Store) and copies every parameter of the link into the Play Store
  `referrer`, which the app reads on first open after install. It loads
  nothing from anywhere else and records nothing.
- `.well-known/assetlinks.json` lets Android open the app directly when an
  `https://crparentcontent.curiouslearning.net/coach…` link is tapped, with no
  browser in between. The app declares the link in `app.json`
  (`android.intentFilters`, `autoVerify`). Until this file is in place a
  tapped link opens the browser and the page above.

Both sit outside the `static/` prefix the CMS publishes and the `media/`
prefix `npm run public:media:upload` manages, so uploading them is a
deliberate manual step for whoever owns the bucket.

Check after uploading:

```
curl -sI https://crparentcontent.curiouslearning.net/coach | grep -i content-type
curl -s https://crparentcontent.curiouslearning.net/.well-known/assetlinks.json
adb shell pm get-app-links org.curiouslearningparent.app
```
