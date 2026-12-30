<div align="center">
  <img src="https://prismatic.io/favicon-48x48.png" alt="Prismatic" />
  <h1>@prismatic-io/spectral</h1>
</div>

Spectral is the TypeScript SDK for building custom connectors and code-native integrations on [Prismatic](https://prismatic.io/docs/).

## Get started

The [Prism CLI](https://prismatic.io/docs/cli/) scaffolds a project with Spectral, a build, and tests already configured. Install it and log in:

```bash
npm install --global @prismatic-io/prism
prism login
```

Then create a connector or a code-native integration:

```bash
prism components:init my-connector
prism integrations:init my-integration
```

Each command creates a directory with the name you give it. Run `npm install` in that directory before you build. Your connector or integration is defined in `src/index.ts`.

To add Spectral to an existing project instead, run:

```bash
npm install @prismatic-io/spectral
```

## Write a connector

A connector packages actions, triggers, connections, and data sources for use in integrations. This connector has one action, which returns a greeting:

```ts
import { action, component, input, util } from "@prismatic-io/spectral";

const greet = action({
  display: { label: "Greet", description: "Return a greeting" },
  inputs: {
    name: input({
      label: "Name",
      type: "string",
      required: true,
      clean: util.types.toString,
    }),
  },
  perform: async (context, { name }) => {
    context.logger.info(`Greeting ${name}`);
    return { data: `Hello, ${name}` };
  },
});

export default component({
  key: "greeter",
  public: false,
  display: {
    label: "Greeter",
    description: "Greets people by name",
    iconPath: "icon.png",
  },
  actions: { greet },
});
```

From your project's directory, build the connector with `npm run build`, then publish it with `prism components:publish`.

## Write a code-native integration

A code-native integration is made up of one or more [flows](https://prismatic.io/docs/integrations/code-native/flows/), each with a function that runs when the flow is triggered. This integration has one flow, which logs the body of each webhook request it receives:

```ts
import { flow, integration } from "@prismatic-io/spectral";

const hello = flow({
  name: "Hello",
  stableKey: "hello",
  description: "Log the webhook payload",
  onExecution: async (context, params) => {
    context.logger.info("Received", params.onTrigger.results.body.data);
    return { data: null };
  },
});

export default integration({
  name: "Hello World",
  description: "Logs incoming webhook requests",
  flows: [hello],
});
```

From your project's directory, build the integration with `npm run build`, then import it and open it in Prismatic with `prism integrations:import --open`.

## Entry points

| Import from                      | For                                                                |
| -------------------------------- | ------------------------------------------------------------------ |
| `@prismatic-io/spectral`         | Connectors, integrations, types, and utilities                     |
| `@prismatic-io/spectral/http`    | The HTTP client, such as `createClient`                            |
| `@prismatic-io/spectral/testing` | Testing utilities, such as `createHarness` and `invokeFlow`        |
| `@prismatic-io/spectral/tsdown`  | Build hooks for connectors that are also published as npm packages |

Imports from `@prismatic-io/spectral/dist/` are deprecated. See the [10.35 upgrade guide](https://prismatic.io/docs/spectral/spectral-10-35-upgrade-guide/).

## Documentation

- [Set up your dev environment](https://prismatic.io/docs/custom-connectors/get-started/setup/)
- Connectors: [overview](https://prismatic.io/docs/custom-connectors/), [actions](https://prismatic.io/docs/custom-connectors/actions/), [triggers](https://prismatic.io/docs/custom-connectors/triggers/), [connections](https://prismatic.io/docs/custom-connectors/connections/), [data sources](https://prismatic.io/docs/custom-connectors/data-sources/), [unit testing](https://prismatic.io/docs/custom-connectors/unit-testing/), [publishing](https://prismatic.io/docs/custom-connectors/publishing/)
- Code-native integrations: [overview](https://prismatic.io/docs/integrations/code-native/), [first integration tutorial](https://prismatic.io/docs/get-started/build-integrations/first-integration-code-native/), [flows](https://prismatic.io/docs/integrations/code-native/flows/), [config wizard](https://prismatic.io/docs/integrations/code-native/config-wizard/), [testing](https://prismatic.io/docs/integrations/code-native/testing/)
- Upgrades: [Spectral codemods](https://prismatic.io/docs/spectral/spectral-codemods/) and the [`@prismatic-io/spectral-codemod` README](https://github.com/prismatic-io/spectral/tree/main/packages/spectral-codemod)
- [Example connectors and integrations](https://github.com/prismatic-io/examples)

## AI coding assistants

Prismatic's [agent skills](https://github.com/prismatic-io/agent-skills) teach your coding assistant to build, test, and deploy connectors and code-native integrations:

```bash
npx skills add prismatic-io/agent-skills
```

See the [agent skills documentation](https://prismatic.io/docs/agent-skills/).

## License

This package is [MIT licensed](https://github.com/prismatic-io/spectral/blob/main/packages/spectral/LICENSE).
