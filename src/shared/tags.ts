import { z } from 'zod'

export const tagName = z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_ -]*$/u)
export const tagList = z.array(tagName).transform(tags=>[...new Set(tags)])
