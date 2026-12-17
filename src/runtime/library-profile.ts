import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { identitySchema, type PersonalProfile } from '../shared/personal-profile.ts'

const fileName = 'meshwork.profile.json'
const revision = (bytes:Buffer) => createHash('sha256').update(bytes).digest('hex')
const missing = (error:unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
const changed = 'Profile changed. Reopen personal settings before saving.'
const schema = identitySchema.strict().refine(({avatar}) => {
  if (avatar === null) return true
  const encoded = avatar.slice('data:image/png;base64,'.length)
  const bytes = Buffer.from(encoded,'base64')
  return bytes.length >= 24 && bytes.toString('base64') === encoded &&
    bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a' &&
    bytes.readUInt32BE(16) === 160 && bytes.readUInt32BE(20) === 160
})

export async function readIdentity(root:string) {
  if (await realpath(root) !== root || !(await lstat(root)).isDirectory()) throw new Error(changed)
  const pending = await lstat(join(root,'.'+fileName+'.icloud')).catch(error=>{
    if (!missing(error)) throw error
  })
  if (pending) throw new Error('Download the library profile first.')
  const file = await open(join(root,fileName),constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    .catch(error=>{ if (!missing(error)) throw error })
  if (!file) return null
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 160_000) throw new Error('Invalid library profile.')
    const bytes = await file.readFile()
    const data = schema.parse(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes)))
    return {data,revision:revision(bytes)}
  } finally { await file.close() }
}

export async function writeIdentity(root:string, profile:PersonalProfile, expected:string|null) {
  const data = schema.parse(identitySchema.parse(profile))
  const current = await readIdentity(root)
  if ((current?.revision ?? null) !== expected) throw new Error(changed)
  if (current && current.data.nickname === data.nickname && current.data.avatar === data.avatar) return current.revision
  const bytes = Buffer.from(JSON.stringify(data) + '\n')
  const dest = join(root,fileName)
  if (!current) {
    await writeFile(dest,bytes,{flag:'wx',mode:0o600})
  } else {
    const temp = join(root,'.'+randomUUID()+'.tmp')
    await writeFile(temp,bytes,{flag:'wx',mode:0o600})
    try {
      if ((await readIdentity(root))?.revision !== expected) throw new Error(changed)
      await rename(temp,dest)
    } finally { await unlink(temp).catch(()=>{}) }
  }
  return revision(bytes)
}
