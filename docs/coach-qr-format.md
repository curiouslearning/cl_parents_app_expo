# Coach QR code: format `CRP1`

**Audience:** developers of the Literacy Coach app (and anything else that
reads the code). **Written by:** the Curious Reader parent app, from
version 2.0.0. **Reference implementation:** `lib/coachQr.ts`
(`encodeCoachQr`, `decodeCoachQr`), with tests in
`lib/__tests__/coachQr.test.ts`.

## What it is for

A Reading Coach visits a family. Neither phone has internet. The parent opens
the **Parent screen**, taps **Visit code** under **My Reading Coach**, and
the coach scans the code with the Literacy Coach app. The code is offered
only once the family has a coach, so at a first visit the parent scans
the coach's own code first (`coach-link-format.md`). The code carries, as
plain text:

- which phone this is (the same anonymous device ID the phone uses when it
  reports online), and
- a small snapshot of how the app is being used and where each child stands.

The coach's phone keeps the snapshot and sends it on when it next has a
connection. For a family phone that never gets online, this is the only way
its data reaches us.

The code contains **one kind of personal detail: the names the parent gave
their children**, and only when the parent has set a name and has left
"Share children's names with my coach" switched on in Settings. It never contains phone numbers or
anything else personal. Apart from names it holds the anonymous device ID,
the first 8 characters of each child's anonymous ID, and numbers.

**Handling names in the Literacy Coach app.** A child's name is personal
data about a child. The Parent App never uploads it; the only way it leaves
the family's phone is inside this code. The Literacy Coach app must treat it
the same way as the parent phone numbers it holds:

- keep it on the coach's phone;
- do **not** send it to the roster, to analytics or to any server with the
  scan; strip the name field before uploading a scan or its raw text;
- the one planned exception is a sandboxed backup that lets a coach restore
  their own data on a new phone (Coaches App feature C12, not built).

## How it is transmitted

- One ordinary QR code (model 2), error correction level **M**, drawn black on
  white with a quiet zone. No animation and no second code.
- The payload is a single line of text using only the QR **alphanumeric**
  character set: `0-9`, `A-Z`, and `$ % * + - . / :` and space. This set packs
  5.5 bits per character, which keeps the code small. Letters are therefore
  always upper-case in the code; convert IDs and language codes to lower-case
  after reading.
- A name adds two characters per byte: about 24 for a 12-letter Latin name,
  up to about 120 for a 20-character name in a script such as Bangla.
- Typical sizes without names: one child about 220 characters (QR version 8, 49×49
  modules); four children about 440 characters (version 13, 69×69 modules),
  with three languages on the phone. Four children with 20-character Bangla
  names reach about 890 characters (version 19, 93×93 modules).
  The app draws it up to 300 points wide.
- The snapshot is built at the moment the parent opens the code, so it is
  always current. Closing and reopening rebuilds it.
- The same text can be carried any other way (typed, pasted from a message)
  and decoded identically. **Send update** does exactly that: see "The
  update message" below.

## Layout

```
CRP1/<device id>/<device section>/<child section>/<child section>.../<check>
```

| Separator | Between |
|---|---|
| `/` | sections |
| `:` | fields inside a section |
| `+` | items of a list inside one field |

- Section 1 is the marker `CRP1` (Curious Reader Parent, format 1).
- Section 2 is the device ID.
- Section 3 is the device section.
- Then zero to four child sections, one per child currently on the phone, in
  the order the children were added. Removed children are not included.
- The last section is the check value.

An **empty field means "not known" or "does not apply"**. Counts are decimal
with no leading zeros. Dates are `YYMMDD` (year 20YY). The snapshot time is
`YYMMDDHHMM`.

### Rules for readers

1. If the text does not start with `CRP1/`, it is not this format. A text
   starting `CRP2/` or later is a newer, incompatible format: tell the coach
   to update the Literacy Coach app.
2. Verify the check value before using anything (see below).
3. **Ignore extra fields at the end of a section.** Later app versions may add
   fields to the end of the device section or the child section without
   changing the marker. Never rely on a section having exactly N fields.
4. Treat the text case-insensitively.

### Device ID (section 2)

The phone's `cr_user_id`, upper-cased. Lower-case it to get the value used
everywhere else (Firestore document IDs, BigQuery `user_key`). It is 26
letters and digits followed by a date-and-time stamp, about 40 characters in
all; do not assume a fixed length.

### Device section (section 3)

