import { devices } from 'playwright-core'
import type { DeviceOrientation } from './driver-contract.js'

/**
 * Emulated mobile testing (contract v10): the operator declares named device
 * identities, an Agent names one at session start, and the driver applies that
 * identity to its own managed Chromium context.
 *
 * The catalog is the operator's, never the model's: an Agent can only pass a
 * NAME from this catalog plus an orientation. That keeps unreviewable
 * user-agent strings and viewport rectangles out of tool arguments, and makes
 * every run reproducible from the operator's configuration.
 */

/**
 * The shape of one `playwright-core` device descriptor, spelled structurally
 * rather than imported: `DeviceDescriptor` is not part of the package's public
 * type surface, and this module only needs the fields it copies.
 */
interface RegistryDescriptor {
  viewport: { width: number; height: number }
  screen?: { width: number; height: number }
  deviceScaleFactor: number
  userAgent?: string
  isMobile?: boolean
  hasTouch?: boolean
}

function registry(): Record<string, RegistryDescriptor | undefined> {
  return devices as unknown as Record<string, RegistryDescriptor | undefined>
}

export interface DeviceViewport {
  width: number
  height: number
}

/**
 * One resolved emulated device identity, always in its PORTRAIT form: the
 * orientation is applied at resolution time, never stored here.
 */
export interface DeviceProfile {
  name: string
  viewport: DeviceViewport
  /** Screen size in CSS pixels, when the descriptor carries one. */
  screen?: DeviceViewport
  deviceScaleFactor: number
  /** Absent for the built-in desktop identity: the browser's own user agent is used then. */
  userAgent?: string
  isMobile: boolean
  hasTouch: boolean
  /**
   * The registry's own landscape descriptor for this device, when one exists.
   * Playwright ships real landscape identities (its own viewport AND screen
   * dimensions), which is more truthful than swapping a portrait profile, so
   * resolution prefers this when present.
   */
  landscape?: DeviceProfile
}

/**
 * The operator-facing shape of one catalog entry. Every field except
 * `viewport` is optional and has a conservative default, so a plain
 * "another desktop size" entry needs one line, while a full mobile identity
 * can name all of them.
 */
export interface DeviceProfileInput {
  viewport: DeviceViewport
  screen?: DeviceViewport
  deviceScaleFactor?: number
  userAgent?: string
  isMobile?: boolean
  hasTouch?: boolean
}

/** The built-in desktop identity: unchanged 1280x800, no mobile flags, no user-agent override. */
export const DESKTOP_PROFILE_NAME = 'desktop'
export const DESKTOP_PROFILE: DeviceProfile = {
  name: DESKTOP_PROFILE_NAME,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
}

/**
 * The curated built-in mobile set: five REAL registry devices spanning the
 * usual widths (320, 360, 375, 412) plus a tablet (768). Every name is
 * asserted to exist in the installed `playwright-core` registry by the test
 * suite, so a Playwright upgrade that renames or drops a device fails loudly
 * instead of silently changing what a built-in profile means.
 */
export const BUILT_IN_MOBILE_DEVICE_NAMES = [
  'Galaxy S9+',
  'Galaxy S24',
  'iPhone 13 Mini',
  'Pixel 7',
  'iPad Mini',
] as const

/** Every name the catalog answers to out of the box, desktop first. */
export const BUILT_IN_DEVICE_NAMES = [DESKTOP_PROFILE_NAME, ...BUILT_IN_MOBILE_DEVICE_NAMES] as const

export type DeviceCatalog = ReadonlyMap<string, DeviceProfile>

export interface DeviceCatalogDefaults {
  device?: string
  orientation?: DeviceOrientation
}

/** A resolved session identity: the profile plus the orientation actually applied. */
export interface ResolvedDevice {
  name: string
  orientation: DeviceOrientation
  viewport: DeviceViewport
  screen?: DeviceViewport
  deviceScaleFactor: number
  userAgent?: string
  isMobile: boolean
  hasTouch: boolean
}

/**
 * A fail-closed refusal with a stable code. The driver converts it into the
 * same receipt/issue vocabulary it uses for every other refusal, and the
 * message is self-sufficient because the model only ever sees
 * `Error: <message>` — never the code.
 */
export class DeviceProfileIssue extends Error {
  readonly code: string
  readonly rejected = true
  constructor(code: string, message: string) {
    super(message)
    this.name = 'DeviceProfileIssue'
    this.code = code
  }
}

const MAX_DEVICE_NAME_LENGTH = 80
const MAX_USER_AGENT_LENGTH = 512
const MAX_VIEWPORT_EDGE = 16_384
const ORIENTATION_SUFFIX = ' landscape'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function positiveIntegerField(value: unknown, path: string, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value <= 0 || value > max) {
    throw new Error(`${path} must be a positive integer no greater than ${max}`)
  }
  return value
}

