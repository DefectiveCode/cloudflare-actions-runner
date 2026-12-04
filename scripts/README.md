# Starved runner check

A live check, not part of CI. It runs a job on `runner=lite` that asks for more memory than its 256 MiB, then confirms from that step’s log that the program ran out of memory or the cgroup’s `oom_kill` counter rose while it ran (exit code 137 alone is not enough), and that every runner launched for that run has its container stopped and its GitHub registration removed without help. It costs a few minutes of `lite` compute and one failed workflow run.

You need a deployed installation, `gh` signed in with admin access to a test repository the GitHub App is installed on (needed to list its runners), and `wrangler` signed in to the Cloudflare account.

1. Copy `scripts/starved-runner.yml` to `.github/workflows/starved-runner.yml` on the test repository’s default branch.
2. Find the container application ID of `cloudflare-actions-runner-jobs` with `bunx wrangler containers list`.
3. Run it from this repository:

    ```sh
    bun scripts/starved-runner-check.ts --repo <owner/name> --app <application ID>
    ```

The script cancels the run after `--cancel-after` minutes (default 12) and fails if GitHub has not finished it `--finish-within` minutes later (default 5). It then allows `--stop-within` minutes (default 12) for cleanup. That default covers the 5 minute unclaimed timeout and the 5 minute maintenance tick; raise it if you raised the unclaimed timeout. Every command it runs is cut off at the same deadlines.

It exits 0 on PASS. It exits 1 if the log does not show memory running out, GitHub never finished the run, a container is still live, or a runner is still registered. It exits 2 if no runner was ever registered for the run, or one never had a listed container. A runner that dies before uploading its log cannot pass. Afterwards, check the dashboard’s **Runner problems** for the launch and its **Runner output**.
