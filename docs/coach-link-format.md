# Coach link: how a parent's phone learns its Reading Coach

**Audience:** developers of the Literacy Coach app and the Coach Roster.
**Read by:** the Curious Reader parent app, from version 2.0.0.
**Reference implementation:** `lib/litCoach.ts` (`parseCoachLink`,
`coachArrival`), with tests in `lib/__tests__/litCoach.test.ts`. The user
flows are in Appendix A of the field issues document.

Parents see the role as **Reading Coach**. The code, the stored keys and the
upload fields keep the older name "Lit Coach".

The Parent App **reads** this link. The Literacy Coach app **writes** it.
This document is the contract between them. The other direction (the
family's visit code, which the Literacy Coach app reads) is in
`coach-qr-format.md`.

## What the Literacy Coach app makes

| Thing | Where it appears |
|---|---|
| **Coach code** | A QR code: on the coach's own phone screen, or printed on a poster or flyer |
| **Invite link** | A WhatsApp or text message from the coach |

Both are **the same link**. **Every coach link carries the coach's ID, name
and phone number.** A link missing any of the three is not a coach link and
the Parent App ignores it.

A printed code therefore shows the coach's name and number to anyone who
reads it. Tell coaches this before they print one.

## The link

```
https://crparentcontent.curiouslearning.net/coach?c=<coach id>&l=<language>&utm_campaign=<campaign>#n=<name>&p=<phone>
```

| Parameter | Meaning | Rules |
|---|---|---|
| `c` | Coach ID | **Required.** 1 to 32 characters: letters, digits and single dashes (`ng-0417`). Case does not matter; the Parent App lower-cases it. No spaces, no other punctuation, because the ID also travels inside the visit code. |
| `n` | Coach's name | **Required.** At most 40 characters, any script, URL-encoded. |
| `p` | Coach's phone number | **Required.** Use the international form, `+` then 7 to 15 digits (`%2B2348012345678`); WhatsApp needs it. Spaces and dashes are ignored. A local number is accepted but can only be sent a text message. |
| `manifests` | One to three languages | Optional. Language manifest IDs from the content server's listing, separated by commas, in order: first, second, third language. Must be before the `#`. Without the app they install by themselves after the Play Store install; on a phone that is already set up the parent is asked once. Wins over `l`. |
| `l` | Primary language code | Optional. A language code as used by the app (`hausa`, `englishwestafrican`). Used only on a first install. |
| `utm_campaign` | Campaign | Optional. Recorded only on an install, exactly as an advertising campaign is today. |

- **Put `n` and `p` after the `#`.** Whatever follows `#` stays on the phone
  and is never sent to the web server, so the coach's name and number do not
  appear in server logs. The Parent App reads parameters from before and
  after the `#` alike, so a link with everything after `?` also works.
- Parameters the reader does not know are ignored.
- The same parameters may be sent with the app's own scheme,
  `curiouslearningparent://coach?c=...`. That form only works when the app is
  already installed; use it for testing, not for coaches. On a phone that
  also has 1.2.0, Android asks which of the two apps to open.
- Not signed: anyone who knows this format can write a link.

### A link with languages only

Leave out `c`, `n` and `p` to give languages without a coach. It is not a
coach link; the Parent App reads it the same way (DEVSPEC §5.4):

```
https://crparentcontent.curiouslearning.net/coach?manifests=<id 1>,<id 2>,<id 3>
```

### Examples

Coach code or invite link, for someone who may not have the app:

```
https://crparentcontent.curiouslearning.net/coach?c=ng-0417&l=hausa&utm_campaign=kano-schools#n=Amina%20Bello&p=%2B2348012345678
```

Coach code shown on the coach's phone to a family that has the app (no
language or campaign needed):

```
https://crparentcontent.curiouslearning.net/coach?c=ng-0417#n=Amina%20Bello&p=%2B2348012345678
```

Keep it short: it is shown as a QR code and scanned off a phone screen,
often by a low-end camera.

## What the Parent App does with it

| The phone has | Result |
|---|---|
| No coach | The coach is added: name, number, Send update and the visit code appear at once. A popup says "<name> is now your coach." |
| A coach (the same one or any other) | **Nothing changes.** A popup says "You already have a coach. To change, remove your coach in Settings." |

- There is no waiting state and no confirmation step.
- **Changing coach is always remove, then add.** The parent removes the
  coach in Settings and scans the new coach's code. Scanning the same
  coach's code again does not refresh the name or number.
