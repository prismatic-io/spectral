import type { FromSchema } from "json-schema-to-ts";
import type { ZodType } from "zod";
import type { ConfigurationValue, JsonSchema, SchemaInput } from "./types/IntegrationConfiguration";

/**
 * Declared, ordered configuration migrations. The chain is linear by
 * construction: each step names only the version it produces, and its input is
 * whatever the step before it produced. Authors call `migrate` from `init`.
 */

/** What a schema accepts. Stored and step-returned values are this shape. */
export type ConfigurationInput<TSchema extends SchemaInput> = TSchema extends ZodType
  ? TSchema["_zod"]["input"]
  : TSchema extends JsonSchema
    ? FromSchema<TSchema>
    : never;

export interface ConfigurationMigrationStep<
  TVersion extends string = string,
  TSchema extends SchemaInput = SchemaInput,
  TPrevious extends SchemaInput | undefined = SchemaInput | undefined,
> {
  version: TVersion;
  schema: TSchema;
  /** Converts the previous version's validated value into this version's input. */
  up?: TPrevious extends SchemaInput
    ? (previous: ConfigurationValue<TPrevious>) => ConfigurationInput<TSchema>
    : never;
  /** Converts this version's validated value back into the previous version's input. */
  down?: TPrevious extends SchemaInput
    ? (value: ConfigurationValue<TSchema>) => ConfigurationInput<TPrevious>
    : never;
}

type StepDefinition<
  TVersion extends string,
  TSchema extends SchemaInput,
  TPrevious extends SchemaInput | undefined,
> = TPrevious extends SchemaInput
  ? {
      version: TVersion;
      schema: TSchema;
      up: (previous: ConfigurationValue<TPrevious>) => ConfigurationInput<TSchema>;
      down?: (value: ConfigurationValue<TSchema>) => ConfigurationInput<TPrevious>;
    }
  : { version: TVersion; schema: TSchema; up?: never; down?: never };

type DuplicateVersionGuard<TVersion extends string, TVersions extends string> = [TVersion] extends [
  TVersions,
]
  ? { duplicateVersion: `"${TVersion}" is already in the chain` }
  : unknown;

export type ConfigurationMigrationDirection = "up" | "down";

export interface AppliedConfigurationMigration {
  from: string | null;
  to: string | null;
  direction: ConfigurationMigrationDirection;
}

export type ConfigurationMigrationErrorCode =
  | "UNKNOWN_VERSION"
  | "UNKNOWN_TARGET"
  | "MISSING_DOWN"
  | "STEP_FAILED"
  | "INVALID_VALUE";

/** A failed chain. Nothing is returned, so the stored value is left as it was. */
export class ConfigurationMigrationError extends Error {
  readonly code: ConfigurationMigrationErrorCode;
  readonly from: string | null | undefined;
  readonly to: string | null | undefined;
  readonly direction: ConfigurationMigrationDirection | undefined;
  readonly issues: readonly unknown[];
  constructor(params: {
    code: ConfigurationMigrationErrorCode;
    message: string;
    from?: string | null;
    to?: string | null;
    direction?: ConfigurationMigrationDirection;
    issues?: readonly unknown[];
    cause?: unknown;
  }) {
    super(params.message, { cause: params.cause });
    this.name = "ConfigurationMigrationError";
    this.code = params.code;
    this.from = params.from;
    this.to = params.to;
    this.direction = params.direction;
    this.issues = params.issues ?? [];
  }
}

export interface ConfigurationMigrationInput {
  configurationVersion: unknown;
  configuration: unknown;
}

export interface ConfigurationMigrationResult<TVersion extends string, TValue> {
  configurationVersion: TVersion;
  configuration: TValue;
  /** The stored version the chain started from. */
  previousVersion: string | null;
  /** Nothing was saved yet: the platform sent no version and this chain has no legacy root. */
  fresh: boolean;
  applied: AppliedConfigurationMigration[];
}

interface Node {
  version: string | null;
  schema: SchemaInput;
  up?: (value: unknown) => unknown;
  down?: (value: unknown) => unknown;
}

interface StandardIssue {
  message: string;
  path?: readonly unknown[];
}
interface StandardValidator {
  "~standard": {
    validate: (
      value: unknown,
    ) =>
      | { value: unknown; issues?: undefined }
      | { issues: readonly StandardIssue[] }
      | Promise<{ value: unknown; issues?: undefined } | { issues: readonly StandardIssue[] }>;
  };
}

const isStandardSchema = (schema: SchemaInput): schema is SchemaInput & StandardValidator =>
  typeof schema === "object" &&
  schema !== null &&
  "~standard" in schema &&
  typeof (schema as Partial<StandardValidator>)["~standard"]?.validate === "function";

/**
 * Validates through Standard Schema so any compliant library works. A literal
 * JSON Schema has no validator of its own, so its values pass through as-is.
 */
