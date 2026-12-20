import { z } from 'zod'

const address=z.string().max(8192).refine(raw=>{
  const url=URL.parse(raw)
  return !!url && ['https:','http:'].includes(url.protocol) && !url.username && !url.password
})
const subscription=z.object({url:address,title:z.string().max(4096),group:z.string().max(1024).optional()})
const mark=z.object({feed:address,key:z.string().min(1).max(8192)})
export const rssState=z.object({
  version:z.literal(1),sources:z.array(subscription),read:z.array(mark)
})
export const rssRequest=z.object({
  root:z.string(),put:z.array(subscription).optional(),remove:z.array(address).optional(),
  marks:z.array(mark.extend({read:z.boolean()})).optional(),migrate:z.boolean().optional()
})
export type RssState=z.infer<typeof rssState>
export type RssRequest=z.infer<typeof rssRequest>
export function markId(i:{feed?:string;key?:string}) {
  return JSON.stringify([i.feed,i.key])
}
