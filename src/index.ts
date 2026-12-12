import { BrowserManager, type BrowserManagerOptions } from './manager.js'
import { normalizeBrowserConfig } from './config.js'
import { BROWSER_DRIVER_SERVICE, type ZSevenBrowserDriver } from './driver-contract.js'
import { browserToolList, createBrowserTools, type StructuralToolDefinition } from './tools.js'

export * from './browser-discovery.js'
export * from './config.js'
export * from './device-profiles.js'
export * from './driver-contract.js'
export * from './manager.js'
export * from './risk.js'
export * from './semantic.js'
export * from './tools.js'
export * from './visual.js'

export const name = 'dsh-browser'
export const inject = ['tools']

export interface StructuralToolsService {
  register(tool: StructuralToolDefinition): () => void
}

export interface StructuralCordisContext {
  tools: StructuralToolsService
  effect(factory: () => void | (() => void), label?: string): () => void | Promise<void>
  on?(
    event: 'agent/disposed',
    listener: (payload: { agent?: { id?: unknown } }) => void | Promise<void>,
  ): () => void | Promise<void>
  provide(name: string, value: unknown): () => void | Promise<void>
  logger?: {
    info?(message: string): void
    warn?(message: string): void
  }
}

export interface MountBrowserOptions {
  manager?: ZSevenBrowserDriver
  managerOptions?: BrowserManagerOptions
}

/** Mount with dependency injection so the real Cordis lifecycle is unit-testable. */
export function mountBrowser(ctx: StructuralCordisContext, options: MountBrowserOptions = {}): () => Promise<void> {
  const manager = options.manager ?? new BrowserManager(options.managerOptions)
  const unprovide = ctx.provide(BROWSER_DRIVER_SERVICE, manager)
  const tools = browserToolList(createBrowserTools(manager))
  const disposers = tools.map((definition) => ctx.effect(
    () => ctx.tools.register(definition),
    `dsh-browser:${definition.name}`,
  ))
  if (typeof ctx.on === 'function') {
    disposers.push(ctx.on('agent/disposed', async ({ agent }) => {
      const raw = agent?.id
      if (typeof raw !== 'string' || raw.trim() === '') return
      try {
        await manager.disposeScope(raw)
      } catch (error) {
        ctx.logger?.warn?.(`dsh-browser could not dispose Agent scope ${raw}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }))
  }
  ctx.logger?.info?.(`dsh-browser mounted (${tools.map((tool) => tool.name).join(' + ')}; service: ${BROWSER_DRIVER_SERVICE})`)

  let disposed = false
  return async () => {
    if (disposed) return
    disposed = true
    for (const dispose of [...disposers].reverse()) await dispose()
    await unprovide()
    await manager.dispose()
  }
}

/**
 * Plugin entry point. The operator configuration is validated fail-closed
 * before anything is mounted: a broken device profile, an unknown
 * `defaultDevice`, or a misspelled field refuses to load the plugin instead of
 * producing a session whose identity nobody verified.
 */
export function apply(ctx: StructuralCordisContext, config: unknown = {}): () => Promise<void> {
  const normalized = normalizeBrowserConfig(config)
  return mountBrowser(ctx, {
    managerOptions: {
      ...(normalized.allowedOrigins === undefined ? {} : { allowedOrigins: normalized.allowedOrigins }),
      ...(normalized.idleTimeoutMs === undefined ? {} : { idleTimeoutMs: normalized.idleTimeoutMs }),
      ...(normalized.defaultDevice === undefined ? {} : { defaultDevice: normalized.defaultDevice }),
      ...(normalized.defaultOrientation === undefined ? {} : { defaultOrientation: normalized.defaultOrientation }),
      deviceProfiles: normalized.deviceProfiles,
    },
  })
}