| # | Field | Format | Meaning |
|---|---|---|---|
| 0 | Snapshot time | `YYMMDDHHMM`, **UTC** | When the code was built, by the phone's clock. The phone's clock may be wrong; also record your own scan time. |
| 1 | Local date | `YYMMDD` | The phone's local date at that moment. All "days ago" values count back from this date. |
| 2 | App version | text, e.g. `2.0.0` | Version of the parent app. |
| 3 | Install date | `YYMMDD`, UTC | When the app was first opened on this phone. |
| 4 | Languages | `PRIMARY+SECONDARY` | The phone's first two language slots (the third is field 14), as language codes (`HAUSA`, `ENGLISHWESTAFRICAN`). The secondary may be empty: `HAUSA+`. |
| 5 | Last upload | `YYMMDD`, UTC, or empty | The last day our server confirmed receiving a record from this phone. Empty = never (or never since this field was introduced). |
| 6 | Events waiting | count | Session records still on the phone waiting to be sent. |
| 7 | Events dropped | count | Session records discarded because the waiting list was full (lifetime). |
| 8 | Parent seconds | count | Time spent in the parent's side of the app (lifetime). |
| 9 | Parent sessions | count | Lifetime. |
| 10 | Phone in habit | `0` or `1` | Habit rule applied to all children's play together (see below). |
| 11 | Phone days in habit | count | Current unbroken run of in-habit days. |
| 12 | Phone longest habit | count | Longest run ever. |
| 13 | Coach ID | letters, digits, `-` | The family's Reading Coach, as set on the phone. Lower-case it after reading. Added 2026-11-20; a code written before then has no field 13. See below. |
| 14 | Third language | language code, or empty | The phone's third language slot, written like field 4 (`YORUBA`). Empty = the phone has no third language. Added 2026-12-24; a code written before then has no field 14, which means not known: the phone may have a third language. |

Fields 5 to 7 tell the coach, and us, whether the phone's data is getting
through. A phone with heavy use, an old or empty last-upload date and events
waiting is a phone that needs a connection.

**Coach ID.** The Literacy Coach app compares field 13 with the ID of the
coach who is scanning:

- **the same ID:** accept the visit, and add the family if they are new to
  this coach's list;
- **another coach's ID, an empty field, or no field 13:** show a warning and
  do not accept the visit. The family belongs to another coach, or has not
  yet added this one.

### Child section (one per child)

| # | Field | Format | Meaning |
|---|---|---|---|
| 0 | Child ID prefix | 8 characters | The first 8 characters of the child's ID. |
| 1 | Avatar | e.g. `A03` | The picture the child chose; use it to show the coach which child is which. May be empty. |
| 2 | Created | `YYMMDD`, UTC | When the child was added. |
| 3 | Play seconds | count | The child's lifetime play time. |
| 4 | Sessions | count | The child's lifetime sessions. |
| 5 | Last active | `YYMMDD`, local, or empty | The last day the child played. |
| 6 | Last 28 days | 7 hex digits | Played / did not play on each of the last 28 days (see below). |
| 7 | In habit | `0` or `1` | See below. |
| 8 | Days in habit | count | Current unbroken run. |
| 9 | Longest habit | count | Longest run ever. |
| 10 | Book seconds | `P+S` | Lifetime seconds the child has spent in books, for the primary and the secondary language, in the same order as device field 4 and child field 11. All of a language's books are added together. An empty item means there is no language in that slot; `0` means no book time yet. Until 2026-12-07 this field was one number, a count of book sessions; see "Changes to this format". |
| 11 | Feed the Monster levels | `P+S` | Levels completed in the primary and the secondary language, in the same order as device field 4. An empty item means there is no language in that slot; `0` means no level completed yet. |
| 12 | Name | hex, or empty | The name the parent gave the child, as the hex of its UTF-8 bytes (two hex digits per byte). Empty when no name was set or the parent chose not to share names. Added 2026-11-19; a code written before then has no field 12. See below. |
| 13 | Book seconds, third language | count, or empty | As field 10, for the language in device field 14. Empty = no third language; `0` = no book time in it yet. Added 2026-12-24; absent in older codes. |
| 14 | Feed the Monster levels, third language | count, or empty | As field 11, for the language in device field 14. Empty = no third language; `0` = no level completed yet. Added 2026-12-24; absent in older codes. |

**Last 28 days.** Read the 7 hex digits as one 28-bit number. Bit 0 (the
lowest) is the local date in device field 1; bit 1 is the day before; bit 27
is 27 days before. A bit is 1 when the child played at all that day.
Example: `810AB5B` means the child played today, yesterday, and 3, 4, 6, 8,
9, 11, 13, 15, 20 and 27 days ago.

**Habit.** A day qualifies when the child played for at least 5 minutes. A
child is in habit on a day when at least 4 of the 7 days ending that day
qualify. The values are calculated on the phone for the local date in device
field 1.

**Name.** Read the field two hex digits at a time into bytes and decode the
bytes as UTF-8. Hex is used because the code's character set has capitals
only, and names need upper and lower case and every script.
Example: `416461` is "Ada"; `E1BB8C6CC3A16F6CC3BA7761` is "Ọláolúwa".
A name is at most 20 characters. Show the name beside the child's avatar and
progress; when the field is empty, show the avatar alone. Follow the handling
rules at the top of this document.

