import { z } from "zod/v4";

/** Shared metadata present on every leaf field. */
type Base = {
  name: string;
  description: string;
  /** Present on settings required before authentication can work. Collected in the /setup UI. */
  setup?: true;
};

export type LeafDef =
  | (Base & {
      kind: "string";
      schema: z.ZodType<string | undefined>;
      default?: string;
      multiline?: boolean;
    })
  | (Base & {
      kind: "number";
      schema: z.ZodType<number | undefined>;
      default?: number;
      min?: number;
      max?: number;
      step?: number;
    })
  | (Base & { kind: "boolean"; schema: z.ZodType<boolean>; default?: boolean })
  | (Base & {
      kind: "enum";
      schema: z.ZodType<string | undefined>;
      options: { value: string; label: string }[];
      default?: string;
    })
  | (Base & { kind: "secret"; schema: z.ZodType<string | undefined> })
  | (Base & { kind: "array"; schema: z.ZodType<string[]>; default?: string[] });

/** Branch label is stored under a symbol so it never collides with child keys during traversal. */
export const LABEL = Symbol("settingsGroupLabel");

export type SettingsNode = LeafDef | GroupNode;
type Node = SettingsNode;
export type GroupNode = { [key: string]: Node } & { [LABEL]: string };

/** Identity helper that brands a leaf and preserves its narrow literal types. */
function field<const T extends LeafDef>(def: T): T {
  return def;
}

/** Wraps child nodes with a display label kept on a symbol key. */
function group<const T extends Record<string, Node>>(
  label: string,
  children: T,
): T & { [LABEL]: string } {
  return { ...children, [LABEL]: label };
}

export const SETTINGS = {
  base: group("Base", {
    url: field({
      name: "Base URL",
      description: "Public URL of this deployment. Used to build OAuth redirect URIs.",
      kind: "string",
      schema: z.url().optional(),
      setup: true,
    }),
  }),
  api: group("API", {
    userAgent: field({
      name: "User-Agent",
      description: "Value sent as the User-Agent header on outgoing API requests.",
      kind: "string",
      schema: z.string().min(1).optional(),
      default: "tm-records-checker",
    }),
    tmx: group("TMX", {
      userId: field({
        name: "TMX user ID",
        description: "Your TMX numeric user ID — used to fetch your uploaded maps.",
        kind: "number",
        schema: z.coerce.number().int().positive().optional(),
        setup: true,
        min: 1,
      }),
    }),
    tmBasic: group("TM Basic", {
      username: field({
        name: "TM basic auth username",
        description: "Username for the Trackmania dedicated server basic auth API.",
        kind: "string",
        schema: z.string().min(1).optional(),
        setup: true,
      }),
      password: field({
        name: "TM basic auth password",
        description: "Password for the Trackmania dedicated server basic auth API.",
        kind: "secret",
        schema: z.string().min(1).optional(),
        setup: true,
      }),
    }),
    tmOauth: group("TM OAuth", {
      clientId: field({
        name: "TM OAuth client ID",
        description: "Trackmania OAuth application client ID.",
        kind: "string",
        schema: z.string().min(1).optional(),
        setup: true,
      }),
      clientSecret: field({
        name: "TM OAuth client secret",
        description: "Trackmania OAuth application client secret.",
        kind: "secret",
        schema: z.string().min(1).optional(),
        setup: true,
      }),
    }),
  }),
  github: group("GitHub", {
    clientId: field({
      name: "GitHub OAuth client ID",
      description: "Client ID of the GitHub OAuth application used for login.",
      kind: "string",
      schema: z.string().min(1).optional(),
      setup: true,
    }),
    clientSecret: field({
      name: "GitHub OAuth client secret",
      description: "Client secret of the GitHub OAuth application used for login.",
      kind: "secret",
      schema: z.string().min(1).optional(),
      setup: true,
    }),
    allowedUsers: field({
      name: "Allowed GitHub usernames",
      description: "One GitHub username per line. Only these users can log in.",
      kind: "array",
      schema: z.preprocess(
        (v) =>
          typeof v === "string"
            ? v
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean)
            : v,
        z.array(z.string().min(1)),
      ),
      default: [],
      setup: true,
    }),
  }),
  notifications: group("Notifications", {
    emptyCountBeforeNotify: field({
      name: "Empty count before notify",
      description: "How many consecutive empty record checks before sending a notification.",
      kind: "number",
      schema: z.coerce.number().int().positive().optional(),
      default: 5,
      min: 1,
    }),
    ntfy: group("ntfy", {
      baseUrl: field({
        name: "ntfy base URL",
        description:
          "Base URL for the ntfy push notification server. Leave blank to disable notifications.",
        kind: "string",
        schema: z.url().optional(),
        default: "https://ntfy.sh",
      }),
      topic: field({
        name: "ntfy topic",
        description: "The ntfy topic to publish notifications to.",
        kind: "string",
        schema: z.string().min(1).optional(),
      }),
      lengthLimit: field({
        name: "ntfy message length limit",
        description: "Truncate notifications longer than this many characters.",
        kind: "number",
        schema: z.coerce.number().int().positive().optional(),
        default: 4096,
        min: 1,
      }),
    }),
  }),
};

