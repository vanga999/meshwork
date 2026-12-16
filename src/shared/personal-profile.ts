import { z } from 'zod'
import { avatarSchema } from './avatar.ts'

export const nicknameLimit = 48

export const personalProfileSchema = z.object({
  nickname: z.string().trim().min(1, 'Enter a nickname.').max(nicknameLimit),
  avatar: avatarSchema,
  notchEnabled: z.boolean().optional(),
  debugMode: z.boolean().default(false),
})

export type PersonalProfile = z.infer<typeof personalProfileSchema>
export const defaultPersonalProfile: PersonalProfile = { nickname: 'Local user', avatar: null, debugMode: false }
