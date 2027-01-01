import { describe, expect, it } from 'vitest';
import { argumentProblems, assertCheckableSchema, withoutEmptyFields } from '../../src/turn/check-arguments.js';

const SCHEMA = {
  type: 'object',
  required: ['name'],
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 5, pattern: '^[a-z]+$' },
    count: { type: 'integer', minimum: 1, maximum: 9 },
    size: { type: ['number', 'null'] },
    tags: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'string', enum: ['a', 'b'] } },
    note: { type: 'STRING', nullable: true, description: 'Gemini writes types in capitals.' },
    either: { anyOf: [{ type: 'string' }, { const: 3 }] },
  },
};

describe('argumentProblems', () => {
  it.each([
    [{ name: 'abc', count: 3, size: null, tags: ['a'], note: null, either: 3 }, []],
    [{}, ['arguments.name is missing']],
    [{ name: 'abc', other: 1 }, ['arguments.other is not expected']],
    [{ name: 'A' }, ['arguments.name is shorter than 2', 'arguments.name does not match ^[a-z]+$']],
    [{ name: 'abcdef' }, ['arguments.name is longer than 5']],
    [{ name: 'abc', count: 1.5 }, ['arguments.count must be integer']],
    [{ name: 'abc', count: 0 }, ['arguments.count must be at least 1']],
    [{ name: 'abc', count: 10 }, ['arguments.count must be at most 9']],
    [{ name: 'abc', tags: [] }, ['arguments.tags has fewer entries than 1']],
    [{ name: 'abc', tags: ['a', 'b', 'c'] }, ['arguments.tags has more entries than 2', 'arguments.tags[2] must be one of a, b']],
    [{ name: 'abc', either: 4 }, ['arguments.either fits none of its allowed forms']],
    [[], ['arguments must be object']],
  ])('%j', (value, problems) => expect(argumentProblems(SCHEMA, value)).toEqual(problems));

  it('is not fooled by names every object has', () => {
    expect(argumentProblems({ type: 'object', required: ['toString'] }, {})).toEqual(['arguments.toString is missing']);
    expect(argumentProblems({ type: 'object', additionalProperties: false }, { constructor: 1 })).toEqual(['arguments.constructor is not expected']);
  });

  it('refuses nested keywords nobody checks', () => {
    expect(() => assertCheckableSchema(SCHEMA, 't')).not.toThrow();
    expect(() => assertCheckableSchema({ type: 'object', properties: { a: { type: 'array', items: { not: {} } } } }, 't')).toThrow('"not"');
  });
});

describe('withoutEmptyFields', () => {
  const schema = { type: 'object', properties: { age: { type: 'integer' }, child: { type: 'integer' }, note: { type: 'string', nullable: true }, who: { type: 'object', properties: { name: { type: 'string' } } } }, required: ['age'] };

  it('drops a null only where the field may be left out and may not be null', () => {
    expect(withoutEmptyFields(schema, { age: 5, child: null, note: null, who: { name: null }, more: null })).toEqual({ age: 5, note: null, who: {}, more: null });
    expect(argumentProblems(schema, withoutEmptyFields(schema, { age: null }))).toEqual(['arguments.age must be integer']);
  });
});
