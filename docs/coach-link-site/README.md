# Coach link landing page

The two files a coach link needs on the public content host
(`crparentcontent.curiouslearning.net`, served by Cloudflare). The link format
is in `../coach-link-format.md`. **Neither file is uploaded yet** (issue #61).

| File here | Upload as | Content type |
|---|---|---|
| `coach.html` | `coach` (no extension, at the top level of the bucket) | `text/html; charset=utf-8` |
| `assetlinks.template.json` | `.well-known/assetlinks.json` | `application/json` |

`lib/__tests__/coachLinkSite.test.ts` checks that both files, `app.json` and
`lib/litCoach.ts` name the same package, address and scheme.

## What each does

- `coach` is what a browser shows when a coach link, or a link with languages
  only (`?manifests=`), does not open the app. It
  offers "Open Curious Reader" (opens the 2.0 app if installed, otherwise its
  Play Store listing) and copies every parameter of the link into the Play
  Store `referrer`, which the app reads on first open after install. Its link
  names the 2.0 package, so it never opens 1.2.0. It loads nothing from
  anywhere else and records nothing.
- `.well-known/assetlinks.json` lets Android open the app directly when an
  `https://crparentcontent.curiouslearning.net/coach…` link is tapped, with no
  browser in between. The app declares the link in `app.json`
  (`android.intentFilters`, `autoVerify`). Until this file is in place a
  tapped link opens the browser and the page above.

## Before uploading

1. **The address is agreed.** The landing page may instead be hosted beside
   the standalone APKs (#69). If it gets another address, change `app.json`
   (`intentFilters`), `COACH_LINK_HOST` in `lib/litCoach.ts` and the documents
   that name it before the first 2.0 release: the address is built into the
   app. `assetlinks.json` always goes on the same host as the page.
2. **The fingerprints are complete** in `assetlinks.json`:
   - Replace the placeholder with the SHA-256 of the **app signing key** of
     the 2.0 listing (#59): Play Console, the Parent App, Test and release,
     Setup, App signing. Phones that install from the Play Store need it.
   - Keep the second one. It is the EAS signing key of
     `org.curiouslearning.parent`, for the preview and sideloadable APKs.
     Read from the EAS preview APK of commit bd0a9d3 on 2026-12-29. If Play
     shows the same value, list it once.
   - Never add the fingerprint of a local build. Those use the Android debug
     key, which is public, so any app could claim the link.

   Fingerprints are not secret; this file is public.
3. **The Play Store listing is public** (#62), or the page's Play Store link
   shows "not found".

Android checks `assetlinks.json` when the app is installed or updated. Upload it
**before** the first 2.0 release reaches phones.

Both files sit outside the `static/` prefix the CMS publishes, so uploading
them is a deliberate manual step for whoever owns the bucket.

## After uploading

Both must answer 200, with no redirect, and the content types above:

```
curl -sI https://crparentcontent.curiouslearning.net/coach
curl -si https://crparentcontent.curiouslearning.net/.well-known/assetlinks.json
```

On a phone that already has the app, ask Android to check again, wait a
minute, and look for `crparentcontent.curiouslearning.net: verified`:

```
adb shell pm verify-app-links --re-verify org.curiouslearning.parent
adb shell pm get-app-links org.curiouslearning.parent
```

Then run the open checks in TESTSPEC §10.34.
