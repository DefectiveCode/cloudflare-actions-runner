<p align="center">
    <a href="https://runners.defectivecode.com/">
        <picture>
            <source media="(prefers-color-scheme: dark)" srcset="https://defectivecode.com/logos/logo-animated-dark.png">
            <img width="450" alt="Defective Code Logo" src="https://defectivecode.com/logos/logo-animated-light.png">
        </picture>
    </a>
</p>

# [Defective Runners](https://runners.defectivecode.com/)

Run GitHub Actions jobs in your own Cloudflare account. Each job gets a fresh Linux machine that shuts down when the job finishes. Choose a machine size for each job and follow your runs and estimated costs in the dashboard.

[Visit the website](https://runners.defectivecode.com/) · [Documentation](https://runners.defectivecode.com/docs) · [Español](https://runners.defectivecode.com/es/docs) · [العربية](https://runners.defectivecode.com/ar/docs)

## Example

To run a job with 1 vCPU and 6 GiB of memory, replace its `runs-on` line in your workflow:

```yaml
runs-on: cloudflare=${{ github.run_id }}/runner=standard-2
```

If you’re switching from `ubuntu-latest`, add setup steps for any tools your job relied on having preinstalled.

## Get started

You’ll need Cloudflare Workers Paid and permission to create and install a GitHub App. Follow the [installation guide on our website](https://runners.defectivecode.com/docs#installation) to deploy Defective Runners, connect GitHub and run the demo.

[Compare machine sizes](https://runners.defectivecode.com/docs#machine-types), [set a spending cap](https://runners.defectivecode.com/docs#set-runner-limits), or [update an existing installation](https://runners.defectivecode.com/docs#updating).

## Community support

Ask GitHub Actions questions on [Stack Overflow](https://stackoverflow.com/questions/tagged/github-actions).
To report a bug or suggest a feature, [open an issue](https://github.com/DefectiveCode/cloudflare-actions-runner/issues/new/choose).
For security vulnerabilities, follow the private reporting instructions in [SECURITY.md](SECURITY.md).

## License

The MIT License (MIT). Please see [License File](LICENSE.md) for more information.
