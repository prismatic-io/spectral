<div align="center">
  <img src="https://prismatic.io/favicon-48x48.png" alt="Prismatic" />
  <h1>Spectral</h1>
</div>

Spectral is the TypeScript SDK for building custom connectors and code-native integrations on [Prismatic](https://prismatic.io/docs/). This monorepo contains the SDK and its supporting packages.

To start building, see the [SDK README](packages/spectral/README.md) or the [documentation](#documentation).

## Packages

| Package                                                                   | Description                                                                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [`@prismatic-io/spectral`](packages/spectral)                             | The SDK: functions, types, an HTTP client, and testing utilities for connectors and code-native integrations |
| [`@prismatic-io/spectral-codemod`](packages/spectral-codemod)             | Codemods that migrate projects to newer Spectral releases                                                    |
| [`@prismatic-io/eslint-config-spectral`](packages/eslint-config-spectral) | ESLint config for projects that use the legacy toolchain (webpack, Jest, and ESLint)                         |
| [`@prismatic-io/eslint-plugin-spectral`](packages/eslint-plugin-spectral) | ESLint rules for the sections that group logs in code-native flows; included in the ESLint config            |

## Documentation

- [Set up your dev environment](https://prismatic.io/docs/custom-connectors/get-started/setup/)
- [Custom connectors](https://prismatic.io/docs/custom-connectors/)
- [Code-native integrations](https://prismatic.io/docs/integrations/code-native/)
- [Spectral codemods](https://prismatic.io/docs/spectral/spectral-codemods/)

## Related repositories

- [agent-skills](https://github.com/prismatic-io/agent-skills): skills that help AI coding assistants build connectors and integrations with Spectral
- [examples](https://github.com/prismatic-io/examples): example connectors and integrations
- [prism](https://github.com/prismatic-io/prism): the CLI that scaffolds, publishes, and imports Spectral projects

## Building locally

This repo uses [`mise`](https://mise.jdx.dev/) to manage toolchain versions (`node`, `bun`, and `gh`) and common tasks. From the repo root:

```bash
mise install       # install the toolchain
bun install        # install node dependencies
mise run build     # build all workspace packages
mise run test      # build, then run the test suites
mise run validate  # run every CI check: formatting, lint, tests, and type tests
```

To test a change in another project, run `bun pm pack` or `bun link` from the package's directory.

## License

This repository is [MIT licensed](LICENSE).
