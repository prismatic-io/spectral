import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ConfigurationMigrationError, configurationMigrations } from "./configurationMigrations";

const legacy = z.object({
  pairs: z.array(z.object({ source: z.string(), destination: z.string() })).optional(),
});
const v1 = z.object({ pairs: z.array(z.object({ source: z.string(), destination: z.string() })) });
const v2 = z.object({
  mappings: z.array(z.object({ source: z.string(), destination: z.string() })),
  batchSize: z.number().default(50),
});
const v3 = z.object({
  mappings: z.array(z.object({ from: z.string(), to: z.string() })),
  batchSize: z.number(),
});

const migrations = configurationMigrations({ legacy })
  .step({ version: "config-v1", schema: v1, up: (value) => ({ pairs: value.pairs ?? [] }) })
  .step({
    version: "config-v2",
    schema: v2,
    up: (value) => ({ mappings: value.pairs }),
    down: (value) => ({ pairs: value.mappings }),
  })
  .step({
    version: "config-v3",
    schema: v3,
    up: (value) => ({
      mappings: value.mappings.map(({ source, destination }) => ({
        from: source,
        to: destination,
      })),
      batchSize: value.batchSize,
    }),
    down: (value) => ({
      mappings: value.mappings.map(({ from, to }) => ({ source: from, destination: to })),
      batchSize: value.batchSize,
    }),
  });

const row = { source: "a", destination: "b" };

