# 0001: Host on Fly.io

Status: accepted (2026-12-01)

Fly.io's Free plan likely covers a small app plus Postgres, and one account can hold many small apps. Kubernetes and Terraform are out for v1.

Portability rule: the app must not depend on Fly. A plain `Dockerfile` per app, configuration only through environment variables, standard Postgres, and `fly.toml` as the only Fly-specific file. Moving host later means new deploy config, no code change.
