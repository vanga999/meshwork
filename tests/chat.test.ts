import { chatMessageSchema } from '../src/shared/chat.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once, EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ChatEngine } from '../src/runtime/chat-engine.ts'
import { SqliteStore } from '../src/runtime/store.ts'
import type { Execution } from '../src/runtime/workflow-engine.ts'
import type { Bot } from '../src/shared/workflow.ts'

const makeBot = (name: string, instructions = `Respond as ${name}.`): Bot => ({
  id: randomUUID(), name, instructions, access: 'workspace-write', version: 1, updatedAt: new Date().toISOString(),
})
const result = (summary: string) => ({ summary, details: '', files: [] })
const plan = (...bots: Bot[]) => result(JSON.stringify(bots.map(({ id }) => id)))
const moderates = ({ chatPrompt }: Execution) => chatPrompt?.startsWith('You coordinate a Meshwork group discussion.')

async function waitForReplies(chat: ChatEngine, events: EventEmitter, id: string) {
  for (;;) {
    const { discussion, messages } = chat.load(id)
    if (!discussion && messages.every((message) => message.sender === 'user' || message.status !== 'pending')) return messages
    await once(events, id)
  }
}

test('chat routes direct replies and lets group bots discuss a topic from their roles', { timeout: 5000 }, async (t) => {
  const store = new SqliteStore(':memory:')
  const events = new EventEmitter()
  const executions: Execution[] = []
  const reviewer = makeBot('Reviewer', 'Review the release criteria.')
  const tester = makeBot('Tester', 'Verify the release interlock.')
  const outsider = makeBot('Outside bot')
  let round = 0
  for (const bot of [reviewer, tester, outsider]) store.saveBot(bot)
  const chat = new ChatEngine(store, {
    async execute(execution) {
      executions.push(execution)
      if (moderates(execution)) {
        return [plan(reviewer), plan(tester), plan()][round++] ?? plan()
      }
      if (execution.step.role === reviewer.name) return result('Tester, can you verify the interlock?')
      return result('Reviewer, I confirmed the interlock passes.')
    },
  }, () => ({ id: 'codex' }), (id) => events.emit(id))
  t.after(async () => { await chat.stop(); store.close() })

  assert.deepEqual(chat.load(reviewer.id).messages, [])
  chat.send(reviewer.id, { text: 'Private decision', mentions: [] })
  const [privateMessage, directReply] = await waitForReplies(chat, events, reviewer.id)
  assert.equal(directReply.text, 'Tester, can you verify the interlock?')
  chat.send(reviewer.id, { text: 'What was the decision?', mentions: [] })
  await waitForReplies(chat, events, reviewer.id)
  assert.match(executions[1].chatPrompt!, /Private decision/)
  assert.equal(executions[1].step.access, 'read-only')

  const group = chat.createGroup({ name: 'Release team', botIds: [reviewer.id, tester.id] })
  assert.throws(() => chat.send(group.id, { text: 'Invalid', mentions: [outsider.id] }), /members/)
  assert.throws(() => chat.send(group.id, { text: 'Invalid', mentions: [tester.id], quoteId: privateMessage.id }), /this conversation/)
  assert.deepEqual(chat.load(group.id).messages, [])
  const oldNotes = Array.from({ length: 62 }, (_, index) => ({
    id: randomUUID(), conversationId: group.id, createdAt: group.updatedAt, sender: 'user' as const, mentions: [],
    text: index === 0 ? 'Original group decision' : `Group note ${index}`,
  }))
  store.appendChatTurn(group, oldNotes)
  chat.send(group.id, { text: 'How should we verify this release?', mentions: [], quoteId: oldNotes[0].id })
  const messages = await waitForReplies(chat, events, group.id)
  const groupExecutions = executions.slice(2)
  assert.deepEqual(groupExecutions.filter((execution) => !moderates(execution)).map(({ step }) => step.role), ['Reviewer', 'Tester'])
  assert.equal(groupExecutions.filter(moderates).length, 3)
  assert.match(groupExecutions[0].chatPrompt!, /Verify the release interlock/)
  assert.doesNotMatch(groupExecutions[0].chatPrompt!, /Outside bot/)
  assert.match(groupExecutions.find(({ step }) => step.role === 'Tester')!.chatPrompt!, /Tester, can you verify the interlock\?/)
  for (const { chatPrompt } of groupExecutions) {
    assert.match(chatPrompt!, /Message explicitly quoted by the user: .*Original group decision/)
    assert.match(chatPrompt!, /Group note 61/)
    assert.doesNotMatch(chatPrompt!, /Private decision/)
  }
  assert.deepEqual(messages.slice(-2).map(({ text }) => text), ['Tester, can you verify the interlock?', 'Reviewer, I confirmed the interlock passes.'])
  assert.equal(chat.load(group.id).discussionError, undefined)

  chat.send(group.id, { text: 'Both please confirm', mentions: [tester.id, reviewer.id, tester.id] })
  const afterMention = await waitForReplies(chat, events, group.id)
  assert.deepEqual(executions.slice(-3).map(({ step }) => step.role), ['Tester', 'Reviewer', 'Group discussion moderator'])
  const posted = afterMention.at(-3)
  assert.equal(posted?.sender, 'user')
  assert.deepEqual(posted.mentions, [tester.id, reviewer.id])
})

