import { getInputProps, getTextareaProps, type FieldMetadata } from "@conform-to/react";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";
import { isLeaf, LABEL, type LeafDef, type SettingsNode } from "./registry";

// The renderer walks a heterogeneous tree of object fields (groups) and scalar
// fields (leaves). Typing every node as an object field keeps `getFieldset`
// available for branches; the form-control helpers accept any field shape, so
// the same type works for leaves too.
type AnyField = FieldMetadata<Record<string, unknown>>;
type Fieldset = Record<string, AnyField>;

/**
 * Renders a settings tree by walking its nested structure: branches become
 * labeled sections (descending into Conform's nested fieldsets), leaves become
 * field rows. Used by both the Settings and Setup routes.
 */
export function SettingsFields({
  tree,
  fields,
  values,
  showSetupBadge = false,
}: {
  tree: Record<string, SettingsNode>;
  fields: Fieldset;
  values: Record<string, unknown>;
  showSetupBadge?: boolean;
}) {
  return (
    <div className="flex flex-col gap-6">
      {Object.entries(tree).map(([key, node]) => (
        <NodeView
          key={key}
          node={node}
          meta={fields[key]}
          id={key}
          depth={0}
          values={values}
          showSetupBadge={showSetupBadge}
        />
      ))}
    </div>
  );
}

function NodeView({
  node,
  meta,
  id,
  depth,
  values,
  showSetupBadge,
}: {
  node: SettingsNode;
  meta: AnyField;
  id: string;
  depth: number;
  values: Record<string, unknown>;
  showSetupBadge: boolean;
}) {
  if (isLeaf(node)) {
    return (
      <FieldRow
        def={node}
        meta={meta}
        id={id}
        rawValue={values[id]}
        showSetupBadge={showSetupBadge}
      />
    );
  }

  const childFields = meta.getFieldset() as unknown as Fieldset;
  return (
    <section className="flex flex-col gap-4">
      {depth === 0 ? (
        <h2 className="font-heading text-lg font-semibold border-b pb-2">{node[LABEL]}</h2>
      ) : (
        <h3 className="text-sm font-semibold text-muted-foreground">{node[LABEL]}</h3>
      )}
      <div className={cn("flex flex-col gap-5", depth > 0 && "border-l pl-4")}>
        {Object.entries(node).map(([key, child]) => (
          <NodeView
            key={key}
            node={child}
            meta={childFields[key]}
            id={`${id}.${key}`}
            depth={depth + 1}
            values={values}
            showSetupBadge={showSetupBadge}
          />
        ))}
      </div>
    </section>
  );
}

function FieldRow({
  def,
  meta,
  id,
  rawValue,
  showSetupBadge,
}: {
  def: LeafDef;
  meta: AnyField;
  id: string;
  rawValue: unknown;
  showSetupBadge: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={meta.id}>
        {def.name}
        {showSetupBadge && def.setup && (
          <span className="text-xs text-muted-foreground font-normal">(required for setup)</span>
        )}
      </Label>
      <p className="text-xs text-muted-foreground">{def.description}</p>
      {/* Clearing a secret is only offered on the full Settings page (showSetupBadge),
          never during first-run setup where the secret is still required. */}
      <SettingControl def={def} meta={meta} id={id} rawValue={rawValue} allowClear={showSetupBadge} />
      {meta.errors && <p className="text-xs text-destructive">{meta.errors.join(", ")}</p>}
    </div>
  );
}

/** Form field name carrying the dot-path ids of secrets the user asked to clear. */
export const CLEAR_SECRET_FIELD = "__clearSecret";

function SettingControl({
  def,
  meta,
  id,
  rawValue,
  allowClear,
}: {
  def: LeafDef;
  meta: AnyField;
  id: string;
  rawValue: unknown;
  allowClear: boolean;
}) {
  switch (def.kind) {
    case "string":
      return def.multiline ? (
        <Textarea {...getTextareaProps(meta)} className="font-mono" />
      ) : (
        <Input {...getInputProps(meta, { type: "text" })} />
      );
    case "number":
      return (
        <Input
          {...getInputProps(meta, { type: "number" })}
          min={def.min}
          max={def.max}
          step={def.step}
        />
      );
    case "boolean":
      return (
        <div className="flex items-center gap-2">
          <input
            {...getInputProps(meta, { type: "checkbox" })}
            className="h-4 w-4 rounded border accent-primary"
          />
        </div>
      );
    case "enum":
      return (
        <select
          name={meta.name}
          id={meta.id}
          defaultValue={meta.initialValue as unknown as string}
          className={cn(
            "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm",
            "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          )}
        >
          {def.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "secret": {
      const isSet = Boolean((rawValue as { isSet?: boolean } | null)?.isSet);
      return (
        <div className="flex flex-col gap-1.5">
          <Input
            {...getInputProps(meta, { type: "password" })}
            placeholder={isSet ? "••••••••" : ""}
            autoComplete="new-password"
          />
          {isSet && allowClear && (
            <Label className="text-xs font-normal text-muted-foreground">
              <input type="checkbox" name={CLEAR_SECRET_FIELD} value={id} className="h-3.5 w-3.5" />
              Clear this secret
            </Label>
          )}
        </div>
      );
    }
    case "array":
      return (
        <Textarea
          {...getTextareaProps(meta)}
          placeholder="One item per line"
          className="font-mono min-h-24"
        />
      );
  }
}
