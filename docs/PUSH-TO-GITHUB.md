# Pushing Synaptix to GitHub — exact steps

The history is **already built**: 8 branches, 4 tags, 301 tracked files. You are
not creating commits here. You are uploading a repository that already exists.

The catch: that history lives in the `.git` folder inside
`synaptix-v2.3.0.zip`. You must unzip it in a way that keeps `.git`.

---

## Step 1 — Replace your folder (keeping .git)

**Do not** unzip on top of your existing folder. Your current
`C:\Users\Tarun\Desktop\Synaptix\synaptix` has no branch history, and mixing the
two creates a mess.

```powershell
cd "C:\Users\Tarun\Desktop\Synaptix"

# Keep the old one until you have confirmed the new one builds
Rename-Item synaptix synaptix-old
```

Now unzip `synaptix-v2.3.0.zip` into `C:\Users\Tarun\Desktop\Synaptix\` so you
get a fresh `synaptix` folder.

**Windows Explorer hides `.git` by default.** Confirm it came across:

```powershell
cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"
git log --oneline -1
```

If that prints a commit, you are fine. If it says *not a git repository*, the
`.git` folder did not extract — use 7-Zip rather than Explorer, or run:

```powershell
Expand-Archive -Path "$HOME\Downloads\synaptix-v2.3.0.zip" -DestinationPath "C:\Users\Tarun\Desktop\Synaptix" -Force
```

## Step 2 — Confirm what you have

```powershell
git branch
git tag
git log --oneline --graph --all | Select-Object -First 30
```

Expect 8 branches (`master`, `develop`, and six feature/fix/chore branches),
and tags `v1.0.0 v2.0.0 v2.0.1 v2.3.0`.

Set your identity so future commits are attributed to you:

```powershell
git config user.name "Tarun"
git config user.email "tarunbridge@gmail.com"
```

## Step 3 — Create an EMPTY repo on GitHub

github.com → **New repository**

- Name: `synaptix`
- Private or Public, your choice
- **Do NOT tick** *Add a README*, *Add .gitignore*, or *Choose a license*

This matters. Any of those creates a commit on GitHub's side. Your history and
theirs would then share no common ancestor, and Git refuses to merge unrelated
histories.

## Step 4 — Push everything

```powershell
cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"

git remote add origin https://github.com/<your-username>/synaptix.git

git push -u origin master
git push -u origin develop
git push origin --tags

git push origin feature/supabase-auth
git push origin feature/totp-mfa
git push origin fix/role-on-signup
git push origin fix/onboarding-and-session
git push origin feature/branding-and-splash
git push origin chore/debug-screenshots
```

Or all branches at once:

```powershell
git push origin --all
git push origin --tags
```

If `git remote add` says *remote origin already exists*:

```powershell
git remote set-url origin https://github.com/<your-username>/synaptix.git
```

### Authentication

GitHub does not accept your account password. When prompted:

- **Username:** your GitHub username
- **Password:** a **Personal Access Token**

Create one at **GitHub → Settings → Developer settings → Personal access tokens
→ Tokens (classic) → Generate new token (classic)**, tick the **`repo`** scope,
copy it immediately — it is shown once.

Windows will usually store it in Credential Manager so you only do this once.

## Step 5 — Verify on GitHub

1. **Code** tab — 301 files, branch dropdown shows all 8.
2. **Insights → Network** — the branch graph: six bubbles merging into
   `develop`, then into `master`. This is the picture worth screenshotting for
   your report.
3. **Tags** (next to the branch dropdown) — `v2.3.0` present.
4. Open `src/lib/auth/config.ts` and confirm the key there decodes to
   `"role": "anon"` (it does — I checked). Public by design.

## Step 6 — Set `develop` as the default branch (optional, tidy)

**Settings → General → Default branch → Switch to `develop`**

Convention: `master` holds only tagged releases, day-to-day work lands on
`develop`.

## Step 7 — Confirm the build still works, then delete the backup

```powershell
cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"
npm install
npm run sync:web
```

Android Studio → open `synaptix\android` → Clean → Run. Once the APK installs
and reads **v2.3.0**, delete `synaptix-old`.

---

## What has been verified as safe to publish

| Check | Result |
|---|---|
| `.env` tracked | No |
| Keystore / `.jks` / `.p12` tracked | No |
| `.apk` / `.aab` tracked | No |
| `android/local.properties` tracked | No |
| `node_modules/` or `dist/` tracked | No (0 files) |
| `service_role` / `sb_secret_` key committed | **No** |
| Supabase **anon** key committed | Yes — intentional, `"role":"anon"`, RLS guards every table |

Mention the anon key in your report. A reader who spots a JWT in a public repo
will assume a leak unless you explain that it is a public identifier and that
authorisation is enforced by row-level security in the database.

---

## From here on

```powershell
git checkout develop
git pull
git checkout -b fix/whatever      # one concern per branch
#   ... work ...
git add -A
git commit -m "subject line

Why this was needed."
git push -u origin fix/whatever
```

Then merge via a Pull Request on GitHub, or locally with
`git merge --no-ff`. Full detail in `docs/GIT-WORKFLOW.md`.
