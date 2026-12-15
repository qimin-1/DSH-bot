// Shared, self-contained SVG components. A chassis and a physical headpiece
// define a silhouette. Paint, facial features and trade emblems sit above it.
const botPaint=[
 ['#fff0ca','#ff995d','#c35336','#462532','#ffe3a1'],
 ['#e0f7ff','#72c5ff','#3666b5','#12294e','#8feaff'],
 ['#f4e1ff','#be9afa','#7954bd','#342457','#f6caff'],
 ['#fff8ca','#f7c64c','#c17825','#463125','#ffed9f'],
 ['#d7fff5','#59d5c2','#238a84','#103b41','#9cffeb'],
 ['#fff0f3','#fc95b8','#bd4a78','#492040','#ffc6dc'],
 ['#f4faff','#acc1df','#5d7ba8','#212c4b','#c2ebff'],
 ['#f2ffd0','#a8da71','#5c984c','#1c3b33','#d8ff9e'],
 ['#fff1e9','#ff8276','#c94453','#492534','#ffcab3'],
 ['#e7eeff','#8b9dff','#4a58b5','#202356','#b4e8ff'],
 ['#feffef','#e1e7d9','#889b98','#273e41','#c0ffe6'],
 ['#f2f6ff','#83deec','#3390a9','#173349','#93f5fb'],
 ['#fff2d4','#d5ad86','#a36852','#403036','#ffe4be'],
 ['#fce6fe','#ee91df','#a857ac','#442048','#ffccfa'],
 ['#fff9bc','#e4e764','#979838','#35422b','#f6ffa0'],
 ['#e7fff5','#6de5a5','#2e9d76','#143c37','#a0ffe3'],
]
const petShells=[
 // Pebble
 ['M6 35Q6 15 30 15H34Q58 15 58 35Q58 54 34 54H30Q6 54 6 35Z',
  'M12 36Q12 24 30 24H34Q52 24 52 36Q52 49 34 49H30Q12 49 12 36Z'],
 // Chamfered monitor
 ['M5 26 14 16H50L59 26V44L50 53H14L5 44Z','M11 29 16 24H48L53 29V42L48 47H16L11 42Z'],
 // Round pod
 ['M10 34C10 7 54 7 54 34C54 63 10 63 10 34Z','M15 35C15 18 49 18 49 35C49 54 15 54 15 35Z'],
 // Capsule
 ['M3 35Q3 20 19 20H45Q61 20 61 35V37Q61 51 45 51H19Q3 51 3 37Z','M9 36Q9 26 21 26H43Q55 26 55 36Q55 46 43 46H21Q9 46 9 36Z'],
 // Shield
 ['M8 23Q32 9 56 23L53 42Q50 52 32 57Q14 52 11 42Z','M14 28Q32 20 50 28L48 40Q46 47 32 50Q18 47 16 40Z'],
 // Bell
 ['M6 43 11 29Q15 15 32 15Q49 15 53 29L58 43Q61 53 49 53H15Q3 53 6 43Z','M13 41 17 30Q19 25 25 25H39Q45 25 47 30L51 41Q52 48 45 48H19Q12 48 13 41Z'],
 // Broad brow
 ['M5 29Q2 16 17 16H47Q62 16 59 29L53 46Q51 54 41 54H23Q13 54 11 46Z','M12 30Q11 24 19 24H45Q53 24 52 30L47 42Q46 48 39 48H25Q18 48 17 42Z'],
 // Retro desktop
 ['M8 23Q8 14 17 14H47Q56 14 56 23V46Q56 55 47 55H17Q8 55 8 46Z','M13 29Q13 23 20 23H44Q51 23 51 29V41Q51 47 44 47H20Q13 47 13 41Z'],
 // Rounded hexagon
 ['M24 15Q32 12 40 15L54 23Q61 28 58 37L53 47Q50 54 42 54H22Q14 54 11 47L6 37Q3 28 10 23Z','M12 34Q11 29 16 27L26 23H38L48 27Q53 29 52 34L48 43Q46 48 40 48H24Q18 48 16 43Z'],
 // Cloud
 ['M6 34Q4 21 17 21Q23 10 32 16Q42 10 48 21Q61 21 58 34Q64 47 51 50Q46 57 32 53Q18 57 13 50Q0 47 6 34Z','M11 35Q11 23 24 24L32 26 40 24Q53 23 53 35Q53 48 40 48H24Q11 48 11 35Z'],
 // Owl
 ['M5 32Q7 12 25 18L32 21 39 18Q57 12 59 32Q61 50 44 52L32 56 20 52Q3 50 5 32Z','M10 35C10 22 23 21 32 28C41 21 54 22 54 35C54 47 42 50 32 47C22 50 10 47 10 35Z'],
 // Diving helmet
 ['M10 30Q10 13 32 13Q54 13 54 30L59 35V44L50 47 47 54H17L14 47 5 44V35Z','M14 35Q14 23 26 23H38Q50 23 50 35V37Q50 48 38 48H26Q14 48 14 37Z'],
]
const petMark=[
 'M28 19h8','M28 18l4 3 4-3M28 15l4 3 4-3','M28 20l6-6 2 2-6 6h-2z',
 'M29 16l-3 3 3 3m6-6 3 3-3 3m-4 0 2-6','M29 22l1-5 7-3-3 7z',
 'M27 19l3 3 6-6','M34 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0l3 4',
 'M28 16h8v6h-8zM30 19h1','M30 15l6 4-6 3z','M27 22l4-4 2 2 4-5m-4 0h4v4'
]
function companionGear(id,light,mid,shade,glow){
 const p=(d,fill)=>h('path',{d,fill})
 const c=(cx,cy,r,fill)=>h('circle',{cx,cy,r,fill})
 const l=(d,stroke,strokeWidth=2.5)=>h('path',{d,fill:'none',stroke,strokeWidth,strokeLinecap:'round',strokeLinejoin:'round'})
 const g=(...parts)=>h('g',null,...parts)
 switch(id){
  case 0:return g(p('M8 31 8 9Q8 4 13 7L29 19H35L51 7Q56 4 56 9L56 31Z',shade),p('M12 23V11L24 20M40 20 52 11V23',light))
  case 1:return g(c(14,17,10,shade),c(50,17,10,shade),c(14,17,6.5,mid),c(50,17,6.5,mid),c(14,17,3.8,light),c(50,17,3.8,light))
  case 2:return g(p('M17 26C-1 0 21-7 26 12L29 21M35 21 38 12C43-7 65 0 47 26Z',shade),l('M16 7 22 19M48 7 42 19',light,5))
  case 3:return g(l('M32 22V10',shade,4),c(32,8,6,shade),c(32,7,5,mid),c(30.5,5.5,2.3,light),l('M20 5q-4 4 0 8m24-8q4 4 0 8',mid,2.5))
  case 4:return g(p('M32 22C30 7 20 6 9 6Q11 23 32 22M31 21Q29 2 54 3Q52 20 31 21',shade),p('M32 18Q34 4 51 5Q48 16 32 18M29 18Q24 8 12 8Q17 18 29 18',mid),l('M32 20 44 10M29 19 20 13',light,2))
  case 5:return g(p('M15 24 6 22Q0 17 3 7L24 19M49 24 58 22Q64 17 61 7L40 19',shade),p('M5 12 23 21 9 19M59 12 41 21 55 19',light),l('M6 27l7 2M58 27l-7 2',mid,4))
  case 6:return g(l('M25 23 14 8M39 23 50 8',shade,3.5),c(14,8,5,mid),c(50,8,5,mid),c(13,7,2.1,light),c(49,7,2.1,light))
  case 7:return g(p('M12 24Q7 5 26 6H38Q57 5 52 24Z',shade),p('M14 18Q13 8 25 8H38Q48 8 50 18Z',mid),l('M23 13h18',light,3),l('M49 17h10',shade,4))
  case 8:return g(l('M12 29Q3 10 17 10L25 19M52 29Q61 10 47 10L39 19',shade,5),p('M13 13Q4 13 3 31L5 41Q10 48 14 36L18 19M51 13Q60 13 61 31L59 41Q54 48 50 36L46 19',mid),l('M10 19 7 30M54 19 57 30',light,3))
  case 9:return g(p('M20 22 11 11 24 12 31 1 36 12 51 6 45 22Z',shade),p('M23 19 16 13 27 15 31 6 35 16 46 11 42 19Z',mid),l('M31 9v6',light,2.4))
  case 10:return g(l('M32 24V11',shade,3.5),p('M32 10Q20 0 12 7Q7 14 23 13ZM32 10Q44 1 52 7Q57 14 41 13Z',mid),l('M15 9h9M40 9h9',light,2),c(32,10,4,shade),c(32,9,2.6,glow))
  case 11:return g(p('M18 22Q8 10 19 6H45Q56 10 46 22Z',shade),p('M19 17 17 10H47L45 17Z',mid),p('M10 12Q32-6 54 12Q36 17 10 12Z',mid),l('M17 11Q33 3 46 11',light,2.4),c(33,4,2.8,shade))
  default:return g(p('M17 21 14 6 25 11 32 1 39 11 50 6 47 21Z','#f3a029'),p('M18 15 16 8 25 14 32 4 39 14 48 8 46 15Z','#ffe377'),c(32,11,2.3,'#ffffd0'))
 }
}

