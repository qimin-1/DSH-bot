import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileStamp, readJsonOrQuarantine, writeJsonAtomic } from './durable-json.js'

// The layout of this numeric key is shared with ui/companions.js. Keep the
// version stable when adding cosmetics. No chat text or identity prompts here.
export const SHAPES = 12 * 12
export const VARIANTS = SHAPES * 16 * 6 * 5
const digest = text => createHash('sha256').update(text).digest()
const token = (r,b) => digest(JSON.stringify([r.id,b.name])).toString('hex').slice(0,32)
function emblem(bot) {
  const role=bot.name+' '+(bot.label||'')
  if(bot.name==='chief')return 1
  if(/设计|美术|视觉|动效|brand|design|motion|artis/i.test(role))return 2
  if(/开发|代码|程序|架构|工程|backend|front.?end|engineer|architect|tech-lead/i.test(role))return 3
  if(/写作|内容|文案|脚本|编辑|作家|writer|script|copywrit/i.test(role))return 4
  if(/核验|审|检查|测试|质量|critic|review|\bqa\b|test/i.test(role))return 5
  if(/研究|分析|调研|检索|采集|research|analyst|scout|collector/i.test(role))return 6
  if(/运维|诊断|系统|设备|sre|infra|ops/i.test(role))return 7
  if(/视频|音频|剪辑|导演|video|audio/i.test(role))return 8
  if(/增长|推广|营销|市场|growth|seo|market/i.test(role))return 9
  return 0
}
const empty=()=>({version:1,members:{}})
function validate(value){
  if(value?.version!==1 || !value.members || typeof value.members!=='object'||Array.isArray(value.members))
    throw new SyntaxError('Invalid avatar registry')
  return value
}
const valid = a => a && Number.isInteger(a.code)&&a.code>=0&&a.code<VARIANTS &&
  Number.isInteger(a.badge)&&a.badge>=0&&a.badge<=9

// Reserve every surviving identity first. No roster edit or display-name
// change can displace an existing member. Balance silhouettes globally, then
// prefer different headgear, shells and colors inside the same room.
export function allocateAvatars(rooms,prior=empty()) {
  const members={}, roster=[],used=new Set(), counts=new Uint32Array(SHAPES)
  function reserve(row,avatar) {
    const {key,local}=row, {code}=avatar
    members[key]=avatar
    used.add(code)
    counts[code%SHAPES]++
    local.shell.add(code%12)
    local.gear.add(Math.floor(code/12)%12)
    local.paint.add(Math.floor(code/SHAPES)%16)
  }
  for (const room of rooms) {
    if(room.super)continue
    const local={shell:new Set(),gear:new Set(),paint:new Set()}
    for(const bot of room.bots||[]){
      const key=token(room,bot)
      const row={key,local,bot}
      roster.push(row)
      const old=prior.members[key]
      if(valid(old)&&!used.has(old.code))reserve(row,old)
    }
  }
  for(const row of roster.sort((a,b)=>a.key.localeCompare(b.key))){
    if(members[row.key])continue
    const {local}=row, seed=digest(row.key)
    let best=-1, score=Infinity
    const start=seed.readUInt32LE(0)%SHAPES
    for(let i=0;i<SHAPES;i++){
      const id=(start+i*53)%SHAPES
      const n=counts[id]*10+Number(local.shell.has(id%12))+Number(local.gear.has(Math.floor(id/12)))
      if(n<score){score=n;best=id}
      if(!score)break
    }
    let code=best
    for(let i=0;i<VARIANTS/SHAPES;i++){
      const variant=(seed.readUInt32LE(4)+i*37)%(VARIANTS/SHAPES)
      const next=best+SHAPES*variant
      if(used.has(next))continue
      code=next
      if(i>=15||!local.paint.has(variant%16))break
    }
    reserve(row,{code,badge:emblem(row.bot)})
  }
  return {version:1,members}
}

export class AvatarRegistry {
  constructor(dir) {
    this.file=path.join(dir,'avatars-v1.json')
    this.state=empty()
    this.roster=''
  }
  project(rooms,selected) {
    const stamp=JSON.stringify(rooms.map(r=>[r.id,r.super===true,r.bots.map(b=>b.name)]))
    if(this.roster!==stamp){
      let before=this.state, expected
      try {
        before=readJsonOrQuarantine(this.file,validate,empty)
        expected=fileStamp(this.file)
      }catch{ /* IO problems must never block chat. Keep the in-memory map. */ }
      this.state=allocateAvatars(rooms,before)
      try{
        if(expected===undefined)throw Error('avatar registry not readable')
        if(JSON.stringify(this.state)!==JSON.stringify(before))writeJsonAtomic(this.file,this.state,expected)
        this.roster=stamp
      }catch{this.roster=''}
    }
    return selected.map(r=>({...r,bots:r.bots.map(b=>({...b,
      avatar:r.super?{code:-1,badge:1}:this.state.members[token(r,b)]}))}))
  }
}
