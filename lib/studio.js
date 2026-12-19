import fs from 'node:fs'
import path from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {redactSecrets} from './library.js'
import {readJsonOrQuarantine,validateRows} from './durable-json.js'

const isNote = n => Boolean(n) && typeof n==='object' && typeof n.text==='string' && typeof n.id==='string'

// Never infer an identity from an equal display name in another room.
export class StudioStore {
  constructor(dir) { this.file=path.join(dir,'studio.json') }
  // An unparsable file used to throw on every read: the operator's notes were
  // left out of every prompt and the page that could have repaired them failed
  // too. It is moved aside, as the other stores do, and the operator starts
  // from an empty one that still works.
  load() {
    return readJsonOrQuarantine(this.file,raw=>{
      if(!raw||typeof raw!=='object')throw new SyntaxError('studio.json 格式异常')
      validateRows(raw.notes,'notes',isNote)
      validateRows(raw.reactions,'reactions',r=>Boolean(r)&&typeof r==='object'&&typeof r.key==='string')
      return raw
    },()=>({notes:[],reactions:[]}))
  }
  save(data) {
    const tmp=this.file+'.'+randomUUID()
    try {fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flush:true});fs.renameSync(tmp,this.file)}
    finally {fs.rmSync(tmp,{force:true})}
  }
  view(room,data=this.load()){
    const id=room.id
    const notes=data.notes.filter(n=>n.room===id || n.scope==='global')
    const reactions=Object.create(null)
    for(const item of data.reactions) if(item.room===id) (reactions[item.key]??=Object.create(null))[item.emoji]=true
    return {notes,reactions}
  }
  context(room,bot,isolated=false) {
    return this.view(room).notes.filter(n=>(!isolated||n.room===room.id)&&n.scope!=='snippet' && (n.scope!=='member'||n.bot===bot))
      .sort((a,b)=>b.at-a.at).map(n=>n.text).join('\n').slice(0,4000)
  }
  update(room,body){
    const data=this.load()
    if(body.action==='reaction'){
      const key=String(body.key||''),emoji=String(body.emoji||'')
      if(!/^\d+:(send|reply):.{1,140}$/u.test(key)||!/\p{Extended_Pictographic}/u.test(emoji)||emoji.length>16)throw Error('无效的表情或消息')
      data.reactions=data.reactions.filter(x=>!(x.room===room.id&&x.key===key&&x.emoji===emoji))
      if(body.active===true)data.reactions.push({room:room.id,key,emoji})
      data.reactions=data.reactions.slice(-3000)
    } else {
      const old=body.id && this.view(room,data).notes.find(n=>n.id===body.id)
      if(body.id && (!old||old.at!==body.at))throw Error('记录已更新，请刷新后再试')
      if(body.action==='remove' && old)data.notes=data.notes.filter(n=>n.id!==old.id)
      else if(body.action==='save'){
        const scope=body.scope,bot=scope==='member'?String(body.bot||''):''
        if(!['global','room','member','snippet'].includes(scope)|| (bot && !room.bots.some(b=>b.name===bot)) || (scope==='member'&&!bot))throw Error('请选择有效的范围和成员')
        const text=redactSecrets(String(body.text||'').trim())
        if(!text||text.length>1000)throw Error('请输入 1 至 1000 字')
        if(!old&&data.notes.length>=1000)throw Error('记录已满，请先整理旧记录')
        const item={room:room.id,id:old?.id||randomUUID(),scope,bot,text,at:Math.max(Date.now(),(old?.at||0)+1)}
        if(old)Object.assign(old,item)
        else data.notes.push(item)
      } else throw Error('未知操作')
    }
    this.save(data)
    return this.view(room,data)
  }
}

// Coalesce simultaneous retries as well as a retry after a lost acknowledgement.
// Never replay a different body under an existing operation ID.
export function sendOnce(handler,json) {
  const recent=new Map()
  return async function(request){
    const id=request.headers.get('x-teamkit-send-id')
    if(!id)return handler(request)
    if(!/^[a-zA-Z0-9_-]{12,96}$/.test(id))return json({ok:false,error:'无效的消息编号'},400)
    const digest=createHash('sha256').update(new Uint8Array(await request.clone().arrayBuffer())).digest('hex')
    const now=Date.now()
    for(const [key,op] of recent) if(op.until<now)recent.delete(key)
    let op=recent.get(id)
    if(op && op.digest!==digest)return json({ok:false,error:'发送内容已改变，请重新提交'},409)
    if(!op){
      if(recent.size>=2048)return json({ok:false,error:'发送过于频繁，请稍后重试'},429)
      op={digest,until:Infinity}
      recent.set(id,op)
      op.promise=Promise.resolve().then(()=>handler(request)).then(async r=>{
        const result={status:r.status,text:await r.text()}
        if(!r.ok)recent.delete(id)
        else op.until=Date.now()+120000
        return result
      }).catch(e=>{recent.delete(id);throw e})
    }
    const r=await op.promise
    return new Response(r.text,{status:r.status,headers:{'content-type':'application/json; charset=utf-8'}})
  }
}
