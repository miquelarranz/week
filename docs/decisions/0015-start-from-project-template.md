# 0015: Start from project-template

Status: accepted

week was generated from project-template as a `monorepo` project, so tooling (Biome, gitleaks, Node pin, secret-scan workflow) follows one standard and can be updated with `copier update`.

Considered: copying files by hand (drifts per project) and a one-time script (no updates).

Consequence: template-managed files are re-applied on update; `README.md`, `CLAUDE.md` and `docs/` are written once and owned by the project.