export type SettingsTree = typeof SETTINGS;

/* ------------------------------------------------------------------ *
 * Derived types — dot-path ids and per-id value types from the tree.
 * ------------------------------------------------------------------ */

type IsLeaf<N> = N extends { kind: string } ? true : false;

type Paths<T, Prefix extends string = ""> = {
  [K in keyof T & string]: IsLeaf<T[K]> extends true
    ? `${Prefix}${K}`
    : Paths<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

type LeafAt<T, Id extends string> = Id extends `${infer Head}.${infer Rest}`
  ? Head extends keyof T
    ? LeafAt<T[Head], Rest>
    : never
  : Id extends keyof T
    ? T[Id]
    : never;

export type SettingId = Paths<SettingsTree>;

export type SettingValue<Id extends SettingId> =
  LeafAt<SettingsTree, Id> extends { schema: infer S }
    ? S extends z.ZodType
      ? z.infer<S>
      : never
    : never;

/**
 * Shape of the form's value object: every leaf is a string (HTML input state),
 * branches stay nested. Used as Conform's useForm type argument so it knows the
 * form is nested rather than flat.
 */
export type SettingsFormShape<T = SettingsTree> = {
  [K in keyof T & string]: T[K] extends { kind: string } ? string : SettingsFormShape<T[K]>;
};

/* ------------------------------------------------------------------ *
 * Runtime traversal helpers.
 * ------------------------------------------------------------------ */

export function isLeaf(node: Node): node is LeafDef {
  return "kind" in node;
}

/** Flat list of every leaf with its dot-path id, in tree order. */
export const FLAT_SETTINGS: { id: SettingId; def: LeafDef }[] = (function flatten(
  node: GroupNode,
  prefix: string,
): { id: SettingId; def: LeafDef }[] {
  return Object.entries(node).flatMap(([key, child]) => {
    const id = prefix ? `${prefix}.${key}` : key;
    return isLeaf(child) ? [{ id: id as SettingId, def: child }] : flatten(child as GroupNode, id);
  });
})(SETTINGS as unknown as GroupNode, "");

const DEF_BY_ID = new Map<string, LeafDef>(FLAT_SETTINGS.map((e) => [e.id, e.def]));

export function getDef<Id extends SettingId>(id: Id): Extract<LeafAt<SettingsTree, Id>, LeafDef> {
  return DEF_BY_ID.get(id) as Extract<LeafAt<SettingsTree, Id>, LeafDef>;
}

export const SETUP_LEAVES = FLAT_SETTINGS.filter((e) => e.def.setup);

/* ------------------------------------------------------------------ *
 * Form schemas — nested z.object mirroring the tree, for Conform's
 * native nested-fieldset support (no dot-escaping needed).
 * ------------------------------------------------------------------ */

function toZod(node: Node): z.ZodTypeAny {
  if (isLeaf(node)) return node.schema as z.ZodTypeAny;
  return z.object(
    Object.fromEntries(Object.entries(node).map(([key, child]) => [key, toZod(child)])),
  );
}

export const settingsFormSchema = toZod(SETTINGS as unknown as GroupNode);

/** Makes a setup-required field's schema reject blank/empty submissions. */
function requireForSetup(def: LeafDef): z.ZodTypeAny {
  let schema = def.schema as z.ZodTypeAny;
  if (schema instanceof z.ZodOptional) {
    schema = (schema as z.ZodOptional<z.ZodTypeAny>).unwrap() as z.ZodTypeAny;
  }
  if (def.kind === "array") {
    // The array schema is wrapped in z.preprocess, so refine the parsed output
    // rather than calling .min() on the wrapper.
    schema = schema.refine((v: unknown) => Array.isArray(v) && v.length > 0, {
      message: "At least one value is required.",
    });
  }
  return schema;
}

/** Pruned tree containing only setup leaves (and the branches leading to them). */
export const SETUP_TREE: SettingsTree = (function prune(node: GroupNode): GroupNode {
  const out: Record<string, Node> = {};
  for (const [key, child] of Object.entries(node)) {
    if (isLeaf(child)) {
      if (child.setup) out[key] = child;
    } else {
      const sub = prune(child as GroupNode);
      if (Object.keys(sub).length > 0) out[key] = sub;
    }
  }
  return { ...out, [LABEL]: node[LABEL] } as GroupNode;
})(SETTINGS as unknown as GroupNode) as unknown as SettingsTree;

/** Setup schema: nested, pruned to setup leaves, with stricter (required) field schemas. */
function toSetupZod(node: GroupNode): z.ZodTypeAny | null {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [key, child] of Object.entries(node)) {
    if (isLeaf(child)) {
      if (child.setup) shape[key] = requireForSetup(child);
    } else {
      const sub = toSetupZod(child as GroupNode);
      if (sub) shape[key] = sub;
    }
  }
  return Object.keys(shape).length > 0 ? z.object(shape) : null;
}

