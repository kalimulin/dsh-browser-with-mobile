import test from 'node:test'
import assert from 'node:assert/strict'
import { devices } from 'playwright-core'
import {
  BUILT_IN_DEVICE_NAMES,
  BUILT_IN_MOBILE_DEVICE_NAMES,
  DESKTOP_PROFILE_NAME,
  DeviceProfileIssue,
  buildDeviceCatalog,
  describeCatalog,
  resolveDevice,
  validateDeviceName,
  validateDeviceProfileInput,
} from '../lib/index.js'

test('the built-in catalog ships the unchanged desktop identity plus curated real registry devices', () => {
  const catalog = buildDeviceCatalog()
  assert.deepEqual([...catalog.keys()], [...BUILT_IN_DEVICE_NAMES])
  const desktop = catalog.get(DESKTOP_PROFILE_NAME)
  assert.deepEqual(desktop.viewport, { width: 1280, height: 800 })
  assert.equal(desktop.deviceScaleFactor, 1)
  assert.equal(desktop.isMobile, false)
  assert.equal(desktop.hasTouch, false)
  assert.equal(desktop.userAgent, undefined, 'the desktop profile keeps the browser user agent')
  // The curated names are pinned to the installed registry: a Playwright
  // upgrade that renames or drops a device must fail here, not silently change
  // what a built-in profile means.
  for (const name of BUILT_IN_MOBILE_DEVICE_NAMES) {
    assert.ok(devices[name], `built-in device "${name}" is missing from the playwright-core registry`)
    const profile = catalog.get(name)
    assert.deepEqual(profile.viewport, { width: devices[name].viewport.width, height: devices[name].viewport.height })
    assert.equal(profile.deviceScaleFactor, devices[name].deviceScaleFactor)
    assert.equal(profile.userAgent, devices[name].userAgent)
    assert.equal(profile.hasTouch, true)
    assert.equal(profile.isMobile, true)
  }
})

test('resolution defaults to the desktop profile in portrait and applies the operator default otherwise', () => {
  const catalog = buildDeviceCatalog()
  const desktop = resolveDevice(catalog)
  assert.equal(desktop.name, 'desktop')
  assert.equal(desktop.orientation, 'portrait')
  assert.deepEqual(desktop.viewport, { width: 1280, height: 800 })

  const configured = resolveDevice(catalog, {}, { device: 'Pixel 7', orientation: 'landscape' })
  assert.equal(configured.name, 'Pixel 7')
  assert.equal(configured.orientation, 'landscape')
  assert.deepEqual(configured.viewport, { width: 863, height: 360 })

  const explicit = resolveDevice(catalog, { device: 'iPad Mini' }, { device: 'Pixel 7' })
  assert.equal(explicit.name, 'iPad Mini', 'a requested device beats the configured default')
})

test('landscape uses the registry landscape identity when it exists and swaps dimensions otherwise', () => {
  const catalog = buildDeviceCatalog({
    'QA wide': { viewport: { width: 1980, height: 960 }, deviceScaleFactor: 1 },
  })
  const pixel = resolveDevice(catalog, { device: 'Pixel 7', orientation: 'landscape' })
  assert.deepEqual(pixel.viewport, { width: 863, height: 360 })
  assert.deepEqual(pixel.screen, { width: 915, height: 412 })

  const wide = resolveDevice(catalog, { device: 'QA wide', orientation: 'landscape' })
  assert.deepEqual(wide.viewport, { width: 960, height: 1980 })
  assert.equal(wide.deviceScaleFactor, 1)
  assert.equal(wide.isMobile, false)
})

test('an operator entry replaces a built-in by name and defaults its optional fields conservatively', () => {
  const catalog = buildDeviceCatalog({
    'Pixel 7': { viewport: { width: 400, height: 900 }, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) QA', isMobile: true, hasTouch: true },
    'QA tablet': { viewport: { width: 834, height: 1112 } },
  })
  const pixel = catalog.get('Pixel 7')
  assert.deepEqual(pixel.viewport, { width: 400, height: 900 })
  assert.equal(pixel.deviceScaleFactor, 2)
  assert.equal(pixel.landscape, undefined, 'an overriding entry derives landscape by swapping, never from the registry twin')
  assert.deepEqual(resolveDevice(catalog, { device: 'Pixel 7', orientation: 'landscape' }).viewport, { width: 900, height: 400 })

  const tablet = catalog.get('QA tablet')
  assert.equal(tablet.deviceScaleFactor, 1)
  assert.equal(tablet.isMobile, false)
  assert.equal(tablet.hasTouch, false)
  assert.equal(tablet.userAgent, undefined)
})

test('an unknown device refuses with the code and the available names instead of falling back to desktop', () => {
  const catalog = buildDeviceCatalog()
  assert.throws(
    () => resolveDevice(catalog, { device: 'Nokia 3310' }),
    (error) => {
      assert.ok(error instanceof DeviceProfileIssue)
      assert.equal(error.code, 'DEVICE_UNKNOWN')
      assert.equal(error.rejected, true)
      assert.match(error.message, /Nokia 3310/u)
      assert.match(error.message, new RegExp(describeCatalog(catalog).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'))
      return true
    },
  )
})

test('an invalid orientation refuses with ORIENTATION_INVALID', () => {
  const catalog = buildDeviceCatalog()
  assert.throws(
    () => resolveDevice(catalog, { device: 'Pixel 7', orientation: 'sideways' }),
    (error) => error instanceof DeviceProfileIssue && error.code === 'ORIENTATION_INVALID',
  )
})

test('device names and profile definitions are validated fail-closed', () => {
  assert.equal(validateDeviceName('  Pixel 7  '), 'Pixel 7')
  assert.throws(() => validateDeviceName('Pixel 7 landscape'), /must not end with "landscape"/u)
  assert.throws(() => validateDeviceName(''), /empty device name/u)
  assert.throws(() => validateDeviceName('x'.repeat(81)), /exceeds 80 characters/u)

  assert.throws(() => validateDeviceProfileInput('X', { viewport: { width: 0, height: 10 } }), /viewport\.width must be a positive integer/u)
  assert.throws(() => validateDeviceProfileInput('X', { viewport: { width: 10, height: 10 }, deviceScaleFactor: 0 }), /deviceScaleFactor/u)
  assert.throws(() => validateDeviceProfileInput('X', { viewport: { width: 10, height: 10 }, deviceScaleFraction: 2 }), /not a device profile field/u)
  assert.throws(() => validateDeviceProfileInput('X', { viewport: { width: 10, height: 10 }, userAgent: 'a\u0000b' }), /control characters/u)
  assert.throws(() => validateDeviceProfileInput('X', { viewport: { width: 10, height: 10, depth: 3 } }), /not a device viewport field/u)
  assert.throws(() => validateDeviceProfileInput('X', { viewport: { width: 10, height: 10 }, isMobile: 'yes' }), /isMobile must be a boolean/u)
})
