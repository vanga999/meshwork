import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { scanLibrary, writeNote } from '../src/runtime/library.ts'
import { actions, toggleAction, maxNoteBytes } from '../src/shared/library.ts'

async function library(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'meshwork-test-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('nested Unicode notes persist, reject collisions and detect external changes', async t => {
  const root = await library(t)
  const path = '周会/项目.md'
  const draft = { root, path, revision: null, body: '# 计划\n- [ ] 联调' }
  const note = await writeNote(root, draft)
  await assert.rejects(writeNote(root, draft), /already exists/)
  const next = await writeNote(root, { root, ...note, body: 'Updated' })
  const { notes } = await scanLibrary(root)
  assert.equal(notes[0].revision, next.revision)
  assert.equal(notes[0].body, 'Updated')
  await writeFile(join(root,path), 'Other Mac')
  await assert.rejects(writeNote(root, { root, ...next }), /changed outside/)
  assert.equal(await readFile(join(root,path), 'utf8'), 'Other Mac')
})

test('rejects unexpected folders, links, hidden paths, traversal and stale library writes', async t => {
  const root = await library(t)
  const other = await library(t)
  await writeFile(join(other, 'outside.md'), 'private')
  await symlink(other, join(root, 'shortcut'))
  await symlink(join(other, 'outside.md'), join(root, 'link.md'))
  const note = { root, revision: null, body: 'text', path: 'test.md' }
  for (const path of ['shortcut/x.md','link.md','../escape.md','/tmp/escape.md','.git/x.md','a.txt','dir/../test.md']) {
    await assert.rejects(writeNote(root, { ...note, path }))
  }
  await assert.rejects(writeNote(other, note))
  assert.deepEqual((await scanLibrary(root)).notes, [])
  assert.equal(await readFile(join(other, 'outside.md'), 'utf8'), 'private')
})

test('invalid UTF-8, placeholders and oversized files are skipped without stopping other reads', async t => {
  const root = await library(t)
  await writeFile(join(root,'binary.md'), Buffer.from([255]))
  await writeFile(join(root,'.remote.md.icloud'), '')
  await writeFile(join(root,'big.md'), Buffer.alloc(maxNoteBytes + 1))
  await writeFile(join(root,'real.md'), 'hello')
  await assert.rejects(writeNote(root, { root, path: 'remote.md', revision: null, body: 'draft' }), /Download/)
  const result = await scanLibrary(root)
  assert.equal(result.skipped.length, 3)
  assert.equal(result.notes.length, 1)
  assert.equal(result.notes[0].body, 'hello')
})

test('actions outside fenced blocks toggle only one checkbox, preserving CRLF', () => {
  const body = '~~~\n- [ ] example\n~~~\n- [X] one\r\n  - [ ] two\r\n'
  const list = actions(body)
  assert.deepEqual(list.map(i => i.text), ['one','two'])
  assert.equal(toggleAction(body,list[1]), body.replace('[ ] two', '[x] two'))
})
