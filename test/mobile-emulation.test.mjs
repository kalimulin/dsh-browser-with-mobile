import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { access, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowserManager, discoverInstalledBrowser } from '../lib/index.js'

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return server.address().port
}

// The page reports its own browser facts into observable inputs, so every
// assertion below is page-side truth rather than a driver echo. It also
// records WHICH input events arrive, so a tap that silently became a click is
// detectable instead of merely plausible.
const mobileFixture = `<!doctype html><html><head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mobile fixture</title></head><body>
  <button id="target">Tap me</button>
  <input id="status" readonly aria-label="status" value="idle">
  <input id="facts" readonly aria-label="facts" value="pending">
  <script>
    const status = document.getElementById('status')
    const target = document.getElementById('target')
    target.addEventListener('touchstart', function () {
      status.value = 'touchstart'
    }, { passive: true })
    target.addEventListener('click', function () {
      if (status.value === 'idle') status.value = 'click'
    })
    const mobileAgent = /Pixel|iPhone|iPad|Android/u.test(navigator.userAgent)
    document.getElementById('facts').value = [
      'w=' + window.innerWidth,
      'h=' + window.innerHeight,
      'dpr=' + window.devicePixelRatio,
      'coarse=' + window.matchMedia('(pointer: coarse)').matches,
      'touch=' + navigator.maxTouchPoints,
      'agent=' + (mobileAgent ? 'mobile' : 'desktop'),
    ].join(' ')
  </script>
</body></html>`

function nodeByName(observation, name) {
  const node = observation.nodes.find((candidate) => candidate.name === name)
  assert.ok(node, `expected an observable node named "${name}" in ${observation.nodes.map((candidate) => candidate.name).join(', ')}`)
  return node
}

test('mobile device profiles emulate viewport, ratio, touch, orientation, and real touch input', { timeout: 180_000 }, async (t) => {
  try { await discoverInstalledBrowser() } catch (error) {
    t.skip('installed Chrome/Edge/Chromium unavailable: ' + error.message)
    return
  }

  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(mobileFixture)
  })
  const port = await listen(server)
  const origin = 'http://127.0.0.1:' + port
  const rootDir = await mkdtemp(join(tmpdir(), 'dsh-browser-mobile-'))
  const manager = new BrowserManager({ rootDir, allowedOrigins: [origin], observationTtlMs: 60_000 })

  try {
    // --- portrait mobile session: the identity the page can observe ---
    const info = await manager.start('mobile', { url: origin + '/', device: 'Pixel 7' })
    assert.equal(info.device.name, 'Pixel 7')
    assert.equal(info.device.orientation, 'portrait')
    assert.equal(info.device.isMobile, true)
    assert.equal(info.device.hasTouch, true)
    assert.equal(info.device.deviceScaleFactor, 2.625)
    assert.deepEqual(info.device.viewport, { width: 412, height: 839 })

    let observation = await manager.observe('mobile')
    assert.equal(nodeByName(observation, 'facts').value, 'w=412 h=839 dpr=2.625 coarse=true touch=1 agent=mobile')

    // --- tap is real touch input, not a synthesized click ---
    const tapRef = nodeByName(observation, 'Tap me').ref
    const tapReceipt = await manager.act('mobile', { kind: 'tap', ref: tapRef })
    assert.equal(tapReceipt.action, 'tap')
    assert.equal(tapReceipt.status, 'confirmed')
    observation = await manager.observe('mobile')
    assert.equal(nodeByName(observation, 'status').value, 'touchstart')

    // --- the visual artifact is written at the device pixel ratio ---
    const capture = await manager.visualObserve('mobile', {})
    await access(capture.capture.artifact.path)
    assert.ok(capture.capture.artifact.byteLength > 0)
    assert.equal(capture.page.viewport.width, 412)
    assert.ok(
      capture.capture.pixelWidth > capture.page.viewport.width,
      `a 2.625 ratio capture must exceed the CSS width (got ${capture.capture.pixelWidth})`,
    )

    // --- landscape: the same device, the other orientation ---
    await manager.stop('mobile')
    const landscape = await manager.start('mobile', { url: origin + '/', device: 'Pixel 7', orientation: 'landscape' })
    assert.equal(landscape.device.orientation, 'landscape')
    assert.deepEqual(landscape.device.viewport, { width: 863, height: 360 })
    observation = await manager.observe('mobile')
    assert.equal(nodeByName(observation, 'facts').value?.startsWith('w=863 h=360 '), true, nodeByName(observation, 'facts').value)
    await manager.stop('mobile')

    // --- the untouched desktop default: same 1280x800 identity as before v10 ---
    const desktopInfo = await manager.start('desktop', { url: origin + '/' })
    assert.equal(desktopInfo.device.name, 'desktop')
    assert.deepEqual(desktopInfo.device.viewport, { width: 1280, height: 800 })
    assert.equal(desktopInfo.device.hasTouch, false)
    observation = await manager.observe('desktop')
    assert.equal(nodeByName(observation, 'facts').value, 'w=1280 h=800 dpr=1 coarse=false touch=0 agent=desktop')

    // A tap on a profile without touch support refuses and does not dispatch,
    // so the observation it used is still valid for the following click.
    const desktopRef = nodeByName(observation, 'Tap me').ref
    const refusedTap = await manager.act('desktop', { kind: 'tap', ref: desktopRef })
    assert.equal(refusedTap.status, 'rejected')
    assert.equal(refusedTap.code, 'TAP_UNAVAILABLE')
    assert.equal(refusedTap.dispatched, false)
    assert.match(refusedTap.reason, /hasTouch: false/u)

    const clickReceipt = await manager.act('desktop', { kind: 'click', ref: desktopRef })
    assert.equal(clickReceipt.status, 'confirmed')
    observation = await manager.observe('desktop')
    assert.equal(nodeByName(observation, 'status').value, 'click')

    // --- an unknown device refuses the start and leaves no session behind ---
    const unknown = await manager.start('nobody', { url: origin + '/', device: 'Nokia 3310' }).then(() => null, (error) => error)
    assert.ok(unknown, 'starting an unknown device must reject')
    assert.equal(unknown.code, 'DEVICE_UNKNOWN')
    assert.match(unknown.message, /Nokia 3310/u)
    assert.match(unknown.message, /Pixel 7/u)
    assert.deepEqual(manager.activeOwners(), ['desktop'])

    await manager.stop('desktop')
  } finally {
    await manager.dispose().catch(() => {})
    await new Promise((resolve) => server.close(resolve))
    await rm(rootDir, { recursive: true, force: true })
  }

  // The ephemeral-profile guarantee still holds for emulated sessions.
  await assert.rejects(readdir(rootDir))
})