**Third language.** A family can have up to three languages. The first two
stay where they were (device field 4, child fields 10 and 11); the third is
in its own fields at the end (device field 14, child fields 13 and 14), so a
reader that knows only two languages still reads the code. To show all of a
family's progress, read both places.

**Book seconds** counts the books of the up to three languages currently on the
phone. Time in a language the family has since replaced is not counted.
Whole minutes, rounded down (`floor(seconds / 60)`), give the number on the
parent's own screen, where each language's Books row reads "n of 240
minutes" (`BOOK_MINUTES_GOAL` in `lib/bookMinutes.ts`).

### Check value (last section)

CRC-16/CCITT-FALSE of everything before the final `/` (the upper-case ASCII
text, marker included), written as 4 upper-case hex digits.

- Polynomial `0x1021`, initial value `0xFFFF`, no reflection, no final XOR.
- Test value: the CRC of the 9 characters `123456789` is `29B1`.

The QR code has its own error correction, so a camera scan is very unlikely to
be wrong; the check value mainly protects text that has been typed or pasted.
It detects mistakes. **It is not a signature**: anyone who knows this format
can write a valid code, so do not treat a scanned snapshot as proof.

## Worked example

```
CRP1/K3V9Q0T7M2A8B1C4D5E6F7G8H92026930101112/2611191330:261119:1.3.0:260930:HAUSA+ENGLISHWESTAFRICAN:261102:14:0:5400:22:1:9:31:NG-0417/7F3A9C21:A03:260930:41820:96:261119:810AB5B:1:9:31:7200+900:17+3:/C04E11D8:A10:261021:3660:11:261114:0001020:0:0:0:600+0:4+0:/F1BC
```

(The `1.3.0` in this example is an illustrative version number; the first
app version that writes the code is 2.0.0. The string is asserted in
`lib/__tests__/coachQr.test.ts`, so it is left as it is.)

266 characters, QR version 10. Neither child has a name, so each child
section ends with an empty name field. Read as:

- **Phone** `k3v9q0t7m2a8b1c4d5e6f7g8h92026930101112`. Snapshot taken
  2026-11-19 13:30 UTC; local date 2026-11-19. App 1.3.0, installed
  2026-09-30. Languages: hausa (primary), englishwestafrican (secondary).
  Last confirmed upload 2026-11-02; 14 events waiting, none dropped. Parent:
  5,400 seconds over 22 sessions. Phone in habit for 9 days; longest 31.
  Coach `ng-0417`.
- **Child `7f3a9c21`**, avatar a03, added 2026-09-30. 41,820 seconds over 96
  sessions; last played 2026-11-19; played on 12 of the last 28 days. In
  habit for 9 days; longest 31. Books: 7,200 seconds (120 minutes) in Hausa,
  900 seconds (15 minutes) in English (West African). Feed the Monster: 17
  levels in Hausa, 3 in English (West African).
- **Child `c04e11d8`**, avatar a10, added 2026-10-21. 3,660 seconds over 11
  sessions; last played 2026-11-14; played on 2 of the last 28 days. Not in
  habit. Books: 600 seconds (10 minutes) in Hausa, none in English (West
  African). Feed the Monster: 4 levels in Hausa, none in English (West
  African).
- **Check** `F1BC`.

This code was written before 2026-12-24, so it has no third-language fields.

### The same phone with a third language

```
CRP1/K3V9Q0T7M2A8B1C4D5E6F7G8H92026930101112/2611191330:261119:1.3.0:260930:HAUSA+ENGLISHWESTAFRICAN:261102:14:0:5400:22:1:9:31:NG-0417:YORUBA/7F3A9C21:A03:260930:41820:96:261119:810AB5B:1:9:31:7200+900:17+3::1500:6/C04E11D8:A10:261021:3660:11:261114:0001020:0:0:0:600+0:4+0::0:0/4EA8
```

284 characters, QR version 10. Everything reads as above, and in addition:

- **Phone:** third language yoruba.
- **Child `7f3a9c21`:** 1,500 seconds (25 minutes) in Yoruba books and 6 Feed
  the Monster levels in Yoruba. The empty field before them is the name.
- **Child `c04e11d8`:** no book time and no level in Yoruba yet.
- **Check** `4EA8`.

## The update message (a virtual visit)

When the coach is not there, the parent taps **Send update** under My Lit
Coach. The Parent App drafts a message to the coach's number in WhatsApp, or
in the phone's messaging app, and the parent taps Send. The app cannot send
it by itself, and it cannot choose how a long text message is carried: the
phone decides between several SMS, one MMS or a chat message.

