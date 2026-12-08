# Desktop capture app: install and update (Linux)

Pushing a version tag builds the capture app and attaches the packages to a GitHub release (`.github/workflows/desktop-release.yml`). Pull requests never build or publish a release. The version in the package is the tag without the `v`.

Release (maintainer):

```sh
git tag v0.1.0 && git push origin v0.1.0
```

Install from the release page (Releases, newest tag):

- **deb** (Ubuntu, Debian; recommended, sets up the sandbox and an AppArmor profile for Ubuntu 24.04): `sudo apt install ./week-capture-<version>-amd64.deb`, then run `week-capture`.
- **AppImage**: `chmod +x week-capture-<version>-x86_64.AppImage && ./week-capture-<version>-x86_64.AppImage`. On Ubuntu 24.04 the sandbox can be blocked by AppArmor; use the deb there.

First run shows a setup form (API URL, capture token, shortcut); see [`apps/desktop/CLAUDE.md`](../apps/desktop/CLAUDE.md).

Update: there is no auto-update. Download the newer release and install it again (`sudo apt install ./<new>.deb` upgrades in place, or replace the AppImage). Settings stay. Remove with `sudo apt remove week-capture`.

Build locally: `pnpm --filter @week/desktop package` writes the packages to `apps/desktop/release/`. The packages are unsigned.

## Spaces

The capture box sends no `spaceId`, so every desktop capture lands in the default space. There is no space picker: a `capture` token cannot choose a space (the API answers 403, ADR 0007).
