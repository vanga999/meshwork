import { createRequire } from 'node:module'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { release } from 'node:os'
import { appleEntries, appleQuery, appleSources } from '../shared/apple.ts'

export async function queryApple(raw:unknown) {
  const args = appleQuery.parse(raw)
  const modulePath = join(__dirname,'../native/eventkit.node')
  if (process.platform !== 'darwin' || Number(release().split('.')[0]) < 23) throw new Error('Apple integration requires macOS 14 or later.')
  if (!existsSync(modulePath)) throw new Error('Start Meshwork with pnpm dev:apple to connect Apple services.')
  const native: {query(input:string):Promise<string>} = createRequire(__filename)(modulePath)
  const output = JSON.parse(await native.query(JSON.stringify(args)))
  return args.connect ? appleSources.parse(output) : appleEntries.parse(output)
}
