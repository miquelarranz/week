# Secret scanning

`.github/workflows/secret-scan.yml` runs gitleaks (pinned version, checksum verified) on every pull request (all its commits, not only the last), on pushes to `main`, and weekly over the full history. Rules: gitleaks defaults plus Fly and Netlify tokens in `.gitleaks.toml`. Findings are redacted in the log (rule, file and commit, never the value). A failed download fails the job. The only baseline entry is an old, already rotated backup key, recorded by commit fingerprint in `.gitleaksignore`.

If the scan fails: **rotate the secret first** (treat it as public the moment it was pushed), then remove it from the code. Only if the secret is already rotated or fake, add its fingerprint (from the log) to `.gitleaksignore` with a comment saying why; never the value. Optional local check before pushing: `gitleaks git --config .gitleaks.toml --redact .`. Add the `gitleaks` job as a required check in branch protection.