export const setupFormSchema = toSetupZod(SETTINGS as unknown as GroupNode) ?? z.object({});

/* ------------------------------------------------------------------ *
 * Form value helpers — convert between the flat id-keyed store shape
 * and the nested shape Conform's form state uses.
 * ------------------------------------------------------------------ */

type FlatValues = Record<string, unknown>;
type NestedValues = { [key: string]: unknown };

/** Builds the nested defaultValue object for useForm from flat, id-keyed values. */
export function buildDefaultValue(tree: SettingsTree, values: FlatValues): NestedValues {
  function walk(node: GroupNode, prefix: string): NestedValues {
    const out: NestedValues = {};
    for (const [key, child] of Object.entries(node)) {
      const id = prefix ? `${prefix}.${key}` : key;
      if (isLeaf(child)) {
        const v = values[id];
        if (child.kind === "secret") out[key] = "";
        else if (child.kind === "array") out[key] = ((v as string[] | undefined) ?? []).join("\n");
        else if (v == null) out[key] = undefined;
        else out[key] = typeof v === "string" ? v : String(v);
      } else {
        out[key] = walk(child as GroupNode, id);
      }
    }
    return out;
  }
  return walk(tree as unknown as GroupNode, "");
}

/** Flattens a nested Conform submission value back to [id, value] pairs for storage. */
export function collectSubmission(tree: SettingsTree, value: unknown): [SettingId, unknown][] {
  function walk(node: GroupNode, val: NestedValues, prefix: string): [SettingId, unknown][] {
    return Object.entries(node).flatMap(([key, child]) => {
      const id = prefix ? `${prefix}.${key}` : key;
      const childVal = val?.[key];
      return isLeaf(child)
        ? ([[id as SettingId, childVal]] as [SettingId, unknown][])
        : walk(child as GroupNode, (childVal ?? {}) as NestedValues, id);
    });
  }
  return walk(tree as unknown as GroupNode, (value ?? {}) as NestedValues, "");
}
