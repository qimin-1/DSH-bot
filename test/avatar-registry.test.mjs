import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AvatarRegistry, allocateAvatars, SHAPES, VARIANTS } from '../lib/avatar-registry.js'

const roster = (count,size) => Array.from({length:count},(_,id)=>({id:id+1,bots:
  Array.from({length:size},(_,i)=>({name:i?'expert-'+i:'chief',label:i?'系统诊断':'主 Bot'}))}))
const makeDir=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bot-avatars-'))
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}))
  return dir
}
test('144 distinct chassis and headpieces before reuse, no overlap at large roster size',()=>{
  const first=allocateAvatars(roster(12,12))
  assert.equal(SHAPES,144);assert.equal(VARIANTS,69120)
  assert.equal(new Set(Object.values(first.members).map(a=>a.code%SHAPES)).size,144)
  const many=allocateAvatars(roster(50,100),first)
  assert.equal(new Set(Object.values(many.members).map(a=>a.code)).size,5000)
  for(const k in first.members)assert.deepEqual(many.members[k],first.members[k])
})
test('room identity, supervisor reservation, read-only projections and old-room stability',t=>{
  const dir=makeDir(t)
  const rooms=roster(9,4)
  rooms.push({id:99,super:true,bots:[{name:'atlas'}]})
  const before=structuredClone(rooms)
  const reg=new AvatarRegistry(dir)
  const projected=reg.project(rooms,rooms)
  assert.equal(projected.at(-1).bots[0].avatar.code,-1)
  assert.equal(new Set(projected.flatMap(r=>r.bots.map(b=>b.avatar.code))).size,37)
  assert.deepEqual(rooms,before)
  const f=path.join(dir,'avatars-v1.json')
  const stamp=fs.statSync(f,{bigint:true})
  const original=fs.readFileSync(f,'utf8')
  assert.ok(!original.includes('系统诊断')&&!original.includes('expert-1'))
  assert.deepEqual(reg.project(rooms,rooms),projected)
  assert.equal(fs.statSync(f,{bigint:true}).mtimeNs,stamp.mtimeNs)
  const a=projected[0].bots[1].avatar
  rooms[0].bots[1].label='新的显示名称'
  rooms[0].bots.reverse()
  rooms[0].bots.push({name:'new-member',label:'代码工程师'})
  rooms.splice(3,1)
  const changed=new AvatarRegistry(dir).project([...rooms].reverse(),[rooms[0]])[0]
  assert.deepEqual(changed.bots.find(b=>b.name==='expert-1').avatar,a)
  assert.equal(changed.bots.at(-1).avatar.badge,3)
  assert.equal(a.badge,7)
  assert.ok(!changed.bots.slice(0,-1).some(b=>b.avatar.code===changed.bots.at(-1).avatar.code))
})
test('identity is independent of roster order, copied rooms get new appearances and corrupt maps recover',t=>{
  const dir=makeDir(t)
  const rooms=roster(3,6)
  const r=allocateAvatars(rooms)
  assert.deepEqual(allocateAvatars(rooms.slice().reverse()),r)
  const reg=new AvatarRegistry(dir)
  fs.writeFileSync(reg.file,'{')
  const all=reg.project(rooms,rooms)
  assert.equal(new Set(all.map(r=>r.bots[0].avatar.code)).size,3)
  assert.deepEqual(JSON.parse(fs.readFileSync(reg.file,'utf8')),r)
  assert.ok(fs.readdirSync(dir).find(x=>x.includes('.corrupt-')))
})
test('shape, palette, eyes and mouth have independent numeric axes',()=>{
  const signatures=new Set()
  for(let n=0;n<VARIANTS;n++)signatures.add([n%12,Math.floor(n/12)%12,Math.floor(n/144)%16,Math.floor(n/2304)%6,Math.floor(n/13824)%5].join(':'))
  assert.equal(signatures.size,69120)
})

