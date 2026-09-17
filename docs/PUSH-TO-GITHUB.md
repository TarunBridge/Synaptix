# Publishing this repository to GitHub

Record of how the remote was set up, kept for reference and for anyone else in
the group cloning the project.

---

## Remote

```
origin  https://github.com/TarunBridge/Synaptix.git
```

Private repository. Group members are added under **Settings -> Collaborators**
rather than making it public.

## First publish

The repository was created **empty** on GitHub - no README, no `.gitignore`, no
licence. Any of those creates a commit on GitHub's side, which leaves the two
histories with no common ancestor and causes the push to be rejected as
unrelated histories.

```powershell
cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"

git remote add origin https://github.com/TarunBridge/Synaptix.git

git push -u origin master
git push -u origin develop
git push origin --tags
git push origin --all
```

If the remote already exists and points somewhere wrong:

```powershell
git remote set-url origin https://github.com/TarunBridge/Synaptix.git
git remote -v
```

## Authentication

GitHub rejects account passwords over HTTPS. The password prompt wants a
**Personal Access Token**:

**Settings -> Developer settings -> Personal access tokens -> Tokens (classic)
-> Generate new token (classic)**, scope **`repo`**. The value is shown once.

Windows Credential Manager stores it after the first successful push.

## Pushing tags

Tags do not travel with `git push`; they need their own command:

```powershell
git push origin --tags
```

A tag that already exists on the remote is rejected rather than moved:

```
! [rejected]  v2.3.0 -> v2.3.0 (already exists)
```

That is correct behaviour - moving a published tag changes what a version means
for anyone who already fetched it. The fix is to bump to the next patch number,
not to force-push.

## Viewing the branch graph on a private repo

**Insights -> Network** requires a public repository. On a private one the same
picture comes from the command line:

```powershell
git log --oneline --graph --all --decorate
```

Or the **Git Graph** extension in VS Code, and **Git -> Show Git Log** in
Android Studio, both of which render a colour graph locally and screenshot well.

## Before pushing, confirm nothing sensitive is tracked

```powershell
git ls-files | Select-String "\.env|\.keystore|\.jks|local\.properties"
git grep -i "sb_secret_"
```

Both should come back empty. The Supabase **anon** key in
`src/lib/auth/config.ts` is committed deliberately - it is a public identifier
and Row Level Security is what actually guards the data.