- `l` and the campaign are used only when the link causes a first install.
  `manifests` also works on a phone that has the app.
- A phone with no coach shows **no visit code**. In person the order is
  always: the parent scans the coach's code, then the coach scans the
  family's visit code.

## How the link reaches the app

| Route | Status |
|---|---|
| The parent scans a code **inside the Parent App** (Parent screen, Add my Reading Coach) | Built. Works with no internet. |
| The parent taps a link with the app's own scheme | Built (for testing). |
| The parent taps or scans the `https` link and the app is installed | Built in the app. **Needs the two files below on the host** before it works on a phone. |
| The parent taps or scans the `https` link and the app is **not** installed | Built in the app, untested: it needs the page below and a real Play Store install. |

On a first install the app reads the Play Store `referrer` once. If it holds
a complete coach link, the coach is added with no popup, and `l` picks the
language when that language is available on the phone. `manifests` installs
its languages with no question. `utm_campaign` is
recorded as for any install.

### Hosting (not uploaded yet)

- **The coach link is hosted on Cloudflare**, at the public content address
  above unless another one is agreed (issue #61). The two files are ready in `docs/coach-link-site/`, with upload
  instructions: the page served at `/coach`, and
  `/.well-known/assetlinks.json`, which needs the Parent App's signing
  fingerprint from the Play Console. Both name the 2.0 package,
  `org.curiouslearning.parent`.
- The page forwards to the Play Store, copying every parameter (including
  those after the `#`) into the Play Store `referrer`. Its one button opens
  the app when it is installed and the Play Store when it is not.
- Without `assetlinks.json` a tapped link opens the browser and that page,
  not the app directly.
- **The update link** that the Parent App sends to a coach opens the
  Literacy Coach app, so it is **hosted by the roster**. Its format is in
  `coach-qr-format.md` ("The update message").

## Send update

The parent taps **Send update** and the Parent App opens a drafted message
to the coach's number: **in WhatsApp**, and in the phone's messaging app
only when WhatsApp is not installed or the number is not in international
form. The coach has no say in which; there is no channel preference.

## What the roster needs to do

The Parent App makes **no call to the roster**. (An earlier design had a
coach lookup by ID; it is not needed now that every link carries the name
and number.)

The Parent App reports a change of coach in the record it already uploads
for the phone (the `install` record in `summary_v2`), as soon as the phone is
online:

| Field | Meaning |
|---|---|
| `lit_coach_id` | The current coach ID, or null: none |
| `lit_coach_set_at` | When this coach was set on this phone |
| `lit_coach_previous_id` | The coach this phone had before the last removal |
| `lit_coach_changed_at` | When the coach last changed (set or removed) |

A record whose `lit_coach_previous_id` is coach A and whose `lit_coach_id` is
no longer A means the family has left coach A: the roster takes that phone
off coach A's list, and the Literacy Coach app shows coach A a notice.

The coach's **name and number are never uploaded** by the Parent App. Nor
are children's names.

## What the Literacy Coach app must do

1. Make the coach code and the invite link from the coach's own record,
   always with ID, name and number.
2. Read the family's visit code, scanned in person or arriving in an update
   message (`coach-qr-format.md`). Its device section ends with the family's
   coach ID. Log a scan as an in-person visit and an update as a virtual
   visit.
3. Go by that coach ID:
   - **It is this coach's ID:** accept the visit, and add the family if they
     are new to this coach's list.
   - **It is another coach's ID, or empty:** show a warning and do not
     accept it.
4. Keep one record when the same visit code or update arrives twice (same
   phone ID and same snapshot time).
5. Keep children's names and parents' phone numbers on the coach's phone.

## Changes to this format

New optional parameters may be added. A reader ignores parameters it does
not know.

| Date | Change |
|---|---|
| 2026-11-20 | First version. |
| 2026-11-20 | Install hand-over and the `https` link built in the app; landing page and app-link file added in `docs/coach-link-site/`. |
| 2026-12-31 | Optional `manifests`: one to three languages, with or without a coach. The IDs are still to be agreed with the Coach App and the CMS (issue #88). |
| 2026-11-23 | Every link must carry ID, name and number (`n` and `p` are now required). Removed: the ID-only printed code, the pending state, the confirmed state and the roster lookup, the `m` channel preference, switching coach by link, and the `lit_coach_confirmed` upload field. Changing coach is remove, then add. The role is "Reading Coach" to parents. |
