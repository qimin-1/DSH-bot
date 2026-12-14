import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {apply} from '../lib/index.js'
import {delegationPlan,assignmentGuard} from '../lib/delegation.js'
import {checkWorkspace,saveArtifact,storageSnapshot} from '../lib/runtime-evidence.js'
import {RoomStore} from '../lib/store.js'
import {SuperWorkStore} from '../lib/super-work.js'

const wait=async fn=>{for(let i=0;i<300;i++){const a=fn();if(a)return a;await delay(10)}throw Error('timed out')}
async function harness(t,script,plan){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tk-isolated-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const calls=[],events=[],tools=new Map(),routes=new Map(),guards=[]
  const agent={session:{id:'root'},options:{model:'mock',provider:'test'}}
  let atlas
  const act=({label:bot,prompt,signal})=>{
    const childId=bot+'-'+randomUUID()
    const exec={agent:{session:{id:childId}},signal}
    const tool=(name,args)=>tools.get(name).execute(args,exec)
    const guard=name=>guards.map(g=>g({name,agent:exec.agent})).find(Boolean)
    if(bot==='atlas')atlas=exec
    return {childId,result:(async()=>{
      await delay(5)
      const row={bot,prompt:prompt[0].text,tool,guard,signal}
      if(bot==='atlas'&&plan){
        const a=await tool('supervisor',plan)
        if(!a.ok)throw Error(JSON.stringify(a))
        const dup=await tool('supervisor',plan)
        assert.equal(dup.assignment.workId,a.assignment.workId)
        assert.equal(dup.duplicate,true)
        return {text:'已指派'}
      }
      calls.push(row)
      const text=await script?.(row)
      return {text:text||'完成 '+bot}
    })()}
  }
  apply({effect:f=>f(),on(){return ()=>{}},emit:(n,e)=>{if(n==='teamkit/event')events.push(e)},get:n=>({
    sessionController:{resolveAgent:async()=>({agent})},workspaceRegistry:{create:async()=>({id:'test'})},subagents:{startActivation:act}
  })[n],tools:{register:x=>tools.set(x.name,x),guard:f=>guards.push(f)},connection:{fetch:{register:r=>{routes.set(r.path,r);return ()=>{}}}}},
  {dataDir:dir,contextBankDir:path.join(dir,'bank'),workspace:path.join(dir,'shared-override'),routinesEnabled:false,sendTimeoutMs:5000})
  const request=async(p,body,id)=>{
    const url='/api/teamkit/'+p
    const res=await routes.get(url).fetch(new Request('http://local'+url,{method:'POST',
      headers:{'content-type':'application/json',...(id?{'x-teamkit-send-id':id}:{})},body:JSON.stringify(body)}))
    return res.json()
  }
  const send=(message,extra={},id)=>request('send',{room:'supervisor',message,...extra},id)
  const supervisor=args=>tools.get('supervisor').execute(args,atlas)
  await request('import',{template:JSON.stringify({name:'research',title:'旧专项',bots:[{name:'chief',persona:'old-project-secret'}]})})
  const store=()=>new RoomStore({dataDir:dir})
  const works=new SuperWorkStore(path.join(dir,'superbot','work-orders.json'))
  return {request,send,events,calls,dir,store,works,supervisor}
}

const one={action:'delegate',title:'工作区核对',goal:'提交核查依据与结论',bots:[{label:'材料整理专家',persona:'负责逐项阅读上传文件，独立核验后将内容写入报告。'}]}
const two={...one,bots:[...one.bots,{label:'独立评估师',persona:'从事实来源和缺失证据两个角度只读复核输入。',access:'review'}]}
test('the model selects the roles and mode; the server validates the plan without classifying message text',()=>{
  assert.equal(delegationPlan(one).kind,'solo')
  assert.equal(delegationPlan(two).kind,'team')
  assert.equal(delegationPlan(two).bots[1].persona,two.bots[1].persona)
  assert.deepEqual(delegationPlan(two).reviewers,['expert-2'])
  assert.throws(()=>delegationPlan(two,'solo'))
  assert.throws(()=>delegationPlan(one,'team'))
  assert.throws(()=>delegationPlan(two,'chat'))
  assert.throws(()=>delegationPlan({...one,bots:[...one.bots,...one.bots]}))
  assert.throws(()=>delegationPlan({...one,bots:[{label:'助理',persona:'空'}]}))
  assert.throws(()=>delegationPlan({...one,bots:[{...one.bots[0],access:'review'}]}))
  assert.ok(assignmentGuard({},'note',{id:1}))
  assert.equal(assignmentGuard({createdForTurn:new Set([1])},'message',{id:1}),'')
  assert.ok(assignmentGuard({createdForTurn:new Set([2])},'member-add',{id:1}))
})

