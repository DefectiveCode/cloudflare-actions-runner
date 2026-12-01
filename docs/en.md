# Cloudflare Actions Runner

Each queued job gets its own just-in-time runner in a Cloudflare Container, built from GitHub’s [official runner](https://github.com/actions/runner/releases/tag/v2.338.2) image. The runner takes one job and is removed.

## Connect GitHub

Claim the installation, then follow the setup guide at `/setup`.

1. **Connect GitHub.** Enter the organization that will own the app and a name that is unused on GitHub. GitHub creates a private app from a [manifest](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest), and its private key and webhook secret are stored in your Worker’s Durable Object. No repository webhook or token is needed.
2. **Choose repositories.** Install the app on the repositories that may use these runners.
3. **Runner limits.** Save the concurrent, timeout and retry limits. They have minimums only: running containers also count toward your Cloudflare account’s [container limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits), and GitHub applies its own [Actions limits](https://docs.github.com/en/actions/reference/limits) to jobs.
4. **Run a test.** Add the line below to a job and run it. The installation is verified once a job succeeds, its container stops and GitHub no longer lists the runner.

```yaml
runs-on: cloudflare=${{ github.run_id }}/runner=2cpu-linux-x64
```

The app asks for Administration (write) to register runners, and Actions and Metadata (read) to follow jobs.