const validate = async (
  node: Node,
  value: unknown,
  step: Pick<AppliedConfigurationMigration, "from" | "to" | "direction"> | undefined,
): Promise<unknown> => {
  if (!isStandardSchema(node.schema)) return value;
  const result = await node.schema["~standard"].validate(value);
  if (!result.issues) return result.value;
  const label = node.version === null ? "legacy configuration" : `"${node.version}"`;
  const where = step
    ? ` after ${step.direction} ${formatVersion(step.from)} -> ${formatVersion(step.to)}`
    : "";
  throw new ConfigurationMigrationError({
    code: "INVALID_VALUE",
    message: `Value does not match ${label}${where}: ${result.issues
      .map((issue) => `${issue.path?.length ? `${issue.path.join(".")}: ` : ""}${issue.message}`)
      .join("; ")}`,
    issues: result.issues,
    ...step,
  });
};

const formatVersion = (version: string | null | undefined) =>
  version === null || version === undefined ? "legacy" : `"${version}"`;

export interface ConfigurationMigrationsOptions<TLegacy extends SchemaInput | undefined> {
  /** Values saved through config pages, which have no version. */
  legacy?: TLegacy;
}

type VersionSchemasOf<TMap extends Record<string, SchemaInput>, TCurrent extends string> = Omit<
  TMap,
  TCurrent
>;

export interface ConfigurationMigrationScope<
  TMap extends Record<string, SchemaInput>,
  TCurrent extends keyof TMap & string,
  TLegacy extends SchemaInput | undefined,
> {
  schema: TMap[TCurrent];
  version: TCurrent;
  versionSchemas: VersionSchemasOf<TMap, TCurrent>;
  configPagesSchema: TLegacy;
}

export class ConfigurationMigrations<
  TMap extends Record<string, SchemaInput>,
  TCurrent extends keyof TMap & string,
  TLegacy extends SchemaInput | undefined,
  TLast extends SchemaInput | undefined,
  TTarget extends keyof TMap & string = TCurrent,