test('Stop cancels the current speaker and queued replies while preserving posted messages', { timeout: 5000 }, async (t) => {
  const store = new SqliteStore(':memory:')
  const events = new EventEmitter()
  const reviewer = makeBot('Reviewer')
  const tester = makeBot('Tester')
  const queued = makeBot('Queued bot')
  for (const bot of [reviewer, tester, queued]) store.saveBot(bot)
  const replying = Promise.withResolvers<AbortSignal>()
  const late = Promise.withResolvers<void>()
  const executions: string[] = []
  const chat = new ChatEngine(store, {
    async execute(execution) {
      executions.push(execution.step.role)
      if (moderates(execution)) return execution.objective.includes('Start discussion') && executions.length === 1
        ? plan(reviewer, tester, queued) : plan()
      if (execution.step.role === tester.name) {
        replying.resolve(execution.signal)
        await late.promise
        return result('Late reply after stop')
      }
      return result('A committed reply')
    },
  }, () => ({ id: 'codex' }), (id) => events.emit(id))
  t.after(async () => { late.resolve(); await chat.stop(); store.close() })

  const group = chat.createGroup({ name: 'Stop test', botIds: [reviewer.id, tester.id, queued.id] })
  chat.send(group.id, { text: 'Start discussion', mentions: [] })
  const oldId = chat.load(group.id).discussion!.id
  const signal = await replying.promise
  assert.equal(chat.load(group.id).discussion?.speakerId, tester.id)
  assert.equal(chat.stopDiscussion(group.id, oldId), true)
  assert.equal(signal.aborted, true)
  assert.equal(chat.load(group.id).discussion, undefined)
  assert.deepEqual(chat.load(group.id).messages.map(({ text }) => text), ['Start discussion', 'A committed reply'])

  chat.send(group.id, { text: 'Next question', mentions: [reviewer.id] })
  assert.notEqual(chat.load(group.id).discussion?.id, oldId)
  assert.equal(chat.stopDiscussion(group.id, oldId), false)
  late.resolve()
  await waitForReplies(chat, events, group.id)
  await chat.stop()
  assert.deepEqual(executions, ['Group discussion moderator', 'Reviewer', 'Tester', 'Reviewer', 'Group discussion moderator'])
  assert.deepEqual(chat.load(group.id).messages.map(({ text }) => text), ['Start discussion', 'A committed reply', 'Next question', 'A committed reply'])
})

test('group edits update the active roster and clearing history cancels a discussion', { timeout: 5000 }, async (t) => {
  const store = new SqliteStore(':memory:')
  const events = new EventEmitter()
  const first = makeBot('First')
  const removed = makeBot('Removed')
  const added = makeBot('Added')
  for (const bot of [first, removed, added]) store.saveBot(bot)
  const speakerStarted = Promise.withResolvers<AbortSignal>()
  const releaseSpeaker = Promise.withResolvers<void>()
  const plannerStarted = Promise.withResolvers<AbortSignal>()
  const releasePlanner = Promise.withResolvers<void>()
  const chat = new ChatEngine(store, {
    async execute(execution) {
      if (execution.step.role === removed.name) {
        speakerStarted.resolve(execution.signal)
        await releaseSpeaker.promise
        return result('Removed member replied')
      }
      if (moderates(execution) && execution.objective.includes('Clear during planning')) {
        assert.match(execution.chatPrompt!, /Respond as Added/)
        assert.doesNotMatch(execution.chatPrompt!, /Respond as Removed/)
        plannerStarted.resolve(execution.signal)
        await releasePlanner.promise
        return plan(added)
      }
      if (moderates(execution)) return plan()
      return result(`Reply from ${execution.step.role}`)
    },
  }, () => ({ id: 'codex' }), (id) => events.emit(id))
  t.after(async () => { releaseSpeaker.resolve(); releasePlanner.resolve(); await chat.stop(); store.close() })

  const group = chat.createGroup({ name: 'Original', botIds: [first.id, removed.id] })
  chat.send(first.id, { text: 'Different chat', mentions: [] })
  await waitForReplies(chat, events, first.id)
  chat.send(group.id, { text: 'Old topic', mentions: [removed.id] })
  const oldSpeaker = await speakerStarted.promise
  chat.updateGroup(group.id, { name: 'Renamed', pinned: true, botIds: [first.id, added.id] })
  assert.equal(oldSpeaker.aborted, true)
  assert.equal(chat.load(group.id).discussion, undefined)
  releaseSpeaker.resolve()
  assert.throws(() => chat.send(group.id, { text: 'Invalid', mentions: [removed.id] }), /members/)
  chat.send(group.id, { text: 'New roster', mentions: [added.id] })
  await waitForReplies(chat, events, group.id)
  assert.deepEqual(chat.load(group.id).messages.map(({ text }) => text), ['Old topic', 'New roster', 'Reply from Added'])
  const oldMessageId = chat.load(group.id).messages[0].id

  chat.send(group.id, { text: 'Clear during planning', mentions: [] })
  const oldPlanner = await plannerStarted.promise
  chat.clearGroupHistory(group.id)
  assert.equal(oldPlanner.aborted, true)
  releasePlanner.resolve()
  assert.equal(chat.load(group.id).discussion, undefined)
  assert.throws(() => chat.send(group.id, { text: 'Was cleared', mentions: [], quoteId: oldMessageId }), /posted message/)
  assert.throws(() => chat.clearGroupHistory(first.id), /Group chat could not be found/)
  await chat.stop()
  assert.deepEqual(chat.load(group.id).messages, [])
  assert.deepEqual(chat.load(first.id).messages.map(({ text }) => text), ['Different chat', 'Reply from First'])
  assert.deepEqual(store.getChat(group.id), {
    ...group, updatedAt: store.getChat(group.id)?.updatedAt, name: 'Renamed', pinned: true, botIds: [first.id, added.id],
  })
})

