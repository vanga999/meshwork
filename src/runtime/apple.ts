import { createRequire } from 'node:module'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { release } from 'node:os'
import { appleEntries, appleQuery, appleSources, appleWrite } from '../shared/apple.ts'

function eventKit() {
  const modulePath = join(__dirname,'../native/eventkit.node')
  if (process.platform !== 'darwin' || Number(release().split('.')[0]) < 23) throw new Error('Apple integration requires macOS 14 or later.')
  if (!existsSync(modulePath)) throw new Error('Start Meshwork with pnpm dev:apple to connect Apple services.')
  return createRequire(__filename)(modulePath) as {query(input:string):Promise<string>; write?(input:string):Promise<string>; taskEvents?(input:string):Promise<string>}
}

export async function queryApple(raw:unknown) {
  const args = appleQuery.parse(raw)
  const native = eventKit()
  const output = JSON.parse(await native.query(JSON.stringify(args)))
  return args.connect ? appleSources.parse(output) : appleEntries.parse(output)
}

// Serialize changes so two editors cannot pass the same revision check concurrently.
export function createAppleWriter(send:(input:string) => Promise<unknown>) {
  let pending = Promise.resolve()
  const created = new Set<string>()
  return (raw:unknown) => {
    const input = appleWrite.parse(raw)
    const result = pending.then(async () => {
      if (input.operation === 'create' && created.has(input.requestId)) return
      await send(JSON.stringify(input))
      if (input.operation === 'create') {
        created.add(input.requestId)
        if (created.size > 1000) created.delete(created.values().next().value!)
      }
    })
    pending = result.catch(() => {})
    return result
  }
}

export const writeApple = createAppleWriter(async input => {
  const native = eventKit()
  if (!native.write) throw new Error('Restart with pnpm dev:apple to enable editing.')
  await native.write(input)
})

// Only the main-process synchronizer can supply task identifiers or EventKit targets.
export async function taskEvents(input:Record<string,unknown>) {
  const native=eventKit()
  if (!native.taskEvents) throw new Error('Restart with pnpm dev:apple to enable task sync.')
  return JSON.parse(await native.taskEvents(JSON.stringify({...input,kind:'events'}))) as unknown
}
