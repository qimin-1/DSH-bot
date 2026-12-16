import {randomUUID} from 'node:crypto'

const presets={sandbox:'workspace-write',full:'danger-full-access'}
export function checkChoice(value,auto=true){
  if(value==='sandbox'||value==='full'||(auto&&value==='auto'))return value
  throw Error('请选择自动、沙箱或完全权限')
}
// Bots run with full access by default: workspace sandboxing blocked real
// work (host devices, sudo, outside directories). A room lock, the user's
// composer choice, the supervisor's proposed execution, a previous execution
// or a model default still override this. The main DSH chat keeps its own
// sandbox — only subagent children delivered here receive a preset.
export const DEFAULT_EXECUTION='full'
export function chooseExecution(room,user='auto',model,previous){
  const lock=checkChoice(room.execution||'auto')
  checkChoice(user)
  if(model!==undefined)checkChoice(model,false)
  // The room's own lock is the operator's most specific decision; a global
  // choice made in the supervisor composer cannot override it.
  if(lock==='sandbox')return 'sandbox'
  if(lock==='full')return 'full'
  if(user==='sandbox')return 'sandbox'
  if(user==='full')return 'full'
  return checkChoice(model||previous||room.botDefault||DEFAULT_EXECUTION,false)
}

// A per-bot choice is the most specific; otherwise inherit the room/order
// choice. 'auto' or a missing value means no per-bot override.
export function botExecutionChoice(bot,fallback){
  for(const value of [bot?.execution,bot?.botDefault]){
    if(value==='sandbox'||value==='full')return value
  }
  return fallback
}

// Only enroll exact native children during a delivery. A room root, a regular
// DSH session or a different parent's child never receives a preset.
export function botExecution(ctx,svc){
  const active=new Map()
  const service=()=>{try{return svc('permissionPresets')}catch{return undefined}}
  const supported=()=>{
    try{
      const p=service()
      return !!(p?.set&&p?.current&&p.resolve(presets.full)?.sandbox===presets.full&&p.resolve(presets.sandbox)?.sandbox===presets.sandbox)
    }catch{return false}
  }
  const present=()=>!!service()
  function apply(session,entry){
    if(session?.header?.origin!=='subagent'||session.header.parentSession!==entry.parent||session.id!==entry.id)
      throw Error('Bot 子会话归属校验失败，未更改权限')
    const p=svc('permissionPresets')
    p.set(session,entry.preset)
    entry.session=session
    if(!matches(entry))throw Error('DSH 未应用所选 Bot 权限')
  }
  function matches(e){
    if(!e?.session)return false
    const policy=svc('sandboxPolicy')
    return svc('permissionPresets')?.current(e.session)===e.preset&&
      (!policy?.overrideOf||policy.overrideOf(e.session)===e.preset)
  }
  ctx.effect(()=>ctx.on('agent/created',({agent})=>{
    const entry=active.get(agent?.session?.id)
    if(entry)apply(agent.session,entry)
  }))
  function prepare(id,room,parent,execution,turn){
    if(room.super)return
    if(!supported()){
      if(service())throw Error('当前 DSH 未提供可验证的 Bot 权限预设')
      // A host without permissionPresets has no separate Bot preset to
      // apply; the child runs with the host's native permissions.
      return
    }
    if(!id||parent!=='teamkit-'+room.name)throw Error('房间会话归属不匹配')
    const entry={id,parent,preset:presets[checkChoice(execution,false)],turn}
    const agent=svc('agents')?.get(id)
    if(agent)apply(agent.session,entry)
    active.set(id,entry)
  }
  return {supported,present,prepare,
    release(id,turn){if(active.get(id)?.turn===turn)active.delete(id)},
    denied(id){const e=active.get(id);if(!e)return false
      try{return !matches(e)}catch{return true}},
  }
}

// No wake-up on a completed task. The revision is counted as observed only
// at the next model step. A late change is picked up by the serialized queue.
export function steerChange(svc,workBySession,job,addition){
  let sent=0
  for(const [id,ref] of workBySession){
    if(ref.chain?.assignment!==job||ref.task?.receipt||ref.turnSignal?.aborted||!ref.task)continue
    try{
      const agent=svc('agents')?.get(id)
      if(agent?.status!=='running'||agent.session?.header?.parentSession!=='teamkit-'+job.target)continue
      agent.steer({id:randomUUID(),role:'user',source:{kind:'user'},content:[{type:'text',text:
        '【用户更新要求 · 第 '+job.revision+' 次】按最新要求调整正在做的工作。不要重做已完成操作。若有冲突以新要求为准。\n'+addition}]})
      ref.task.steered=job.revision
      sent++
    }catch{/* The same work order still owes this revision. */}
  }
  return sent
}
