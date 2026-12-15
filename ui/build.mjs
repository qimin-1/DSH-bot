import fs from 'node:fs'
const file=new URL('../lib/client.js',import.meta.url)
const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8').replace(/\r\n/g,'\n').trimEnd()
const src=fs.readFileSync(file,'utf8')
const start='    /* workspace:begin */',end='    /* workspace:end */'
const i=src.indexOf(start),j=src.indexOf(end)
if(i<0||j<i)throw new Error('Workspace anchors missing')
const css=read('./workspace.css')
if(css.includes(String.fromCharCode(96))||css.includes('$'+'{'))throw new Error('Use literal CSS')
const out=src.slice(0,i)+[start,'    const WORKSPACE_STYLE = '+String.fromCharCode(96),css,String.fromCharCode(96),([read('./companions.js'),read('./workspace.js')].join('\n')).split('\n').map(s=>s?'    '+s:'').join('\n'),''].join('\n')+src.slice(j)
if(process.argv.includes('--check')){if(src!==out)throw new Error('Run node ui/build.mjs to update lib/client.js')}else if(out!==src)fs.writeFileSync(file,out)
