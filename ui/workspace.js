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
  const hint=room.super?('同一个项目，交给原来的 Bot 接着做。')
    :room.standalone?'在这里与 '+(room.bots[0]?.label||room.title||room.name)+' 一对一交流。'
    :room.bots.length+' 位成员在这里协作。'
  return h('section',{className:'ws-intro'},
    h(Landscape),
    h('h2',null,room.super?'今天想推进什么？':room.standalone?'从一个问题开始':'一起开始工作吧'),
    h('p',null,hint),
    h('div',{className:'ws-starts'},STARTS[type].filter(a=>!a[3]||reviewEligible(room)).map(([symbol,label,prompt,mode])=>
      h('button',{type:'button',key:label,onClick:()=>onStart(prompt,mode)},lineIcon(symbol,17),label))))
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

const dispatchLabels={auto:'智能派工',chat:'仅对话'}
/** Keep an open pop menu inside the viewport. The menus anchor to their
 *  button; a right-anchored menu whose button sits mid-screen spilled past
 *  the left edge on phones (x = -105 at 390px) — a width cap cannot fix
 *  that, so measure the real box and clamp. Written monotonically (never
 *  reset) so the ResizeObserver cannot oscillate. */
function usePopClamp(open){
  const popRef=useRef(null)
  useLayoutEffect(()=>{
    if(!open)return undefined
    const el=popRef.current
    if(!el)return undefined
    const apply=()=>{
      const r=el.getBoundingClientRect()
      const vw=document.documentElement.clientWidth
      const cap=r.x<8?Math.round(r.right-8):(r.x+r.width>vw-8?Math.round(vw-8-r.x):null)
      if(cap!=null)el.style.maxWidth=Math.max(120,cap)+'px'
    }
    apply()
    const ro=new ResizeObserver(apply)
    ro.observe(el)
    return()=>ro.disconnect()
  },[open])
  return popRef
}
function ChoiceMenu({value,options,onChange,disabled,ariaLabel,className,dataLevel,icon}){
  const [open,setOpen]=useState(false)
  const rootRef=useRef(null)
  const popRef=usePopClamp(open)
  const current=options.find(o=>o.value===value)||options[0]
  useEffect(()=>{
    if(!open)return undefined
    const away=e=>{if(rootRef.current&&!rootRef.current.contains(e.target))setOpen(false)}
    const key=e=>{if(e.key==='Escape'){e.stopPropagation();setOpen(false)}}
    document.addEventListener('pointerdown',away)
    document.addEventListener('keydown',key)
    return ()=>{document.removeEventListener('pointerdown',away);document.removeEventListener('keydown',key)}
  },[open])
  const choose=v=>{setOpen(false);if(v!==value)onChange(v)}
  return h('div',{ref:rootRef,className:'ws-choice ws-menu'+(className?' '+className:'')+(open?' is-open':''),'data-level':dataLevel},
    h('button',{
      type:'button',className:'ws-choiceBtn','aria-label':ariaLabel,'aria-haspopup':'listbox',
      'aria-expanded':open?'true':'false',disabled,
      onClick:()=>{if(!disabled)setOpen(v=>!v)},
      onKeyDown:e=>{if(e.key==='ArrowDown'&&!disabled){e.preventDefault();setOpen(true)}},
    },
      icon?lineIcon(icon,15):null,
      h('span',{className:'ws-choiceLabel ws-labelFull'},current?current.label:String(value||'')),
      current&&current.shortLabel&&current.shortLabel!==current.label
        ?h('span',{className:'ws-choiceLabel ws-labelShort'},current.shortLabel):null,
      h('span',{className:'ws-caret','aria-hidden':'true'},'⌄')),
    open?h('div',{ref:popRef,className:'ws-menuPop',role:'listbox','aria-label':ariaLabel},
      options.map(o=>h('button',{
        key:o.value,type:'button',role:'option','aria-selected':o.value===value?'true':'false',
        className:'ws-menuOpt'+(o.value===value?' is-on':''),disabled:!!o.disabled,
        onClick:()=>choose(o.value),
      },
        o.icon?lineIcon(o.icon,15):null,
        h('span',{className:'ws-menuOptText'},o.label),
        o.value===value?h('span',{className:'ws-menuCheck','aria-hidden':'true'},'✓'):null)))
    :null)
}
function DispatchChoice({value,onChange,disabled}){
  return h(ChoiceMenu,{
    value,onChange,disabled,ariaLabel:'总 Bot 派工方式',icon:'conversation',
    options:Object.entries(dispatchLabels).map(([key,label])=>({value:key,label})),
  })
}
function ExecutionChoice({room,disabled,onChange}){
  const external=room.bots?.some(b=>b.agent&&b.agent!=='native')
  const value=room.execution||'auto'
  const autoLabel=external?'外部权限':room.super?'自动权限':room.botDefault==='sandbox'?'自动 · 沙箱':'自动 · 完全'
  const autoShort=external?'外部':room.super?'自动':room.botDefault==='sandbox'?'沙箱':'自动'
  return h(ChoiceMenu,{
    value,onChange,ariaLabel:'Bot 执行权限',className:'ws-permission',dataLevel:value,
    disabled:disabled||external,
    options:[
      {value:'auto',label:autoLabel,shortLabel:autoShort},
      {value:'sandbox',label:'沙箱',shortLabel:'沙箱'},
      {value:'full',label:'完全权限',shortLabel:'权限'},
    ],
  })
}
function WorkspaceChoice({disabled,rev}){
  const [current,setCurrent]=useState('')
  const [options,setOptions]=useState([])
  const [open,setOpen]=useState(false)
  const [creating,setCreating]=useState(false)
  const [name,setName]=useState('')
  const [err,setErr]=useState('')
  const [busy,setBusy]=useState(false)
  const rootRef=useRef(null), inputRef=useRef(null)
  const popRef=usePopClamp(open)
  const load=useCallback(async()=>{
    try{
      const r=await getJSON(API+'/workspaces')
      if(!r||!r.ok)return
      setCurrent(String(r.current||''))
      setOptions(Array.isArray(r.options)?r.options:[])
    }catch{/* the menu still opens with the new-folder action */}
  },[])
  useEffect(()=>{load()},[load,rev])
  useEffect(()=>{
    if(!open)return undefined
    const away=e=>{if(rootRef.current&&!rootRef.current.contains(e.target))setOpen(false)}
    const key=e=>{if(e.key==='Escape'){e.stopPropagation();setOpen(false)}}
    document.addEventListener('pointerdown',away)
    document.addEventListener('keydown',key)
    return ()=>{document.removeEventListener('pointerdown',away);document.removeEventListener('keydown',key)}
  },[open])
  useEffect(()=>{if(creating)requestAnimationFrame(()=>inputRef.current?.focus())},[creating])
  const act=async payload=>{
    if(busy)return
    setBusy(true);setErr('')
    try{
      const r=await postJSON(API+'/workspace',payload)
      if(!r||!r.ok)throw Error((r&&r.error)||'保存失败')
      setCurrent(String(r.current||''))
      setOpen(false);setCreating(false);setName('')
      await load()
    }catch(e){setErr(e.message||'保存失败')}finally{setBusy(false)}
  }
  const submit=async e=>{
    e.preventDefault()
    const n=name.trim()
    if(!n||busy)return
    await act({action:'create',name:n})
  }
  const active=options.find(o=>o.path===current)
  const label=current?((active&&active.title)||current.split(/[\\/]/).filter(Boolean).pop()||current):'工作区'
  return h('div',{ref:rootRef,className:'ws-choice ws-menu ws-workspace'+(open?' is-open':'')},
    h('button',{
      type:'button',className:'ws-choiceBtn','aria-label':'默认工作区','aria-haspopup':'listbox',
      'aria-expanded':open?'true':'false',disabled,
      onClick:()=>{
        if(disabled)return
        const next=!open
        setOpen(next)
        if(next){setCreating(false);setErr('');void load()}
      },
    },
      lineIcon('folder',15),
      h('span',{className:'ws-choiceLabel ws-labelFull'},label),
      h('span',{className:'ws-choiceLabel ws-labelShort'},'目录'),
      h('span',{className:'ws-caret','aria-hidden':'true'},'⌄')),
    open?h('div',{ref:popRef,className:'ws-menuPop ws-workspacePop',role:'listbox','aria-label':'默认工作区'},
      options.map(o=>h('button',{
        key:o.path,type:'button',role:'option','aria-selected':o.path===current?'true':'false',
        className:'ws-menuOpt'+(o.path===current?' is-on':''),title:o.path,disabled:busy,
        onClick:()=>act({action:'select',path:o.path}),
      },
        lineIcon('folder',15),
        h('span',{className:'ws-menuOptText'},o.title||o.path),
        o.path===current?h('span',{className:'ws-menuCheck','aria-hidden':'true'},'✓'):null)),
      h('div',{className:'ws-menuSep'}),
      creating
        ? h('form',{className:'ws-menuForm',onSubmit:submit},
          h('input',{ref:inputRef,className:'ws-menuInput','aria-label':'文件夹名',placeholder:'文件夹名',value:name,
            onChange:e=>setName(e.target.value),disabled:busy,maxLength:60}),
          h('button',{type:'submit',className:'ws-menuSubmit',disabled:busy||!name.trim()},busy?'…':'创建'))
        : h('button',{type:'button',className:'ws-menuOpt ws-menuAction',disabled:busy,onClick:()=>{setCreating(true);setErr('')}},
          lineIcon('plus',15),h('span',{className:'ws-menuOptText'},'新建文件夹')),
      current?h('button',{type:'button',className:'ws-menuOpt ws-menuAction',disabled:busy,onClick:()=>act({action:'clear'})},
        h('span',{className:'ws-menuOptText'},'恢复默认')):null,
      err?h('div',{className:'ws-menuErr',role:'alert'},err):null)
    :null)
}

