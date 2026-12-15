import { z } from 'zod'
import { avatarSchema } from './avatar.ts'

export const chatNoteContextLimit = 32_000
const sharedNote = z.object({ title:z.string().trim().min(1).max(1024), body:z.string().max(1024 * 1024) })
export const chatMessageLimit = 12_000
export const chatMemberLimit = 30
const groupName = z.string().trim().min(1, 'Enter a group name.').max(100)
const groupMembers = z.array(z.uuid()).max(chatMemberLimit)
const uniqueMembers = ({ botIds }: { botIds: string[] }) => new Set(botIds).size === botIds.length

export const chatGroupSchema = z.object({
  name: groupName,
  botIds: groupMembers.min(2, 'Choose at least two bots.'),
}).refine(uniqueMembers, 'Choose each bot once.')

export const chatGroupEditSchema = z.object({
  name: groupName,
  botIds: groupMembers,
  pinned: z.boolean(),
  avatar: avatarSchema.optional(),
}).refine(uniqueMembers, 'Choose each bot once.')

export const chatMessageSchema = z.object({
  text: z.string().trim().min(1, 'Enter a message.').max(chatMessageLimit),
  mentions: z.array(z.uuid()).max(chatMemberLimit),
  quoteId: z.uuid().optional(),
  note: sharedNote.optional(),
})

export type ChatGroupInput = z.input<typeof chatGroupSchema>
export type ChatGroupEditInput = z.input<typeof chatGroupEditSchema>
export type ChatMessageInput = z.input<typeof chatMessageSchema>

export type ChatConversation = {
  id: string
  updatedAt: string
} & ({ kind: 'direct'; botId: string } | { kind: 'group'; name: string; botIds: string[]; pinned?: boolean; avatar?: ChatGroupEditInput['avatar'] })

export type ChatMessage = {
  id: string
  conversationId: string
  createdAt: string
  text: string
} & (
  | { sender: 'user'; mentions: string[]; quoteId?: string; note?: ChatMessageInput['note'] }
  | { sender: 'bot'; botId: string; status: 'pending' | 'completed' | 'failed'; error?: string }
)

export type ChatListItem = {
  conversation: ChatConversation
  latest?: ChatMessage
}

export type ChatThreadSnapshot = {
  messages: ChatMessage[]
  discussion?: { id: string; speakerId?: string }
  discussionError?: string
}

export function chatWebUrl(value:unknown) {
  if (typeof value!=='string' || !/^https?:\/\//i.test(value)) return
  const url=URL.parse(value)
  if (url && !url.username && !url.password) return url.href
}

export interface ChatApi {
  openChatLink(url:string): Promise<void>
  listChats(): Promise<ChatListItem[]>
  loadChat(id: string): Promise<ChatThreadSnapshot>
  createChatGroup(input: ChatGroupInput): Promise<ChatConversation>
  updateChatGroup(id: string, input: ChatGroupEditInput): Promise<ChatConversation>
  clearChatGroupHistory(id: string): Promise<void>
  sendChatMessage(id: string, input: ChatMessageInput): Promise<void>
  stopChatDiscussion(id: string, discussionId: string): Promise<boolean>
  subscribeToChat(listener: (id: string) => void): () => void
}
