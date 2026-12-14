import assert from 'node:assert/strict'
import test from 'node:test'
import { codexModel } from '../src/runtime/codex-model.ts'

const fallback={model:'available',isDefault:true}
function server(overrides:Record<string,unknown>={}) {
  const calls:string[]=[]
  const responses:Record<string,unknown>={
    'config/read':{config:{model:'old',model_provider:null}},
    'account/read':{account:{type:'chatgpt'}},
    'model/list':{data:[fallback],nextCursor:null},
    ...overrides,
  }
  return {calls,async request(method:string) {
    calls.push(method)
    return responses[method]
  }}
}

test('native ChatGPT uses the reported default only for a missing inherited model',async()=>{
  assert.equal(await codexModel(server(),'/tmp'),'available')
  for (const catalog of [
    {data:[fallback,{model:'old',isDefault:false}]},
    {data:[fallback],nextCursor:'more'},
    {data:[{...fallback,hidden:true}]},
    {data:[]},
    undefined,
  ]) assert.equal(await codexModel(server({'model/list':catalog}),'/tmp'),undefined)
})

test('explicit choices and non-native providers bypass model fallback',async()=>{
  const rpc=server()
  assert.equal(await codexModel(rpc,'/tmp','manual'),'manual')
  assert.equal(await codexModel(rpc,'/tmp',undefined,true),undefined)
  assert.deepEqual(rpc.calls,[])
  for (const other of [
    server({'account/read':{account:{type:'apiKey'}}}),
    server({'config/read':{config:{model:'old',model_provider:'private'}}}),
    server({'config/read':{config:{model:null}}}),
  ]) {
    assert.equal(await codexModel(other,'/tmp'),undefined)
    assert.ok(!other.calls.includes('model/list'))
  }
  assert.equal(await codexModel({async request(){throw Error('unsupported')}},'/tmp'),undefined)
})
