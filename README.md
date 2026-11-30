<p align="center">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://defectivecode.com/logos/logo-animated-dark.png">
      <img width="450" alt="Defective Code Logo" src="https://defectivecode.com/logos/logo-animated-light.png">
    </picture>
</p>

# Cloudflare Actions Runner

Cloudflare Actions Runner runs a one-job proof on a Linux x64 Cloudflare Container using GitHub’s official runner image.

Read the [project guide](docs/en.md) to run the proof and verify shutdown.

## Development

Use Bun 1.4.5 to install dependencies and check the fixture locally:

```sh
bun install --frozen-lockfile
bun test tests/proof.test.ts
bun run typecheck
bun --bun run format:check
bun --bun run package:check
```

Run `bun --bun run format` to apply formatting.

## Dashboard preview

The dashboard is a server-rendered TanStack Start app in `preview/`. It displays recorded GitHub Actions history through a single server function and loads its data and assets locally. Runner limits are saved in your browser; they do not configure a runner or change the recorded jobs.

After installing dependencies, start the development server and open the local URL Vite prints:

```sh
bun run dev
```

Build and type-check into `node_modules/.cache/dashboard-preview-site/`, then serve that build on `http://127.0.0.1:48174`:

```sh
bun run build
bun run preview
```

The build regenerates `preview/src/routeTree.gen.ts`; commit it when routes change.

## Community support

Ask GitHub Actions questions on [Stack Overflow](https://stackoverflow.com/questions/tagged/github-actions).
To report a bug or suggest a feature, [open an issue](https://github.com/DefectiveCode/cloudflare-actions-runner/issues/new/choose).
For security vulnerabilities, follow the private reporting instructions in [SECURITY.md](SECURITY.md).

## License

The MIT License (MIT). Please see [License File](LICENSE.md) for more information.
