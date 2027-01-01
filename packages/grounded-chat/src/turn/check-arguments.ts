type Schema = Record<string, unknown>;

// Keywords that say nothing about whether a value is allowed.
const NOTES = new Set(['description', 'title', 'default', 'examples', 'example', '$schema', '$id', 'format', 'propertyOrdering']);
const CHECKED = new Set(['type', 'nullable', 'enum', 'const', 'properties', 'required', 'additionalProperties', 'items', 'minItems', 'maxItems', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'anyOf']);

const typeOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value);

/** Throws for a schema keyword that would be ignored, so a pack never believes in a limit nobody checks. */
export function assertCheckableSchema(schema: Schema, tool: string): void {
  for (const [keyword, value] of Object.entries(schema)) {
    if (!NOTES.has(keyword) && !CHECKED.has(keyword)) throw new Error(`Tool "${tool}" uses the schema keyword "${keyword}", which grounded turns don't check. Use ${[...CHECKED].join(', ')}, or check it in the tool.`);
    if (keyword === 'pattern') {
      try {
        new RegExp(String(value), 'u');
      } catch (error) {
        throw new Error(`Tool "${tool}" has a pattern that is no valid expression with the u flag: ${(error as Error).message}`);
      }
    }
    if (keyword === 'properties') for (const inner of Object.values(value as Record<string, Schema>)) assertCheckableSchema(inner, tool);
    if (keyword === 'items' || (keyword === 'additionalProperties' && typeof value === 'object')) assertCheckableSchema(value as Schema, tool);
    if (keyword === 'anyOf') for (const inner of value as Schema[]) assertCheckableSchema(inner, tool);
  }
}

/**
 * The arguments without a `null` where the schema lets the field be left out. Models send null for
 * "does not apply" as often as they leave a field out, and the tool should see one of the two.
 */
export function withoutEmptyFields(schema: Schema, value: unknown): unknown {
  if (typeOf(value) !== 'object') return value;
  const properties = (schema.properties ?? {}) as Record<string, Schema>;
  const required = (schema.required as string[] | undefined) ?? [];
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([name, inner]) => {
      if (!Object.hasOwn(properties, name)) return [[name, inner]];
      const field = properties[name]!;
      if (inner === null && !required.includes(name) && argumentProblems(field, null).length > 0) return [];
      return [[name, withoutEmptyFields(field, inner)]];
    }),
  );
}

/** What is wrong with a tool call's arguments, in words the model can act on; empty when they fit. */
export function argumentProblems(schema: Schema, value: unknown, path = 'arguments'): string[] {
  const problems: string[] = [];
  const type = typeOf(value);
  const types = [schema.type].flat().filter((entry): entry is string => typeof entry === 'string').map((entry) => entry.toLowerCase());
  if (value === null && schema.nullable === true) return [];
  if (types.length > 0 && !types.includes(type) && !(type === 'integer' && types.includes('number'))) return [`${path} must be ${types.join(' or ')}`];
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) problems.push(`${path} must be one of ${schema.enum.map(String).join(', ')}`);
  if ('const' in schema && schema.const !== value) problems.push(`${path} must be ${String(schema.const)}`);
  if (Array.isArray(schema.anyOf) && !schema.anyOf.some((option) => argumentProblems(option as Schema, value, path).length === 0)) problems.push(`${path} fits none of its allowed forms`);
  const limit = (keyword: string, size: number, fits: (size: number, bound: number) => boolean, words: string) => {
    const bound = schema[keyword];
    if (typeof bound === 'number' && !fits(size, bound)) problems.push(`${path} ${words} ${bound}`);
  };
  const atLeast = (size: number, bound: number) => size >= bound;
  const atMost = (size: number, bound: number) => size <= bound;
  if (typeof value === 'number') {
    limit('minimum', value, atLeast, 'must be at least');
    limit('maximum', value, atMost, 'must be at most');
  }
  if (typeof value === 'string') {
    limit('minLength', value.length, atLeast, 'is shorter than');
    limit('maxLength', value.length, atMost, 'is longer than');
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern, 'u').test(value)) problems.push(`${path} does not match ${schema.pattern}`);
  }
  if (Array.isArray(value)) {
    limit('minItems', value.length, atLeast, 'has fewer entries than');
    limit('maxItems', value.length, atMost, 'has more entries than');
    if (schema.items) value.forEach((entry, index) => problems.push(...argumentProblems(schema.items as Schema, entry, `${path}[${index}]`)));
  }
  if (type === 'object') {
    const record = value as Record<string, unknown>;
    const properties = (schema.properties ?? {}) as Record<string, Schema>;
    for (const name of (schema.required as string[] | undefined) ?? []) if (!Object.hasOwn(record, name) || record[name] === undefined) problems.push(`${path}.${name} is missing`);
    for (const [name, inner] of Object.entries(record)) {
      if (Object.hasOwn(properties, name)) problems.push(...argumentProblems(properties[name]!, inner, `${path}.${name}`));
      else if (schema.additionalProperties === false) problems.push(`${path}.${name} is not expected`);
      else if (typeof schema.additionalProperties === 'object') problems.push(...argumentProblems(schema.additionalProperties as Schema, inner, `${path}.${name}`));
    }
  }
  return problems;
}
