<div align="center">
  <img src="https://prismatic.io/favicon-48x48.png" alt="Prismatic" />
  <h1>@prismatic-io/eslint-config-spectral</h1>
</div>

This package contains a recommended [ESLint](https://eslint.org/) configuration for [Prismatic](https://prismatic.io/docs/) connectors and code-native integrations built with [`@prismatic-io/spectral`](https://github.com/prismatic-io/spectral/tree/main/packages/spectral).

Use this package if your project uses the legacy toolchain (webpack, Jest, and ESLint). `prism components:init` and `prism integrations:init` scaffold new projects with [Biome](https://biomejs.dev/) instead, unless you pass `--toolchain legacy`. To move an existing project to Biome, see the [Spectral 10.22 upgrade guide](https://prismatic.io/docs/spectral/spectral-10-22-upgrade-guide/).

## Using the config

Install the config with ESLint 8:

```bash
npm install --save-dev @prismatic-io/eslint-config-spectral eslint@8
```

Then reference the config from an `eslintConfig` block in your `package.json` file:

```jsonc
"eslintConfig": {
  "root": true,
  "extends": ["@prismatic-io/eslint-config-spectral"]
}
```

Run it with `npx eslint --ext .ts .`. The config reads type information, so your project needs a `tsconfig.json`.

This config uses ESLint's older `eslintrc` format. ESLint 9 reads that format only when you set `ESLINT_USE_FLAT_CONFIG=false`, and ESLint 10 [removed support for it](https://eslint.org/docs/latest/use/migrate-to-10.0.0).

## Rules for code-native integrations

This config enables [`@prismatic-io/eslint-plugin-spectral`](https://github.com/prismatic-io/spectral/tree/main/packages/eslint-plugin-spectral), which
checks the `logger.section()` / `logger.sectionEnd()` calls used to group a code-native flow's
logs. Misusing them is not a crash — the runtime logs a warning and drops the section — so these
rules surface the mistake at lint time instead. Releases after 2.2.0 include them:

| Rule                                             | Catches                                                                    |
| ------------------------------------------------ | -------------------------------------------------------------------------- |
| `@prismatic-io/spectral/no-nested-section`       | A section opened while another is still open                               |
| `@prismatic-io/spectral/no-unclosed-section`     | A section never closed, or a `sectionEnd` with nothing open                |
| `@prismatic-io/spectral/section-label-match`     | A `sectionEnd` label that does not match the open section                  |
| `@prismatic-io/spectral/no-section-outside-flow` | A section opened in a helper rather than in a flow handler                 |
| `@prismatic-io/spectral/section-in-loop`         | A section opened in a loop, which can exhaust an execution's section limit |

Every rule above is an error except `section-in-loop`, which is a warning. A section opened in a
loop is not a mistake, but it opens one section per iteration and an execution records at most
1000, after which logs are still written but are no longer grouped. Since the rule cannot know how
many times a loop runs, it reports every one.

## License

This package is [MIT licensed](https://github.com/prismatic-io/spectral/blob/main/LICENSE).
