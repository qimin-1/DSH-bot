/* UI elements for Bot. React and icons are supplied by DSH's module factory. */
function botMark(size = 30) {
  return h('svg', {viewBox:'0 0 40 40',width:size,height:size,fill:'currentColor','aria-hidden':true},
    Array.from({length:8},(_,i)=>h('path',{key:i,d:'M18.2 17C13 12 13 2.4 18.5 1.3Q23 1 21.7 8L20.4 16Z',transform:'rotate('+45*i+' 20 20)'})))
}

// Each curve is actual vector geometry, with no external font or image request.
const Landscape = React.memo(function Landscape() {
  const range = (count,fn)=>Array.from({length:count},(_,i)=>fn(i))
  return h('svg',{className:'ws-land',viewBox:'0 0 440 148',fill:'none','aria-hidden':true},
    h('circle',{cx:243,cy:65,r:32,fill:'#ef9264'}),
    h('circle',{cx:243,cy:65,r:39,stroke:'#ec9b78',opacity:.28,strokeWidth:.8,strokeDasharray:'1 4'}),
    h('g',{stroke:'#86b9ab',strokeWidth:.83,opacity:.8},range(16,i=>h('path',{key:i,
      d:'M14 '+(103+i*.53)+'C80 '+(103+i*.8)+' 107 '+(15+i*5.4)+' 176 '+(54+i*3.3)+'S270 '+(128-i)+' 350 '+(95+i*.86)+'Q382 '+(85+i*1.4)+' 429 '+(106+i*.5)}))),
    h('path',{d:'M2 112C69 110 94 78 164 88S242 66 294 62S364 110 438 112V147H2Z',fill:'var(--paper)'}),
    h('g',{stroke:'currentColor',strokeWidth:.94},range(25,i=>h('path',{key:i,opacity:.84-i*.021,
      d:'M'+(6+i*3)+' '+(112+i*.4)+'C74 '+(113+i*.25)+' 96 '+(75+i*2.2)+' 161 '+(88+i*1.32)+'S250 '+(63+i*2.95)+' 293 '+(62+i*2.27)+'S363 '+(109+i*.58)+' '+(434-i*3)+' '+(112+i*.4)}))),
    h('g',{stroke:'var(--tone)',strokeWidth:1.5,strokeLinecap:'round'},h('path',{d:'M99 45q6-1 10 5 2-7 9-8M125 27q5 0 8 4 2-5 7-6M326 41q4 0 7 4 1-4 6-6'})))
})
const STARTS = {
  super:[
    ['check','梳理进度','汇总各团队进展，列出已交付的成果、卡点和需要我决定的事。'],
    ['side','拆分项目','请把下面的目标拆成可并行的工作，建议分工和验收标准，先给我计划：\n'],
    ['clock','安排日程','请根据各房间的待办、依赖关系与截止时间，整理今天优先做的三件事。']
  ],
  team:[
    ['side','制定计划','围绕房间目标，列出里程碑、依赖关系、分工与验收标准。'],
    ['conversation','并行会审','请各自从自己的专业角度独立评估以下方案，给出依据、风险和建议：\n','review'],
    ['check','检查进度','汇总当前已完成的工作、主要风险和下一步行动，标明对应成员。']
  ],
  solo:[
    ['book','整理资料','请从下面的资料中提取关键信息，并列出有待核实的内容：\n'],
    ['compose','润色文稿','保持原意，帮我把下面的文字写得更简洁自然：\n'],
    ['sparkle','探索思路','针对下面的问题，给出三种不同的解决方案和适用条件：\n']
  ]
}
function reviewEligible(room){
  return !!room && !room.standalone && !room.super && room.bots?.some(b=>b.name===room.lead) && room.bots.length>=2 && room.bots.length<=9
}
function Welcome({room, onStart, teamCount}) {
  const type=room.super?'super':room.standalone?'solo':'team'
  const hint=room.super?('总 Bot 会按任务选择合适的专家或组建新团队。已有专项请进入原房间继续。')
    :room.standalone?'在这里与 '+(room.bots[0]?.label||room.title||room.name)+' 一对一交流。'
    :room.bots.length+' 位成员在这里协作。输入 @ 可以指定成员。'
  return h('section',{className:'ws-intro'},
    h(Landscape),
    h('h2',null,room.super?'今天想推进什么？':room.standalone?'从一个问题开始':'一起开始工作吧'),
    h('p',null,hint),
    h('div',{className:'ws-starts'},STARTS[type].filter(a=>!a[3]||reviewEligible(room)).map(([symbol,label,prompt,mode])=>
      h('button',{type:'button',title:'填入草稿 · '+label,key:label,onClick:()=>onStart(prompt,mode)},lineIcon(symbol,17),label))))
}