function AskUserModal({ask,onDone,toast}){
  const [answers,setAnswers]=useState({})
  const [err,setErr]=useState('')
  const [busy,setBusy]=useState(false)
  const dialogRef=useRef(null)
  useEffect(()=>{setAnswers({});setErr('');setBusy(false)},[ask.id])
  // The modal can appear while the operator is typing behind it: move focus
  // inside, trap Tab, and return focus when it closes.
  useEffect(()=>{
    const el=dialogRef.current
    const previous=document.activeElement
    if(!el)return undefined
    const focusables=()=>Array.from(el.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[href]'))
      .filter(x=>x.getClientRects().length)
    const first=focusables()[0]
    if(first)first.focus()
    const onKey=e=>{
      if(e.key!=='Tab')return
      const all=focusables()
      if(!all.length)return
      const firstEl=all[0],lastEl=all[all.length-1]
      if(!el.contains(document.activeElement)){
        e.preventDefault();e.stopPropagation();firstEl.focus();return
      }
      if(e.shiftKey&&document.activeElement===firstEl){
        e.preventDefault();e.stopPropagation();lastEl.focus()
      }else if(!e.shiftKey&&document.activeElement===lastEl){
        e.preventDefault();e.stopPropagation();firstEl.focus()
      }
    }
    document.addEventListener('keydown',onKey,true)
    return ()=>{
      document.removeEventListener('keydown',onKey,true)
      try{if(previous&&previous.isConnected&&typeof previous.focus==='function')previous.focus()}catch{}
    }
  },[ask.id])
  const questions=Array.isArray(ask.questions)?ask.questions:[]
  const one=id=>answers[id]||{selected:[],custom:''}
  const toggle=(question,value)=>{
    setAnswers(prev=>{
      const cur=prev[question.id]||{selected:[],custom:''}
      const has=cur.selected.includes(value)
      const selected=question.multi
        ?(has?cur.selected.filter(v=>v!==value):[...cur.selected,value])
        :(has?[]:[value])
      return {...prev,[question.id]:{...cur,selected}}
    })
    setErr('')
  }
  const setCustom=(question,text)=>{
    setAnswers(prev=>({...prev,[question.id]:{...(prev[question.id]||{selected:[],custom:''}),custom:text}}))
    setErr('')
  }
  const submit=async e=>{
    e.preventDefault()
    if(busy)return
    for(const question of questions){
      const a=one(question.id)
      if(question.required!==false&&!a.selected.length&&!String(a.custom||'').trim()){
        setErr('请回答：'+question.title)
        return
      }
    }
    setBusy(true);setErr('')
    try{
      const payload=questions.map(question=>{
        const a=one(question.id)
        return {id:question.id,selected:a.selected,custom:a.custom||''}
      })
      const r=await postJSON(API+'/ask/answer',{id:ask.id,answers:payload})
      if(!r||!r.ok)throw Error((r&&r.error)||'提交失败')
      if(toast)toast('已回复')
      if(onDone)onDone(ask.id)
    }catch(e){setErr(e.message||'提交失败')}finally{setBusy(false)}
  }
  return h('div',{className:'ws-askMask',role:'presentation'},
    h('form',{ref:dialogRef,className:'ws-askModal',role:'dialog','aria-modal':'true','aria-label':'询问',onSubmit:submit},
      h('div',{className:'ws-askHead'},lineIcon('conversation',18),h('strong',null,'询问')),
      h('div',{className:'ws-askBody'},questions.map(question=>{
        const a=one(question.id)
        return h('section',{key:question.id,className:'ws-askQ'},
          h('div',{className:'ws-askTitle'},
            h('span',null,question.title),
            question.multi?h('em',{className:'ws-askBadge'},'多选'):null),
          question.detail?h('p',{className:'ws-askDetail'},question.detail):null,
          (question.options||[]).length?h('div',{className:'ws-askOpts',role:question.multi?'group':'radiogroup','aria-label':question.title},
            question.options.map(opt=>{
              const on=a.selected.includes(opt.value)
              return h('button',{
                key:opt.value,type:'button',role:question.multi?'checkbox':'radio','aria-checked':on?'true':'false',
                className:'ws-askOpt'+(on?' is-on':''),onClick:()=>toggle(question,opt.value),
              },
                h('span',{className:'ws-askTick','aria-hidden':'true'},on?'✓':''),
                h('span',{className:'ws-askOptLabel'},opt.label))
            })):null,
          question.allowCustom!==false?h('input',{
            className:'ws-askInput',type:'text','aria-label':question.title+' 自定义回复',placeholder:'自定义回复',
            maxLength:2000,value:a.custom||'',onChange:e=>setCustom(question,e.target.value),
          }):null)
      })),
      err?h('div',{className:'ws-askErr',role:'alert'},err):null,
      h('div',{className:'ws-askFoot'},
        h('button',{type:'button',className:'ws-askCancel',disabled:busy,onClick:async()=>{
          if(busy)return
          setBusy(true);setErr('')
          try{
            const r=await postJSON(API+'/ask/answer',{id:ask.id,cancel:true})
            if(!r||!r.ok)throw Error((r&&r.error)||'取消失败')
            if(toast)toast('已取消')
            if(onDone)onDone(ask.id)
          }catch(e){setErr(e.message||'取消失败')}finally{setBusy(false)}
        }},'取消'),
        h('button',{type:'submit',className:'ws-askSubmit',disabled:busy},busy?'提交中…':'确认'))))
}

function AssignmentCard({job,onOpen,onStop,onAmend,onResume}){
  const [busy,setBusy]=useState(false)
  const live=['running','summarizing','reporting','waiting'].includes(job.status)
  const caption=({running:'执行中',waiting:'等待审批',summarizing:'主 Bot 正在汇总',reporting:'总 Bot 正在写汇报',returned:'已返回',partial:'部分返回',
    failed:'未完成',interrupted:'等待核对',cancelled:'已停止'})[job.status]||'等待核对'
  return h('section',{className:'ws-job','data-state':job.status,'aria-label':'派工记录'},
    h('div',{className:'ws-jobTop'},
      h('span',{className:'ws-avatar','data-working':live},orb(job.roles?.[0]?.name||job.target,null,job.roomId)),
      h('div',{className:'ws-jobText'},h('strong',null,job.title||job.target),
        h('div',null,[job.kind==='solo'?'独立 Bot':'协作团队',job.reused?'沿用原项目':null,job.execution?(job.execution==='full'?'完全权限':'沙箱'):null,job.revision?'已补充 '+job.revision+' 次':null].filter(Boolean).join(' · '))),
      h('span',{className:'ws-jobStatus',role:'status'},h('i'),caption)),
    job.members?.length>1?h('div',{className:'ws-jobPeople'},job.members.map((b,i)=>h('span',{key:b+i},i===job.members.length-1?'→ '+b:b))):null,
    job.roles?.length?h('details',{className:'ws-rolePlan'},
      h('summary',null,'查看分工与身份提示词'),
      job.reason?h('p',null,'沿用原因 · '+job.reason):null,
      h('p',null,'验收目标 · '+job.goal),
      job.roles.map(role=>h('div',{key:role.name},h('strong',null,role.label),
        h('span',null,role.readOnly?'只读复核':'可执行'),h('p',null,role.persona)))):null,
    job.error?h('div',{role:'status'},job.error):null,
    h('div',{className:'ws-jobActions'},
      h('button',{type:'button',onClick:()=>onOpen(job)},job.status==='waiting'?'进入任务审批 ›':live?'查看执行过程 ›':'进入任务 ›'),
      live?h('button',{type:'button',className:'ws-change',disabled:busy,onClick:()=>onAmend(job)},'补充要求'):null,
      !live&&job.resumable&&['failed','interrupted','partial'].includes(job.status)?h('button',{type:'button',disabled:busy,onClick:async()=>{setBusy(true);try{await onResume(job)}finally{setBusy(false)}}},busy?'正在恢复…':'继续任务'):null,
      live?h('button',{type:'button',disabled:busy,onClick:async()=>{setBusy(true);try{await onStop(job)}finally{setBusy(false)}}},busy?'停止中…':'停止任务'):null))
}
