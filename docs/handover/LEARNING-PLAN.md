# Learning Synaptix in three weeks

For five people who did not write the code. About **4 to 5 hours a week
each**. By the end, each of you owns one area well enough to answer any
question about it, and knows the rest well enough to not be caught out.

Work through `code-tour.html` alongside this - open it in a browser, it has
a search box.

---

## Before you start

```powershell
git clone https://github.com/TarunBridge/Synaptix.git
cd synaptix
npm install
npm run build
```

You do not need Android Studio to read the code. You need it only to produce
an APK, and one person having that working is enough.

Read in this order, first sitting (about 90 minutes):

1. `README.md`
2. `docs/handover/TEAM-GUIDE.md` - the plain-language version of everything
3. `docs/TECH-STACK.md` - what we used and what we avoided
4. `src/lib/types.ts` - 273 lines, and the closest thing to a data
   dictionary. Everything else will make more sense afterwards.

---

## Week 1 - the shape of it

**Goal: navigate the codebase without searching blindly.**

| Day | Do this | Time |
|---|---|---|
| 1 | The reading list above | 90 min |
| 2 | `src/App.tsx` - every route in one file. Then `src/components/shell.tsx` and `src/components/ui.tsx`. Learn `Button`, `Card`, `Sheet`, `Field`, `Metric` - they are used on every screen. | 60 min |
| 3 | `src/lib/store.ts` then `src/lib/app.ts`. The store is a 40-line subscribe/set - no Redux. `app.ts` is the spine: screens call it, it calls Supabase. | 75 min |
| 4 | Pick any two screens and read them top to bottom with the code tour open beside you. Suggest `PatientHome.tsx` (137 lines, easy) and `Account.tsx` (234). | 60 min |
| 5 | `supabase/migrations/0001_domains_and_rls.sql`. Long, but heavily commented, and it is the foundation of every security claim. | 75 min |

**You can stop when** you can answer: where does a route map to a component,
where does a screen get its data, and what are the five database schemas.

---

## Week 2 - your own area

**Goal: one area each, deeply.** Pick now; no two people take the same one.

### A. Authentication and MFA
`src/lib/auth/supabaseAuth.ts`, `src/lib/auth/provider.ts`,
`src/screens/Login.tsx`, `src/screens/TotpSetup.tsx`, migration 0004.
Know: why `mfaRequired()` asks the server, why a restored session is AAL1,
why recovery uses a code and not a link.

### B. The training engine
`src/lib/training.ts` (677 lines, the densest file in the app),
`src/screens/Train.tsx`. Know: how the sensor produces degrees, what
calibration measures, how the three mechanics differ, how `looksUnattended`
works, how `scoreRun` weights each exercise.

### C. Database and security
All ten migrations in order, then `supabase/tests/adversarial.sql`.
Run `npm run test:db` and watch 50 attacks fail. Know: RLS, the role cap,
derive-by-trigger, separation of duties, the append-only audit log.

### D. The review desk
`src/screens/AdminConsole.tsx`, `src/lib/auth/admin.ts`, migrations 0005,
0006, 0007, 0009. Know: triage scoring, write-only credential storage,
signed URLs, why there is no admin password.

### E. Patient safety and accessibility
`src/lib/safety.ts`, `src/lib/moderation.ts`, `src/screens/Calm.tsx`,
`src/screens/Accessibility.tsx`, `src/lib/theme.ts`. Know: the red-flag gate,
why the cooldown exists, how preferences become data attributes on `html`.

**Each person, by Friday of week 2:** write half a page on your area - what
it does, the one design decision you would defend, and the one limitation you
would admit. That half page is your answer when a marker pushes.

---

## Week 3 - rehearse and stress-test

| Day | Do this |
|---|---|
| 1 | Each person presents their area to the group for 5 minutes. The others try to break it with questions. |
| 2 | Run the demo script in TEAM-GUIDE section 8, end to end, on a real phone. Twice. |
| 3 | Full run-through of the deck with a timer. Target 9:30. |
| 4 | Swap: present someone else's slide. This is the fastest way to find the parts nobody really understands. |
| 5 | Fix whatever that exposed. Re-run once. |

---

## The ten things everybody must know

Regardless of your area:

1. **One platform, two experiences** - and what actually changes between them.
2. It is an **installed Android app**, not a website in a shortcut.
3. The **client is treated as hostile**; rules live in PostgreSQL.
4. A self-declared role is **capped at PENDING**; a human verifies.
5. Edge Scores are **derived by a trigger**, never written by the client.
6. A reviewer **cannot approve themselves**.
7. The audit log is **append-only for everyone**, including the owner.
8. The Neutralizer **never diagnoses**, and the cooldown is deliberate.
9. **50 adversarial tests**, each an attack that must fail.
10. The three things we deliberately did not build - **passkeys, SMS, iOS** -
    and the reason for each.

---

## Where to look when you are stuck

| Question | File |
|---|---|
| What shape is this data? | `src/lib/types.ts` |
| What happens when I tap X? | `src/App.tsx` for the route, then the screen |
| Where does the app talk to Supabase? | `src/lib/app.ts` and `src/lib/auth/*` |
| What can this role do? | `src/lib/rbac.ts` |
| Why is the database like this? | the migration comments - they explain *why*, including the mistakes |
| How do I build an APK? | `BUILD.md` |
| How do we hand it to a tester? | `docs/TESTER-SETUP.md` |
| Why is the leaderboard built that way? | `docs/LEADERBOARDS.md` |
| Why local notifications? | `docs/NOTIFICATIONS.md` |

The migration files are worth reading as prose. Several exist because an
earlier one was wrong, and the comments say exactly what broke and why - that
is the most honest documentation in the project.
