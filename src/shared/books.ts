import { z } from 'zod'

const page=z.number().int().min(1).max(9999999)
const chapter=z.object({path:z.string().max(4096),title:z.string().max(512),first:page,offsets:z.array(z.number().int().nonnegative())})
export const bookSchema=z.object({
  version:z.literal(1),id:z.uuid(),revision:z.uuid(),format:z.enum(['PDF','EPUB']),
  title:z.string().max(4096),author:z.string().max(4096),date:z.number(),opened:z.number().optional(),
  cover:z.string().regex(/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/).max(300000).optional(),
  chapters:z.array(chapter).optional(),
  position:z.number().min(0).max(1).optional(),
  page,count:page,read:z.boolean().optional(),later:z.boolean().optional(),star:z.boolean().optional(),
  archived:z.boolean().optional(),tags:z.string().max(1024).optional(),
  clips:z.array(z.object({page,quote:z.string().max(10000),comment:z.string().max(50000),offset:z.number().int().nonnegative()}))
}).refine(b=>b.page<=b.count)
export type BookRecord=z.infer<typeof bookSchema>
export interface BookApi {
  trashBook(input:{root:string;id:string;revision:string;language:'en'|'zh-CN'}):Promise<boolean>
  listBooks(root:string):Promise<{books:BookRecord[];skipped:string[]}>
  saveBook(input:{root:string;book:BookRecord;previous:string|null;data?:ArrayBuffer}):Promise<void>
  readBook(input:{root:string;id:string;format:BookRecord['format']}):Promise<Uint8Array>
}
