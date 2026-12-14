import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'

function host(dataDir, onTurn) {
  const tools = new Map()
  const routes = new Map()
  const rootAgent = {
    session: { id: 'root-session' },
    options: { provider: 'test', model: 'mock' },
  }
  const ctx = {
    effect(fn) { fn() },
    on() { return () => {} },
    get(name) {
      if (name === 'sessionController') return { resolveAgent: async () => ({ agent: rootAgent }) }
      if (name === 'workspaceRegistry') return { create: async () => ({ id: 'ws' }) }
      if (name === 'agentTeams') return { setEnabled: async () => {} }
      if (name === 'subagents') {
        return {
          startActivation({ name }) {
            const childId = 'child-' + name
            return {
              childId,
              result: (async () => {
                await new Promise((resolve) => setImmediate(resolve))
                const toolResult = await onTurn({ session: { id: childId } }, tools)
                return { text: typeof toolResult === 'string' ? toolResult : JSON.stringify(toolResult) }
              })(),
            }
          },
        }
      }
      return undefined
    },
    tools: { register(tool) { tools.set(tool.name, tool) } },
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => {} } } },
  }
  apply(ctx, {
    dataDir,
    contextBankDir: path.join(dataDir, 'bank'),
    routinesEnabled: false,
    hookSecret: '',
    sendTimeoutMs: 5000, deliveryStartMs: 60000,
  })
  return { tools, routes }
}

async function call(route, body, id) {
  const request = new Request('http://local' + route.path, {
    method: 'POST', headers: { 'content-type': 'application/json',...(id?{'x-teamkit-send-id':id}:{}) }, body: JSON.stringify(body),
  })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

import {StudioStore} from '../lib/studio.js'
import {cronMatches,nextCronRun} from '../lib/trigger.js'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'bot-studio-'))
async function fixture(responder='lead',onTurn=async()=> 'OK'){
 const dir=tmp(),{routes,tools}=host(dir,onTurn)
 const post=async(p,body={},id='')=>{
   const r=await call(routes.get('/api/teamkit/'+p),{room:'sample',...body},id)
   return {...r.body,status:r.status}
 }
 const result=await tools.get('teamkit').execute({action:'import',template:JSON.stringify({name:'sample',responder,lead:'chief',bots:[{name:'chief',persona:'Lead'},{name:'writer',persona:'Write'}]})})
 assert.equal(result.ok,true)
 return {post,dir}
}
test('reply targets author through mentions-only mode and thread ID reaches reply',async()=>{
 const {post,dir}=await fixture('mentions')
 const r=await post('send',{message:'continue',replyTo:{bot:'writer',text:'see @chief'},threadId:'thread-abc'})
 assert.deepEqual(r.bots,['writer'])
 const rows=fs.readFileSync(path.join(dir,'events.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s))
 for(const k of ['send','reply'])assert.equal(rows.find(e=>e.kind===k).detail.threadId,'thread-abc')
})
test('manual @ wins and a missing recipient cannot silently route elsewhere',async()=>{
 const {post}=await fixture()
 assert.deepEqual((await post('send',{message:'@chief hello',replyTo:{bot:'writer',text:'hello'}})).bots,['chief'])
 assert.equal((await post('send',{message:'hello',replyTo:{bot:'missing',text:'hello'}})).status,409)
})
test('quote-only retains policy and ignores embedded mentions',async()=>{
 const {post}=await fixture('mentions')
 assert.equal((await post('send',{message:'hi',quoteOnly:true,replyTo:{bot:'writer',text:'@chief'}})).skipped,'mentions-only')
})
test('concurrent retries return one acceptance and do not start another agent',async()=>{
 let turns=0
 const {post}=await fixture('lead',async()=>{turns++;return 'done'})
 const send=()=>post('send',{message:'one',bot:'writer',detached:true},'unique-test-id-01')
 const [a,b]=await Promise.all([send(),send()])
 assert.equal(a.ok,true);assert.equal(a.threadId,b.threadId)
 assert.equal((await post('send',{message:'two'},'unique-test-id-01')).status,409)
 await sleep(100);assert.equal(turns,1)
})
test('stop settles a queued request and the other member remains active',{timeout:3000},async()=>{
 const {post}=await fixture('lead',async()=>{await sleep(400);return 'OK'})
 await post('send',{bot:'writer',message:'first',detached:true})
 await sleep(30)
 const queued=post('send',{bot:'writer',message:'second'})
 const other=post('send',{bot:'chief',message:'third'})
 await sleep(60)
 const stop=await post('stop',{bot:'writer'})
 assert.equal(stop.dropped,1)
 assert.equal((await queued).ok,false)
 assert.equal((await other).ok,true)
})
test('stale redirection cannot interrupt a different task',async()=>{
 const {post}=await fixture('lead',async()=>{await sleep(150);return 'OK'})
 const first=post('send',{bot:'writer',message:'keep'})
 await sleep(40)
 assert.equal((await post('send',{bot:'writer',message:'replace',redirect:{bot:'writer',startedAt:1},detached:true})).status,409)
 assert.equal((await first).ok,true)
})
test('room and member facts stay scoped, drafts stay out of prompts and stale edits fail',()=>{
 const dir=tmp(),store=new StudioStore(dir),a={id:1,bots:[{name:'writer'}]},b={...a,id:2}
 const add=(scope,text)=>store.update(a,{action:'save',scope,text,bot:'writer'})
 const original=add('member','personal').notes[0]
 add('room','team');add('global','shared');add('snippet','draft')
 assert.equal(store.context(b,'writer'),'shared')
 assert.match(store.context(a,'writer'),/personal/)
 assert.doesNotMatch(store.context(a,'chief'),/personal|draft/)
 store.update(a,{...original,action:'save',text:'changed'})
 assert.throws(()=>store.update(a,{...original,action:'remove'}))
 assert.equal(new StudioStore(dir).view(b).notes.length,1)
})
test('reactions persist in separate rooms',()=>{
 const dir=tmp(),s=new StudioStore(dir),r={id:1},cmd={action:'reaction',key:'999:reply:chief',emoji:'👍',active:true}
 s.update(r,cmd);s.update({id:2},cmd);s.update(r,{...cmd,active:false})
 assert.equal(new StudioStore(dir).view({id:2}).reactions[cmd.key]['👍'],true)
 assert.equal(s.view(r).reactions[cmd.key],undefined)
})
test('cron uses fixed offset, rejects invalid lists and skips impossible dates',()=>{
 const base=Date.parse('2026-12-14T00:59:00Z')
 assert.equal(nextCronRun('0 9 * * 1-5',base,366,480),base+60000)
 assert.equal(cronMatches('0 9 * * 1-5',new Date(base+60000),480),true)
 assert.equal(nextCronRun('0,81 9 * * *',base),null)
 assert.equal(nextCronRun('0 9 31 2 *',base),null)
})
test('routines preserve long prompts and ID wins over stale list position',async()=>{
 const {post}=await fixture()
 const prompt='x'.repeat(1000)
 const a=await post('routines',{action:'add',prompt,offset:480,cron:'0 9 * * *'})
 assert.equal(a.routines[0].prompt,prompt)
 const b=await post('routines',{action:'add',prompt:'second',cron:'0 10 * * *'})
 const c=await post('routines',{action:'delete',id:b.routines[1].id,index:0})
 assert.equal(c.routines[0].id,a.routines[0].id)
 assert.equal((await post('routines',{action:'delete',id:b.routines[1].id,index:0})).status,404)
})

