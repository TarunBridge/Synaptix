# Updating from a new zip

Note to self: **never replace the whole project folder.** The `.git` folder
lives inside it, and that is the entire history plus the `origin` remote. I lost
the remote once doing exactly that.

The safe way is to copy the source files *in*, on top of the existing repo, and
let Git report what actually changed.

---

## The short version

```powershell
# 1. Unzip the new zip somewhere ELSE (Downloads is fine). Never into the repo.

# 2. From the repo, commit or stash anything in progress
cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"
git status

# 3. Copy the new source in
powershell -ExecutionPolicy Bypass -File scripts\update-from-zip.ps1 -Source "C:\Users\Tarun\Downloads\synaptix-v2.5.0\synaptix"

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

Then Android Studio -> Run.

---

## Why there is no hand-written file list

A manual list of "files to move" is a trap: miss one and the result is a
half-applied update that fails in a confusing way.

`git status` and `git diff` compute the answer exactly, from actual file
content. After running the script, `git status` *is* the file list, and it is
guaranteed correct.

---

## What the script protects

It copies everything **except**:

| Never copied | Reason |
|---|---|
| `.git/` | The history and the remote. The whole point. |
| `node_modules/` | Reinstalled by `npm install`. |
| `dist/`, `android/build/`, `android/app/build/`, `android/.gradle/` | Build output. Regenerated. |
| `android/local.properties` | Machine-specific SDK path. Breaks other clones. |
| `.env`, `*.keystore`, `*.jks` | Local config and signing material. |

It also **refuses to run** against a dirty working tree, because once the copy
lands there is no way to separate my own edits from the incoming ones.

It never deletes. If a file was removed upstream it stays in the folder and
`git status` will not flag it. Rare, and safer than the alternative.

---

## Doing it by hand instead

1. Unzip to `Downloads\synaptix-vX.Y.Z\synaptix`.
2. Select everything **inside** that folder **except** `.git`, `node_modules`
   and `dist`.
3. Copy -> paste into `Desktop\Synaptix\synaptix` -> **Replace the files in the
   destination**.
4. `git status` to see what changed.

The one thing never to do is delete or overwrite `.git`. Windows Explorer hides
it by default, so it is easy to drag the whole folder and lose it unnoticed.

---

## After every update, check two things

**Migrations.** Compare `supabase/migrations/` against what has already been run
in Supabase. Any new numbered file must be run - paste the **entire** file into
a new SQL Editor query.

```powershell
Get-ChildItem supabase\migrations\*.sql | Select-Object Name
```

Currently: `0001`, `0002`, `0003`, `0004`, `0005`.

**Version.** After rebuilding, Profile -> bottom of the screen should show the
new version. If it shows the old one the bundle did not rebuild: run
`npm run sync:web` again and do **Build -> Clean Project** in Android Studio.

---

## Recovering from a mess

Nothing is lost as long as it was committed. To discard everything since the
last commit:

```powershell
git reset --hard HEAD
git clean -fd          # also removes untracked files - preview with: git clean -nd
```

To go back to a known-good release:

```powershell
git checkout v2.5.0
```

And back to current work:

```powershell
git checkout develop
```
