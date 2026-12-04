# Starved runner check

A live check, not part of CI. It runs a job on `runner=lite` that is too small to finish, then confirms that every container started for it stops without help once GitHub fails or cancels the job. It costs a few minutes of `lite` compute and one failed workflow run.

You need a deployed installation with no jobs running, `gh` signed in with write access to a test repository the GitHub App is installed on, and `wrangler` signed in to the Cloudflare account.

1. Copy `scripts/starved-runner.yml` to `.github/workflows/starved-runner.yml` on the test repository’s default branch.
2. Find the container application ID of `cloudflare-actions-runner-jobs` with `bunx wrangler containers list`.
3. Run it from this repository:

    ```sh
    bun scripts/starved-runner-check.ts --repo <owner/name> --app <application ID>
    ```

The script cancels the run after `--cancel-after` minutes (default 12) if GitHub has not finished the job, then allows `--stop-within` minutes (default 12) for the containers to stop. The default covers the 5 minute unclaimed timeout and the 5 minute maintenance tick; raise it if you raised the unclaimed timeout.

It exits 0 on PASS, 1 if a container is still live, and 2 if no container was ever listed. Afterwards, check the dashboard’s **Runner problems** for the launch and its **Runner output**.