function reviewText(d,stage) {
  if(stage==='review-end')return ({completed:'会审完成',partial:'部分成员未完成',stopped:'会审已停止',failed:'会审未完成'})[d.status]||'会审已结束'
  if(stage==='review-summary')return '主 Bot 正在汇总'
  return '并行会审'
}
function reviewStates(events) {
  const byThread=new Map(), byEvent=new Map()
  for(const ev of events){
    if(!ev.kind?.startsWith('review-')||!ev.detail?.threadId)continue
    const d=ev.detail
    let existing=byThread.get(d.threadId)
    if(!existing||ev.kind==='review-start'){
      existing={statuses:new Map()}
      byThread.set(d.threadId,existing)
      byEvent.set(ev,existing)
    }
    Object.assign(existing,d,{stage:ev.kind})
    for(const row of d.outcomes||[])if(row.bot)existing.statuses.set(row.bot,row.status)
    if(ev.kind==='review-progress'&&d.bot)existing.statuses.set(d.bot,d.status)
  }
  return byEvent
}
function ReviewReceipt({review:r,labelOf,onTopic}){
  const total=r.total||r.bots?.length||0
  const done=Number(r.completed||0)+Number(r.failed||0)+Number(r.stopped||0)
  const closed=r.stage==='review-end'
  const caption=reviewText(r,r.stage)
  return h('section',{className:'ws-receipt','data-result':closed?r.status:'active','aria-label':'并行会审记录'},
    h('div',{className:'ws-section'},lineIcon('conversation',17),h('strong',{'aria-live':'polite'},caption),
      h('span',null,'已返回 '+(r.completed||0)+' / '+total),
      h('button',{type:'button',onClick:()=>onTopic(r.threadId)},'查看话题')),
    total?h('progress',{value:Math.min(total,done),max:total,'aria-label':'会审进度'}):null,
    h('div',{className:'ws-reviewers'},(r.bots||[...r.statuses.keys()]).map(b=>h('span',{key:b},
      h('i',{'data-status':r.statuses.get(b)||'waiting'}),labelOf(b),' · ',
      ({completed:'已提交',failed:'失败',stopped:'已停止'})[r.statuses.get(b)]||(closed?'无结果':'待返回')))),
    r.error?h('p',{role:'status'},String(r.error).slice(0,280)):null)
}

function WorkRail({room,active,work,updated,now,tasks,select,inspect,board,log,review,close,add}){
  const complete=tasks.filter(t=>t.status==='completed').length
  const bots=room.bots||[]
  const [showAll,setShowAll]=useState(false)
  const ordered=[...bots].sort((a,b)=>Number(active.has(b.name))-Number(active.has(a.name)))
  return h('aside',{className:'ws-aside','aria-label':'协作概览'},
    h('div',{className:'ws-section'},h('strong',null,'协作概览'),h('button',{type:'button',onClick:close,title:'收起协作概览','aria-label':'收起协作概览'},lineIcon('close',17))),
    h('div',{className:'ws-block'},
      h('div',{className:'ws-section'},h('span',null,'团队成员 · '+bots.length),h('button',{type:'button',onClick:add,title:'添加成员','aria-label':'添加成员'},lineIcon('plus',17))),
      ordered.slice(0,showAll?undefined:6).map(b=>{
        const name=labelIn(room,b.name)
        const live=work.find(w=>w.bot===b.name&&!w.endedAt)
        const last=updated.get(b.name)
        const detail=live?(live.currentLabel||WORK_STAGE[live.stage]||'处理中'):b.pendingTurn?'等待恢复':last?'最近活动 · '+relTime(last,now):(b.agent==='cli'?'CLI':b.agent==='acp'?'ACP':'尚无活动记录')
        return h('div',{key:b.name,className:'ws-member'},
          h('button',{type:'button',className:'ws-who',onClick:()=>inspect(b.name),title:'设置 '+name},
            h('span',{className:'ws-avatar','data-working':!!live},orb(b.name)),
            h('span',null,h('b',null,name,b.name===room.lead?h('em',null,'主 Bot'):null),h('small',{title:detail},detail))),
          h('button',{type:'button',title:'发给 '+name,'aria-label':'发给 '+name,onClick:()=>select(b.name)},lineIcon('conversation',16)))
      }),
      bots.length>6?h('button',{className:'ws-link',type:'button',onClick:()=>setShowAll(v=>!v)},showAll?'收起成员':'查看全部 '+bots.length+' 位成员'):null),
    h('div',{className:'ws-block'},h('div',{className:'ws-section'},h('span',null,'任务进度'),h('button',{type:'button',onClick:board},'任务板 ›')),
      tasks.length?h(React.Fragment,null,h('strong',null,complete+' / '+tasks.length+' 已完成'),h('progress',{max:tasks.length,value:complete,'aria-label':'任务完成数'}),
        tasks.filter(t=>t.status!=='completed').slice(0,3).map(t=>h('button',{key:t.id,type:'button',className:'ws-task',onClick:board},h('i',{'data-status':t.status}),t.subject)))
        :h('button',{className:'ws-empty-task',type:'button',onClick:board},lineIcon('check',16),'查看或新建任务')),
    h('div',{className:'ws-block ws-actions'},
      reviewEligible(room)?h('button',{className:'ws-run',type:'button',onClick:review},lineIcon('sparkle',17),'并行会审'):null,
      h('button',{type:'button',onClick:log},lineIcon('history',17),'查看协作记录')))
}