The message is a few readable lines and then the visit data:

```
Curious Reader update for Amina Bello:
Ada: played 4 of the last 7 days. Level 17.
Child 2: played 0 of the last 7 days. Level 0.

Tap to record this visit:
https://<roster address>#CRP1/K3V9…/F1BC
```

- The words are in the parent's language and are for people. **Do not parse
  them.** Children without a shared name appear as "Child 1", "Child 2".
- **The update link** is `<address>#<CRP1 text>`: the whole visit code text,
  unchanged, after the `#`. The CRP1 text uses only characters that are
  allowed there, so nothing is escaped. What follows `#` is not sent to the
  web server.
- **The address is the roster's to host**, because the link must open the
  Literacy Coach app. It is built into the Parent App
  (`EXPO_PUBLIC_COACH_UPDATE_LINK_URL`) and is **not set yet**.
- **Until it is set**, the message ends with the code itself instead of a
  link:

  ```
  Visit code:
  CRP1/K3V9…/F1BC
  ```

  The coach shares the message to the Literacy Coach app, or copies and
  pastes it.

**Reading it.** Look for the CRP1 text anywhere in what you were given (a
link, a whole shared message, a paste): it starts `CRP1/`, runs over the
characters `0-9 A-Z + - . : /`, and ends with `/` and four hex digits. Case
does not matter. Then decode it exactly as a scanned code, apply the same
coach ID rule, and log a **virtual** visit. Reference: `findVisitCode` in
`lib/coachUpdate.ts`.

The same update may arrive twice (sent twice, tapped twice, shared and
pasted). Keep one record per phone ID and snapshot time.

## Matching a scan to the online records

The phone reports the same numbers, from the same stored values, when it is
online. A scan can be matched to those records exactly:

| In the code | Online (Firestore `summary_v2`, BigQuery `analytics`) |
|---|---|
| Device ID | `cr_user_id`; the `install` record's document ID; `user_key` in `installs_best` |
| Child ID prefix | the child record `<cr_user_id>__<child_id>`: within one device, the child whose `child_id` starts with the prefix |
| Play seconds, sessions | `child_usage_seconds`, `child_usage_sessions` |
| Last active | `last_active_date` |
| In habit, days, longest | `in_habit`, `days_in_habit`, `longest_habit_days` |
| Feed the Monster levels | `max_level_completed` on the `app_summary` record for app `ftm` and that language |
| Book seconds | for each language, the sum of `usage_seconds` over the child's `app_summary` records with `is_book: true` and that `language` |
| Parent seconds, sessions | `parent_usage_seconds`, `parent_usage_sessions` on the `install` record |

Lifetime totals only ever grow, so when a scan and an online record disagree,
the larger total is the newer one. A scan whose totals are well ahead of the
online record means records are stuck on the phone.

## Suggested handling in the Literacy Coach app

1. Scan, check the marker and the check value, and decode. Check the coach
   ID (device field 13) before accepting the visit.
2. Store the **raw text** together with your own scan time and the coach's
   ID. Keeping the raw text means a later format field you do not yet
   understand is not lost.
3. Show the coach each child's avatar with last active day, the 28-day
   pattern, habit and level, so the visit can use them straight away.
4. When the coach's phone is next online, upload the stored scans. Keep a
   scan as its own record; do not overwrite the family's online record with
   it.

## Changes to this format

- Fields may be **added to the end** of the device section or the child
  section without notice; readers ignore what they do not know.
- Anything else (a field removed, reordered or changed in meaning, or a new
  kind of section) gets a new marker (`CRP2`).

| Date | Change |
|---|---|
| 2026-11-19 | First version (`CRP1`). |
| 2026-11-19 | Child field 12 added: the child's name (hex UTF-8), sent only when the parent set a name and shares names. |
| 2026-12-07 | Child field 10 changed in place from book sessions (one count) to book seconds per language (`P+S`), keeping the `CRP1` marker. This is a correction made before any release of the parent app or the Literacy Coach app, and the one exception to the rule above that a change of meaning gets a new marker. A code from a build before this date has no `+` in field 10; readers must refuse it and not show it as seconds. |
| 2026-11-20 | The update message and update link added (the same CRP1 text, sent by WhatsApp or text). |
| 2026-11-23 | Wording only: parents now see "Reading Coach" and "Visit code". Send update opens WhatsApp first, a text message otherwise. No change to the format. |
| 2026-11-20 | Device field 13 added: the family's coach ID. The code moved from Settings to My Lit Coach on the Parent screen and is shown only once a coach is set. |
| 2026-12-24 | Third language added: device field 14 (its code), child field 13 (its book seconds) and child field 14 (its Feed the Monster levels). Nothing before them moved, so the marker stays `CRP1`. The update link carries the same text and so the same fields. |
