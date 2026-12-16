# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it
privately through GitHub instead: on this repository's **Security** tab,
choose **Report a vulnerability**. Only the maintainers can see the report.

Include what you found, how to reproduce it, and what it affects (for
example the app, a Firebase project or the content server). We will reply
on the report.

## What is not a secret here

The Firebase API keys and app ids in this repository (for example in
`lib/crEvents/telemetryConfig.ts`) are client identifiers. They ship inside
every copy of the app, and access is controlled by Firebase security rules
(`firestore.rules`, `firestore.main.rules`), not by keeping these values
hidden. Real credentials (service account keys, keystores,
`google-services.json`) are never committed.