// Nine small vector companions. SVG parts move independently, with no
// network access, timers, canvas, or downloads. Each room has a stable cast.
const botPaint=[
  ['#ffe6cb','#ff9259','#be573f','#522e30','#ffdd9d'],
  ['#d4f1ff','#72bbfb','#3c69ba','#192f53','#8eeeff'],
  ['#f2ddff','#bf91ff','#794cbe','#362453','#f2c4ff'],
  ['#fff2af','#f4c044','#c87a20','#4c352c','#ffeb94'],
  ['#c4f9ef','#50cfb9','#258d8e','#163d43','#92ffdf'],
  ['#ffe3ee','#f793b9','#c55780','#4e263e','#ffd1dd'],
  ['#e4e9fb','#a6b9d9','#596f96','#212d45','#c2e4ff'],
  ['#edffca','#aada74','#5e9852','#23443c','#caffb6'],
  ['#f0fffb','#adf6e7','#459f99','#103934','#85ffe0'],
]
const Companion=React.memo(function Companion({kind,phase}){
  const [light,mid,shade,face,glow]=botPaint[kind]||botPaint[0]
  const crown=kind===8
  const p=(d,fill,attr={})=>h('path',{d,fill,...attr})
  const c=(cx,cy,r,fill,attr={})=>h('circle',{cx,cy,r,fill,...attr})
  const g=(className,...children)=>h('g',{className},...children)
  const line=(d,stroke,width=2.5)=>p(d,'none',{stroke,strokeWidth:width,strokeLinecap:'round',strokeLinejoin:'round'})
  const ear=kind===0||kind===5
    ?h('g',null,p('M10 28 9 9Q9 5 13 7L28 18 53 7Q56 6 55 10L54 30Z',shade),p('M14 20 13 12 24 18M40 18 51 12 50 21',light))
    :kind===1||kind===6?h('g',null,c(14,17,9,shade),c(50,17,9,shade),c(14,17,5,mid),c(50,17,5,mid))
    :kind===2?h('g',null,p('M18 23C7 3 21-5 25 9L28 18M37 20C36-2 51-3 46 13L44 22',mid),line('M20 10 22 16M42 8 40 15',light,3))
    :kind===7?h('g',null,p('M32 20C28 4 14 7 13 6Q15 21 32 20M31 18C33 5 41 1 51 4Q47 19 31 18',shade),line('M32 18 42 10',mid))
    :crown?h('g',null,p('m19 18-3-12 10 5 6-9 6 9 10-5-3 13Z','#ffba4e'),p('m20 15 12-9 12 9Z','#ffe198'),c(32,11,2.1,'#fff8ce'))
    :h('g',null,line('M32 19V10',shade,3.5),c(32,8,5,mid),c(31,7,2,light))
  const smile=[0,2,5,7].includes(kind)
  return h('svg',{className:'prism ws-pet',viewBox:'0 0 64 64',focusable:false,'aria-hidden':true,
    'data-kind':kind,style:{'--phase':(-phase)+'s','--pace':(2.4+kind*.085)+'s'}},
    h('ellipse',{className:'pet-shade',cx:32,cy:59,rx:17,ry:3,fill:shade,opacity:.23}),
    g('pet-head',g('pet-ear',ear),
      p('M7 36Q7 15 30 15H35Q57 15 57 36L56 43Q55 56 34 56H29Q8 56 7 40Z',shade),
      p('M7 33Q8 14 30 14H35Q56 14 57 34V38Q56 52 35 52H29Q8 52 7 38Z',mid),
      p('M9 29Q11 14 32 14Q49 14 54 25Q44 20 29 22Q13 22 9 29',light),
      kind===4||crown||kind===3?h('g',null,h('rect',{x:3,y:29,width:8,height:16,rx:4,fill:shade}),
        h('rect',{x:53,y:29,width:8,height:16,rx:4,fill:shade}),line('M6 34v5M58 34v5',light,2.2)):null,
      p('M12 35Q12 23 30 23H34Q52 23 52 35V37Q52 49 34 49H30Q12 49 12 37Z',face),
      p('M15 32Q18 24 32 25Q46 25 49 31Q33 27 15 32','#ffffff',{opacity:.1}),
      g('pet-look',g('pet-eyes',
        h('rect',{x:20,y:30,width:6.6,height:10,rx:3.3,fill:glow}),
        h('rect',{x:37.4,y:30,width:6.6,height:10,rx:3.3,fill:glow}),
        c(22.5,32.6,1.65,'white'),c(40,32.6,1.65,'white')),
        line(smile?'M29 41q3 4 6 0':'M29.5 42q2.5 1.8 5 0',glow,1.8)),
      h('g',{opacity:.85},line('M17 40h2M45 40h2',mid,2.2)),
      g('pet-pulse',c(27,54,2,light),c(32,54,2,light),c(37,54,2,light))))
})