describe("configurationMigrations", () => {
  it("derives the published scope from the chain", () => {
    expect(migrations.version).toBe("config-v3");
    expect(migrations.schema).toBe(v3);
    expect(Object.keys(migrations.versionSchemas)).toEqual(["config-v1", "config-v2"]);
    expect(migrations.configPagesSchema).toBe(legacy);
    expect(migrations.versions).toEqual([null, "config-v1", "config-v2", "config-v3"]);
  });

  it("migrates up from every stored version, validating each step", async () => {
    const fromLegacy = await migrations.migrate({
      configurationVersion: null,
      configuration: { pairs: [row] },
    });
    expect(fromLegacy).toEqual({
      configurationVersion: "config-v3",
      configuration: { mappings: [{ from: "a", to: "b" }], batchSize: 50 },
      previousVersion: null,
      fresh: false,
      applied: [
        { from: null, to: "config-v1", direction: "up" },
        { from: "config-v1", to: "config-v2", direction: "up" },
        { from: "config-v2", to: "config-v3", direction: "up" },
      ],
    });
    const fromV2 = await migrations.migrate({
      configurationVersion: "config-v2",
      configuration: { mappings: [row], batchSize: 10 },
    });
    expect(fromV2.configuration).toEqual({ mappings: [{ from: "a", to: "b" }], batchSize: 10 });
    expect(fromV2.applied).toHaveLength(1);
  });

  it("returns a current value unchanged apart from schema parsing", async () => {
    const value = { mappings: [{ from: "a", to: "b" }], batchSize: 5 };
    const result = await migrations.migrate({
      configurationVersion: "config-v3",
      configuration: value,
    });
    expect(result.configuration).toEqual(value);
    expect(result.applied).toEqual([]);
  });

  it("returns an incomplete value at the target version untouched", async () => {
    const result = await migrations.migrate({
      configurationVersion: "config-v3",
      configuration: {},
    });
    expect(result).toMatchObject({ configuration: {}, applied: [], fresh: false });
  });

  it("strips keys the platform overlays from the target version's defaults", async () => {
    const result = await migrations.migrate({
      configurationVersion: "config-v1",
      configuration: { pairs: [row], batchSize: 99, mappings: [] },
    });
    expect(result.configuration).toEqual({ mappings: [{ from: "a", to: "b" }], batchSize: 50 });
  });

  it("migrates down to an earlier target", async () => {
    const result = await migrations.migrate(
      {
        configurationVersion: "config-v3",
        configuration: { mappings: [{ from: "a", to: "b" }], batchSize: 7 },
      },
      { to: "config-v1" },
    );
    expect(result.configuration).toEqual({ pairs: [row] });
    expect(result.applied.map(({ direction }) => direction)).toEqual(["down", "down"]);
  });

  it("targets an earlier version for a rollback release", async () => {
    const rollback = migrations.target("config-v2");
    expect(rollback.version).toBe("config-v2");
    expect(Object.keys(rollback.versionSchemas)).toEqual(["config-v1", "config-v3"]);
    const result = await rollback.migrate({
      configurationVersion: "config-v3",
      configuration: { mappings: [{ from: "a", to: "b" }], batchSize: 7 },
    });
    expect(result).toMatchObject({
      configurationVersion: "config-v2",
      configuration: { mappings: [row], batchSize: 7 },
    });
  });

  it("refuses a down migration that was never written", async () => {
    const forwardOnly = configurationMigrations()
      .step({ version: "a", schema: z.object({ n: z.number() }) })
      .step({ version: "b", schema: z.object({ m: z.number() }), up: ({ n }) => ({ m: n }) });
    await expect(
      forwardOnly.target("a").migrate({ configurationVersion: "b", configuration: { m: 1 } }),
    ).rejects.toMatchObject({ code: "MISSING_DOWN", from: "b", to: "a", direction: "down" });
  });

  it("reports unknown versions unless the author handles them", async () => {
    const input = { configurationVersion: "config-v9", configuration: { anything: true } };
    await expect(migrations.migrate(input)).rejects.toMatchObject({
      code: "UNKNOWN_VERSION",
      from: "config-v9",
    });
    const reset = await migrations.migrate(input, {
      onUnknown: () => ({ mappings: [], batchSize: 1 }),
    });
    expect(reset).toMatchObject({
      configuration: { mappings: [], batchSize: 1 },
      previousVersion: "config-v9",
      applied: [],
    });
  });

  it("names the step whose output fails validation", async () => {
    const broken = configurationMigrations()
      .step({ version: "a", schema: z.object({ n: z.number() }) })
      .step({
        version: "b",
        schema: z.object({ s: z.string() }),
        up: () => ({ s: 1 as unknown as string }),
      });
    const error = await broken
      .migrate({ configurationVersion: "a", configuration: { n: 1 } })
      .catch((e) => e);
    expect(error).toBeInstanceOf(ConfigurationMigrationError);
    expect(error).toMatchObject({ code: "INVALID_VALUE", from: "a", to: "b", direction: "up" });
    expect(error.message).toContain('after up "a" -> "b"');
  });

  it("wraps a throwing step", async () => {
    const throwing = configurationMigrations()
      .step({ version: "a", schema: z.object({}) })
      .step({
        version: "b",
        schema: z.object({}),
        up: () => {
          throw new Error("boom");
        },
      });
    await expect(
      throwing.migrate({ configurationVersion: "a", configuration: {} }),
    ).rejects.toMatchObject({
      code: "STEP_FAILED",
      message: 'Migration up "a" -> "b" failed: boom',
    });
  });

  it("rejects duplicate versions at runtime too", () => {
    const chain = configurationMigrations().step({ version: "a", schema: z.object({}) });
    expect(() =>
      (chain.step as (definition: unknown) => unknown)({
        version: "a",
        schema: z.object({}),
        up: (v: unknown) => v,
      }),
    ).toThrow('Configuration version "a" is already in the chain.');
  });

  it("treats a missing version as fresh when the chain has no legacy root", async () => {
    const chain = configurationMigrations()
      .step({ version: "a", schema: z.object({ n: z.number() }) })
      .step({ version: "b", schema: z.object({ m: z.number() }), up: ({ n }) => ({ m: n }) });
    expect(await chain.migrate({ configurationVersion: null, configuration: {} })).toEqual({
      configurationVersion: "b",
      configuration: {},
      previousVersion: null,
      fresh: true,
      applied: [],
    });
    const seeded = await chain.migrate(
      { configurationVersion: null, configuration: {} },
      { onFresh: () => ({ m: 1 }) },
    );
    expect(seeded.configuration).toEqual({ m: 1 });
    await expect(
      chain.migrate(
        { configurationVersion: null, configuration: {} },
        { onFresh: () => ({}) as never },
      ),
    ).rejects.toMatchObject({ code: "INVALID_VALUE" });
  });

  it("passes literal JSON Schema values through without validation", async () => {
    const chain = configurationMigrations()
      .step({
        version: "a",
        schema: { type: "object", properties: { n: { type: "number" } } } as const,
      })
      .step({
        version: "b",
        schema: { type: "object", properties: { m: { type: "number" } } } as const,
        up: (value) => ({ m: value.n }),
      });
    const result = await chain.migrate({ configurationVersion: "a", configuration: { n: 2 } });
    expect(result.configuration).toEqual({ m: 2 });
  });
});
