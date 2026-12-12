import type { DeviceOrientation } from './driver-contract.js'
import {
  assertOrientation,
  validateDeviceName,
  validateDeviceProfileInput,
  type DeviceProfileInput,
} from './device-profiles.js'

/**
 * Operator configuration (contract v10): the plugin's only configuration
 * surface, validated fail-closed BEFORE any browser is launched.
 *
 * Cordis calls `apply(ctx, config)` with whatever the profile's patch row
 * carries. There is no Schemastery `Config` export here on purpose: this
 * package must stay installable outside DSH (the packed-artifact smoke test
 * refuses `@deepseek-ai/*` dependencies), so the same validation lives here,
 * in plain TypeScript, and throws a message naming the exact field.
 */

export interface DshBrowserConfig {
  /** Exact navigation origins owned by the operator. Undefined is unrestricted; [] denies all web navigation. */
  allowedOrigins?: string[]
  /** Defaults to 15 minutes. Zero disables idle cleanup. */
  idleTimeoutMs?: number
  /**
   * Device Profile used when a session starts without naming one. Defaults to
   * the built-in `desktop` profile (1280x800).
   */
  defaultDevice?: string
  /** Orientation applied when a session starts without naming one. Defaults to `portrait`. */
  defaultOrientation?: DeviceOrientation
  /**
   * Operator-declared Device Profiles, keyed by name. An entry replaces a
   * built-in profile of the same name; a new name extends the catalog.
   */
  devices?: Record<string, DeviceProfileInput>
}

/** Normalized, validated configuration handed to the browser manager. */
export interface BrowserPluginConfig {
  allowedOrigins?: string[]
  idleTimeoutMs?: number
  defaultDevice?: string
  defaultOrientation?: DeviceOrientation
  deviceProfiles: Record<string, DeviceProfileInput>
}

const TOP_LEVEL_KEYS = ['allowedOrigins', 'idleTimeoutMs', 'defaultDevice', 'defaultOrientation', 'devices'] as const

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function configError(message: string): Error {
  return new Error(`dsh-browser config: ${message}`)
}

function stringField(value: unknown, path: string, maxLength: number): string {
  if (typeof value !== 'string' || value.trim() === '') throw configError(`${path} must be a non-empty string`)
  const trimmed = value.trim()
  if (trimmed.length > maxLength) throw configError(`${path} exceeds ${maxLength} characters`)
  if (/[\u0000-\u001f\u007f]/u.test(trimmed)) throw configError(`${path} must not contain control characters`)
  return trimmed
}

/**
 * Validate an operator configuration object and fill its defaults.
 *
 * Unknown keys are errors, not ignored fields: a misspelled
 * `defaultOrientaton` would otherwise leave a profile silently running in
 * portrait while the operator believes it configures landscape.
 */
export function normalizeBrowserConfig(raw: unknown = {}): BrowserPluginConfig {
  if (raw === undefined || raw === null) raw = {}
  if (!isPlainObject(raw)) throw configError('configuration must be an object')
  for (const key of Object.keys(raw)) {
    if (!(TOP_LEVEL_KEYS as readonly string[]).includes(key)) {
      throw configError(`unknown field "${key}" (expected ${TOP_LEVEL_KEYS.join(', ')})`)
    }
  }

  const result: BrowserPluginConfig = { deviceProfiles: {} }

  if (raw.allowedOrigins !== undefined) {
    const origins = raw.allowedOrigins
    if (!Array.isArray(origins)) throw configError('allowedOrigins must be an array of exact http(s) origins')
    const seen = new Set<string>()
    const list: string[] = []
    for (const [index, entry] of origins.entries()) {
      const origin = stringField(entry, `allowedOrigins[${index}]`, 2_048)
      if (seen.has(origin)) continue
      seen.add(origin)
      list.push(origin)
    }
    result.allowedOrigins = list
  }

  if (raw.idleTimeoutMs !== undefined) {
    const value = raw.idleTimeoutMs
    if (typeof value !== 'number' || !Number.isFinite(value)) throw configError('idleTimeoutMs must be a finite number of milliseconds')
    result.idleTimeoutMs = value
  }

  if (raw.defaultDevice !== undefined) {
    result.defaultDevice = validateDeviceName(raw.defaultDevice, 'defaultDevice')
  }

  if (raw.defaultOrientation !== undefined) {
    try {
      result.defaultOrientation = assertOrientation(raw.defaultOrientation)
    } catch (error) {
      throw configError(error instanceof Error ? error.message : String(error))
    }
  }

  if (raw.devices !== undefined) {
    if (!isPlainObject(raw.devices)) throw configError('devices must be an object mapping device names to profile definitions')
    for (const [rawName, rawValue] of Object.entries(raw.devices)) {
      const name = validateDeviceName(rawName, 'devices')
      try {
        result.deviceProfiles[name] = validateDeviceProfileInput(name, rawValue)
      } catch (error) {
        throw configError(error instanceof Error ? error.message : String(error))
      }
    }
  }

  return result
}
