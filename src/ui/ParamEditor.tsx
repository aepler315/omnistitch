/** Renders an editor for each of a tool's parameters, driven by its ParamSpecs. */
import type { ProviderProfile } from '../engine/providers';
import type { ParamSpec, Tool } from '../engine/tools/types';
import { Chips, Field, NumberField, TextField, Toggle } from './components';

export function ParamEditor({
  tool,
  params,
  onChange,
  providers,
  defaultProviderName,
}: {
  tool: Tool;
  params: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  providers: ProviderProfile[];
  defaultProviderName: string;
}) {
  const set = (key: string, v: unknown) => onChange({ ...params, [key]: v });
  return (
    <>
      {tool.params.map((spec, i) => (
        <Field key={spec.key} label={spec.label} help={spec.description} last={i === tool.params.length - 1}>
          <ParamInput spec={spec} value={params[spec.key]} onChange={(v) => set(spec.key, v)} providers={providers} defaultProviderName={defaultProviderName} />
        </Field>
      ))}
    </>
  );
}

function ParamInput({
  spec,
  value,
  onChange,
  providers,
  defaultProviderName,
}: {
  spec: ParamSpec;
  value: unknown;
  onChange: (v: unknown) => void;
  providers: ProviderProfile[];
  defaultProviderName: string;
}) {
  switch (spec.type) {
    case 'boolean':
      return <Toggle value={(value ?? spec.default) === true} onChange={onChange} />;
    case 'enum':
      return <Chips options={spec.options ?? []} value={String(value ?? spec.default)} onChange={onChange} />;
    case 'provider':
      return (
        <Chips
          options={[{ value: 'default', label: `Default (${defaultProviderName})` }, ...providers.map((p) => ({ value: p.id, label: p.name }))]}
          value={String(value ?? spec.default)}
          onChange={onChange}
        />
      );
    case 'number':
    case 'integer':
      return (
        <NumberField
          // Blank means "use the default", shown as the placeholder.
          value={typeof value === 'number' ? value : value === undefined ? undefined : Number(value)}
          onChange={onChange}
          unit={spec.unit}
          decimals={spec.type === 'number'}
          placeholder={String(spec.default)}
        />
      );
    default:
      return <TextField value={String(value ?? spec.default ?? '')} onChange={onChange} />;
  }
}
