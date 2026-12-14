import { z } from 'zod'
import type { CodexRpc } from './codex-rpc.ts'

const configSchema=z.object({config:z.object({
  model:z.string().min(1), model_provider:z.literal('openai').nullish(),
})})
const accountSchema=z.object({account:z.object({type:z.literal('chatgpt')})})
const catalogSchema=z.object({
  data:z.array(z.object({model:z.string().min(1),isDefault:z.boolean(),hidden:z.boolean().optional()})),
  nextCursor:z.string().nullish(),
})

// An inherited CLI preference can outlive a model's availability on the signed-in account.
// Only override it when the native provider reports a complete catalog and a visible default.
export async function codexModel(rpc:Pick<CodexRpc,'request'>,cwd:string,explicit?:string,customEndpoint=false) {
  if (explicit || customEndpoint) return explicit
  try {
    const [config,account]=await Promise.all([
      rpc.request('config/read',{cwd},3000),
      rpc.request('account/read',{refreshToken:false},3000),
    ])
    const inherited=configSchema.safeParse(config).data?.config.model
    if (!inherited || !accountSchema.safeParse(account).success) return
    const catalog=catalogSchema.parse(await rpc.request('model/list',{limit:100,includeHidden:true},5000))
    if (catalog.nextCursor || catalog.data.some(item=>item.model===inherited)) return
    return catalog.data.find(item=>item.isDefault && !item.hidden)?.model
  } catch {
    // Older app servers may not support discovery. Keep their normal selection.
    return
  }
}
