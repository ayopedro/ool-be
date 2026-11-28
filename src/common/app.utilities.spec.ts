import { ValidationError } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { AppUtilities } from './app.utilities';

describe('AppUtilities.redactSecrets', () => {
  it('redacts sensitive keys in nested objects and arrays without mutation', () => {
    const input = {
      name: 'ool',
      password: 'hunter2',
      nested: [{ access_token: 'abc', 'X-API-Key': 'key', value: 'public' }],
      Authorization: 'Bearer abc',
    };

    expect(AppUtilities.redactSecrets(input)).toEqual({
      name: 'ool',
      password: '[REDACTED]',
      nested: [
        {
          access_token: '[REDACTED]',
          'X-API-Key': '[REDACTED]',
          value: 'public',
        },
      ],
      Authorization: '[REDACTED]',
    });
    expect(input.password).toBe('hunter2');
    expect(input.nested[0].access_token).toBe('abc');
  });

  it('handles circular references and preserves repeated non-circular values', () => {
    const shared = { secret: 'private', name: 'shared' };
    const input: {
      first: typeof shared;
      second: typeof shared;
      self?: unknown;
    } = { first: shared, second: shared };
    input.self = input;

    expect(AppUtilities.redactSecrets(input)).toEqual({
      first: { secret: '[REDACTED]', name: 'shared' },
      second: { secret: '[REDACTED]', name: 'shared' },
      self: '[Circular]',
    });
  });
});

describe('AppUtilities.formatValidationErrors', () => {
  it('collects multiple messages and nested field paths', () => {
    const errors: ValidationError[] = [
      {
        property: 'name',
        constraints: { isString: 'must be a string', isNotEmpty: 'required' },
        children: [],
      },
      {
        property: 'items',
        children: [
          {
            property: '0',
            children: [
              {
                property: 'name',
                constraints: { isString: 'must be a string' },
                children: [],
              },
            ],
          },
        ],
      },
    ];

    expect(AppUtilities.formatValidationErrors(errors)).toEqual({
      name: ['must be a string', 'required'],
      'items.0.name': ['must be a string'],
    });
  });

  it('handles root errors and property names that shadow object prototypes', () => {
    const errors: ValidationError[] = [
      { property: '', constraints: { unknown: 'invalid' }, children: [] },
      {
        property: '__proto__',
        constraints: { isString: 'must be a string' },
        children: [],
      },
    ];

    const result = AppUtilities.formatValidationErrors(errors);
    expect(result['$']).toEqual(['invalid']);
    expect(result['__proto__']).toEqual(['must be a string']);
  });
});
