# Forms Solver: notes for Claude

Chrome extension (Manifest V3) that answers Google Forms questions with Claude, plus a native messaging helper
(`host/`) that runs the user's Claude Code CLI for the "Subscription" backend. Repository: `ddxnl/claudiusz`.

## Layout and commands

- `src/` is the source. `extension/background.js` and `extension/content.js` are **build output** (esbuild): never edit
  them by hand, run `npm run build` and commit them together with the source change. CI fails when they are stale.
- `extension/popup.*`, `extension/dev.*`, `extension/manifest.json` and `extension/_locales/` are edited directly.
- `host/host.mjs` imports `src/cli.js`, `src/solver.js`, `src/trust.js`, `src/parse.js`, `src/providers.js`,
  `src/host-version.js` and `src/release.js` straight from source (no build, no npm dependencies on the host side: keep it that way).
- `npm run build`, `npm test` (the parser tests need `npx playwright install chromium` once), `npm run e2e` (real API).

## Conventions

- Every popup text exists in all 7 locales: en, pl, de, es, fr, pt_BR, zh_CN. Add new keys to every `messages.json`.
- User-facing changes are described in both `README.md` and `README.pl.md`.
- Never force-push `main`.

## Versions

There are two version numbers. Change them whenever the matching code changes, otherwise users get no update notice.

1. **Release version** (`x.y.z`), kept identical in `package.json`, `package-lock.json` and `extension/manifest.json`.
   Never edit it by hand, use `npm run bump -- patch|minor|major|x.y.z`.
   The `version` in `extension/manifest.json` is what Chrome shows on `chrome://extensions` and what the popup shows
   at the bottom (`vX.Y.Z`). **Every change to the extension must bump it**, so that after reloading the extension the
   user sees a different version in Chrome and knows the new build is the one running. The update check also compares
   this number with the latest GitHub release, so without a bump users are never told about the change.
   - `patch`: fixes, wording, small tweaks.
   - `minor`: new features or settings.
   - `major`: changes that break existing setups (for example the helper protocol without backward compatibility).
   Any change to `src/`, `extension/`, `host/` or `scripts/install*` that is pushed to `main` must ship in a release
   with a bumped version. Docs, tests or CI only changes do not need one.
2. **`HOST_VERSION`** (integer in `src/host-version.js`). Increase it by one, and add a line to the comment above it,
   whenever the helper side changes: `host/` or any `src/` file the host imports (list above). The popup compares it
   with the installed helper and offers the update.

## Releases

Pushing a tag `vX.Y.Z` runs `.github/workflows/release.yml`: it checks that the tag equals the version in
`package.json` and `manifest.json`, builds, tests and publishes a GitHub release with two assets:

- `forms-solver-extension.zip`: the `extension/` folder, for users who load the unpacked extension.
- `forms-solver.tar.gz`: the whole project, used by `scripts/install.sh` and by the helper's "Update helper" button.

Asset names are fixed (no version in the name) because `releases/latest/download/<name>` URLs in `src/release.js`
and `scripts/install.sh` depend on them. Do not rename them.

Steps for a release, after the work itself is done and tested:

```sh
npm run bump -- minor            # or patch / major; prints the new version
npm run build && npm test
git add -A && git commit -m "Release vX.Y.Z: <short summary>"
git tag vX.Y.Z
git push origin main && git push origin vX.Y.Z
gh run watch $(gh run list --workflow release.yml --limit 1 --json databaseId -q '.[0].databaseId')
gh release view vX.Y.Z           # both assets must be listed
```

If the release workflow fails, fix the problem and release the next patch version. Never move, delete or reuse a
tag that was pushed.

How users get updates: the extension checks `releases/latest` on GitHub (at most every 6 hours, and when the popup
opens), shows "NEW" on the toolbar icon and an update notice in the popup. An outdated helper shows "!" and an
"Update helper" button (copies installed with `install.sh`) or the `git pull && npm run install-host` hint (git clones).
