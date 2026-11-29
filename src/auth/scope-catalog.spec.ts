import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  describeScope,
  expandScopes,
  SCOPE_CATALOG,
  SCOPE_NAMES,
  scopesGranting,
} from './scope-catalog';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === 'generated' ? [] : sourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

function scopesCheckedInCode() {
  const found = new Set<string>();
  for (const file of sourceFiles(join(__dirname, '..'))) {
    const source = readFileSync(file, 'utf8');
    for (const [, args] of source.matchAll(/@(?:Admin)?Scopes\(([^)]*)\)/g))
      for (const [, name] of args.matchAll(/'([^']+)'/g)) found.add(name);
    for (const [, name] of source.matchAll(
      /(?:hasScope|isAdminWith)\([^,]+,\s*'([^']+)'/g,
    ))
      found.add(name);
    for (const [, name] of source.matchAll(/_SCOPE = '([^']+)'/g))
      found.add(name);
  }
  return [...found].sort();
}

describe('scope catalog', () => {
  it('describes every scope the API checks', () => {
    const checked = scopesCheckedInCode();
    expect(checked.length).toBeGreaterThan(10);
    expect(checked.filter((name) => !(name in SCOPE_CATALOG))).toEqual([]);
  });

  it('has no scopes that nothing checks, directly or through what they include', () => {
    const checked = new Set(scopesCheckedInCode());
    expect(
      SCOPE_NAMES.filter(
        (name) =>
          !checked.has(name) &&
          !describeScope({ name }).includes.some((included) =>
            checked.has(included),
          ),
      ),
    ).toEqual([]);
  });

  it('gives every scope a label, description and category', () => {
    for (const name of SCOPE_NAMES) {
      const info = describeScope({ name });
      expect(info.label.trim(), name).not.toBe('');
      expect(info.description.trim(), name).not.toBe('');
      expect(info.category.trim(), name).not.toBe('');
    }
  });

  it('falls back to the raw name for scopes missing from the catalog', () => {
    expect(describeScope({ id: 'x', name: 'legacy:thing' })).toEqual({
      id: 'x',
      name: 'legacy:thing',
      label: 'legacy:thing',
      description: '',
      category: 'Other',
      includes: [],
      sensitive: false,
    });
  });
});

describe('scope inclusion', () => {
  it('only includes scopes that exist', () => {
    for (const name of SCOPE_NAMES)
      for (const included of describeScope({ name }).includes)
        expect(SCOPE_NAMES, `${name} includes ${included}`).toContain(included);
  });

  it('expands included scopes for the UI', () => {
    expect(expandScopes(['member:manage']).sort()).toEqual([
      'member:edit',
      'member:manage',
      'member:read',
      'member:suspend',
    ]);
    expect(scopesGranting('member:read')).toEqual(['member:manage']);
  });

  it('flags sensitive scopes', () => {
    expect(describeScope({ name: 'counselling:read' }).sensitive).toBe(true);
    expect(describeScope({ name: 'events:write' }).sensitive).toBe(false);
  });
});
