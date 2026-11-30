<p align="center">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://defectivecode.com/logos/logo-animated-dark.png">
      <img width="450" alt="Defective Code Logo" src="https://defectivecode.com/logos/logo-animated-light.png">
    </picture>
</p>

# Cloudflare Actions Runner

Cloudflare Actions Runner is a TypeScript project for running GitHub Actions jobs in your own Cloudflare account. There is no deployable runner yet.

Read the [project guide](docs/en.md) for the intended workflow and current status.

## Development

Use Bun 1.4.5 to install the development tools and check formatting:

```sh
bun install --frozen-lockfile
bun --bun run format:check
bun --bun run package:check
```

Run `bun --bun run format` to apply formatting.

## Dashboard preview

After installing dependencies, run `bun run dev` and open the local URL Vite prints. The dashboard displays recorded GitHub Actions history and loads its data and assets locally. Changes to preview settings are saved in your browser; they do not configure a runner or change the recorded jobs.

Run `bun run build` to type-check the project and build the static dashboard in `node_modules/.cache/dashboard-preview-site/`.

## Community support

Ask GitHub Actions questions on [Stack Overflow](https://stackoverflow.com/questions/tagged/github-actions).
To report a bug or suggest a feature, [open an issue](https://github.com/DefectiveCode/cloudflare-actions-runner/issues/new/choose).
For security vulnerabilities, follow the private reporting instructions in [SECURITY.md](SECURITY.md).

## License

The MIT License (MIT). Please see [License File](LICENSE.md) for more information.
