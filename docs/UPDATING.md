# Updating from a new zip

The rule that matters: **never replace the whole folder.** Your `.git` folder
lives inside it, and that is your entire history plus the `origin` remote. Wiping
it is what cost you the remote last time.

Instead you copy the source files *in*, and let Git tell you what changed.

---

## The short version

```powershell
# 1. Unzip the new zip somewhere ELSE (Downloads is fine). Never into the repo.

# 2. From your repo, commit or stash anything you were working on
cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"
git status

# 3. Copy the new source in
powershell -ExecutionPolicy Bypass -File scripts\update-from-zip.ps1 -Source "C:\Users\Tarun\Downloads\synaptix-v2.4.0\synaptix"

# 4. See exactly what arrived
git status
git diff

# 5. Branch, commit, push
git checkout develop
git checkout -b feature/whatever-actually-changed
git add -A
git commit -m "subject line

Why."
git push -u origin feature/whatever-actually-changed

# 6. Merge into develop
git checkout develop
git merge --no-ff feature/whatever-actually-changed
git push

# 7. Rebuild
npm install
npm run sync:web
```

Then Android Studio → Run.

---

## Why you should not ask "which files do I move"

You should never need a hand-written file list, and one would be dangerous —
miss a file and you get a half-applied update that fails in a confusing way.

`git status` and `git diff` compute the answer exactly, from the actual content.
Trust those over any list I could write.

After running the script, `git status` shows precisely what differs. That *is*
the file list, and it is guaranteed correct.

---

## What the script protects

It copies everything **except**:

| Never copied | Why |
|---|---|
| `.git/` | Your history and remote. The whole point. |
| `node_modules/` | Reinstalled by `npm install`. |
| `dist/`, `android/build/`, `android/app/build/`, `android/.gradle/` | Build output. Regenerated. |
| `android/local.properties` | Your machine's SDK path. Would break on another machine. |
| `.env`, `*.keystore`, `*.jks` | Local config and signing material. |

It also **refuses to run** if you have uncommitted changes, because once the copy
lands there is no way to tell your edits apart from the incoming ones.

It never deletes. If a file was removed upstream it will still be sitting in your
folder; `git status` will not flag it. That is rare, and safer than the
alternative.

---

## Doing it by hand instead

If you would rather not run a script:

1. Unzip to `Downloads\synaptix-vX.Y.Z\synaptix`.
2. Select everything **inside** that folder **except** `.git`, `node_modules`
   and `dist`.
3. Copy → paste into `Desktop\Synaptix\synaptix` → **Replace the files in the
   destination**.
4. `git status` to see what changed.

The one thing you must not do is delete or overwrite `.git`. Windows Explorer
hides it by default, so it is easy to drag the whole folder and lose it without
noticing.

---

## After every update, check two things

**Migrations.** Compare `supabase/migrations/` against what you have already run
in Supabase. Any new numbered file must be run — paste the **entire** file into a
new SQL Editor query.

```powershell
Get-ChildItem supabase\migrations\*.sql | Select-Object Name
```

Currently: `0001`, `0002`, `0003`, `0004`.

**Version.** After rebuilding, Profile → bottom of the screen should show the new
version. If it shows the old one, the bundle did not rebuild — run
`npm run sync:web` again and do **Build → Clean Project** in Android Studio.

---

## If you get into a mess

Nothing is lost as long as you have committed. To throw away everything since
your last commit:

```powershell
git reset --hard HEAD
git clean -fd          # also removes new untracked files — check first with: git clean -nd
```

To go back to a known-good release:

```powershell
git checkout v2.3.0
```

To get back to where you were:

```powershell
git checkout develop
```
