import { z } from 'zod'

export const avatarSize = 160
export const avatarSchema = z.string().max(150_000).startsWith('data:image/png;base64,').nullable()
