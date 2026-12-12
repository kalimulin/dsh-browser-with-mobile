import test from 'node:test'
import assert from 'node:assert/strict'
import { BrowserManager, normalizeBrowserConfig } from '../lib/index.js'

test('an empty configuration normalizes to no origins, no defaults, and an empty operator catalog', () => {
  assert.deepEqual(normalizeBrowserConfig(), { deviceProfiles: {} })
  assert.deepEqual(normalizeBrowserConfig({}), { deviceProfiles: {} })
})

test('unknown fields are refused instead of silently ignored', () => {
  assert.throws(() => normalizeBrowserConfig({ defaultOrientaton: 'portrait' }), /unknown field "defaultOrientaton"/u)
  assert.throws(() => normalizeBrowserConfig([]), /must be an object/u)
})

test('the device catalog and defaults are validated before the plugin can mount', () => {
  const config = normalizeBrowserConfig({
    defaultDevice: 'Pixel 7',
    defaultOrientation: 'landscape',
    devices: { 'QA wide': { viewport: { width: 1980, height: 960 } } },
  })
  assert.equal(config.defaultDevice, 'Pixel 7')
  assert.equal(config.defaultOrientation, 'landscape')
  assert.deepEqual(config.deviceProfiles['QA wide'].viewport, { width: 1980, height: 960 })

  assert.throws(() => normalizeBrowserConfig({ devices: { X: { viewport: { width: 1 } } } }), /dsh-browser config:/u)
  assert.throws(() => normalizeBrowserConfig({ devices: { 'X landscape': { viewport: { width: 1, height: 1 } } } }), /must not end with "landscape"/u)
  assert.throws(() => normalizeBrowserConfig({ defaultOrientation: 'sideways' }), /orientation must be "portrait" or "landscape"/u)
  assert.throws(() => normalizeBrowserConfig({ idleTimeoutMs: 'soon' }), /idleTimeoutMs must be a finite number/u)
  assert.throws(() => normalizeBrowserConfig({ allowedOrigins: 'https://a.example' }), /allowedOrigins must be an array/u)
})

test('allowed origins are trimmed and de-duplicated, keeping order', () => {
  const config = normalizeBrowserConfig({ allowedOrigins: [' https://a.example ', 'https://b.example', 'https://a.example'] })
  assert.deepEqual(config.allowedOrigins, ['https://a.example', 'https://b.example'])
})

test('the manager refuses to mount with a default device that is not in the catalog', () => {
  assert.throws(
    () => new BrowserManager({ defaultDevice: 'Nokia 3310' }),
    /defaultDevice "Nokia 3310" is not in the device catalog/u,
  )
  assert.throws(() => new BrowserManager({ defaultOrientation: 'sideways' }), /defaultOrientation must be "portrait" or "landscape"/u)
  assert.throws(() => new BrowserManager({ deviceProfiles: { X: { viewport: { width: 0, height: 1 } } } }), /viewport\.width/u)
})