const dispatchLabels={auto:'智能派工',solo:'新建独立 Bot',team:'新建协作团队',chat:'只和总 Bot 聊'}
function DispatchChoice({value,onChange,disabled}){
  return h('label',{className:'ws-choice',title:'新任务单独处理，已有专项需进入原房间继续'},
    lineIcon(value==='team'?'side':'conversation',15),
    h('select',{'aria-label':'总 Bot 派工方式',value,onChange:e=>onChange(e.target.value),disabled},
      Object.entries(dispatchLabels).map(([key,label])=>h('option',{key,value:key},label))),
    h('span',{'aria-hidden':true},'⌄'))
}

function AssignmentCard({job,onOpen,onStop}){
  const [busy,setBusy]=useState(false)
  const live=['running','summarizing','waiting'].includes(job.status)
  const caption=({running:'执行中',waiting:'等待审批',summarizing:'主 Bot 正在汇总',returned:'已返回',partial:'部分返回',
    failed:'未完成',interrupted:'等待核对',cancelled:'已停止'})[job.status]||'等待核对'
  return h('section',{className:'ws-job','data-state':job.status,'aria-label':'派工记录'},
    h('div',{className:'ws-jobTop'},
      h('span',{className:'ws-avatar','data-working':live},orb(job.roles?.[0]?.name||job.target)),
      h('div',{className:'ws-jobText'},h('strong',null,job.title||job.target),
        h('div',null,(job.kind==='solo'?'独立 Bot':'协作团队')+' · 独立上下文')),
      h('span',{className:'ws-jobStatus',role:'status'},h('i'),caption)),
    job.members?.length>1?h('div',{className:'ws-jobPeople'},job.members.map((b,i)=>h('span',{key:b+i},i===job.members.length-1?'→ '+b:b))):null,
    job.roles?.length?h('details',{className:'ws-rolePlan'},
      h('summary',null,'查看分工与身份提示词'),
      h('p',null,'验收目标 · '+job.goal),
      job.roles.map(role=>h('div',{key:role.name},h('strong',null,role.label),
        h('span',null,role.readOnly?'只读复核':'可执行'),h('p',null,role.persona)))):null,
    job.error?h('div',{role:'status'},job.error):null,
    h('div',{className:'ws-jobActions'},
      h('button',{type:'button',onClick:()=>onOpen(job)},job.status==='waiting'?'进入任务审批 ›':live?'查看执行过程 ›':'进入任务 ›'),
      live?h('button',{type:'button',disabled:busy,onClick:async()=>{setBusy(true);try{await onStop(job)}finally{setBusy(false)}}},busy?'停止中…':'停止任务'):null))
}