test('fresh tasks never reuse a project, shared workspace, attachment, or QA archive, including concurrent HTTP retries',async t=>{
  const results=[]
  const f=await harness(t,async({bot,tool,guard})=>{
    results.push(await tool('teamkit',{action:'workspace-check'}),await tool('teamkit',{action:'save-artifact',path:'交付.md',content:bot}))
    results.push(await tool('context_bank',{action:'search'}),await tool('teamkit',{action:'archive-search'}))
    assert.ok(guard('context_bank'))
    return '文档已保存'
  },one)
  const old=f.store().byName('research')
  const args={attachments:[{name:'note.txt',data:'aGk='}],threadId:'same-topic'}
  const [a,b]=await Promise.all([1,2].map(()=>f.send('检查一下旧专项相关资料',args,'dedup-send-123456')))
  assert.deepEqual(a,b);assert.equal(a.ok,true,JSON.stringify(a))
  assert.equal(f.calls.length,1);assert.equal(a.assignment.kind,'solo')
  const target=a.assignment.target
  assert.match(target,/^solo-/)
  assert.equal(f.store().byName(target).standalone,true)
  assert.deepEqual(results.map(r=>r.ok),[true,true,false,false])
  assert.equal(fs.readFileSync(path.join(f.dir,'workspaces',target,'uploads/note.txt'),'utf8'),'hi')
  assert.equal(fs.readFileSync(path.join(f.dir,'workspaces',target,'artifacts/交付.md'),'utf8'),target)
  assert.equal(f.works.get(a.assignment.workId).status,'delivered')
  const next=await f.send('检查一下旧专项相关资料',{threadId:'same-topic'})
  assert.notEqual(next.assignment.target,target)
  assert.deepEqual(f.store().byName('research'),old)
  assert.ok(!f.events.some(e=>e.kind==='archive'&&e.room!=='supervisor'||e.kind==='send'&&e.room==='research'))
  assert.ok(f.calls.every(x=>!x.prompt.includes('old-project-secret')&&!x.prompt.includes('shared-override')))
  assert.ok(!f.calls[1].prompt.includes('note.txt'))
})

test('automatic team runs two owners and one synthesis, with both reports and without an Atlas execution',async t=>{
  const checks=[]
  const f=await harness(t,async({bot,tool,guard})=>{
    if(bot==='expert-1'){await delay(40);return '完成稿 MARK-A'}
    checks.push(guard('bash'),(await tool('teamkit',{action:'save-artifact',path:'overwrite.md',content:'wrong'})).error)
    return bot==='expert-2'?'核查 MARK-B':'结论'
  },two)
  const r=await f.send('请分工检查并复核材料')
  assert.equal(r.ok,true,JSON.stringify(r))
  assert.deepEqual(f.calls.map(c=>c.bot).sort(),['chief','expert-1','expert-2'])
  assert.equal(f.calls.at(-1).bot,'chief')
  for(const text of ['MARK-A','MARK-B'])assert.ok(f.calls.at(-1).prompt.includes(text))
  assert.deepEqual(f.events.filter(e=>e.kind==='job-state').map(e=>e.detail.status),['running','summarizing','returned'])
  assert.equal(f.events.filter(e=>e.room==='supervisor'&&e.kind==='reply'&&e.detail.sourceRoom).length,1)
  assert.equal(f.events.filter(e=>e.room===r.assignment.target&&e.kind==='send').length,1)
  assert.equal(checks.length,4);assert.ok(checks.every(Boolean))
})

test('protected projects have a one-use approval only, denial leaves the room untouched; supervisor execution is guarded',async t=>{
  let blocked,allowed
  const f=await harness(t,({guard})=>{blocked=guard('bash');allowed=guard('supervisor')})
  await f.send('你好')
  assert.ok(blocked);assert.equal(allowed,undefined)
  const old=f.store().byName('research')
  const task=f.supervisor({action:'message',room:'research',message:'不相关工作'})
  const id=(await wait(()=>f.events.find(e=>e.kind==='approval-requested'))).detail.id
  assert.equal((await f.request('approval',{id,decision:'allow-session'})).ok,false)
  assert.equal((await f.request('approval',{id,decision:'deny'})).ok,true)
  assert.equal((await task).protectedRoom,true)
  assert.deepEqual(f.store().byName('research'),old)
  assert.equal(f.works.list().length,0);assert.equal(f.calls.length,1)
})

test('scoped stop aborts the selected job and late results never reach the supervisor',async t=>{
  const f=await harness(t,async({signal})=>{
    if(!signal.aborted)await new Promise(r=>signal.addEventListener('abort',r,{once:true}))
    return 'late'
  },one)
  await f.send('检查硬盘',{detached:true})
  const a={assignment:await wait(()=>f.events.find(e=>e.kind==='job-state')?.detail)}
  await wait(()=>f.calls.length)
  assert.equal((await f.request('delegation/stop',{...a.assignment,roomId:123456})).ok,false)
  assert.equal((await f.request('delegation/stop',a.assignment)).ok,true)
  await wait(()=>f.events.find(e=>e.kind==='job-state'&&e.detail.status==='cancelled'))
  assert.ok(!f.events.some(e=>e.kind==='reply'&&e.room==='supervisor'&&e.detail.sourceRoom))
  assert.equal(f.works.get(a.assignment.workId).status,'cancelled')
})

test('workspace tools enforce filenames, verify output, reject overwrite, and never accept a device or path for a host snapshot',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'tk-cap-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  for(const dir of ['uploads','artifacts','notes'])fs.mkdirSync(path.join(base,dir))
  assert.equal(checkWorkspace(base).ok,true)
  for(const name of ['../bad.md','/tmp/a.txt','script.sh','a/b.csv','a\\b.txt','a.md.exe'])assert.equal(saveArtifact(base,name,'x').ok,false)
  assert.equal(saveArtifact(base,'测试.txt','内容').verified,true)
  assert.equal(saveArtifact(base,'测试.txt','altered').ok,false)
  assert.deepEqual(fs.readdirSync(path.join(base,'artifacts')),['测试.txt'])
  assert.equal(fs.readFileSync(path.join(base,'artifacts','测试.txt'),'utf8'),'内容')
  const evidence=storageSnapshot()
  if(process.platform==='linux'){assert.equal(evidence.ok,true);assert.ok(Array.isArray(evidence.devices))}
  else assert.equal(evidence.ok,false)
})