test('chat preserves edited groups and messages across database reopen and resolves interrupted replies', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'meshwork-chat-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const path = join(directory, 'meshwork.sqlite')
  const firstBot = makeBot('First')
  const secondBot = makeBot('Second')
  const store = new SqliteStore(path)
  const makeChat = (data: SqliteStore) => new ChatEngine(data, {
    async execute() { throw new Error('No agent should run during recovery.') },
  }, () => ({ id: 'codex' }), () => {})
  store.saveBot(firstBot)
  store.saveBot(secondBot)
  const chat = makeChat(store)
  const group = chat.createGroup({ name: 'Planning', botIds: [firstBot.id, secondBot.id] })
  const saved = chat.updateGroup(group.id, { name: 'Reviewed planning', pinned: true, botIds: [firstBot.id] })
  const { updatedAt: createdAt } = saved
  store.appendChatTurn(saved, [
    { id: randomUUID(), conversationId: group.id, createdAt, text: 'A saved group message', sender: 'user', mentions: [] },
    { id: randomUUID(), conversationId: group.id, createdAt, text: '', sender: 'bot', botId: firstBot.id, status: 'pending' },
  ])
  store.close()

  const reopened = new SqliteStore(path)
  try {
    const recovered = makeChat(reopened)
    recovered.start()
    const { discussion, messages: [note, reply] } = recovered.load(group.id)
    assert.equal(discussion, undefined)
    assert.equal(note.text, 'A saved group message')
    assert.equal(reply.sender, 'bot')
    assert.equal(reply.status, 'failed')
    assert.match(reply.error!, /closed/)
    assert.deepEqual(reopened.listChats(), [{ conversation: saved, latest: note }])
  } finally { reopened.close() }
})

test('shared notes keep full snapshots and bounded context in direct and group messages',async t=>{
  const store=new SqliteStore(':memory:')
  const events=new EventEmitter()
  const prompts:string[]=[]
  const reviewer=makeBot('Reviewer'), tester=makeBot('Tester')
  store.saveBot(reviewer)
  store.saveBot(tester)
  const chat=new ChatEngine(store,{
    async execute(execution) {
      prompts.push(execution.chatPrompt!)
      return moderates(execution) ? plan() : result('OK')
    },
  },()=>({id:'codex'}),id=>events.emit(id))
  t.after(async()=>{await chat.stop();store.close()})
  const note={title:'周会',body:'会议纪要'+ 'a'.repeat(33000)+'最后一段'}
  const input=chatMessageSchema.parse({text:'Summarize',mentions:[],note})
  chat.send(reviewer.id,input)
  const [posted]=await waitForReplies(chat,events,reviewer.id)
  assert.equal(posted.sender,'user')
  assert.deepEqual(posted.note,note)
  assert.match(prompts[0],/会议纪要/)
  assert.match(prompts[0],/"truncated":true/)
  assert.doesNotMatch(prompts[0],/最后一段/)
  chat.send(reviewer.id,{text:'Explain',mentions:[],quoteId:posted.id})
  await waitForReplies(chat,events,reviewer.id)
  assert.match(prompts[1],/Message explicitly quoted by the user: .*会议纪要/)
  const group=chat.createGroup({name:'Group',botIds:[reviewer.id,tester.id]})
  chat.send(group.id,{text:'Discuss',mentions:[],note:{title:'Plan',body:'Group snapshot'}})
  await waitForReplies(chat,events,group.id)
  assert.match(prompts[2],/Group snapshot/)
  assert.doesNotMatch(prompts[2],/会议纪要/)
})
