import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

// Fixed, read-only host metrics. Never open a device, accept a command,
// return mount options/serials, or take a path supplied by a model.
export function storageSnapshot() {
  if (process.platform!=='linux') return {ok:false,error:'当前平台没有 Linux 存储快照'}
  const read=f=>{try{return fs.readFileSync(f,'utf8').trim()}catch{return ''}}
  const now=new Date().toISOString()
  const mounts=new Map()
  for(const line of read('/proc/self/mountinfo').split('\n')){
    const [left,right]=line.split(' - ')
    if(!right)continue
    const [, ,dev,,root,flags]=left.split(' ')
    const [type,source]=right.split(' ')
    if(!source?.startsWith('/dev/')||!root||!dev||!type)continue
    const entry={type,mount:root.replace(/\\040/g,' ').slice(0,100),readOnly:flags.split(',').includes('ro')}
    if(!mounts.has(dev))mounts.set(dev,[])
    if(mounts.get(dev).length<6)mounts.get(dev).push(entry)
  }
  let names
  try { names=fs.readdirSync('/sys/class/block') } catch {return {ok:false,error:'宿主未提供块设备清单，无法判断设备是否存在'}}
  const devices=[]
  for(const name of names.filter(s=>/^(?:sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+|md\d+|dm-\d+)(?:p?\d+)?$/.test(s)).slice(0,128)){
    const base='/sys/class/block/'+name+'/'
    const size=read(base+'size'), dev=read(base+'dev'),ro=read(base+'ro')
    if(!dev)continue
    const target=fs.realpathSync.native
    let parent=''
    if(read(base+'partition')){try{parent=path.basename(path.dirname(target(base)))}catch{}}
    devices.push({name,parent,bytes:size?Number(size)*512:null,readOnly:ro?ro==='1':null,mounts:mounts.get(dev)||[]})
  }
  return {ok:true,source:'DSH 宿主 /sys/class/block 与 /proc/self/mountinfo（只读）',observedAt:now,devices,
    limits:'未读取设备内容、序列号、健康信息或分区表。未显示挂载点不代表空盘，不可据此格式化。'}
}

// Probe only the current workspace using an exclusive, disposable file.
export function checkWorkspace(base) {
  const dirs={}
  for (const name of ['uploads','artifacts','notes']) {
    try {
      const dir=path.join(base,name)
      const st=fs.lstatSync(dir)
      if(!st.isDirectory() || st.isSymbolicLink())throw Error('不是工作区内的目录')
      fs.accessSync(dir,fs.constants.R_OK)
      const info=dirs[name]={readable:true}
      if(name==='uploads')continue
      const file=path.join(dir,'.probe-'+randomUUID())
      const fd=fs.openSync(file,'wx+',0o600)
      try {
        fs.writeSync(fd,Buffer.from('ok'))
        const b=Buffer.alloc(2)
        info.verifiedWrite=fs.readSync(fd,b,0,2,0)===2&&b.toString()==='ok'
      } finally {try{fs.closeSync(fd)}finally{fs.unlinkSync(file)}}
    }catch(e){dirs[name]={error:e.code||'工作区目录不可用'}}
  }
  return {ok:!!(dirs.uploads.readable&&dirs.notes.verifiedWrite&&dirs.artifacts.verifiedWrite),directories:dirs,
    source:'DSH 工作区读写自检，不代表外部命令或设备访问权限',observedAt:new Date().toISOString()}
}

export function saveArtifact(base, leaf, content) {
  const name=String(leaf||'').normalize('NFC')
  if(!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,96}\.(?:txt|md|json|csv|tsv|log|html|htm|svg|css|js|mjs|ts|jsx|tsx|xml|yaml|yml|py|sql|toml|ini)$/iu.test(name))return {ok:false,error:'只接受文件名，支持文本、HTML、SVG 与常见代码文件'}
  if(typeof content!=='string'||!content.trim()||Buffer.byteLength(content)>256*1024)return {ok:false,error:'文本不能为空或超过 256 KiB'}
  const dir=path.join(base,'artifacts')
  try{
    if(!fs.lstatSync(dir).isDirectory()||fs.realpathSync(dir)!==path.join(fs.realpathSync(base),'artifacts'))return {ok:false,error:'交付目录不可用'}
    const file=path.join(dir,name)
    const fd=fs.openSync(file,'wx+',0o600)
    try{
      fs.writeFileSync(fd,content,'utf8')
      fs.fsyncSync(fd)
      const b=Buffer.alloc(Buffer.byteLength(content))
      if(fs.readSync(fd,b,0,b.length,0)!==b.length || b.toString()!==content)throw Error('readback')
      return {ok:true,path:'./artifacts/'+name,bytes:b.length,verified:true}
    }finally{fs.closeSync(fd)}
  }catch(e){return {ok:false,error:e.code==='EEXIST'?'文件已存在，请换名，原文件不会覆盖':'未确认文件写入，请先检查：'+(e.code||'读回失败')}}
}
