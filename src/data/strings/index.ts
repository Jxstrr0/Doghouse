// The string table's one entry point: t('key', { values }).

import { en, type StringKey } from './en';

export type { StringKey };

/** Fills {name} slots in a line. Missing values stay visible as {name} so they get noticed. */
export function t(key: StringKey, values: Record<string, string | number> = {}): string {
  const line: string = en[key];
  return line.replace(/\{(\w+)\}/g, (slot, name: string) =>
    name in values ? String(values[name]) : slot,
  );
}

/** True if a key exists (for keys the sim builds, like radio lines and rock names). */
export function hasString(key: string): key is StringKey {
  return key in en;
}

/** Looks up a key the sim chose. Unknown keys show as the key itself, never crash. */
export function tDynamic(key: string, values: Record<string, string | number> = {}): string {
  return hasString(key) ? t(key, values) : key;
}
