import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";

import { configuration, configurationMigrations } from ".";

const legacy = z.object({ pairs: z.array(z.string()).optional() });
const v1 = z.object({ pairs: z.array(z.string()) });
const v2 = z.object({ mappings: z.array(z.string()), batchSize: z.number().default(50) });

describe("configurationMigrations types", () => {
  it("types each step's input from the previous step's schema", () => {
    configurationMigrations({ legacy })
      .step({
        version: "config-v1",
        schema: v1,
        up: (previous) => {
          expectTypeOf(previous).toEqualTypeOf<{ pairs?: string[] | undefined }>();
          return { pairs: previous.pairs ?? [] };
        },
      })
      .step({
        version: "config-v2",
        schema: v2,
        up: (previous) => {
          expectTypeOf(previous).toEqualTypeOf<{ pairs: string[] }>();
          // Step output is the next schema's input: defaulted fields may be omitted.
          return { mappings: previous.pairs };
        },
        down: (value) => {
          // Down input is the validated value: defaults are filled in.
          expectTypeOf(value).toEqualTypeOf<{ mappings: string[]; batchSize: number }>();
          return { pairs: value.mappings };
        },
      });
  });

  it("rejects a step whose output doesn't match its schema", () => {
    configurationMigrations()
      .step({ version: "a", schema: v1 })
      .step({
        version: "b",
        schema: v2,
        // @ts-expect-error mappings must be string[]
        up: (previous) => ({ mappings: previous.pairs.length }),
      });
  });

  it("rejects a duplicate version", () => {
    configurationMigrations()
      .step({ version: "a", schema: v1 })
      // @ts-expect-error "a" is already in the chain
      .step({ version: "a", schema: v1, up: (value) => value });
  });

  it("requires up after the first step and forbids it on the first", () => {
    // @ts-expect-error the first step has no predecessor
    configurationMigrations().step({ version: "a", schema: v1, up: () => ({ pairs: [] }) });
    configurationMigrations()
      .step({ version: "a", schema: v1 })
      // @ts-expect-error up is required
      .step({ version: "b", schema: v2 });
  });

  it("derives the scope literally and types migrate's result", async () => {
    const migrations = configurationMigrations({ legacy })
      .step({ version: "config-v1", schema: v1, up: (p) => ({ pairs: p.pairs ?? [] }) })
      .step({ version: "config-v2", schema: v2, up: (p) => ({ mappings: p.pairs }) });
    expectTypeOf(migrations.version).toEqualTypeOf<"config-v2">();
    expectTypeOf(migrations.versionSchemas).toEqualTypeOf<{ "config-v1": typeof v1 }>();
    const result = await migrations.migrate({
      configurationVersion: "config-v1",
      configuration: {},
    });
    expectTypeOf(result.configurationVersion).toEqualTypeOf<"config-v2">();
    expectTypeOf(result.configuration).toEqualTypeOf<{ mappings: string[]; batchSize: number }>();
    const down = await migrations.migrate(
      { configurationVersion: "config-v2", configuration: {} },
      { to: "config-v1" },
    );
    expectTypeOf(down.configuration).toEqualTypeOf<{ pairs: string[] }>();
    // @ts-expect-error not a version in the chain
    await migrations.migrate(
      { configurationVersion: null, configuration: {} },
      { to: "config-v9" },
    );
    expectTypeOf(migrations.target("config-v1").version).toEqualTypeOf<"config-v1">();
  });

  it("plugs into configuration() and init", () => {
    const migrations = configurationMigrations({ legacy })
      .step({ version: "config-v1", schema: v1, up: (p) => ({ pairs: p.pairs ?? [] }) })
      .step({ version: "config-v2", schema: v2, up: (p) => ({ mappings: p.pairs }) });
    configuration({
      instance: { ...migrations.scope },
      init: {
        perform: async (context) => {
          if (context.configurationVersion === "config-v1") {
            expectTypeOf(context.configuration.pairs).toEqualTypeOf<readonly string[]>();
          }
          const { configuration: value } = await migrations.migrate(context);
          return { configuration: value };
        },
      },
    });
  });
});