function viewportField(value: unknown, path: string): DeviceViewport {
  if (!isPlainObject(value)) throw new Error(`${path} must be an object with width and height`)
  for (const key of Object.keys(value)) {
    if (key !== 'width' && key !== 'height') throw new Error(`${path}.${key} is not a device viewport field (expected width, height)`)
  }
  return {
    width: positiveIntegerField(value.width, `${path}.width`, MAX_VIEWPORT_EDGE),
    height: positiveIntegerField(value.height, `${path}.height`, MAX_VIEWPORT_EDGE),
  }
}

/**
 * Validate one operator-declared catalog entry and fill its defaults.
 *
 * Unknown fields are refused rather than ignored: a typo such as
 * `deviceScaleFraction` would otherwise silently produce a profile the
 * operator did not mean, and a profile is the identity a whole run claims to
 * have.
 */
export function validateDeviceProfileInput(name: string, value: unknown, path = 'devices'): Required<Pick<DeviceProfileInput, 'viewport'>> & DeviceProfileInput {
  if (!isPlainObject(value)) throw new Error(`${path}["${name}"] must be an object`)
  const allowed = new Set(['viewport', 'screen', 'deviceScaleFactor', 'userAgent', 'isMobile', 'hasTouch'])
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new Error(`${path}["${name}"].${key} is not a device profile field (expected viewport, screen, deviceScaleFactor, userAgent, isMobile, hasTouch)`)
    }
  }
  const viewport = viewportField(value.viewport, `${path}["${name}"].viewport`)
  const input: DeviceProfileInput = { viewport }
  if (value.screen !== undefined) input.screen = viewportField(value.screen, `${path}["${name}"].screen`)
  if (value.deviceScaleFactor !== undefined) {
    const scale = value.deviceScaleFactor
    if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0 || scale > 10) {
      throw new Error(`${path}["${name}"].deviceScaleFactor must be a number greater than 0 and no greater than 10`)
    }
    input.deviceScaleFactor = scale
  }
  if (value.userAgent !== undefined) {
    const agent = value.userAgent
    if (typeof agent !== 'string' || agent.trim() === '' || agent.length > MAX_USER_AGENT_LENGTH) {
      throw new Error(`${path}["${name}"].userAgent must be a non-empty string of at most ${MAX_USER_AGENT_LENGTH} characters`)
    }
    if (/[\u0000-\u001f\u007f]/u.test(agent)) throw new Error(`${path}["${name}"].userAgent must not contain control characters`)
    input.userAgent = agent.trim()
  }
  if (value.isMobile !== undefined) {
    if (typeof value.isMobile !== 'boolean') throw new Error(`${path}["${name}"].isMobile must be a boolean`)
    input.isMobile = value.isMobile
  }
  if (value.hasTouch !== undefined) {
    if (typeof value.hasTouch !== 'boolean') throw new Error(`${path}["${name}"].hasTouch must be a boolean`)
    input.hasTouch = value.hasTouch
  }
  return input as Required<Pick<DeviceProfileInput, 'viewport'>> & DeviceProfileInput
}

/** Validate an operator-declared catalog NAME: it must be nameable from a tool argument and unambiguous. */
export function validateDeviceName(name: unknown, path = 'devices'): string {
  if (typeof name !== 'string') throw new Error(`${path} keys must be device names`)
  const trimmed = name.trim()
  if (trimmed === '') throw new Error(`${path} contains an empty device name`)
  if (trimmed.length > MAX_DEVICE_NAME_LENGTH) throw new Error(`${path}["${trimmed.slice(0, 20)}…"] exceeds ${MAX_DEVICE_NAME_LENGTH} characters`)
  if (/[\u0000-\u001f\u007f]/u.test(trimmed)) throw new Error(`${path}["${trimmed}"] must not contain control characters`)
  if (trimmed.toLowerCase().endsWith(ORIENTATION_SUFFIX)) {
    throw new Error(`${path}["${trimmed}"] must not end with "${ORIENTATION_SUFFIX.trim()}": name the device in its portrait form and pass orientation: "landscape" instead`)
  }
  return trimmed
}

function copyProfile(profile: DeviceProfile): DeviceProfile {
  return {
    ...profile,
    viewport: { ...profile.viewport },
    ...(profile.screen === undefined ? {} : { screen: { ...profile.screen } }),
  }
}

function swapViewport(viewport: DeviceViewport): DeviceViewport {
  return { width: viewport.height, height: viewport.width }
}

function landscapeTwin(name: string): DeviceProfile | undefined {
  const descriptor = registry()[`${name}${ORIENTATION_SUFFIX}`]
  if (descriptor === undefined) return undefined
  return {
    name,
    viewport: { width: descriptor.viewport.width, height: descriptor.viewport.height },
    ...(descriptor.screen === undefined ? {} : { screen: { width: descriptor.screen.width, height: descriptor.screen.height } }),
    deviceScaleFactor: descriptor.deviceScaleFactor,
    ...(descriptor.userAgent === undefined ? {} : { userAgent: descriptor.userAgent }),
    isMobile: descriptor.isMobile === true,
    hasTouch: descriptor.hasTouch === true,
  }
}