> {
  readonly #nodes: readonly Node[];
  readonly #target: string | undefined;

  constructor(nodes: readonly Node[], target?: string) {
    this.#nodes = nodes;
    this.#target = target;
  }

  /** Appends the next version. Its input is the previous step's value. */
  step<const TVersion extends string, const TSchema extends SchemaInput>(
    definition: StepDefinition<TVersion, TSchema, TLast> &
      DuplicateVersionGuard<TVersion, keyof TMap & string>,
  ): ConfigurationMigrations<TMap & Record<TVersion, TSchema>, TVersion, TLegacy, TSchema> {
    const { version, schema, up, down } = definition as Node & { version: string };
    if (typeof version !== "string" || !version)
      throw new Error("A configuration migration step needs a version.");
    if (this.#nodes.some((node) => node.version === version))
      throw new Error(`Configuration version "${version}" is already in the chain.`);
    if (this.#nodes.length && typeof up !== "function")
      throw new Error(`Configuration version "${version}" needs an up migration.`);
    // Generics come from the signature; inferring them from `new` recurses.
    return new ConfigurationMigrations([...this.#nodes, { version, schema, up, down }]) as never;
  }

  /** A view of the same chain whose current version is an earlier one. */
  target<const TVersion extends keyof TMap & string>(
    version: TVersion,
  ): ConfigurationMigrations<TMap, TCurrent, TLegacy, TLast, TVersion> {
    this.#indexOf(version, "UNKNOWN_TARGET");
    return new ConfigurationMigrations(this.#nodes, version) as never;
  }

  get #current(): Node {
    const target = this.#target ?? this.#nodes.at(-1)?.version;
    const node = this.#nodes.find((candidate) => candidate.version === target);
    if (!node || node.version === null)
      throw new Error("Configuration migrations need at least one versioned step.");
    return node;
  }

  get version(): TTarget {
    return this.#current.version as TTarget;
  }

  get schema(): TMap[TTarget] {
    return this.#current.schema as TMap[TTarget];
  }

  get versionSchemas(): VersionSchemasOf<TMap, TTarget> {
    return Object.fromEntries(
      this.#nodes.flatMap((node) =>
        node.version === null || node === this.#current ? [] : [[node.version, node.schema]],
      ),
    ) as VersionSchemasOf<TMap, TTarget>;
  }

  get configPagesSchema(): TLegacy {
    const [root] = this.#nodes;
    return (root?.version === null ? root.schema : undefined) as TLegacy;
  }

  /** Spread into `configuration({ instance })` so the published schemas come from the chain. */
  get scope(): ConfigurationMigrationScope<TMap, TTarget, TLegacy> {
    return {
      schema: this.schema,
      version: this.version,
      versionSchemas: this.versionSchemas,
      configPagesSchema: this.configPagesSchema,
    };
  }

  /** Every version in order, the legacy root first when declared. */
  get versions(): (string | null)[] {
    return this.#nodes.map((node) => node.version);
  }

  #indexOf(version: unknown, code: "UNKNOWN_VERSION" | "UNKNOWN_TARGET"): number {
    const index = this.#nodes.findIndex((node) => node.version === version);
    if (index === -1)
      throw new ConfigurationMigrationError({
        code,
        message:
          code === "UNKNOWN_VERSION"
            ? `Stored configuration version ${formatVersion(version as string | null)} is not in this chain (${this.versions
                .map(formatVersion)
                .join(" -> ")}).`
            : `Target configuration version ${formatVersion(version as string | null)} is not in this chain.`,
        from: typeof version === "string" ? version : null,
      });
    return index;
  }

  /**
   * Walks the chain from the stored version to the target, validating each
   * value against its version's schema. Takes `init`'s context directly.
   */
  async migrate<const TTo extends keyof TMap & string = TTarget>(
    input: ConfigurationMigrationInput,
    options: {
      to?: TTo;
      /** Called for a stored version this chain doesn't know; its return is validated against the target. */
      onUnknown?: (value: unknown, version: unknown) => ConfigurationInput<TMap[TTo]>;
      /**
       * Called when nothing was saved yet. The platform sends the target version's defaults;
       * without this hook they are returned unvalidated, since a new form can be incomplete.
       */
      onFresh?: (defaults: unknown) => ConfigurationInput<TMap[TTo]>;
    } = {},
  ): Promise<ConfigurationMigrationResult<TTo, ConfigurationValue<TMap[TTo]>>> {
    const targetVersion = (options.to ?? this.version) as TTo;
    const targetIndex = this.#indexOf(targetVersion, "UNKNOWN_TARGET");
    const target = this.#nodes[targetIndex];
    const storedVersion = input.configurationVersion;
    const previousVersion = typeof storedVersion === "string" ? storedVersion : null;
    const fresh =
      storedVersion === null || storedVersion === undefined
        ? this.#nodes[0]?.version !== null
        : false;
    if (fresh) {
      return {
        configurationVersion: targetVersion,
        configuration: (options.onFresh
          ? await validate(target, options.onFresh(input.configuration), undefined)
          : input.configuration) as ConfigurationValue<TMap[TTo]>,
        previousVersion: null,
        fresh: true,
        applied: [],
      };
    }

    const known = this.#nodes.some((node) => node.version === (storedVersion ?? null));

    if (!known && options.onUnknown) {
      return {
        configurationVersion: targetVersion,
        configuration: (await validate(
          target,
          options.onUnknown(input.configuration, storedVersion),
          undefined,
        )) as ConfigurationValue<TMap[TTo]>,
        previousVersion,
        fresh: false,
        applied: [],
      };
    }

    let index = this.#indexOf(storedVersion ?? null, "UNKNOWN_VERSION");
    if (index === targetIndex) {
      // Nothing to migrate. The platform also sends an unsaved instance this way (its
      // version, with the schema's defaults), so an incomplete value is expected here.
      return {
        configurationVersion: targetVersion,
        configuration: input.configuration as ConfigurationValue<TMap[TTo]>,
        previousVersion,
        fresh: false,
        applied: [],
      };
    }
    let value = await validate(this.#nodes[index], input.configuration, undefined);
    const applied: AppliedConfigurationMigration[] = [];

    while (index !== targetIndex) {
      const direction: ConfigurationMigrationDirection = index < targetIndex ? "up" : "down";
      const nextIndex = direction === "up" ? index + 1 : index - 1;
      const from = this.#nodes[index];
      const to = this.#nodes[nextIndex];
      const step = { from: from.version, to: to.version, direction };
      const transform = direction === "up" ? to.up : from.down;
      if (!transform)
        throw new ConfigurationMigrationError({
          code: "MISSING_DOWN",
          message: `Configuration version ${formatVersion(from.version)} has no down migration.`,
          ...step,
        });
      let next: unknown;
      try {
        next = await transform(value);
      } catch (cause) {
        throw new ConfigurationMigrationError({
          code: "STEP_FAILED",
          message: `Migration ${direction} ${formatVersion(from.version)} -> ${formatVersion(to.version)} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          cause,
          ...step,
        });
      }
      value = await validate(to, next, step);
      applied.push(step);
      index = nextIndex;
    }

    return {
      configurationVersion: targetVersion,
      configuration: value as ConfigurationValue<TMap[TTo]>,
      previousVersion,
      fresh: false,
      applied,
    };
  }
}

/**
 * Starts a configuration migration chain.
 *
 * @example
 * const migrations = configurationMigrations({ legacy: configPagesSchema })
 *   .step({ version: "config-v1", schema: v1, up: (legacy) => ({ pairs: legacy.pairs ?? [] }) })
 *   .step({
 *     version: "config-v2",
 *     schema: v2,
 *     up: (v1) => ({ mappings: v1.pairs }),
 *     down: (v2) => ({ pairs: v2.mappings }),
 *   });
 *
 * configuration({
 *   instance: { ...migrations.scope, connections },
 *   init: { perform: async (context) => ({ configuration: (await migrations.migrate(context)).configuration }) },
 * });
 */
export const configurationMigrations = <const TLegacy extends SchemaInput | undefined = undefined>(
  options: ConfigurationMigrationsOptions<TLegacy> = {},
): ConfigurationMigrations<
  Record<never, never>,
  never,
  TLegacy,
  TLegacy extends SchemaInput ? TLegacy : undefined
> =>
  new ConfigurationMigrations(
    options.legacy === undefined ? [] : [{ version: null, schema: options.legacy }],
  ) as never;
