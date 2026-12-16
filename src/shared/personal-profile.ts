import { z } from 'zod'
import { avatarSchema } from './avatar.ts'

export const nicknameLimit = 48

export const taskCalendarSchema=z.object({
  root:z.string().min(1),calendar:z.string().min(1).max(1024),minutes:z.number().int().min(1).max(1440),
})
export type TaskCalendar=z.infer<typeof taskCalendarSchema>

export const personalProfileSchema = z.object({
  nickname: z.string().trim().min(1, 'Enter a nickname.').max(nicknameLimit),
  avatar: avatarSchema,
  taskCalendar: taskCalendarSchema.optional(),
  notchEnabled: z.boolean().optional(),
  debugMode: z.boolean().default(false),
})

export type PersonalProfile = z.infer<typeof personalProfileSchema>
export const defaultPersonalProfile: PersonalProfile = { nickname: 'Local user', avatar: null, debugMode: false }
