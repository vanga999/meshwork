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

// Only this allowlist is portable. Keep calendar links, device settings and paths local.
export const identitySchema = personalProfileSchema.pick({nickname:true, avatar:true})
export const profileRequest = personalProfileSchema.extend({
  libraryProfile: z.object({
    root:z.string().min(1), revision:z.string().length(64).nullable(),
    publish:z.boolean(), unavailable:z.boolean().optional(),
  }).optional(),
})
export type PersonalProfile = z.infer<typeof profileRequest>
export const defaultPersonalProfile: PersonalProfile = { nickname: 'Local user', avatar: null, debugMode: false }