const Companion=React.memo(function Companion({code,badge=0}){
  const atlas=code===-1
  const n=atlas?0:code
  const shell=n%12, gear=atlas?12:Math.floor(n/12)%12
  const ink=Math.floor(n/144)%16, eye=Math.floor(n/2304)%6, mood=Math.floor(n/13824)%5
  const [light,mid,shade,face,glow]=atlas?['#effffc','#9df0dd','#3d9e94','#103934','#85ffe0']:botPaint[ink]
  const [chassis,glass]=petShells[shell]
  const p=(d,fill,attr={})=>h('path',{d,fill,...attr})
  const c=(cx,cy,r,fill)=>h('circle',{cx,cy,r,fill})
  const g=(className,...children)=>h('g',{className},...children)
  const line=(d,stroke,width=2.5)=>p(d,'none',{stroke,strokeWidth:width,strokeLinecap:'round',strokeLinejoin:'round'})
  const eyes=x=>{
    switch(eye){
      case 0:return h('g',null,h('rect',{x:x-3.2,y:30,width:6.4,height:10,rx:3.2,fill:glow}),c(x-1,32.5,1.5,'white'))
      case 1:return h('g',null,c(x,35,4.7,glow),c(x+0.6,35.6,2.7,face),c(x-1.1,33.4,1.4,'white'))
      case 2:return line('M'+(x-4)+' 37q4-8 8 0',glow,3.4)
      case 3:return h('g',null,h('rect',{x:x-4,y:31,width:8,height:8,rx:2,fill:glow}),c(x-1.5,33.6,1.35,'white'))
      case 4:return p('M'+x+' 29l2.1 3.9 4 2-4 2-2.1 4-2.1-4-4-2 4-2Z',glow)
      default:return h('g',null,h('ellipse',{cx:x,cy:35,rx:4.4,ry:5.3,fill:glow}),c(x+.4,35.4,2.4,face),c(x-1,33,1.35,'white'))
    }
  }
  const mouth=[
    'M28.5 41Q32 46 35.5 41','M29.5 42h5','M28 41q2 4 4 0 2 4 4 0',
    'M29 41h6q-3 6-6 0Z','M30 42a2 1.7 0 1 0 4 0 2 1.7 0 1 0-4 0'
  ][mood]
  const phase=(n*47%71)/10
  const markY=[0,0,-1,4,1,0,0,-1,0,1,3,-2][shell]
  const ears=atlas||[0,4,7,11].includes(shell)
  return h('svg',{className:'prism ws-pet',viewBox:'0 0 64 64',focusable:false,'aria-hidden':true,
    'data-kind':atlas?'atlas':n%144,'data-avatar':code,'data-badge':badge,
    style:{'--phase':(-phase)+'s','--pace':(2.5+(n%11)*.092)+'s'}},
    h('ellipse',{className:'pet-shade',cx:32,cy:60,rx:17,ry:3,fill:shade,opacity:.24}),
    g('pet-head',
      g('pet-ear',companionGear(gear,light,mid,shade,glow)),
      ears?h('g',null,h('rect',{x:2,y:30,width:11,height:15,rx:5,fill:shade}),h('rect',{x:51,y:30,width:11,height:15,rx:5,fill:shade}),
        line('M5 34v5M59 34v5',light,2)):null,
      p(chassis,shade,{transform:'translate(0 2)'}),
      p(chassis,mid,{stroke:shade,strokeWidth:1.25,strokeLinejoin:'round'}),
      p(chassis,light,{transform:'translate(2.56 1.4) scale(.92 .84)',opacity:.85}),
      p(chassis,mid,{transform:'translate(2.56 5) scale(.92 .86)'}),
      p(glass,face,{stroke:light,strokeWidth:1.2,strokeOpacity:.8}),
      p(glass,light,{transform:'translate(3.52 4.2) scale(.89 .84)',opacity:.065}),
      h('g',{transform:'translate(0 '+markY+')'},line(petMark[badge]||petMark[0],shade,badge?2:2.6)),
      g('pet-look',g('pet-eyes',eyes(23.5),eyes(40.5)),line(mouth,glow,1.9)),
      h('g',{opacity:.84},line('M17.5 40.5h2M44.5 40.5h2',mid,2.1)),
      g('pet-pulse',c(26.5,51.5,1.9,light),c(32,51.5,1.9,light),c(37.5,51.5,1.9,light))))
})

// Use canonical room IDs even on cross-room assignment cards. A deleted
// room's card falls back to a deterministic non-supervisor portrait.
const Portraits=React.createContext(null)
function portraitMap(rooms,active){
  const byRoom=new Map()
  for(const room of rooms){
    const people=new Map()
    for(const bot of room.bots||[]){
      const v=bot.avatar
      const code=room.super?-1:Number.isInteger(v?.code)&&v.code>=0&&v.code<69120?v.code:hashName(room.id+':'+bot.name)%69120
      people.set(bot.name,{code,badge:v?.badge||0})
    }
    byRoom.set(room.id,people)
  }
  return {byRoom,active}
}
function Portrait({name,roomId,preview}){
  const roster=React.useContext(Portraits)
  const id=roomId??roster?.active
  const look=preview?null:roster?.byRoom.get(id)?.get(name)
  return h(Companion,look||{code:hashName((id??'preview')+':'+name)%69120,badge:name==='chief'?1:0})
}
function orb(name,styleIndex,roomId){
  return h(Portrait,{name:styleIndex==null?name:'chief',roomId,preview:styleIndex!=null})
}
