# Project memory

## Product intent & audience

- Al-Khaled Platform: Arabic (RTL) educational management system for managing students, groups, sessions, lessons, attendance, homework, recitation, exams and grades — plus a payments/finance module.
- Includes a Parent Portal (token-based guardian links) showing attendance, homework, recitation and grades.
- Audience: administrators/teachers managing records; guardians viewing via portal.

## Brand personality & voice

- Professional, stable, trustworthy. Data protection first, then smart management/analytics, then visual polish. Arabic-first UI.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, Lucide React icons; `@/` path alias.
- Full Arabic RTL support; responsive mobile and desktop layouts.
- Modern dashboard style: interactive cards/charts, lightweight elegant animations, professional tables/forms/dialogs/notifications.
- Attendance autosave shows live status indicators: "جاري الحفظ / تم الحفظ / تعذّر الحفظ".
- Analytics live in a "التحليلات الذكية" dashboard tab.
- Attendance statuses: حاضر، غائب، غائب بعذر، تأخير، تعويضي.

## Decisions, constraints & rationale

- Strict protection rules: no rebuild, no schema changes, preserve all data/IDs/history, auth, permissions, routes and parent tokens. Minimal, additive, backward-compatible changes only; no mock data.
- Never treat local storage as saved — pending queue until DB confirmation; safe auto-retries with dedup guard; failed changes kept and synced on reconnect.
- Never overwrite existing records with empty data; historical sessions read-only via month-scoped queries.
- Absence sync: marking غائب/غائب بعذر auto-records same-session homework as غائب/غائب بعذر with an auto-sync marker; correcting to present removes only auto-generated statuses (manual grades untouched). Recitation is score-based — absent = no score, no status record.
- Save layer (retrying, dedup-guarded writes with timeouts) already existed; left unchanged to avoid risking a working system.
- WhatsApp receipt sending in payment history: opens WhatsApp directly (no review dialog), passes total due + running paid total; resending allowed (no per-payment session guard), double-click protected by dialog-close-on-first-click.
- No extra UI/theme/icon packages unless necessary or requested.

## Open questions & assumptions

- Absence-sync flow needs manual end-to-end testing in the live app (mark غائب → check homework/portal → correct to حاضر).
- Pre-existing chunk-size build warnings are harmless.
- Assumes payment records store student identifier, amount, and date for receipt messages.
- History WhatsApp button opens directly — user may prefer a review dialog first (unconfirmed).