function registryProfile(name: string): DeviceProfile {
  const descriptor = registry()[name]
  if (descriptor === undefined) {
    throw new Error(
      `built-in device "${name}" is missing from the installed playwright-core device registry; `
      + 'this build cannot honour the built-in catalog — upgrade or pin playwright-core, or override the profile with an operator "devices" entry',
    )
  }
  const profile: DeviceProfile = {
    name,
    viewport: { width: descriptor.viewport.width, height: descriptor.viewport.height },
    ...(descriptor.screen === undefined ? {} : { screen: { width: descriptor.screen.width, height: descriptor.screen.height } }),
    deviceScaleFactor: descriptor.deviceScaleFactor,
    ...(descriptor.userAgent === undefined ? {} : { userAgent: descriptor.userAgent }),
    isMobile: descriptor.isMobile === true,
    hasTouch: descriptor.hasTouch === true,
  }
  const twin = landscapeTwin(name)
  if (twin !== undefined) profile.landscape = twin
  return profile
}

/**
 * Build the catalog the operator's configuration composes: the built-in set
 * (desktop + the curated registry devices) with operator entries layered on
 * top, by name. An operator entry REPLACES a built-in of the same name, which
 * is how a team corrects a viewport or a user agent without patching code.
 *
 * Throws a plain Error (a configuration/load failure, not a per-call refusal)
 * on any invalid entry; the plugin therefore refuses to mount with a broken
 * catalog instead of running with an identity nobody validated.
 */
export function buildDeviceCatalog(overrides: Record<string, unknown> | undefined = {}): Map<string, DeviceProfile> {
  const catalog = new Map<string, DeviceProfile>()
  catalog.set(DESKTOP_PROFILE_NAME, copyProfile(DESKTOP_PROFILE))
  for (const name of BUILT_IN_MOBILE_DEVICE_NAMES) catalog.set(name, registryProfile(name))
  if (!isPlainObject(overrides)) throw new Error('devices must be an object mapping device names to profile definitions')
  for (const [rawName, rawValue] of Object.entries(overrides)) {
    const name = validateDeviceName(rawName)
    const input = validateDeviceProfileInput(name, rawValue)
    const profile: DeviceProfile = {
      name,
      viewport: { ...input.viewport },
      ...(input.screen === undefined ? {} : { screen: { ...input.screen } }),
      deviceScaleFactor: input.deviceScaleFactor ?? 1,
      ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      isMobile: input.isMobile === true,
      hasTouch: input.hasTouch === true,
    }
    catalog.set(name, profile)
  }
  return catalog
}

/** One-line catalog listing for refusals: names only, bounded, stable order. */
export function describeCatalog(catalog: DeviceCatalog): string {
  return [...catalog.keys()].sort((left, right) => left.localeCompare(right)).join(', ')
}

export function assertOrientation(value: unknown): DeviceOrientation {
  if (value === 'portrait' || value === 'landscape') return value
  throw new DeviceProfileIssue(
    'ORIENTATION_INVALID',
    `orientation must be "portrait" or "landscape"; received ${typeof value === 'string' ? `"${value}"` : typeof value}`,
  )
}

/** Resolve a session identity: the named profile (or the configured default) in the requested orientation. */
export function resolveDevice(
  catalog: DeviceCatalog,
  requested: { device?: string; orientation?: DeviceOrientation } = {},
  defaults: DeviceCatalogDefaults = {},
): ResolvedDevice {
  const name = requested.device ?? defaults.device ?? DESKTOP_PROFILE_NAME
  // Validated even though the type says otherwise: this is a JavaScript
  // surface reached from tool arguments, where the union is not enforced.
  const orientation = assertOrientation(requested.orientation ?? defaults.orientation ?? 'portrait')
  if (typeof name !== 'string' || name.trim() === '') {
    throw new DeviceProfileIssue('DEVICE_UNKNOWN', 'device must be a non-empty profile name from the operator device catalog')
  }
  const trimmed = name.trim()
  const profile = catalog.get(trimmed)
  if (profile === undefined) {
    throw new DeviceProfileIssue(
      'DEVICE_UNKNOWN',
      `unknown device profile "${trimmed}"; available profiles: ${describeCatalog(catalog)}`,
    )
  }
  const oriented = orientation === 'portrait'
    ? profile
    : (profile.landscape ?? {
      ...profile,
      viewport: swapViewport(profile.viewport),
      ...(profile.screen === undefined ? {} : { screen: swapViewport(profile.screen) }),
    })
  return {
    name: profile.name,
    orientation,
    viewport: { ...oriented.viewport },
    ...(oriented.screen === undefined ? {} : { screen: { ...oriented.screen } }),
    deviceScaleFactor: oriented.deviceScaleFactor,
    ...(oriented.userAgent === undefined ? {} : { userAgent: oriented.userAgent }),
    isMobile: oriented.isMobile,
    hasTouch: oriented.hasTouch,
  }
}
