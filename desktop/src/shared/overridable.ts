import type { OverridableValue } from './models'

export function ov(automatic: string, manualOverride: string | null = null): OverridableValue {
  return { automatic, manualOverride }
}

/** The value that should actually be displayed/exported. */
export function cur(value: OverridableValue): string {
  return value.manualOverride ?? value.automatic
}

export function isOverridden(value: OverridableValue): boolean {
  return value.manualOverride !== null
}

export function resetOverride(value: OverridableValue): OverridableValue {
  return { automatic: value.automatic, manualOverride: null }
}

/** A copy with a freshly-fetched automatic value, preserving any manual override. */
export function updatingAutomatic(value: OverridableValue, automatic: string): OverridableValue {
  return { automatic, manualOverride: value.manualOverride }
}

/** Applies operator-typed text: typing the automatic value back clears the override. */
export function withEditedText(value: OverridableValue, text: string): OverridableValue {
  return { automatic: value.automatic, manualOverride: text === value.automatic ? null : text }
}

/** Resets every overridable field of a flat record, leaving other fields untouched. */
export function resetAllOverrides<T extends object>(record: T): T {
  const result = { ...record } as Record<string, unknown>
  for (const [key, value] of Object.entries(record)) {
    if (value && typeof value === 'object' && 'automatic' in value && 'manualOverride' in value) {
      result[key] = resetOverride(value as OverridableValue)
    }
  }
  return result as T
}
