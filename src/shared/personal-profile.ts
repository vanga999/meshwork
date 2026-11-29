import { z } from 'zod'

export const nicknameLimit = 48
export const avatarSize = 160

export const personalProfileSchema = z.object({
  nickname: z.string().trim().min(1, 'Enter a nickname.').max(nicknameLimit),
  avatar: z.string().max(150_000).startsWith('data:image/png;base64,').nullable(),
})

export type PersonalProfile = z.infer<typeof personalProfileSchema>
export const defaultPersonalProfile: PersonalProfile = { nickname: 'Local user', avatar: null }
