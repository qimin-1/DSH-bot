/**
 * dsh-teamkit - browser half.
 *
 * A team workspace, not a log viewer: a hero header, room cards, member cards,
 * a conversation (user bubble / bot bubble / system row) and a kanban board
 * over the native Agent Teams task list. Styling rides DSH semantic tokens
 * only, so light and dark follow the app without a local palette.
 */
/* DSH client module entry: the host loader owns this factory contract. */
window.__ModuleLoader__.load({
  id: 'dsh-teamkit',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require('react')
    const { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } = React
    const h = React.createElement
    const inject = ['slots', 'layout']
    const API = '/api/teamkit'
    /**
     * Latest window used by the poll, and the size of one history page.
     * Peer default is 50 per page with a 200 hard max (OpenMausBot
     * server/index.ts DEFAULT_PAGE=50, message-pages.ts MESSAGE_PAGE_MAX=200).
     */
    const FEED_PAGE = 50
    const HISTORY_PAGE = 50
    /**
     * A room holds at most 200 bots, the peer bot-library and catalog ceiling
     * (OpenMausBot shared/bot-library.ts BOT_LIBRARY_MAX=200; team-library.ts
     * rejects a catalog template with more than 200 members). Above 20 the
     * router prompt keeps names but drops personas, the peer roster's
     * ROSTER_FULL_MAX=20 cut-off, so the counter warns there.
     */
    const MAX_ROOM_BOTS = 200
    const ROOM_BOT_WARN = 20
    /** Peer message ceiling: OpenMausBot BOT_API_MAX_MESSAGE_CHARS=20,000. */
    const MESSAGE_MAX = 20000
    /** Peer feed refreshes every 2–15 s; 5 s is the common live-panel cadence. */
    const POLL_MS = 5000
    /** Peer default room turn timeout is 5 minutes (DEFAULT_ROOM_TURN_TIMEOUT_MINUTES). */
    const TYPING_MS = 3600000
    /** Peer notice toasts stay 5 s (NoticeCard) to 6 s (ShareBotButton). */
    const TOAST_MS = 5000
    const PANEL_ID = 'dsh-teamkit'
    const BOT_LABEL = 'DSH-Bot'
    const PANEL_ICON_ID = PANEL_ID
    const RUN_DEFAULTS = { contextWindow: 1000000, maxOutputTokens: 110000, reasoningEffort: 'medium' }
    const RUN_EFFORTS = ['off', 'minimal', 'low', 'medium', 'high', 'max']
    const RUN_EFFORT_LABELS = { off: '关闭', minimal: '最低', low: '低', medium: '中', high: '高', max: '最高' }
    /** User-archive page; the server caps at 200 and defaults to 50. */
    const ARCHIVE_PAGE = 50
    /** Provider registry is live; a short cache only avoids a burst of calls. */
    const MODEL_CACHE_MS = 60000
    /**
     * Fallback coordinator used when the Bot-library tab is opened before the
     * catalog response arrives. The server's catalog.mainBot is authoritative.
     */
    const FALLBACK_MAIN_BOT = {
      name: 'chief',
      label: '主 Bot',
      persona: '你是本房间的主 Bot（Chief），负责从需求到验收的全过程：先规划、再派工，检查每次交接，只把判断题交给用户。需要扩充团队时调用 teamkit 的 member-add；需要调整成员上下文/输出/思考深度时调用 member-config。删除、发布、凭据类操作先停下等人工确认，未验证不要宣布完成。',
    }

    /** Set inside apply; the sidebar row calls it to open this panel. */
    let focusPanel = () => {}
    /** Phone full-screen sheet: return to the conversation. */
    let leavePanel = () => {}

    /* workspace:begin */
    const WORKSPACE_STYLE = `
/* Bot workspace · host-safe light/dark palettes, layouts use the panel's own width. */
.tk-root.bt.air.ws{
 --paper:#fff;--lift:#fff;--rail:#f6f7f7;--wash:#f8faf9;--soft:#eff2f1;--line:#e8ebe9;--line2:#d8deda;
 --ink:#202724;--dim:#59645f;--quiet:#707b76;--accent:#137765;--tone:#086958;--pale:#e1f1eb;
 --accent-shadow:#10766612;--edge:var(--line);--glass:var(--lift);--film:var(--line);--ambient:#14272307;
 --dsw-alias-label-primary:var(--ink);--dsw-alias-label-secondary:var(--dim);--dsw-alias-label-tertiary:var(--quiet);
 --dsw-alias-border-l2:var(--line);--dsw-alias-border-l1:var(--line2);--dsw-alias-brand-primary:var(--accent);
 --dsw-alias-state-success-primary:var(--accent);--dsw-alias-interactive-bg-active:var(--pale);
 --dsw-specific-sidebar-fill:var(--rail);--dsw-alias-bg-page:var(--paper);--dsw-alias-bg-float:var(--lift);
 --reading:clamp(760px,90cqw,1440px);--rail-size:clamp(222px,18.7cqw,268px);
 color:var(--ink);font-family:"Segoe UI Variable Text","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif
}
.tk-root.bt.air.ws.bt-night{
 color-scheme:dark;--paper:#181c1b;--rail:#121615;--wash:#1c2220;--lift:#222825;--soft:#29322f;
 --ink:#ecf1ee;--dim:#b8c4be;--quiet:#9aa8a2;--line:#2c3430;--line2:#39443f;--accent:#71d4b7;--tone:#8ce6cb;--pale:#203f35;--accent-shadow:#65d3ad1f
}
.ws [class^=ws-] button,.ws .ws-rail-toggle,.ws button.ws-link{font:inherit;color:inherit;background:none;border:0;display:inline-flex;align-items:center;gap:8px;padding:0;min-width:0;cursor:pointer}
.ws :is(button:disabled,[aria-disabled=true]){cursor:default}
.ws [class^=ws-] button:hover{color:var(--tone)}
.ws [class^=ws-] button:focus-visible,.ws button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ws .tk-rail,.ws .tk-roomDrawer{background:var(--rail)!important;border-color:var(--line)!important}
.ws .tk-rail:not(.is-collapsed){width:var(--rail-size)!important;flex-basis:var(--rail-size)!important}
.ws .tk-rail .tk-railHead,.ws .tk-main .tk-top{height:70px!important;min-height:70px!important;padding:0 22px!important}
.ws .tk-rail .tk-railHead{padding:0 17px 0 21px!important}
.ws .bt-brand .air-logo{display:grid;place-items:center;width:31px!important;height:31px!important;color:var(--tone)!important;border:0!important;box-shadow:none!important;background:none!important}
.ws .bt-brand .tk-railTitle{font:700 23px/1.2 "Segoe UI",system-ui,sans-serif!important;letter-spacing:-1px}
.ws .bt-brand{gap:8px}
.ws .tk-rail .tk-railHead .tk-iconBtn{border:1px solid var(--line2)!important;background:var(--lift)!important;border-radius:9px!important;width:30px!important;height:30px!important;color:var(--ink)!important}
.ws .tk-rail .tk-railSearch,.ws .tk-roomDrawerSearch{border:1px solid var(--line2)!important;background:var(--lift)!important;height:36px!important;border-radius:9px!important;margin:0 14px 13px!important;box-shadow:none!important;padding:0 10px!important}
.ws .tk-rail .tk-railList{gap:3px;padding:0 10px 12px}
.ws .tk-rail .tk-railSection,.ws .air-caption,.ws .tk-roomDrawer .tk-railSection{font-size:12px;font-weight:500;padding:16px 10px 7px;letter-spacing:0;color:var(--quiet)}
.ws .tk-rail .tk-railSectionAdd{height:22px!important;width:24px!important}
.ws .tk-rail .tk-roomTab,.ws .tk-roomDrawer .tk-roomTab{box-shadow:none!important;padding:8px 10px!important;border-radius:10px!important;gap:11px!important;min-height:55px!important}
.ws .tk-rail .tk-roomTab[aria-current=true],.ws .tk-roomDrawer .tk-roomTab[aria-current=true]{box-shadow:none!important;background:var(--pale)!important;border-radius:10px!important}
.ws .tk-rail .tk-roomTab .tk-roomTabName,.ws .tk-roomDrawer .tk-roomTab .tk-roomTabName{font-size:14px!important;font-weight:570!important;line-height:21px!important}
.ws .tk-rail .tk-roomTab .tk-roomTabSub,.ws .tk-roomDrawer .tk-roomTab .tk-roomTabSub{font-size:11.5px!important;line-height:17px!important;color:var(--quiet)!important}
.ws .tk-rail .tk-roomTab .tk-roomTabAvatar,.ws .tk-roomDrawer .tk-roomTab .tk-roomTabAvatar{width:32px!important;height:32px!important;flex:0 0 32px!important}
.ws .tk-roomTab .air-roomIcon[class]{background:var(--lift)!important;border-radius:9px!important;color:var(--dim)!important;border:1px solid var(--line)!important;box-shadow:0 1px 2px var(--ambient)!important}
.ws .tk-roomTab[aria-current=true] .air-roomIcon[class]{color:var(--tone)!important}
.ws .tk-roomTab .air-roomIcon svg{width:17px;height:17px}
.ws .tk-roomTab .prism,.ws .tk-msgAvatar .prism{width:88%!important;height:88%!important}
.ws .tk-rail .air-shelf{border-top:1px solid var(--line);padding:0 11px 10px}
.ws .tk-rail .air-shelf .bt-tool{padding:9px 10px;gap:11px;font-size:13px;color:var(--dim)}
.ws .tk-rail .tk-railFoot{padding:8px 13px!important;border-top:1px solid var(--line)!important}
.ws .tk-rail.is-collapsed .tk-railHead{justify-content:center!important;padding:0!important}
.ws .tk-rail.is-collapsed .bt-brand,.ws .tk-rail.is-collapsed .tk-railSearch{display:none!important}
.ws .tk-rail.is-collapsed .tk-railFoot{padding:6px!important}
.ws .tk-main .tk-top{gap:12px!important;box-shadow:none!important}
.ws .tk-main .tk-top .air-heading .tk-topTitle{font-size:17px!important;font-weight:650!important;letter-spacing:0}
.ws .tk-main .tk-top .air-heading .tk-topSub{color:var(--quiet)!important}
.ws .tk-main .tk-top .tk-topViews{height:100%!important;border:0!important;border-radius:0!important;box-shadow:none!important;background:none!important;padding:0!important;gap:7px!important;backdrop-filter:none!important}
.ws .tk-main .tk-top .tk-topViews .tk-segBtn{height:100%!important;min-width:49px!important;padding:0 10px!important;border-radius:0!important;background:none!important;color:var(--dim)!important;box-shadow:none!important;border:0!important;font-size:14px!important}
.ws .tk-main .tk-top .tk-topViews .tk-segBtn[aria-selected=true]{box-shadow:inset 0 -2px var(--accent)!important;color:var(--tone)!important;background:none!important;font-weight:650!important}
.ws .tk-main .tk-top .air-stack>span:has(.prism){height:23px;width:23px}
.ws .tk-main .tk-top .tk-topActions{gap:1px!important}
.ws .tk-main .tk-top .tk-topActions .air-ic{width:34px;height:34px;border-radius:8px}
.ws .tk-main .tk-top .tk-topActions .air-ic[aria-pressed=true]{color:var(--tone)!important;background:var(--pale)}
.ws .tk-main .tk-feed .tk-feedMain{margin:0!important}
.ws .tk-main .tk-feedMain .tk-convo{--pad:clamp(19px,5cqw,52px);padding:22px max(var(--pad),calc((100% - var(--reading))/2)) 16px!important;gap:16px!important}
.ws .tk-main .tk-feedMain .tk-convo .tk-anchor{display:none!important}
.ws .tk-main .tk-feedMain .tk-convo .tk-dateSep{font-size:12px!important;color:var(--quiet)!important}
.ws .tk-main .tk-feedMain .tk-convo .tk-msg .tk-bubbleUser{background:var(--soft)!important;color:var(--ink)!important;box-shadow:none!important;border-radius:18px 18px 5px 18px!important;padding:11px 17px!important}
.ws .tk-main .tk-feedMain .tk-convo .tk-msg .tk-bubbleBot{font-size:15px!important;line-height:1.83!important;color:var(--ink)!important;letter-spacing:0}
.ws .tk-main .tk-convo .tk-msg .tk-msgMeta{color:var(--quiet)!important}
.ws .tk-main .tk-convo .tk-msg .tk-msgMeta .tk-msgWho{font-size:14px!important;font-weight:650!important}
.ws .tk-main .tk-convo .tk-msg .tk-msgAvatar:has(.prism){display:grid!important;place-items:center;flex:none;width:32px!important;height:32px!important}
.ws .tk-main .tk-convo .tk-msg .tk-bubbleBot :is(ol,ul){padding-left:1.45em}
.ws .tk-main .tk-convo .tk-msg .tk-bubbleBot :is(pre,code){text-wrap:initial}
.ws .tk-main .tk-feedMain .tk-composer{padding:12px max(clamp(19px,5cqw,52px),calc((100% - var(--reading))/2)) max(24px,env(safe-area-inset-bottom))!important}
.ws .tk-main .tk-feedMain .tk-composer .tk-composerCard{border:1px solid var(--line2)!important;background:var(--lift)!important;border-radius:19px!important;box-shadow:0 4px 17px #12332409,0 1px 3px #11342305!important;gap:4px!important;padding:10px 13px 11px!important}
.ws .tk-main .tk-feedMain .tk-composer .tk-composerCard:focus-within{border-color:var(--accent)!important;box-shadow:0 0 0 3px var(--accent-shadow)!important}
.ws .tk-main .tk-feedMain .tk-composer .tk-composerInput{font-size:15px!important;line-height:1.6!important;cursor:text}
.ws .tk-main .tk-feedMain .tk-composer .tk-composerCard .tk-composerBar .tk-send{background:var(--tone)!important;color:var(--paper)!important;border:0!important;width:36px!important;height:36px!important;box-shadow:none!important;border-radius:12px!important}
.ws .tk-main .tk-feedMain .tk-composer .tk-composerCard .tk-composerBar .tk-send:disabled{background:var(--soft)!important;color:var(--quiet)!important;opacity:1!important}
.ws .tk-main .tk-feedMain .tk-composer .tk-composerCard .tk-composerBar .tk-targetBtn{background:var(--soft)!important;border-radius:9px!important;color:var(--ink)!important}
.ws .tk-targetMenu{min-width:min(245px,75cqw)!important;background:var(--lift)!important;color:var(--ink)!important;box-shadow:0 6px 24px #0a2c2314!important;border:1px solid var(--line)!important}
.ws .tk-targetMenu .tk-targetOpt{color:var(--ink);padding:9px 10px!important;gap:9px!important}
.ws .tk-targetMenu .tk-targetOpt[aria-selected=true]{background:var(--pale)!important;color:var(--tone)!important}
.ws .tk-targetMenu .tk-targetOpt .tk2-hint{margin-left:auto;color:var(--dim);font-size:11px}
.ws .tk2-targetRibbon{display:none!important}
.ws .tk-main .tk-feed .tk-convo:has(.ws-intro){justify-content:safe center!important}
.ws-intro{margin:auto;display:flex;align-items:center;flex-direction:column;text-align:center;width:100%;max-width:670px;flex:none;padding:6px 0 4vh}
.ws-land{color:var(--tone);width:min(385px,86%);height:auto;max-height:20vh}
.ws .ws-intro h2{font-size:clamp(23px,3.4cqw,29px);font-weight:640;color:var(--ink);line-height:1.4;letter-spacing:-.5px;margin:12px 0 7px}
.ws .ws-intro p{font-size:14px;line-height:1.7;color:var(--dim);margin:0 0 23px}
.ws-starts{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}
.ws .ws-starts button{padding:10px 15px;border-radius:11px;border:1px solid var(--line2);font-size:13px;color:var(--ink);background:var(--lift);box-shadow:0 1px 2px var(--ambient)}
.ws .ws-starts button svg{color:var(--tone)}
.ws .ws-starts button:hover{background:var(--pale);border-color:var(--pale);color:var(--tone)}
.ws .ws-aside,.ws .ws-rail-toggle{display:none!important}
@container(min-width:1160px){
 .ws .tk-main .tk-feed:has(.ws-aside){grid-template-columns:minmax(0,1fr) clamp(235px,19cqw,290px)!important}
 .ws .tk-main .ws-aside{display:flex!important;flex-direction:column;order:3;min-height:0;overflow:auto;border-left:1px solid var(--line);padding:25px 20px;gap:23px;background:var(--paper);color:var(--ink);font-size:13px}
 .ws .tk-main .tk-top .ws-rail-toggle{display:inline-flex!important}
}
.ws-section{display:flex;align-items:center;gap:8px;min-height:22px}
.ws-section>strong{font-size:15px;color:var(--ink);font-weight:650}
.ws .ws-section>button,.ws .ws-member>button:last-child{margin-left:auto;color:var(--dim);border-radius:6px;font-size:12px;min-height:26px;padding:2px 4px}
.ws .ws-section>button:hover,.ws .ws-member>button:last-child:hover{background:var(--soft);color:var(--tone)}
.ws-block{display:flex;flex-direction:column;gap:14px}
.ws-block+.ws-block{border-top:1px solid var(--line);padding-top:19px}
.ws-block>.ws-section{color:var(--quiet);font-weight:500;font-size:12px}
.ws .ws-member{display:flex;align-items:center;gap:6px;min-width:0}
.ws .ws-member .ws-who{flex:1;text-align:left;gap:10px}
.ws .ws-who>span:last-child{min-width:0}
.ws .ws-who b,.ws .ws-who small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:20px;font-size:13px;font-weight:580}
.ws .ws-who small{font-size:11.5px;color:var(--quiet);font-weight:400}
.ws .ws-who b em{font-size:10px;color:var(--tone);font-style:normal;background:var(--pale);padding:2px 5px;margin-left:5px;border-radius:5px}
.ws-avatar{width:30px;height:30px;position:relative;flex:none}
.ws-avatar[data-working=true]:after{content:"";position:absolute;width:7px;height:7px;background:var(--accent);border-radius:50%;bottom:0;right:0;border:1px solid var(--lift)}
.ws .ws-block .ws-empty-task,.ws .ws-block .ws-task{font-size:13px;text-align:left;line-height:1.6;overflow-wrap:anywhere;color:var(--dim)}
.ws .ws-actions button{font-size:13px;padding:9px 12px;border-radius:9px;justify-content:center;color:var(--dim)}
.ws .ws-actions .ws-run{background:var(--pale);color:var(--tone);font-weight:600}
.ws .ws-actions{gap:5px}
.ws .ws-actions button:hover{background:var(--soft);color:var(--tone)}
.ws .ws-receipt,.ws .ws-notice{background:var(--wash);border-radius:12px;padding:13px 15px;display:flex;gap:8px;flex-direction:column;border:1px solid var(--line);color:var(--dim);font-size:12px;flex:none}
.ws .ws-notice{flex-direction:row;align-items:center;padding:7px 10px;line-height:1.55;background:var(--pale);border:none;color:var(--tone)}
.ws .ws-notice button{margin-left:auto}
.ws .ws-receipt .ws-section strong{font-size:13px}
.ws .ws-receipt .ws-section button{color:var(--tone)}
.ws .ws-receipt p{margin:0;overflow-wrap:anywhere}
.ws .ws-receipt[data-result=failed] .ws-section strong,.ws .ws-receipt[data-result=partial] .ws-section strong{color:#c66a38}
.ws-reviewers{display:flex;flex-wrap:wrap;gap:7px 16px}
.ws-reviewers span{display:inline-flex;align-items:center;gap:6px}
.ws [data-status]:is(i){display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--quiet);flex:none}
.ws i[data-status=completed]{background:var(--accent)}
.ws i[data-status=failed]{background:#c74a35}
.ws i[data-status=in_progress]{background:#e59454}
.ws progress{height:5px;width:100%;border:0;background:var(--soft);border-radius:5px;accent-color:var(--accent);overflow:hidden}
.ws progress::-webkit-progress-bar{background:var(--soft)}
.ws progress::-webkit-progress-value{background:var(--accent)}
.ws .tk-main .tk-kanban,.ws .tk-main .tk-context{background:var(--wash)!important}
.ws .tk-main .tk-kanban .tk-col,.ws .tk-context .tk-card,.ws .tk-main .tk-sheet,.ws .tk-root .tk-btn{border-color:var(--line)!important;background:var(--lift)!important;box-shadow:none!important;border-radius:14px!important}
.ws .tk-main .tk-kanban .tk-colHead{background:var(--lift)!important;color:var(--ink)!important}
.ws .tk-main .tk-kanban .tk-colHead .tk-colName{display:inline-flex;align-items:center;gap:8px}
.ws .tk-colName:before{content:"";width:8px;height:8px;border-radius:50%;background:var(--quiet)}
.ws .tk-col:nth-child(2) .tk-colName:before{background:#e89356}
.ws .tk-col:nth-child(3) .tk-colName:before{background:var(--accent)}
@container(max-width:850px){
 .ws .tk-main .tk-top{height:58px!important;min-height:58px!important;padding:0 12px!important;gap:8px!important}
 .ws .tk-main .tk-top .tk-topActions .air-ic{width:36px;height:38px}
 .ws .tk-main .tk-top .air-heading .tk-topTitle{font-size:16px!important}
}
@container(max-width:610px){
 .ws .tk-main .tk-feedMain .tk-convo{padding:15px 15px 12px!important;gap:14px!important}
 .ws .tk-main .tk-feedMain .tk-composer{padding:8px 10px max(10px,env(safe-area-inset-bottom))!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerCard{padding:7px 9px 8px!important;border-radius:16px!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerInput{font-size:16px!important;min-height:40px!important;max-height:28dvh!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar{gap:2px!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-targetBtn{padding:6px 8px!important;max-width:38cqw!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-targetBtn>span:not(.tk-avatarSm){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-send{margin-left:3px!important}
 .ws .tk-main .tk-top .air-stack{display:none!important}
 .ws .tk-main .tk-top .air-heading{max-width:none!important;flex:1}
 .ws .ws-intro h2{font-size:23px}
 .ws .ws-intro p{font-size:13px}
 .ws .ws-starts{gap:6px}
 .ws .ws-starts button{padding:9px 10px;font-size:12px;gap:5px}
 .ws .ws-starts button svg{width:15px}
 .ws .ws-section{flex-wrap:wrap}
 .ws .ws-receipt{padding:10px}
 .ws .tk-main .tk-feedMain .tk-composer .tk2-charRing{display:none!important}
}
@container(max-width:355px){
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk4-micBtn{width:30px!important}
 .ws .ws-starts button{padding:8px}
 .ws .ws-starts button svg{display:none}
}
@media(max-height:540px){.ws-land{display:none}.ws .ws-intro{padding:5px}.ws .ws-intro p{margin-bottom:10px}.ws .tk-rail .air-shelf .air-caption{display:none}}
.ws .tk-main .tk-work{background:var(--paper)!important}
.ws .tk-main .tk-feedMain .tk-convo>.ws-intro{margin-block:auto!important}
.ws .tk-main .tk-feedMain .tk-convo>:last-child:not(.ws-intro){margin-bottom:0}
.ws.tk-root .tk-main .tk-context .tk-contextScroll{grid-auto-rows:max-content!important;grid-template-rows:none!important;gap:18px!important;padding:17px 20px 30px!important;align-content:start;contain:none!important}
.ws.tk-root .tk-main .tk-context .tk-contextScroll>.tk-card{height:auto!important;max-height:none!important;min-height:min-content!important;margin:0!important;position:relative!important;inset:auto!important;contain:none!important;transform:none!important;overflow:visible!important;box-sizing:border-box;align-self:start}
.ws .tk-context .tk-card :is(.tk-kv,.tk-kvKey,.tk2-ringKey,.tk-cardHint,.tk2-tickerRow,.tk2-healthKey){color:var(--dim)!important}
.ws .tk-context .tk-card .tk2-ring{background:conic-gradient(var(--accent) calc(var(--pct,0)*1%),var(--soft) 0)!important}
.ws .tk-context .tk-card .tk2-ring:before{background:var(--lift)!important}
.ws .tk-main .tk-kanban .tk-col .tk-colEmpty{padding:16px;border:1px dashed var(--line2)!important;outline:none!important;color:var(--dim)!important;background:var(--wash)!important}
.ws .tk-main .tk-kanban .tk-col .tk-countPill,.ws .tk-main .tk-context .tk-countPill{background:var(--pale)!important;color:var(--tone)!important}
.ws .tk-main .tk-btn.primary,.ws .tk-sheet .tk-btn.primary{background:var(--tone)!important;box-shadow:none!important;color:var(--paper)!important;border-radius:9px!important}
.ws .tk-main .tk-btn.primary:disabled{opacity:.58!important}
.ws .tk-main .tk-kanban .tk-taskTools :is(.tk-lineInput,.tk-btn){border-radius:9px!important;border-color:var(--line2)!important}
.ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-targetStatic{min-width:0!important;flex:0 1 auto!important;white-space:nowrap}
.ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-targetStatic span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@container(max-width:420px){
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-targetStatic .tk-avatarSm{display:none!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-targetBtn{max-width:min(34cqw,115px)!important;min-width:0!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-targetBtn .tk-avatarSm{display:none!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar .tk-targetWrap{flex:0 1 auto!important;min-width:0!important}
 .ws .tk-main .tk-feedMain .tk-composer .tk-composerBar>.tk4-micBtn{width:32px!important;min-width:0!important;flex:0 0 32px!important}
}
.ws .tk-main .tk-feedMain .tk-composer .tk-send{overflow:hidden!important;isolation:isolate}
.ws .tk-main .tk-feedMain .tk-composer .tk-send::before,.ws .tk-main .tk-feedMain .tk-composer .tk-send::after,.ws .tk-send .tkx-ripple{display:none!important}
.ws .ws-running{background:var(--wash);display:flex;flex-wrap:wrap;gap:8px;padding:6px 16px;flex:none}
.ws .ws-running button,.ws .ws-summary-tag{font-size:12px;font-weight:530;color:var(--tone);border-radius:6px;padding:3px 8px;background:var(--pale);white-space:nowrap}
.ws .ws-summary-tag{font-size:11px;line-height:16px}
.ws .tk-main .tk-convo .tk-msg .tk-msgMeta:has(.ws-summary-tag){flex-wrap:wrap}
.ws .tk-main .tk-context .tk2-ring.split{background:conic-gradient(var(--tone) calc(var(--native,0)*1%),var(--line2) 0)!important}
.ws .ws-liveStrip{display:flex;align-items:center;gap:8px;flex:none;min-width:0;background:var(--wash);border-bottom:1px solid var(--line);padding:6px 13px}
.ws .ws-liveStrip .tk4-liveRail{flex:1 1 auto!important;min-width:0;background:transparent!important;min-height:34px;padding:0!important;border:0;overflow-x:auto;overscroll-behavior-inline:contain}
.ws .ws-liveStrip .tk4-liveChip{background:var(--lift);color:var(--ink);height:32px;border:1px solid var(--line);border-radius:8px;box-shadow:none;gap:8px}
.ws .ws-liveStrip .tk4-liveChip :is(.tk4-liveChipStage,.tk4-liveChipName,.tk4-liveChipTime){font-size:11.5px}
.ws .ws-liveStrip .tk4-liveChip .tk4-liveChipName{max-width:120px;overflow:hidden;text-overflow:ellipsis}
.ws .ws-liveStrip .ws-running{padding:0;flex:none;white-space:nowrap}
.ws .ws-liveStrip .ws-stop,.ws .ws-liveStrip .tk4-liveChip .bt-stop{color:#ba4d3d;font-size:12px;font-weight:520;padding:5px 6px;background:transparent;flex:none;white-space:nowrap}
.ws .ws-liveStrip .ws-stop{padding:7px 9px;border:1px solid var(--line);border-radius:8px;background:var(--lift)}
.ws.bt-night .ws-liveStrip .bt-stop{color:#ff9f96}
.ws .ws-liveStrip .bt-inline{font-size:12px;color:var(--tone);padding:4px}
.ws .tk-main .tk-feedMain .tk-convo .tk-liveBot{min-height:36px!important;align-items:flex-start!important;margin:0!important;padding:0!important}
.ws .tk-main .tk-feedMain .tk-convo .tk-liveBot .tk-msgBody{flex:1;min-width:0}
.ws .tk-main .tk-convo .tk-msg .tk-liveMeta{display:flex;flex-wrap:wrap;line-height:22px;gap:8px;min-height:30px;height:auto}
.ws .tk-main .tk-convo .tk-liveNameWrap{display:inline-flex;min-width:0;max-width:100%;gap:9px!important;align-items:center}
.ws .tk-main .tk-convo .ws-liveStage{font-size:12px;color:var(--tone);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;max-width:42cqw}
.ws .tk-main .tk-convo .ws-liveDetail{width:100%;font-size:12px;color:var(--dim);min-width:0;overflow:hidden}
.ws .ws-liveDetail summary{cursor:pointer;line-height:26px;user-select:none;width:fit-content}
.ws .ws-liveDetail .tk-thinkCloud,.ws .ws-liveDetail .tk-toolScene{position:relative!important;inset:auto!important;display:flex;box-shadow:none!important;border:1px solid var(--line);border-radius:10px;background:var(--wash);transform:none!important;animation:none!important;max-width:100%!important;color:var(--ink);height:auto}
.ws .ws-liveDetail .tk-thinkCloud{width:100%;max-height:176px;padding:10px}
.ws .ws-liveDetail .tk-thinkCloud .tk-thinkTail{display:none}
.ws .ws-liveDetail .tk-thinkScroll{font-size:13px;line-height:1.65;color:var(--dim);white-space:pre-wrap;overflow-wrap:anywhere}
.ws .ws-liveStrip .ws-route{font-size:13px;color:var(--dim)}
@container(max-width:620px){
 .ws .ws-liveStrip{padding:5px 8px;gap:4px}
 .ws .ws-liveStrip .tk4-liveChip .tk4-liveChipStage,.ws .ws-liveStrip .tk4-liveChip .tk4-liveChipTime{display:none}
 .ws .ws-liveStrip .tk4-liveChip .tk4-liveChipName{max-width:78px}
 .ws .ws-liveStrip .ws-running{display:none}
}

/* All message surfaces set foreground and background together. */
.tk-root.bt.air.ws{
 --tkr-card:var(--lift);--tkr-bg:var(--wash);--tkr-ink:var(--ink);--tkr-muted:var(--dim);--tkr-faint:var(--quiet);
 --tkr-line:var(--line2);--tkr-line-soft:var(--line);--tk5-ink:var(--ink);--tk5-surface:var(--lift);
 --dsw-alias-bg-module-platform:var(--soft);--dsw-alias-bg-module:var(--lift);--dsw-alias-bg-container:var(--wash);
 --dsw-alias-interactive-bg-hover:var(--soft);--dsw-alias-state-business-primary:var(--tone);
 --dsw-alias-bg-elevated:var(--lift);--dsw-alias-bg-overlay:var(--lift)
}
.tk-root.ws .tk-main .tk-convo .tk-msg :is(.tk-mdTableWrap,.tk-codeBlock,.tk-mdQuote,.tk-codePre,.tk-codeHead){
 background:var(--lift)!important;color:var(--ink)!important;border-color:var(--line2)!important;box-shadow:none!important;max-width:100%;min-width:0
}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-mdTableWrap{overflow:auto!important;overscroll-behavior-x:contain;scrollbar-width:thin;border-radius:12px;margin:12px 0}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-mdTable{display:table!important;overflow:visible!important;margin:0!important;width:100%;background:var(--lift)!important;color:var(--ink)!important;border-collapse:separate;border-spacing:0;font-size:13px}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-mdTable :is(th,td){font-size:inherit!important;line-height:1.6;padding:10px 14px;background:var(--lift)!important;color:var(--ink)!important;border-color:var(--line2)!important;white-space:normal;min-width:5em;word-break:normal}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-mdTable th{background:var(--soft)!important;font-weight:650;white-space:nowrap}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-mdTable tr:nth-child(2n) td{background:var(--wash)!important}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-mdTable tr:hover td{background:var(--pale)!important}
.tk-root.ws .tk-main .tk-convo .tk-msg :is(.tk-mdTable,.tk-mdQuote,.tk-codeBlock) :is(strong,b,code,p,span){color:inherit}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-inlineCode{color:var(--tone)!important;background:var(--pale)!important;border:1px solid color-mix(in srgb,var(--accent) 17%,transparent)!important;font-size:.91em;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-codePre{background:var(--wash)!important;border:0!important;border-radius:0!important;margin:0;overflow:auto;white-space:pre}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-codePre.is-wrap{white-space:pre-wrap}
.tk-root.ws .tk-main .tk-convo .tk-msg :is(.tk-codePre code,.tk-codePre b,.tk-codePre span,.tk-codeLang,.tk-codeHead button){color:var(--ink)!important;background:transparent!important}
.tk-root.ws .tk-main .tk-convo .tk-msg a{color:var(--tone)!important;text-decoration:underline;text-underline-offset:3px}
.tk-root.ws.bt-night :is(.tk-sheet,.tk-modal,.tk-pop,.tk-settings,.tk-menu,.tk2-menu,.tk-menuPanel,.tk-popover,.tk-dialog,.tk-card,.tk-approval,.tk-approvalCode,.tk-approvalDetail,.tk-targetMenu,.tk-quote,.tk2-quoteBox,.tk-taskCard,.tk-palette,.tk-commandPalette,.tk-toast,.tk2-attachCard,.tk-runCard,.tk-runPanel,.tk-memberCard,.bt-panel,.bt-pop,.bt-modal,.bt-dialog){
 background-color:var(--lift)!important;color:var(--ink)!important;border-color:var(--line2)!important
}
.tk-root.ws.bt-night :is(select,option,.tk-lineInput,.tk-code,.tk-select,.tk-runInput,input[type=number],input[type=date],input[type=time],.tk-sheet input,.tk-sheet textarea,.tk-dialog textarea){
 color-scheme:dark;background-color:var(--wash)!important;color:var(--ink)!important;border-color:var(--line2)!important
}
.tk-root.ws.bt-night :is(input,textarea)::placeholder{color:var(--quiet)!important;opacity:1}
.tk-root.ws.bt-night :is(.tk-sheet,.tk-dialog,.tk-approval,.tk-pop,.tk-card) :is(h2,h3,h4,legend,label,strong,.tk-approvalTitle,.tk-approvalWho,.tk-settingsAction){color:var(--ink)!important}
.tk-root.ws.bt-night :is(.tk-sheet,.tk-dialog,.tk-card) :is(.tk-muted,.tk-hint,.tk-sub,.tk-settingsHint){color:var(--dim)!important}
.tk-root.ws.bt-night .tk-approval .tk-approvalCode code{background:none!important;color:var(--ink)!important}
.tk-root.ws .tk-main .tk-convo .tk-msg .tk-msgAvatar:has(.ws-pet){width:37px!important;height:37px!important;overflow:visible!important}
.tk-root.ws .tk-roomTab .ws-pet,.tk-root.ws .tk-msgAvatar .ws-pet{width:100%!important;height:100%!important}
.tk-root.ws .ws-pet{overflow:visible!important;filter:none;pointer-events:none;display:block;flex:none}
.ws .ws-pet :is(.pet-head,.pet-ear,.pet-eyes,.pet-look,.pet-shade,.pet-pulse){transform-box:fill-box;transform-origin:center}
@keyframes companion-float{0%,100%{transform:translateY(2px) rotate(-4deg)}50%{transform:translateY(-3.7px) rotate(4deg)}}
@keyframes companion-ear{0%,70%,100%{transform:rotate(0deg)}78%{transform:rotate(-9deg)}86%{transform:rotate(7deg)}}
@keyframes companion-eyes{0%,46%,52%,93%,100%{transform:scaleY(1)}49%,96%{transform:scaleY(.095)}}
@keyframes companion-look{0%,26%,92%,100%{transform:translateX(-2px)}43%,70%{transform:translateX(2.4px)}}
@keyframes companion-shade{0%,100%{transform:scaleX(1);opacity:.22}50%{transform:scaleX(.62);opacity:.09}}
@keyframes companion-light{0%,100%{opacity:.18}50%{opacity:1}}
.tk-root.ws:not(.tk-reduce) .ws-pet .pet-head{animation:companion-float var(--pace) ease-in-out var(--phase) infinite!important}
.tk-root.ws:not(.tk-reduce) .ws-pet .pet-ear{animation:companion-ear 3.1s ease-in-out var(--phase) infinite!important}
.tk-root.ws:not(.tk-reduce) .ws-pet .pet-eyes{animation:companion-eyes 4.7s linear var(--phase) infinite!important}
.tk-root.ws:not(.tk-reduce) .ws-pet .pet-look{animation:companion-look 4.1s ease-in-out var(--phase) infinite!important}
.tk-root.ws:not(.tk-reduce) .ws-pet .pet-shade{animation:companion-shade var(--pace) ease-in-out var(--phase) infinite!important}
.tk-root.ws .ws-pet .pet-pulse{opacity:0}
.tk-root.ws:not(.tk-reduce) :is([data-working=true],.tk-liveBot,.tk4-liveChip,.tk2-liveReply) .ws-pet{--pace:1.15s!important}
.tk-root.ws:not(.tk-reduce) :is([data-working=true],.tk-liveBot,.tk4-liveChip,.tk2-liveReply) .pet-pulse{opacity:1}
.tk-root.ws:not(.tk-reduce) :is([data-working=true],.tk-liveBot,.tk4-liveChip,.tk2-liveReply) .pet-pulse circle{animation:companion-light .85s ease-in-out infinite!important}
.ws .pet-pulse circle:nth-child(2){animation-delay:-.27s!important}.ws .pet-pulse circle:nth-child(3){animation-delay:-.54s!important}
.ws .ws-choice{position:relative;display:inline-flex;align-items:center;color:var(--tone);height:26px;max-width:190px;flex:none;background:var(--pale);border-radius:8px;padding:0;cursor:pointer}
.ws .ws-choiceBtn{display:inline-flex!important;align-items:center;gap:5px;height:26px;max-width:100%;padding:0 9px!important;color:var(--tone)!important;font-size:12px;font-weight:600;background:transparent!important;border:0;border-radius:8px;cursor:pointer;white-space:nowrap}
.ws .ws-labelShort{display:none}
.ws .ws-choiceBtn>svg{flex:none}
.ws .ws-choiceLabel{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ws .ws-choiceBtn:disabled{opacity:.55}
.ws .ws-caret{font-size:11px;line-height:1;opacity:.82;flex:none;transition:transform .16s ease}
.ws .ws-choice.is-open .ws-caret{transform:rotate(180deg)}
.ws .ws-choice.is-open{box-shadow:0 0 0 2px var(--accent-shadow)}
.ws .ws-menuPop{position:absolute;left:0;bottom:calc(100% + 8px);z-index:70;min-width:148px;max-width:min(290px,78cqw);max-height:320px;overflow:auto;padding:5px;background:var(--lift);border:1px solid var(--line2);border-radius:13px;box-shadow:0 12px 34px #0a2c2322,0 2px 7px #0a2c2312;display:flex;flex-direction:column;gap:1px;color:var(--ink);animation:ws-menu-in .13s ease}
.ws .ws-permission .ws-menuPop,.ws .ws-workspace .ws-menuPop{left:auto;right:0}
@keyframes ws-menu-in{from{opacity:0;transform:translateY(5px) scale(.97)}to{opacity:1;transform:none}}
.ws .ws-menuOpt{display:flex!important;align-items:center;gap:8px;width:100%;text-align:left;padding:8px 10px!important;border-radius:8px;font-size:12.5px;font-weight:550;line-height:1.35;color:var(--ink)!important;background:transparent!important;cursor:pointer;white-space:nowrap}
.ws .ws-menuOpt:hover,.ws .ws-menuOpt:focus-visible{background:var(--soft)!important;color:var(--tone)!important}
.ws .ws-menuOpt.is-on,.ws .ws-menuOpt[aria-selected=true]{background:var(--pale)!important;color:var(--tone)!important}
.ws .ws-menuOpt:disabled{opacity:.5}
.ws .ws-menuOptText{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.ws .ws-menuCheck{margin-left:auto;font-size:11px;flex:none}
.ws .ws-menuSep{height:1px;background:var(--line);margin:4px 3px 4px;flex:none}
.ws .ws-menuAction{color:var(--dim)!important;font-weight:500}
.ws .ws-menuForm{display:flex;gap:5px;padding:4px 3px 2px;align-items:center}
.ws .ws-menuInput{flex:1;min-width:90px;height:28px;border:1px solid var(--line2);border-radius:8px;background:var(--wash);color:var(--ink);font:inherit;font-size:12px;padding:0 8px;outline:none}
.ws .ws-menuInput:focus{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-shadow)}
.ws .ws-menuSubmit{height:28px;padding:0 10px!important;border-radius:8px;background:var(--tone)!important;color:var(--paper)!important;font-size:12px;font-weight:600;flex:none}
.ws .ws-menuSubmit:disabled{opacity:.5}
.ws .ws-menuErr{font-size:11px;line-height:1.4;color:#c74a35;padding:3px 6px}
.ws .ws-workspace{max-width:160px}
.ws .ws-workspacePop{min-width:220px}
/* Narrow phones: clamp every pop menu to the panel width minus the top bar's
   12px side padding, and let the workspace pop shrink below its 220px floor,
   so a right-anchored menu never spills past the left edge of the screen. */
@container(max-width:610px){
 .ws .ws-menuPop{min-width:0;max-width:calc(100cqw - 24px)}
 .ws .ws-workspacePop{min-width:0}
}
.ws .ws-busyLine{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;vertical-align:bottom}
.ws .tk-roomTab .tk-roomTabSub .ws-busyCard{display:inline-flex;align-items:center;gap:1px;font-size:11px;font-weight:650;line-height:17px;padding:1px 7px 1px 6px;border-radius:6px;background:var(--tone);color:var(--paper);white-space:nowrap;letter-spacing:.2px}
.ws .ws-busyDots{display:inline-flex;align-items:baseline;font-style:normal;justify-content:flex-start;overflow:visible}
.ws .ws-busyDots b{font-weight:800;line-height:1;opacity:0}
.tk-root.ws:not(.tk-reduce) .ws-busyDots b:nth-child(1){animation:ws-busy-d1 1.4s linear infinite}
.tk-root.ws:not(.tk-reduce) .ws-busyDots b:nth-child(2){animation:ws-busy-d2 1.4s linear infinite}
.tk-root.ws:not(.tk-reduce) .ws-busyDots b:nth-child(3){animation:ws-busy-d3 1.4s linear infinite}
.tk-root.ws.tk-reduce .ws-busyDots b{opacity:1}
@keyframes ws-busy-d1{0%,7%{opacity:0}8%,88%{opacity:1}89%,100%{opacity:0}}
@keyframes ws-busy-d2{0%,23%{opacity:0}24%,88%{opacity:1}89%,100%{opacity:0}}
@keyframes ws-busy-d3{0%,39%{opacity:0}40%,88%{opacity:1}89%,100%{opacity:0}}
.ws .tk-roomTab .tk-roomTabSub .ws-busyTime{font-size:11.5px;line-height:17px;font-variant-numeric:tabular-nums;color:var(--dim)!important;white-space:nowrap}
.ws .ws-job{background:var(--wash);border:1px solid var(--line2);border-radius:15px;margin:9px 0 16px;padding:15px 18px;display:grid;gap:10px;font-size:12px;line-height:1.6;color:var(--dim);overflow-wrap:anywhere;max-width:100%}
.ws .ws-jobTop,.ws .ws-jobPeople,.ws .ws-jobActions,.ws .ws-jobStatus{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ws .ws-jobTop{flex-wrap:nowrap}.ws .ws-jobText{flex:auto;min-width:0}.ws .ws-jobText strong{font-size:14px;font-weight:600;color:var(--ink)}
.ws .ws-jobStatus{color:var(--tone);gap:6px;flex:none;font-weight:600}.ws .ws-jobStatus i{width:7px;height:7px;border-radius:50%;background:currentColor}
.ws .ws-jobPeople span{padding:3px 8px;background:var(--soft);color:var(--dim);border-radius:6px}
.ws .ws-job .ws-jobActions button{color:var(--tone);font-weight:600;padding:3px 0;min-height:28px}
.ws .ws-job .ws-jobActions button+button{margin-left:auto;color:var(--dim)}
.ws .ws-job:is([data-state=failed],[data-state=partial],[data-state=interrupted]) .ws-jobStatus{color:light-dark(#9b471d,#ffb68a)}
@container(max-width:560px){
 .ws .ws-choice{max-width:112px;height:26px}.ws .ws-choiceBtn{height:26px;padding:0 6px!important}.ws .ws-choiceBtn>svg{display:none}
 .ws .ws-workspace{max-width:74px}
 .ws .ws-permission{min-width:48px;max-width:68px}
 .ws .ws-permission .ws-labelFull,.ws .ws-workspace .ws-labelFull{display:none}
 .ws .ws-permission .ws-labelShort,.ws .ws-workspace .ws-labelShort{display:inline}
 .ws .ws-job{padding:12px;gap:6px}.ws .ws-jobTop{gap:8px}.ws .ws-jobPeople{gap:5px}.ws .ws-jobStatus{font-size:11px}
 .tk-root.ws .tk-main .tk-convo .tk-msg .tk-mdTable :is(th,td){padding:8px 10px}
}


.tk-root.bt.air.ws .tk2-artifactSheet :is(.tk-mdTableWrap,.tk-mdTable,.tk-mdTable td,.tk2-artifactPre,.tk-codeBlock,.tk-codePre,.tk2-artifactRow,.tk2-artifactMd){
 color:var(--ink)!important;background:var(--lift)!important;border-color:var(--line2)!important
}
.tk-root.bt.air.ws .tk2-artifactSheet :is(.tk-mdTable th,.tk-codeHead){background:var(--soft)!important;color:var(--ink)!important}
.tk-root.bt.air.ws .tk2-artifactSheet .tk-mdTableWrap{overflow:auto!important}
.tk-root.bt.air.ws :is(.tk2-artifactSheet .tk-inlineCode,.tk-msg .tk2-artifact,.tk2-artifactDl){color:var(--tone)!important;background:var(--pale)!important;border-color:var(--line2)!important}


.ws .ws-rolePlan{border-top:1px solid var(--line);padding-top:8px}
.ws .ws-rolePlan summary{font-weight:500;color:var(--dim);cursor:pointer;width:fit-content}
.ws .ws-rolePlan summary:hover{color:var(--tone)}
.ws .ws-rolePlan>div{border-left:2px solid var(--line2);padding-left:10px;margin:10px 0}
.ws .ws-rolePlan p{white-space:pre-wrap;margin:6px 0;line-height:1.8;color:var(--dim)}
.ws .ws-rolePlan strong{font-size:13px;color:var(--ink)}
.ws .ws-rolePlan span{font-size:11px;margin-left:8px;color:var(--tone)}

/* Keep sender, time and actions outside the bubble. Short replies hug the
   text. Wide Markdown is constrained by the available space beside the face. */
.tk-root.bt.air.ws{--reply-bg:#f4f7f6;--reply-edge:#dfe8e4}
.tk-root.bt.air.ws.bt-night{--reply-bg:#26312e;--reply-edge:#394943}
.tk-root.bt.air.ws .tk-main .tk-feedMain .tk-convo .tk-msg .tk-bubbleUser{
 background:var(--pale)!important;border:1px solid color-mix(in srgb,var(--tone) 12%,transparent)!important
}
.tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-msgBody{min-width:0;max-width:calc(100% - 48px);gap:6px!important}
.tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-bubbleBot{
 display:block!important;box-sizing:border-box;width:fit-content;max-width:100%!important;min-width:0;
 align-self:flex-start;overflow-wrap:anywhere;word-break:normal;
 background:var(--reply-bg)!important;border:1px solid var(--reply-edge)!important;
 border-radius:5px 18px 18px 18px!important;box-shadow:0 1px 2px var(--ambient)!important;
 padding:11px 16px!important;color:var(--ink)!important;font-size:15px!important;line-height:1.75!important
}
.tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-bubbleBot.is-collapsed::after{background:linear-gradient(transparent,var(--reply-bg))}
.tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-livePreview{margin:0!important}
.tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk2-longWrap{max-width:100%;min-width:0}
.tk-root.ws .ws-original{max-width:100%;min-width:0;color:var(--ink);margin-top:1px}
.tk-root.ws .ws-original summary{width:fit-content;max-width:100%;cursor:pointer;padding:4px 0;color:var(--tone);font-size:13px;line-height:1.65}
.tk-root.ws .ws-original summary:hover{text-decoration:underline;text-underline-offset:3px}
.tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-bubbleBot.ws-original-body{
 background:var(--lift)!important;border-color:var(--line2)!important;font-size:14px!important;border-radius:12px!important;margin-top:4px
}
@container(max-width:600px){
 .tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-bubbleBot{padding:9px 12px!important;border-radius:5px 15px 15px 15px!important}
 .tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-msgBody{max-width:calc(100% - 47px)}
 .tk-root.ws .ws-job[data-state=reporting] .ws-jobTop{flex-wrap:wrap}
}

.tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-msgMeta{flex-wrap:wrap;max-width:100%;height:auto}
.tk-root.bt.air.ws .tk-main .tk-convo .tk-msgBot .tk-msgMeta .tk-msgWho{flex-shrink:0}

.ws .ws-permission{min-width:78px;max-width:132px}
.ws .ws-permission[data-level=full]{box-shadow:inset 0 0 0 1px color-mix(in srgb,#df8a23 62%,transparent);background:color-mix(in srgb,#df8a23 11%,var(--pale))}
.ws .tk-main .tk-convo .tk-msg .tk-msgMeta .tk-msgDur{font-size:11.5px;line-height:20px;color:var(--quiet);font-variant-numeric:tabular-nums;white-space:nowrap}
.ws .ws-job .ws-jobActions .ws-change{color:var(--accent);margin-left:6px}
.ws .ws-jobText>div{white-space:normal;overflow-wrap:anywhere}
/* Data overview: per-bot usage, artifacts and the supervisor ask-user modal. */
.ws .tk2-usageHead,.ws .tk2-usageRow{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(64px,.9fr) 46px 50px;gap:6px;align-items:center;min-width:0}
.ws .tk2-usageHead{font-size:10px;color:var(--dim);padding:0 0 4px;border-bottom:1px solid var(--line)}
.ws .tk2-usageHead span:nth-child(3),.ws .tk2-usageHead span:nth-child(4){text-align:right}
.ws .tk2-usageRow{font-size:11.5px;padding:6px 0;border-bottom:1px dashed var(--line)}
.ws .tk2-usageRow:last-child{border-bottom:0}
.ws .tk2-usageName{display:flex;flex-direction:column;min-width:0;color:var(--ink);font-weight:600;line-height:1.35}
.ws .tk2-usageName b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.ws .tk2-usageName small{font-weight:500;font-size:10px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ws .tk2-usageCtx{display:flex;flex-direction:column;gap:2px;min-width:0}
.ws .tk2-usageBar{height:5px;border-radius:99px;background:var(--soft);overflow:hidden}
.ws .tk2-usageBar i{display:block;height:100%;border-radius:inherit;background:var(--tone)}
.ws .tk2-usageBar.warn i{background:#c97932}
.ws .tk2-usageCtxText{font-size:10px;color:var(--dim);white-space:nowrap;font-variant-numeric:tabular-nums}
.ws .tk2-usageHit,.ws .tk2-usageTok{font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right}
.ws .tk2-usageHit{color:var(--tone);font-weight:600}
.ws .tk2-usageTok{font-weight:600;color:var(--ink)}
.ws .tk2-usageList{max-height:340px;overflow:auto;padding-right:2px}
.ws .tk2-artList{display:flex;flex-direction:column;gap:0;max-height:360px;overflow:auto}
.ws .tk2-artGroup{padding:7px 0;border-top:1px dashed var(--line)}
.ws .tk2-artGroup:first-child{border-top:0;padding-top:0}
.ws .tk2-artHead{display:flex;align-items:center;gap:6px;min-width:0;font-size:11.5px}
.ws .tk2-artBot{font-weight:600;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ws .tk2-artCount{flex:none;font-size:10px;color:var(--dim)}
.ws .tk2-artDir{display:inline-flex!important;align-items:center;gap:4px;margin-left:auto;max-width:56%;min-width:0;padding:2px 6px!important;border-radius:6px!important;background:var(--pale)!important;color:var(--tone)!important;font-size:10px!important;font-weight:600;cursor:pointer}
.ws .tk2-artDir code{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,monospace;font-size:9.5px}
.ws .tk2-artRow{display:flex!important;align-items:center;gap:6px;width:100%;text-align:left;margin-top:3px;padding:5px 6px!important;border-radius:7px!important;background:var(--wash)!important;border:1px solid var(--line)!important;min-width:0;cursor:pointer}
.ws .tk2-artRow:hover{background:var(--pale)!important}
.ws .tk2-artExt{flex:none;font-size:8.5px;font-weight:700;letter-spacing:.2px;padding:1px 5px;border-radius:5px;background:var(--soft);color:var(--tone);text-transform:uppercase}
.ws .tk2-artName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--ink)}
.ws .tk2-artRoom{flex:none;max-width:28%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--dim)}
.ws .tk2-artTime{flex:none;font-size:9.5px;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap}
.ws .tk2-artifactSvgWrap{display:flex;justify-content:center;align-items:flex-start;padding:8px;background:var(--wash);border:1px solid var(--line);border-radius:10px;overflow:auto;max-height:70vh}
.ws .tk2-artifactSvg{max-width:100%;height:auto;display:block}
.ws .tk2-artifactDir{display:flex;align-items:center;gap:6px;padding:4px 8px;background:var(--wash);border:1px solid var(--line);border-radius:8px;min-width:0;font-size:11px;color:var(--dim)}
.ws .tk2-artifactDir code{flex:1;min-width:0;color:var(--ink);font-family:ui-monospace,SFMono-Regular,monospace;font-size:10.5px;line-height:1.45;white-space:normal;overflow-wrap:anywhere;word-break:break-all}
.ws .tk2-artifactCopy{flex:none;display:inline-flex!important;align-items:center;gap:3px;padding:2px 6px!important;border-radius:6px!important;background:var(--pale)!important;color:var(--tone)!important;font-size:10px!important;font-weight:600;cursor:pointer}
.ws .ws-askMask{position:fixed;inset:0;z-index:130;display:grid;place-items:center;padding:20px;background:color-mix(in srgb,var(--ink) 42%,transparent);overflow:auto}
.ws .ws-askModal{width:min(540px,100%);max-height:min(84vh,760px);overflow:auto;display:flex;flex-direction:column;gap:14px;padding:20px;background:var(--lift);color:var(--ink);border:1px solid var(--line2);border-radius:18px;box-shadow:0 22px 60px #0a2c2340}
.ws .ws-askHead{display:flex;align-items:center;gap:8px;font-size:15px;color:var(--ink)}
.ws .ws-askHead svg{color:var(--tone)}
.ws .ws-askBody{display:flex;flex-direction:column;gap:14px}
.ws .ws-askQ{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--wash)}
.ws .ws-askTitle{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:650;line-height:1.5;color:var(--ink);overflow-wrap:anywhere}
.ws .ws-askBadge{font-style:normal;font-size:10px;font-weight:600;padding:1px 6px;border-radius:6px;background:var(--pale);color:var(--tone);flex:none}
.ws .ws-askDetail{margin:0;font-size:12.5px;line-height:1.65;color:var(--dim);white-space:pre-wrap;overflow-wrap:anywhere}
.ws .ws-askOpts{display:flex;flex-direction:column;gap:6px}
.ws .ws-askOpt{display:flex!important;align-items:center;gap:8px;width:100%;text-align:left;padding:9px 11px!important;border-radius:9px!important;border:1px solid var(--line2)!important;background:var(--lift)!important;color:var(--ink)!important;font-size:13px;font-weight:550;line-height:1.45;cursor:pointer}
.ws .ws-askOpt:hover{border-color:var(--accent)!important}
.ws .ws-askOpt.is-on{border-color:var(--accent)!important;background:var(--pale)!important;color:var(--tone)!important}
.ws .ws-askTick{flex:none;width:16px;height:16px;border-radius:5px;border:1px solid var(--line2);display:inline-flex;align-items:center;justify-content:center;font-size:11px;line-height:1;color:var(--paper);background:var(--lift)}
.ws .ws-askOpt[role=radio] .ws-askTick{border-radius:50%}
.ws .ws-askOpt.is-on .ws-askTick{background:var(--tone);border-color:var(--tone)}
.ws .ws-askOptLabel{flex:1;min-width:0;overflow-wrap:anywhere}
.ws .ws-askInput{width:100%;height:34px;box-sizing:border-box;padding:0 10px;border:1px solid var(--line2);border-radius:9px;background:var(--lift);color:var(--ink);font:inherit;font-size:13px;outline:none}
.ws .ws-askInput:focus{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-shadow)}
.ws .ws-askErr{font-size:12px;line-height:1.5;color:#c74a35}
.ws .ws-askFoot{display:flex;justify-content:flex-end;gap:10px}
.ws .ws-askCancel{height:36px;justify-content:center;padding:0 14px!important;border:1px solid var(--line2)!important;border-radius:10px!important;background:var(--lift)!important;color:var(--dim)!important;font-size:13px;cursor:pointer}
.ws .ws-askCancel:disabled{opacity:.55}
.ws .ws-askSubmit{min-width:92px;height:36px;justify-content:center;padding:0 16px!important;border-radius:10px!important;background:var(--tone)!important;color:var(--paper)!important;font-size:13px;font-weight:650;cursor:pointer}
.ws .ws-askSubmit:disabled{opacity:.55}
@container(max-width:560px){
 .ws .tk2-usageHead,.ws .tk2-usageRow{grid-template-columns:minmax(0,1fr) 58px 40px 44px;gap:4px}
 .ws .ws-askMask{padding:10px}
 .ws .ws-askModal{padding:15px;border-radius:14px;max-height:90vh}
 .ws .ws-askOpt{padding:10px!important;font-size:14px}
 .ws .ws-askInput{height:38px;font-size:14px}
 .ws .ws-askSubmit{height:40px;font-size:14px}
}
@container(max-width:680px){
 .tk-root.bt.air.ws .tk-main .tk-composer .tk-composerBar{flex-wrap:nowrap!important;gap:2px!important;min-width:0}
 .tk-root.bt.air.ws .tk-main .tk-composer .tk-composerBar .ws-choice,
 .tk-root.bt.air.ws .tk-main .tk-composer .tk-composerBar .ws-permission,
 .tk-root.bt.air.ws .tk-main .tk-composer .tk-composerBar .ws-workspace{flex:0 1 auto;min-width:0}
 .tk-root.bt.air.ws .tk-main .tk-composer .ws-choice{max-width:112px;min-width:0}
 .tk-root.bt.air.ws .tk-main .tk-composer .ws-choiceBtn{padding-inline:6px!important}
 .tk-root.bt.air.ws .tk-main .tk-composer .ws-workspace{max-width:74px}
 .tk-root.bt.air.ws .tk-main .tk-composer .ws-permission{min-width:48px;max-width:68px}
 .tk-root.bt.air.ws .tk-main .tk-composer .tk-targetBtn{max-width:108px!important}
 .tk-root.bt.air.ws .tk-main .tk-composer .tk2-charRing{display:none!important}
}
`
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
    /* workspace:end */
    const BT_STYLE = `
.tk-root.bt {
 --paper:#fff;--wash:#f4f7f9;--line:#e3e9ed;--ink:#182937;--dim:#607384;--accent:#08785f;--pale:#e2f6ef;
 --dsw-alias-label-primary:var(--ink);--dsw-alias-label-secondary:var(--dim);--dsw-alias-label-tertiary:var(--dim);
 --dsw-alias-bg-base:var(--paper);--dsw-alias-bg-primary:var(--paper);--dsw-alias-bg-secondary:var(--wash);--dsw-alias-border-primary:var(--line);
 --dsw-alias-state-business-primary:var(--accent);--dsw-alias-interactive-bg-hover:var(--wash);
 --tkr-ink:var(--ink);--tkr-muted:var(--dim);--tkr-bg:var(--paper);--tk5-bg:var(--wash);
 width:100%!important;max-width:100%;min-width:0;flex:1 1 auto;gap:0!important;padding:0!important;background:var(--paper)!important;color:var(--ink);font:14px/1.55 "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;isolation:isolate;overflow:hidden;container-type:inline-size;
}
.tk-root.bt.bt-night{--paper:#16222b;--wash:#101a22;--ink:#e4edf2;--dim:#9bb0be;--line:#2b3c47;--accent:#64dbbc;--pale:#1d403b;color-scheme:dark}
.bt *{box-sizing:border-box}
.bt button{cursor:pointer;font-family:inherit}
.bt button:focus-visible,.bt input:focus-visible,.bt textarea:focus-visible,.bt select:focus-visible{outline:2px solid #27a887;outline-offset:2px}
.bt :is(.tk-main,.tk-rail,.tk-top,.tk-feed,.tk-composer,.tk-context,.tk-card,.tk-foot,.tk-roomTab,.tk-roomTabAvatar,.tk-railSearch,.tk-composerCard,.tk-bubbleUser,.tk-msgAvatar,.tk-seg,.tk-segBtn){box-shadow:none!important;backdrop-filter:none!important}
.bt .tk-main,.bt .tk-rail{border:0!important;border-radius:0!important;min-width:0}
.bt .tk-main{background:var(--paper)!important;flex:1;overflow:hidden}
.bt .tk-rail{background:#142532!important;color:#dce8ef;--tkr-ink:#f1f6f9;--tkr-muted:#99aebd;--tkr-bg:#203645;--dsw-alias-label-primary:#ecf4f8;--dsw-alias-label-secondary:#a2b5c3;--dsw-alias-label-tertiary:#aac0ce;--dsw-alias-state-business-primary:#74e4c4}
.bt .tk-rail:not(.is-collapsed){width:238px!important;flex:0 0 238px!important}
.bt .tk-rail .tk-railHead{padding:24px 18px 19px!important;border:0;background:none}
.bt .tk-rail .tk-railTitle{font:650 23px "Segoe UI",sans-serif;letter-spacing:-.5px;display:flex;align-items:center;gap:10px;color:white}
.bt .tk-rail .tk-railMeta{font-size:12px;color:#a7bac7;padding-top:6px}
.bt .tk-rail :is(.tk-iconBtn,.tk-railSectionAdd){background:#274050!important;color:#d6f3eb!important;border:0!important;border-radius:9px;min-width:30px;min-height:30px}
.bt .tk-rail .tk-railSearch{background:#203542!important;color:#b6c6d2;border:1px solid #304753!important;border-radius:10px!important;margin:0 14px 18px}
.bt .tk-rail .tk-railSearch input{background:transparent!important;color:white!important}
.bt .tk-rail .tk-railSearch input::placeholder{color:#9db1bf}
.bt .tk-rail .tk-railSection{color:#8fa8b8;font-size:12px;letter-spacing:.04em;padding:18px 9px 8px;text-transform:none}
.bt .tk-rail .tk-roomTab{background:transparent!important;border:0!important;border-radius:10px!important;transition:background .16s;padding:10px!important;min-height:60px}
.bt .tk-rail .tk-roomTab:hover{background:#1b3342!important;transform:none!important}
.bt .tk-rail .tk-roomTab[aria-current=true]{background:#294551!important;box-shadow:inset 3px 0 #6fe1bf!important}
.bt .tk-rail .tk-roomTab .tk-roomTabName{color:#edf5fc!important;font-size:14px;font-weight:550}
.bt .tk-rail .tk-roomTab .tk-roomTabSub{color:#adc1ce!important;font-size:12px}
.bt .tk-rail .tk-roomTabAvatar{background:#365262!important;border:0!important;border-radius:11px!important}
.bt .tk-rail .tk-railFoot{border-color:#304654!important;background:transparent!important;padding:12px}
.bt .tk-rail .tk-railAction{background:none!important;color:#bed0db!important;font-size:13px}
.bt .tk-rail .tk-railAction:hover{background:#233d4c!important;color:white!important}
.bt .tk-rail .tk-railAction svg{color:#8fe3cf!important}
.bt .tk-top{background:var(--paper)!important;border:0!important;padding:0 24px!important;min-height:68px!important;height:68px;display:flex!important;gap:16px;align-items:center}
.bt .tk-top .tk-topBrand{position:static!important;transform:none!important;text-align:left!important;order:0;flex:1;min-width:0;align-items:flex-start}
.bt .tk-topTitle{color:var(--ink)!important;font-size:18px!important;font-weight:650!important;text-align:left!important}
.bt .tk-topSub{font-size:12px!important;color:var(--dim)!important;text-align:left!important}
.bt .tk-top .tk-topViews{order:1;position:static!important;transform:none!important;flex:none!important;background:var(--wash)!important;border:0!important;border-radius:10px!important;padding:3px;gap:2px}
.bt .tk-top .tk-topActions{order:2;gap:5px}
.bt .tk-top :is(.tk2-toolBtn,.tk-iconBtn,.tk-segBtn){background:none!important;border:0!important;color:var(--dim)!important;font-size:13px;min-height:32px;border-radius:8px!important;box-shadow:none!important}
.bt .tk-top .tk-segBtn[aria-selected=true]{color:var(--accent)!important;background:var(--paper)!important;box-shadow:0 1px 4px #0b274017!important}
.bt .tk-top .tk2-statusCluster,.bt .tk-foot{display:none!important}
.bt .tk-top .bt-mode{font-size:20px!important}
.bt .bt-tools,.bt .tk4-liveRail{display:flex;flex:none;align-items:center;gap:8px;padding:4px 22px 10px;overflow-x:auto;background:var(--paper)!important;border-bottom:1px solid var(--line);scrollbar-width:thin}
.bt .bt-tool,.bt .bt-inline,.bt .bt-topic,.bt .bt-stop{display:inline-flex;align-items:center;white-space:nowrap;gap:6px;padding:5px 8px;border:0;border-radius:7px;font-size:13px;line-height:20px;background:none;color:var(--dim)}
.bt .bt-tool svg{width:15px;height:15px;flex-shrink:0}
.bt .bt-tool:hover,.bt .bt-topic,.bt .bt-inline:hover{background:var(--pale);color:var(--accent)}
.bt .bt-stop,.bt .bt-error{color:#b43c33;background:#ffe8e5}
.bt .bt-inline{padding:1px 5px;font-size:12px}
.bt .bt-tools .bt-stop{margin-left:auto}
.bt .tk4-liveRail{padding-block:8px}
.bt .tk4-liveChip{max-width:none;display:flex;align-items:center;background:var(--wash);color:var(--ink)}
.bt .tk-feed,.bt .tk-conversation,.bt .tk-convo,.bt .tk-composer,.bt .tk-context,.bt .tk-contextScroll,.bt .tk-contextTools{background:var(--wash)!important;border-color:var(--line)!important}
.bt .tk-feed .tk-card,.bt .tk-settingsSection,.bt .tk-sheet,.bt .tk-sheetHead,.bt .tk-sheetFoot,.bt .tk-sheetBody,.bt .tk-roomDrawer{color:var(--ink)!important;background:var(--paper)!important;border-radius:14px;border-color:var(--line)!important}
.bt .tk-feed .tk-msg{margin-block:6px!important}
.bt .tk-msg .tk-msgMeta{font-size:12px!important;line-height:20px;color:var(--dim)!important;margin-bottom:5px}
.bt .tk-msg .tk-msgWho{font-size:13px!important;color:var(--ink)!important}
.bt .tk-msg .tk-msgAvatar{border:0!important;background:var(--paper)!important;box-shadow:0 0 0 1px var(--line)!important;border-radius:12px!important}
.bt .tk-msg .tk-bubbleUser,.bt .tk-msg .tk-bubbleBot{padding:12px 16px!important;border:1px solid var(--line)!important;line-height:1.78!important;font-size:15px!important;overflow-wrap:anywhere;color:var(--ink)!important;background:var(--paper)!important;border-radius:4px 16px 16px!important;box-shadow:0 1px 2px #17233504!important}
.bt .tk-msg .tk-bubbleUser{background:var(--pale)!important;border-color:transparent!important;border-radius:16px 4px 16px 16px!important}
.bt .tk-msg .tk-bubbleBot p{color:inherit!important}
.bt .tk-msg .tk-bubbleUser::after,.bt .tk-msg .tk-bubbleUser::before{display:none!important}
.bt .tk-composer{border:0!important;padding:4px 24px 20px!important}
.bt .tk-composer .tk-composerCard{padding:12px 14px 9px!important;background:var(--paper)!important;border:1px solid var(--line)!important;border-radius:18px!important;box-shadow:0 5px 18px #132b3d09!important}
.bt .tk-composer .tk-composerCard:focus-within{border-color:#37aa91!important;box-shadow:0 0 0 3px #41c49f15!important}
.bt .tk-composer .tk-composerInput{font-size:15px!important;color:var(--ink)!important;background:none!important;min-height:44px}
.bt .tk-composer .tk-composerBar{gap:8px!important;justify-content:flex-start!important}
.bt .tk-composer .tk-send{margin-left:auto!important;border-radius:11px!important;background:#087961!important;color:white!important;opacity:1!important;box-shadow:none!important}
.bt .tk-composer .tk-send:disabled{background:#859b9a!important}
.bt .tk-composer .tk2-quickChip{border:0!important;background:none!important;color:var(--dim)!important;font-size:12px!important}
.bt .tk-composer .tk2-quickChip:hover{background:var(--pale)!important;color:var(--accent)!important}
.bt .bt-recipient{font-size:12px;color:var(--accent);padding:2px 6px 7px}
.bt .tk-empty{color:var(--dim);gap:10px}
.bt .tk-empty .tk-emptyTitle{font-size:24px!important;font-weight:600;color:var(--ink)!important}
.bt .tk-empty .tk-emptyHint{font-size:14px!important;color:var(--dim)!important;max-width:100%}
.bt .bt-mark{display:flex;align-items:center;justify-content:center;margin:0 0 14px}
.bt .bt-mark i{display:grid;place-items:center;font:normal 28px/1 'Segoe UI Symbol';color:#234065;background:#c6defa;width:54px;height:54px;transform:rotate(-12deg);border:3px solid var(--wash);border-radius:19px}
.bt .bt-mark i:nth-child(2){transform:translateY(-7px);color:#074c40;background:#88e6c7;z-index:1;margin:0 -6px}
.bt .bt-mark i:nth-child(3){transform:rotate(12deg);background:#ffe1a9;color:#865128}
.bt .bt-veil{position:absolute;inset:0;z-index:1000;background:#101f334d;display:flex;justify-content:flex-end}
.bt .bt-drawer{width:min(100%,450px);display:flex;flex-direction:column;min-height:0;box-shadow:-6px 0 30px #071b291a;background:var(--paper);color:var(--ink);animation:bt-in .2s ease-out}
@keyframes bt-in{from{transform:translateX(22px);opacity:.5}}
.bt .bt-drawer header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);padding:20px 22px}
.bt .bt-drawer h2{font-size:20px;margin:3px 0 0}
.bt .bt-scroll{padding:20px 22px;overflow:auto}
.bt .bt-drawer :is(p,small){color:var(--dim);font-size:13px;display:block;margin:0 0 12px}
.bt .bt-drawer .bt-error{color:#b43c33;border-radius:8px;padding:10px}
.bt .bt-drawer article{border-bottom:1px solid var(--line);padding:18px 0;white-space:pre-wrap;overflow-wrap:anywhere}
.bt .bt-drawer article strong{font-size:15px}
.bt .bt-drawer article small{margin:4px 0 8px}
.bt .bt-drawer article p{margin:10px 0}
.bt .bt-weekbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.bt .bt-weekbar>strong{font-size:13px;flex:1;text-align:center;min-width:110px}
.bt .bt-weeksummary{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
.bt .bt-weeksummary span{padding:4px 8px;border:1px solid var(--line);border-radius:999px;background:var(--wash);font-size:12px;color:var(--dim)}
.bt .bt-day{margin-bottom:20px}
.bt .bt-day>h3{font-size:14px;margin:0 0 6px;color:var(--accent)}
.bt .bt-event{display:grid;grid-template-columns:48px minmax(0,1fr);gap:8px;padding:9px 0;border-bottom:1px solid var(--line)}
.bt .bt-event small{margin:0;white-space:nowrap}
.bt .bt-event div{white-space:pre-wrap;overflow-wrap:anywhere}
.bt .bt-actions{display:flex;gap:7px;flex-wrap:wrap;margin:14px 0 8px}
.bt .bt-action{min-height:34px;padding:6px 12px;font-size:13px;font-weight:500;background:var(--wash);color:var(--ink);border:1px solid var(--line);border-radius:9px;white-space:nowrap}
.bt .bt-action.danger{color:#cb554e;margin-left:auto}
.bt .bt-action:hover,.bt .bt-action.selected{color:var(--accent);border-color:var(--accent)}
.bt .bt-action.primary{background:#06785c;color:white;border-color:transparent}
.bt .bt-field{display:flex;flex-direction:column;gap:6px;font-size:13px;margin-bottom:16px}
.bt .bt-field :is(input,textarea,select){border-radius:10px;border:1px solid var(--line);color:var(--ink);background:var(--wash);padding:10px;resize:vertical;font:inherit;line-height:1.6;min-width:0;width:100%}
.bt .bt-nothing{padding:45px 0;text-align:center;color:var(--dim)}
@container(max-width:970px){.bt .tk-top{gap:6px!important;padding-inline:14px!important}.bt .tk-topSub{max-width:210px}.bt .tk-top .tk5-focusBtn{display:none!important}}
@container(max-width:720px){.bt .tk-top{gap:4px!important;height:54px;min-height:54px!important;padding-inline:9px!important}.bt .tk-top .tk-topSub,.bt .tk-top .bt-mode{display:none!important}.bt .tk-top .tk-topTitle{font-size:15px!important}.bt .bt-tools{padding:4px 8px 8px;gap:3px}.bt .bt-tool{font-size:12px;padding:5px 7px}.bt .tk-composer{padding:4px 10px max(10px,env(safe-area-inset-bottom))!important}.bt .tk-composer .tk-composerInput{font-size:16px!important}.bt .tk-empty .tk-emptyTitle{font-size:20px!important}.bt .tk-top .tk-topViews{gap:0}.bt .tk-top .tk-topActions{gap:0}.bt .tk-top .tk-segBtn{font-size:12px!important;padding:4px 7px!important}.bt .bt-action{min-height:38px}.bt .tk-msg .tk-bubbleBot,.bt .tk-msg .tk-bubbleUser{padding:9px 12px!important}}
@media(prefers-reduced-motion:reduce){.bt *{animation:none!important;transition:none!important}}

.bt .tk-main .tk-topBrand{max-width:none!important;flex:1 1 auto!important;width:auto!important}
.bt .tk-topTitle:after,.bt .tk-topTitle:before{display:none!important}
.bt .tk-main .tk-topActions{margin-left:0!important}
.bt .tk-empty .tk2-toolBtn.primary{display:inline-flex!important;flex:none!important;gap:7px;align-items:center;justify-content:center;min-height:38px!important;width:auto!important;max-width:none!important;padding:0 16px!important;color:white!important;background:#07795e!important;box-shadow:none!important;border-radius:10px;font-size:14px;white-space:nowrap}
.bt .tk-members{background:var(--paper)!important;color:var(--ink);padding-block:7px!important;border-color:var(--line)!important}
.bt .tk-member{box-shadow:none!important;border-radius:10px!important;border-color:var(--line)!important;background:var(--wash)!important;color:var(--ink)!important}
.bt .tk-member .tk-memberName{color:var(--ink)!important}
.bt .tk-convo{gap:10px!important;scroll-padding:10px}
.bt .tk-msg .tk-msgMeta{margin-bottom:2px!important}
.bt .tk-msg .tk2-reactions:not(.has){height:0!important;min-height:0!important;margin:0!important;overflow:visible;z-index:2}
.bt .tk-msg .tk2-reactions:not(.has)>button{transform:translateY(7px)}
.bt .tk-msgUser .tk-msgMeta{align-self:flex-end!important;justify-content:flex-end!important;flex-wrap:wrap}
.bt .tk-msg .tk-msgMeta .tk2-msgToolbar{display:none!important}
.bt .tk-msg:is(:hover,:focus-within) .tk-msgMeta .tk2-msgToolbar,.bt.tk-touch .tk-msg .tk-msgMeta .tk2-msgToolbar{display:flex!important}
.bt .tk-msg .tk-msgMeta{flex-wrap:wrap;gap:6px}
.bt .tk-msg .tk-msgMeta .tk2-msgToolbar{max-width:100%;overflow:visible}
.bt .tk-dateSep{position:static!important;backdrop-filter:none!important;background:transparent!important}
.bt .tk-composer .tk-composerCard{width:100%!important;max-width:100%!important;margin-inline:0!important;height:auto!important}
.bt .tk-composer .tk-composerBar{display:flex!important;gap:8px!important;align-items:center!important}
.bt .tk-composer .tk-composerBar>*{margin-inline:0!important}
.bt .tk-composer .tk-composerBar .tk-send{margin-left:auto!important}
.bt .tk-composer .tk-composerBar .tk-targetWrap{margin-right:auto!important}
.bt .tk-composer .tk-composerBar .tk-targetBtn{color:var(--ink)!important;background:var(--wash)!important;border:0!important}
.bt .tk-main .tk-convoBar{background:var(--wash)!important;padding:6px 22px 0}
.bt .tk-main .tk-convoBar input{font-size:13px}
.bt .tk-sysRow{font-size:12px;color:var(--dim);padding:2px 0}
.bt .tk-msg .tk-msgAvatar{flex-shrink:0}
.bt .tk-bubbleBot :is(li,span,p),.bt .tk-bubbleUser span{color:inherit}
.bt .tk2-quickChip svg{width:14px!important;height:14px!important}
.bt .tk-feedMain{min-width:0}
.bt .tk-composerBar .tk4-micBtn{width:34px!important;height:34px!important}
.bt .tk-composerBar .tk4-micBtn svg,.bt .tk-send svg{width:18px!important;height:18px!important}
.bt .tk-top .tk2-toolBtn svg,.bt .tk-top .tk-iconBtn svg{width:17px!important;height:17px!important}
.bt .tk-main .tk-bottomBar{background:var(--paper)!important}
.bt.bt-night :is(.tk-feedMain,.tk-member,.tk-memberBodyBtn,.tk2-msgToolbar,.tk-top,.tk-kanban,.tk-search,.tk-formField,.tk-targetPop,.tk-settingsSection,.tk-formRow,.tk-settingsGrid,.tk-searchTools,.tk-roomDrawer,.tk-targetItem,.tk-sheet,.tk-card,.tk-sheet input,.tk-sheet textarea,.tk-sheet select,.tk-roomEditField input,.tk-roomEditField textarea){background-color:var(--paper)!important;color:var(--ink)!important;border-color:var(--line)!important}
.bt.bt-night :is(.tk-settingsHead,.tk-sheetTitle,.tk2-cardTitle,.tk-cardTitle,.tk-roomTabName,.tk-memberName,.tk2-quickChip,.tk-message,.tk-msgMeta,.tk-composerInput,.tk-label,.tk-taskTitle,.tk-roomTabSub,.tk-emptyTitle){color:var(--ink)!important}
.bt.bt-night :is(.tk-composerInput,.tk-search input)::placeholder{color:var(--dim)!important}
@container(max-width:730px){
 .bt .tk-main .tk-top{display:grid!important;grid-template-columns:auto minmax(0,1fr) auto!important;grid-template-rows:46px 40px!important;height:90px!important;min-height:90px!important;gap:0!important;padding:0 10px 4px!important}
 .bt .tk-main .tk-topBrand{grid-column:2;grid-row:1;height:auto!important;align-self:center;min-width:0}
 .bt .tk-main .tk-top .tk-mobileBack{grid-area:1/1}
 .bt .tk-main .tk-top .tk-topActions{grid-area:1/3;position:static!important;width:auto!important;justify-content:flex-end!important}
 .bt .tk-main .tk-top .tk-topViews{grid-area:2/1/3/4!important;width:100%!important;min-width:0!important;max-width:100%!important;justify-content:space-between;height:38px!important;overflow-x:auto!important;flex-wrap:nowrap!important}
 .bt .tk-top .bt-mode{display:flex!important;align-items:center;justify-content:center}
 .bt .tk-main .tk-top .tk-topViews .tk-segBtn{flex:1 0 auto!important}
 .bt .tk-top .tk-topTitle{min-width:0;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;max-width:100%}
 .bt .bt-tools{justify-content:flex-start;gap:5px;padding:3px 9px 5px;scrollbar-width:none}
 .bt .bt-tools .bt-tool{min-height:34px}
 .bt .tk-msg .tk-msgMeta{font-size:11px!important;gap:4px}
 .bt .tk-msg .tk-msgMeta .tk2-msgToolbar{opacity:1!important}
 .bt .tk-msg .tk-msgBody{min-width:0;max-width:calc(100% - 40px)}
 .bt .tk-msg .tk-msgAvatar{width:30px!important;height:30px!important;flex-basis:30px!important}
 .bt .tk-composer .tk-composerBar{gap:4px!important}
 .bt .tk-composer .tk-composerBar .tk-targetBtn{max-width:118px}
 .bt .tk-composer .tk-composerCard{padding:7px 9px!important}
 .bt .tk-composer .tk-composerInput{min-height:35px!important}
 .bt .tk-composer .tk2-composerTop{flex-wrap:nowrap;overflow:auto;scrollbar-width:none}
 .bt .tk-composer .tk2-quickChip{flex:none}
 .bt .tk-composer .tk-replyStrip{flex-wrap:wrap}
 .bt .tk-composer .tk-replyMain{min-width:70px}
}
@media(max-height:550px){.bt .tk-main .tk-members,.bt .tk-composer .tk2-composerTop{display:none!important}.bt .tk-empty{padding:16px!important}.bt .bt-mark{display:none}}

.bt .bt-brand{display:flex;align-items:center;gap:10px}
.bt .bt-brand .tk-railTitle{display:block}
.bt .tk-composer .bt-recipient{overflow-wrap:anywhere}
.bt .tk-top .tk-topTitle{text-decoration:none!important;border:0!important;background:none!important}
.bt .tk4-liveRail .tk4-liveChip{flex-shrink:0}
.bt .tk-msg .tk-msgMeta .tk2-msgToolbar{position:relative}
.bt .tk-composer .tk2-composerTop{scroll-padding:12px}
.bt .tk-members .tk-member{min-width:100px}
.bt .tk-top .tk-topViews button{cursor:pointer}
.bt .tk-msg .tk-bubbleBot p:only-child{margin:0}
.bt .tk-composer .tk-replyStrip{height:auto;min-height:40px}
.bt .tk-rail.is-collapsed .bt-brand{display:none}
.bt .tk-rail.is-collapsed .tk-roomTab{padding:6px!important}
.bt .tk-rail.is-collapsed .tk-railHead{padding-inline:4px!important}

.bt .tk-roomDrawer .tk-roomTab{display:flex!important;align-items:center;gap:12px;padding:9px 12px!important;min-height:58px;background:transparent;border:0;border-radius:12px!important}
.bt .tk-roomDrawer .tk-roomTab[aria-current=true]{background:var(--pale)!important;box-shadow:none!important}
.bt .tk-roomDrawer .tk-roomTabBody{flex:1;min-width:0}
.bt .tk-roomDrawer .tk-roomTabAvatar,.bt .tk-quote .tk-msgAvatar{width:32px;height:32px;background:#284150!important;color:white!important;border-radius:10px;display:grid;place-items:center}
.bt .tk-roomDrawer .tk4-favStar{margin-left:auto!important;opacity:1;flex:0 0 34px;min-height:34px}
.bt .tk-toastWrap{left:50%!important;right:auto!important;transform:translateX(-50%);max-width:calc(100% - 24px);width:max-content;bottom:18px!important;pointer-events:none}
.bt .tk-toastWrap .tk-toast{color:#fff!important;background:#162e3a!important;box-shadow:0 8px 18px #0e27352b;padding:11px 16px!important;min-height:40px;pointer-events:auto}
.bt .tk-toastWrap .tk-toast.err{background:#922e2d!important}
.bt .tk-flightSvg{display:none!important}
.bt .tk-sysRow{white-space:normal;overflow-wrap:anywhere}
.bt .tk-sysRow time,.bt .tk-sysRow>span:last-child{white-space:nowrap}
.bt .tk4-liveRail{max-width:100%;min-height:44px}
.bt .tk-main :is(.tk2-miniBtn,.tk-iconBtn,.tk2-toolBtn){color:var(--dim)}
.bt .tk-main .tk-empty .primary{color:white!important}
.bt .tk-msgMeta .tk2-msgToolbar button{min-width:23px;min-height:24px;display:inline-flex;align-items:center;justify-content:center}
.bt .tk-msgMeta .tk2-msgToolbar svg{width:14px!important;height:14px!important}
.bt .tk-msg .tk-quote{overflow-wrap:anywhere}
.bt .tk-msg .tk-quote .tk-msgAvatar{display:none}
.bt .tk-composer .tk-composerBar .tk-targetWrap{margin-right:auto!important}
.bt .tk-composer .tk-composerBar .tk-send{margin-left:4px!important}
.bt .tk-composer .tk-composerBar .tk4-micBtn:first-of-type{margin-left:auto!important}
.bt .tk-main .tk2-quickChip{padding-inline:6px!important}
.bt .tk-main .tk2-composerTop{gap:6px!important}
.bt .tk-roomDrawer .tk-roomTab .tk-roomTabName{color:var(--ink)}
.bt .tk-roomDrawer .tk-roomTab .tk-roomTabSub{color:var(--dim)}
@container(max-width:730px){.bt .tk-msg .tk-msgMeta .tk2-msgToolbar{gap:4px;flex-wrap:wrap;max-width:100%;height:auto!important}.bt .tk-msgMeta .tk2-msgToolbar button{min-width:26px;min-height:28px}.bt .tk-msg .tk-msgMeta{height:auto;overflow:visible}.bt .tk2-reactions{max-width:100%}.bt .tk-msg .tk2-reactPop{max-width:80vw;overflow-x:auto}.bt .tk-msg .tk-bubbleBot pre{max-width:100%;overflow-x:auto}}


`
    const AIR_STYLE = `
/* Bot 0.52.3 - conversation layout. Everything stays inside the plugin. */
.tk-root.bt.air {
 --ink:#222538;--dim:#6a7086;--quiet:#84899e;--paper:#fff;--wash:#fafaff;--line:#e9eaf3;--accent:#6559e9;--pale:#eeecff;
 --rail:#f7f8fd;--lift:#fff;--soft:#f1f2f9;--tone:#5248c6;--line2:#dedfec;
 --dsw-alias-bg-layer-1:var(--paper);--dsw-alias-bg-layer-2:var(--paper);
 --dsw-alias-bg-layer-3:var(--wash);--dsw-alias-bg-base:var(--paper);--dsw-alias-line-primary:var(--line);
 --dsw-alias-label-disabled:var(--quiet);--dsw-alias-label-placeholder:var(--quiet);
 --dsw-alias-state-business-primary:var(--accent);--dsw-alias-state-error-primary:#ca4864;
 --dsw-alias-interactive-bg-hover:var(--soft);--dsw-alias-bg-surface:var(--paper);
 --dsw-radius-sm:8px;--dsw-radius-md:12px;--dsw-radius-lg:16px;
 --tk4-accent:var(--accent);--accent-shadow:#6559e922;
 font-family:Inter,"Segoe UI Variable Text","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;
 -webkit-font-smoothing:antialiased;font-size:14px;font-variant-numeric:tabular-nums;letter-spacing:0;line-height:1.6;
 background:var(--paper)!important;
}
.tk-root.bt.air.bt-night{--ink:#eeeffa;--dim:#b2b4c9;--quiet:#979ab2;--paper:#1c1e2c;--wash:#191b29;--rail:#151623;--line:#2a2d40;--line2:#383d54;--lift:#25283c;--soft:#292c40;--accent:#a39aff;--pale:#353254;--tone:#c3baff;--accent-shadow:#07071440}
.air button,.air textarea,.air input,.air select{font-family:inherit}
.air button:not(:disabled){transition:background-color .16s,color .16s,box-shadow .16s}
.air :is(button,input,textarea,select):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.air :is(.air-ic,.air-stack,.air-heading,.air-command,.air-solo,.air-dropdown button,.air-scrim){appearance:none;background:none;border:0;box-shadow:none;color:var(--dim);padding:0;font-size:14px;line-height:1.4;border-radius:10px;display:inline-flex;align-items:center;justify-content:center}
.air button svg{flex:none;vertical-align:middle}
.air :is(.air-ic,.air-moreMsg){width:36px;height:36px;flex:none}
.air .air-ic:hover,.air .air-ic[aria-expanded=true],.air .tk-top .tk-railOpen:hover{background:var(--soft);color:var(--accent)}
.air .prism{width:100%!important;height:100%!important;display:block;flex:none}
.air .air-roomIcon{display:grid;place-items:center;width:100%;height:100%;border-radius:12px;flex:none}
.air .tone-0{background:linear-gradient(140deg,#e1ddff,#d5d2ff);color:#6252cf}
.air .tone-1{background:linear-gradient(140deg,#ffecd8,#ffe2c2);color:#bd6a2a}
.air .tone-2{background:linear-gradient(140deg,#d6f6ee,#b8eee3);color:#218573}
.air .tone-3{background:linear-gradient(140deg,#fbdfee,#f8cce5);color:#c13a7f}
.air .tone-4{background:linear-gradient(140deg,#deefff,#c6e0ff);color:#397acf}
.air .tk-rail{--tkr-ink:var(--ink);--tkr-muted:var(--dim);--tkr-bg:var(--rail);--dsw-alias-label-primary:var(--ink);--dsw-alias-label-secondary:var(--dim);--dsw-alias-label-tertiary:var(--quiet);--dsw-alias-state-business-primary:var(--accent);background:var(--rail)!important;border-right:1px solid var(--line)!important;overflow:hidden}
.air .tk-rail:not(.is-collapsed){width:clamp(242px,21.5cqw,292px)!important;flex:0 0 clamp(242px,21.5cqw,292px)!important}
.air .tk-rail .tk-railHead{padding:0 21px!important;min-height:78px;height:78px;align-items:center!important;background:none!important}
.air .bt-brand{display:flex;gap:11px;align-items:center}
.air .air-logo{width:34px;height:34px;display:grid;place-items:center;color:white;background:linear-gradient(135deg,#8b7cfb,#6051ea);border-radius:12px;box-shadow:0 4px 9px #6959dc29}
.air .bt-brand .tk-railTitle{font-family:inherit;font-size:23px;font-weight:720!important;color:var(--ink)!important;letter-spacing:-.7px}
.air .tk-rail :is(.tk-iconBtn,.tk-railSectionAdd){color:var(--dim)!important;background:none!important;width:33px!important;height:33px!important;display:flex;align-items:center;justify-content:center;box-shadow:none!important}
.air .tk-rail :is(.tk-iconBtn,.tk-railSectionAdd):hover{background:var(--pale)!important;color:var(--accent)!important}
.air .tk-rail .tk-railSearch,.air .tk-roomDrawerSearch{margin:0 16px 16px!important;padding:0 13px!important;background:var(--lift)!important;border:1px solid var(--line)!important;color:var(--quiet)!important;height:40px;gap:9px;border-radius:12px!important;display:flex;align-items:center}
.air .tk-rail .tk-railSearch input,.air .tk-roomDrawerSearch input{background:none!important;border:0!important;color:var(--ink)!important;font-size:13px!important;width:100%}
.air .tk-rail .tk-railSearch input::placeholder,.air .tk-roomDrawerSearch input::placeholder{color:var(--quiet)}
.air .tk-rail .tk-railList{gap:4px;padding:0 12px 8px;min-height:0;flex:1 1 0;overflow:auto}
.air .tk-rail .tk-railSection,.air .air-caption,.air .tk-roomDrawer .tk-railSection{font-size:12px;color:var(--quiet);font-weight:550;letter-spacing:.04em;text-transform:none;padding:14px 12px 6px;display:flex;align-items:center;justify-content:space-between;line-height:20px;min-height:unset}
.air .tk-rail .tk-railSection span+span{font-size:12px;letter-spacing:0;font-weight:450}
.air .tk-rail .tk-roomTab,.air .tk-roomDrawer .tk-roomTab{gap:12px!important;display:flex!important;align-items:center;padding:11px!important;min-height:63px!important;flex:none;border-radius:14px!important;border:0!important;box-shadow:none!important;text-align:left;transform:none!important;background:none!important}
.air .tk-rail .tk-roomTab[aria-current=true],.air .tk-roomDrawer .tk-roomTab[aria-current=true]{background:var(--pale)!important;box-shadow:none!important}
.air .tk-rail .tk-roomTab:not([aria-current=true]):hover,.air .tk-roomDrawer .tk-roomTab:not([aria-current=true]):hover,.air .air-solo:hover,.air .air-shelf button:hover{background:var(--soft)!important;color:var(--ink)!important}
.air .tk-rail .tk-roomTab .tk-roomTabName,.air .tk-roomDrawer .tk-roomTab .tk-roomTabName{font-size:14px!important;line-height:22px!important;color:var(--ink)!important;font-weight:550!important}
.air .tk-rail .tk-roomTab[aria-current=true] .tk-roomTabName,.air .tk-roomDrawer .tk-roomTab[aria-current=true] .tk-roomTabName{color:var(--tone)!important}
.air .tk-rail .tk-roomTab .tk-roomTabSub,.air .tk-roomDrawer .tk-roomTab .tk-roomTabSub{color:var(--dim)!important;font-size:12px!important;line-height:18px;font-weight:400}
.air .tk-rail .tk-roomTab .tk-roomTabAvatar,.air .tk-roomDrawer .tk-roomTab .tk-roomTabAvatar{display:flex!important;align-items:center;justify-content:center;border:0!important;background:transparent!important;width:38px!important;height:38px!important;flex:0 0 38px!important;border-radius:12px!important;box-shadow:none!important}
.air .tk-roomTab .tk-roomTabBody{min-width:0;flex:1}
.air .tk-roomTab .tk2-roomDot{display:none!important}
.air .tk-rail .tk4-favStar{color:var(--accent);margin-left:auto}
.air .air-solo{justify-content:flex-start;display:flex;gap:10px;padding:8px 12px;font-size:13px;margin:1px 0 2px;width:100%}
.air .air-shelf{padding:0 12px 13px;flex:none;display:flex;flex-direction:column}
.air .air-shelf .bt-tool{color:var(--dim);display:flex;justify-content:flex-start;gap:13px;border-radius:10px;padding:11px 12px;font-weight:500;font-size:14px}
.air .air-shelf .bt-tool svg{height:18px;width:18px}
.air .tk-rail .tk-railFoot{flex:none;display:flex!important;flex-direction:row!important;justify-content:space-between;gap:6px;align-items:center!important;border-top:1px solid var(--line2)!important;padding:12px 17px!important;height:auto}
.air .tk-rail .tk-railFoot :is(.tk-railAction,.air-command){flex:none;width:36px;height:36px;color:var(--dim)!important;justify-content:center;display:flex;align-items:center;box-shadow:none!important;padding:0!important}
.air .tk-rail .tk-railFoot :is(.tk-railAction,.air-command):hover{background:var(--pale)!important;color:var(--accent)!important}
.air .tk-rail .tk-railFoot svg{color:inherit!important;width:18px;height:18px}
.air .tk-railFoot button span,.air .tk-rail.is-collapsed :is(.air-caption,.air-shelf span,.air-solo span){display:none!important}
.air .tk-rail.is-collapsed{flex:0 0 74px!important;width:74px!important}
.air .tk-rail.is-collapsed .tk-railFoot{flex-direction:column!important;gap:0}
.air .tk-rail.is-collapsed :is(.air-solo,.tk-roomTab,.bt-tool,.tk-railHead){padding:6px!important;justify-content:center!important}
.air .tk-rail.is-collapsed .tk-roomTab{min-height:52px!important}
.air .tk-rail.is-collapsed .tk-railList{padding:0 7px}
.air .tk-main{position:relative;min-width:0;isolation:isolate}
.air .tk-main .tk-top{flex:none!important;display:flex!important;flex-wrap:nowrap!important;align-items:center!important;gap:14px!important;min-height:78px!important;height:78px!important;background:var(--paper)!important;border-bottom:1px solid var(--line)!important;padding:0 28px!important;overflow:visible!important;position:relative;justify-content:start!important}
.air .air-heading{flex:0 1 auto;text-align:left;min-width:0;max-width:45%;justify-content:flex-start}
.air .air-heading .tk-topBrand{flex:auto!important;position:static!important;height:auto!important;max-width:100%!important;overflow:hidden;gap:2px;justify-content:center}
.air .air-heading .tk-topTitle{display:flex;align-items:center;gap:7px;font-size:18px!important;line-height:26px;font-weight:650!important;letter-spacing:.01em;color:var(--ink)!important}
.air .air-heading .tk-topTitle svg{color:var(--quiet)}
.air .air-heading .tk-topSub{max-width:100%!important;font-size:12px!important;line-height:19px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;display:block!important}
.air .air-stack{flex:none;align-items:center;margin-left:7px}
.air .air-stack span,.air .air-stack em{height:32px;width:32px;display:grid;place-items:center;border:2px solid var(--paper);margin-left:-7px;border-radius:50%;background:var(--soft);font-size:11px;font-style:normal;color:var(--dim)}
.air .air-stack:hover span{transform:translateY(-1px)}
.air .tk-main .tk-top .tk-topViews{margin-left:auto!important;gap:4px!important;display:flex!important;align-items:center;flex-wrap:nowrap;background:var(--soft)!important;flex:none!important;padding:4px!important;border-radius:12px!important;width:auto!important;position:static!important}
.air .tk-top .tk-topViews .tk-segBtn{display:flex;align-items:center;justify-content:center;border-radius:9px!important;min-height:31px!important;font-size:13px!important;padding:4px 15px!important;color:var(--dim)!important;font-weight:500}
.air .tk-top .tk-topViews .tk-segBtn[aria-selected=true]{background:var(--lift)!important;color:var(--tone)!important;font-weight:600}
.air .tk-main .tk-top .tk-topActions{position:static!important;display:flex!important;flex:none!important;align-items:center;gap:3px!important}
.air .tk-main .tk-top .tk-railOpen{order:0;flex:none;background:none!important;align-items:center;justify-content:center;min-height:36px;min-width:36px}
.air .air-scrim{position:absolute;inset:0;z-index:61;width:100%;height:100%;background:transparent}
.air .air-dropdown{position:absolute;z-index:62;right:18px;top:66px;background:var(--lift);border:1px solid var(--line);box-shadow:0 12px 48px #16153d19,0 2px 6px #16153d0a;width:206px;padding:7px;max-height:calc(100% - 78px);overflow:auto;border-radius:16px}
.air .air-dropdown button{display:flex;text-align:left;justify-content:flex-start;gap:12px;min-height:40px;line-height:20px;font-size:14px;padding:9px 12px;width:100%;color:var(--ink)}
.air .air-dropdown button svg{width:18px;height:18px;color:var(--dim)}
.air .air-dropdown button:hover,.air .air-dropdown button:focus-visible{background:var(--pale);color:var(--tone)}
.air .air-mobileTools{display:none}
.air .tk-main .tk-convoBar{display:flex!important;align-items:center;gap:8px;background:var(--paper)!important;padding:8px 22px;border-bottom:1px solid var(--line)}
.air .tk-convoBar .tk2-chatTools{display:flex!important;min-width:0;flex:1}
.air .tk-members{display:flex!important;flex:none;min-height:55px;padding:9px 18px!important;overflow-x:auto}
.air .tk-member .tk-memberAvatar{background:none!important;width:25px!important;height:25px!important}
.air .tk-member .tk-memberAvatarBtn{min-width:26px!important}
.air .tk-member{height:auto!important;min-height:38px!important;width:auto!important;gap:7px;padding:4px 10px!important;flex:none!important}
.air .tk-member .tk2-crown{display:none!important}
.air .tk-member[data-target=true]{background:var(--pale)!important}
.air .tk4-liveRail,.air .bt-tools{width:100%;flex:none;padding:7px 20px;overflow:auto;background:var(--paper)!important}
.air .tk4-liveChip{color:var(--dim);border:1px solid var(--line);border-radius:12px}
.air .tk4-liveChipAvatar{background:none!important}
.air .bt-stop{background:#fff1ef;color:#b33838}
.air .bt-topic,.air .bt-inline{color:var(--tone);font-size:12px;flex:none}
.air .bt-recipient{color:var(--tone)}
.air .bt-action.primary{background:var(--accent);color:white}
.air .bt-drawer .bt-field :is(input,select,textarea){background:var(--soft);padding:11px 13px}
.air .bt-drawer .bt-field{font-size:14px}
.air .bt-drawer{border-radius:20px 0 0 20px}
.air .bt-drawer header{padding:24px}
.air .bt-drawer .bt-action{min-height:38px;border-radius:11px}
.air .tk-main .tk-feed,.air .tk-main .tk-feedMain,.air .tk-main .tk-convo,.air .tk-main .tk-composer{background:transparent!important}
.air .tk-main .tk-work{background:linear-gradient(180deg,var(--paper),var(--wash) 95%);min-height:0}
.air .tk-feedMain{container-type:inline-size;--gutter:clamp(25px,5cqw,68px)}
.air .tk-feedMain .tk-convo{position:relative;padding:22px max(var(--gutter),calc((100% - 860px)/2)) 18px!important;gap:16px!important;min-height:0;overscroll-behavior:contain}
.air .tk-convo .tk-msg{margin:0!important;padding:0!important;gap:11px;overflow:visible;flex:none;max-width:88%!important;min-width:0}
.air .tk-convo .tk-msgBot{align-items:flex-start!important}
.air .tk-convo .tk-msg .tk-msgAvatar{width:38px!important;height:38px!important;flex:0 0 38px!important;background:none!important;box-shadow:none!important;border-radius:50%!important;align-self:flex-start;margin-top:1px!important}
.air .tk-convo .tk-msgBody,.air .tk-convo .tk-msgUser{gap:4px!important;min-width:0;position:relative}
.air .tk-convo .tk-msg .tk-msgMeta{position:relative;display:flex!important;align-items:center;min-height:21px;line-height:20px;font-size:12px!important;gap:9px;flex-wrap:nowrap;color:var(--quiet)!important;padding:0!important;margin:0!important;max-width:100%}
.air .tk-convo .tk-msg .tk-msgMeta .tk-msgWho{font-size:14px!important;color:var(--ink)!important;font-weight:600}
.air .tk-convo .tk-msg .tk-msgMeta .tk-msgWho:after{display:none}
.air .tk-msgMeta .tk2-delivery.sent{font-size:12px;color:var(--dim);white-space:nowrap}
.air .tk-msgMeta .tk2-delivery.sent svg{color:var(--accent);width:14px;height:14px}
.air .tk-msg .tk-msgMeta .bt-inline{font-size:12px;color:var(--dim);padding:1px 5px;min-height:20px;opacity:0}
.air .tk-msg:is(:hover,:focus-within) .tk-msgMeta .bt-inline{opacity:1}
.air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar{display:flex!important;pointer-events:auto;gap:2px;overflow:visible;margin:0!important;position:relative;background:none!important;box-shadow:none!important;border:0!important}
.air .tk-convo .tk-msgUser .tk-msgMeta .tk2-msgToolbar,.air .tk-convo .tk-msgUser .tk-msgMeta .bt-inline{order:-1}
.air .tk-convo .tk-msgUser .tk-msgMeta .tk2-msgToolbar{order:-2}
.air .tk-msg .tk-msgMeta .tk2-msgToolbar button{padding:0!important;min-height:24px;min-width:24px;align-items:center;justify-content:center;color:var(--dim)!important;border-radius:6px}
.air .tk-msg .tk-msgMeta .tk2-msgToolbar button:hover{background:var(--pale);color:var(--tone)!important}
.air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar button.air-moreMsg{display:none!important}
.air .tk-convo .tk-msg .tk-bubbleUser,.air .tk-convo .tk-msg .tk-bubbleBot{font-family:inherit;font-size:15px!important;line-height:1.8!important;letter-spacing:.01em;min-height:0!important;overflow-wrap:anywhere;max-width:100%;padding:11px 17px!important;margin:0!important}
.air .tk-convo .tk-msg .tk-bubbleBot{background:var(--lift)!important;border-radius:6px 18px 18px 18px!important;border:1px solid var(--line)!important;box-shadow:0 2px 5px #31356905!important}
.air .tk-convo .tk-msg .tk-bubbleUser{background:linear-gradient(115deg,#7366f0,#6153e4)!important;color:#fff!important;border:0!important;box-shadow:0 4px 12px #5548d41a!important;border-radius:18px 6px 18px 18px!important;align-self:flex-end}
.air .tk-msg .tk-bubbleUser *{color:inherit!important}
.air .tk-convo .tk-msg .tk2-reactions:not(.has){display:none}
.air .tk-convo .tk-msg:is(:hover,:focus-within) .tk2-reactions:not(.has){display:flex;position:absolute;bottom:1px;right:-22px}
.air .tk-convo .tk-msgUser:is(:hover,:focus-within) .tk2-reactions:not(.has){left:-24px;right:auto}
.air .tk-sysRow{padding:0!important;margin:1px auto!important;color:var(--dim)!important;max-width:90%;font-size:12px;line-height:18px}
.air .tk-convo .tk-dateSep{height:20px;margin:0!important;position:static!important;font-size:12px}
.air .tk-convo .tk-dateSep span{color:var(--quiet)!important;background:transparent!important;font-weight:400}
.air .tk-convo .tk-dateSep:before,.air .tk-convo .tk-dateSep:after{background:var(--line)!important}
.air .tk-main .tk-composer{position:relative;padding:12px max(var(--gutter),calc((100% - 860px)/2)) 26px!important}
.air .tk-main .tk-composer .tk-composerCard{background:var(--lift)!important;padding:12px 14px 11px!important;box-shadow:0 8px 28px #21234c09,0 2px 5px #21234c04!important;border:1px solid var(--line2)!important;border-radius:21px!important;gap:5px!important}
.air .tk-main .tk-composer .tk-composerCard:focus-within{border-color:var(--accent)!important;box-shadow:0 0 0 3px var(--accent-shadow)!important}
.air .tk-main .tk-composer .tk-composerInput{font:15px/1.65 inherit;padding:6px 6px!important;color:var(--ink)!important;min-height:46px!important;outline:0!important}
.air .tk-composer .tk-composerInput::placeholder{color:var(--quiet)!important;font-size:15px}
.air .tk-main .tk-composer .tk-composerBar{gap:5px!important;display:flex!important;align-items:center!important;min-height:39px;justify-content:flex-start!important;margin:0!important}
.air .tk-main .tk-composer .tk-composerBar .tk-targetBtn{padding:7px 11px!important;border-radius:11px!important;height:35px!important;gap:7px;display:flex;align-items:center;background:var(--soft)!important;color:var(--dim)!important;font-weight:500;font-size:13px!important}
.air .tk-main .tk-composer .tk-targetBtn svg{width:16px!important;height:16px!important;color:var(--accent)}
.air .tk-main .tk-composer .tk-composerBar .tk4-micBtn{margin:0!important;background:none!important;border:none!important;width:36px!important;height:36px!important;justify-content:center;color:var(--dim)!important;display:flex;align-items:center}
.air .tk-main .tk-composer .tk-composerBar .tk4-micBtn:hover{background:var(--pale)!important;color:var(--tone)!important}
.air .tk-main .tk-composer .tk-composerBar .tk-send{height:39px!important;width:39px!important;margin-left:6px!important;color:white!important;border-radius:13px!important;background:linear-gradient(120deg,#8476ff,#5949de)!important;box-shadow:0 3px 8px #6559da2b!important}
.air .tk-main .tk-composer .tk-composerBar .tk-send:disabled{background:var(--soft)!important;color:var(--quiet)!important;box-shadow:none!important;cursor:default}
.air .tk-main .tk-composer .tk-composerBar .tk-send svg{width:21px!important;height:21px!important}
.air .tk-composer .air-scrim{position:fixed}
.air .tk-msgAvatar .prism,.air .tk-targetBtn .prism{width:100%!important;height:100%!important}
.air .tk-convo .tk-empty{align-items:center;justify-content:center;text-align:center;gap:10px!important;margin:auto 0!important;padding:22px 0!important;min-height:0;flex:1}
.air .tk-empty .tk-emptyTitle{font-size:26px!important;letter-spacing:-.025em;font-weight:650!important;line-height:1.4}
.air .tk-empty .tk-emptyHint{line-height:1.6;color:var(--dim)!important}
.air .tk-main .tk-empty .tk2-toolBtn.primary{margin-top:12px;background:var(--pale)!important;color:var(--tone)!important;font-weight:550;min-height:39px!important;border:none!important;border-radius:12px!important}

.air .air-heading .tk-topTitle span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.air .tk-top .air-return,.air .air-mobileNav{display:none}
.air .tk-main .tk-feed{min-height:0!important;grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(0,1fr)!important}
.air .tk-main .tk-feedMain{padding:0!important}
.air[data-view=overview] .tk-main .tk-feedMain{display:none!important}
.air[data-view=overview] .tk-main .tk-context{display:flex!important;grid-column:1!important;width:100%!important;max-width:none!important;height:100%!important;min-height:0;overflow:hidden;flex-direction:column;border:none!important;padding:20px!important}
.air[data-view=overview] .tk-main .tk-contextScroll{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr))!important;align-content:start;align-items:start;gap:16px;overflow:auto;flex:1;min-height:0}
.air .tk-main .tk-contextScroll>.tk-card{min-width:0;width:100%!important;padding:18px!important;border:1px solid var(--line)!important;border-radius:16px!important;overflow-wrap:anywhere}
.air .tk-main .tk-contextTools{display:none!important}
.air .tk-main .tk-context .tk-cardTitle{font-size:15px;color:var(--ink)}
.air .tk-main .tk-contextFoot{background:none!important;color:var(--dim)}
.air .tk-rail.is-collapsed .tk-railSection{display:none!important}
.air .tk-rail.is-collapsed .tk-railFoot :is(button:first-child,button:nth-child(2)){display:none!important}
.air .tk-rail.is-collapsed .air-shelf{padding:0 9px}
.air .tk-rail.is-collapsed .tk-railHead{min-height:55px;height:55px}
.air .air-shelf button svg{color:var(--dim)}
.air .tk-convo .tk-msg .tk-msgAvatar .prism{height:100%!important;width:100%!important}
.air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar:focus-within{opacity:1!important}
.air .tk-top .tk-topViews .tk-segBtn.tk5-overviewTab{display:flex!important}
.air .tk-top .tk-railOpen{display:none!important}
.air .tk-top .air-heading .tk-topTitle{background:none!important;border:0!important;text-decoration:none!important}
.air .tk-top .tk-topTitle:after,.air .tk-top .tk-topTitle:before{content:none!important}
.air .tk-composer .tk-composerCard .tk-targetBtn:focus-visible{outline-color:var(--accent)}
.air .tk-convo .tk-msgUser .tk-msgMeta .tk2-msgToolbar{justify-content:flex-end}
.air .tk-convo .tk-msg .tk2-msgToolbar button{display:flex!important}
.air .tk-convo .tk-msg .tk2-msgToolbar button:hover,.air .tk-convo .tk-msg .tk2-msgToolbar button:focus-visible{opacity:1!important}
.air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar{opacity:0!important}
.air .tk-convo .tk-msg:is(:hover,:focus-within) .tk-msgMeta .tk2-msgToolbar{opacity:1!important}
.air .tk-roomDrawerList{display:flex;flex-direction:column;gap:5px;padding:0 12px}
.air .tk-roomDrawer .tk-roomTab{width:100%}
.air .tk-roomDrawer .tk-roomTab .tk4-favStar{display:grid;place-items:center;color:var(--accent);margin-left:auto}
.air .tk-railSectionAdd svg{width:16px!important;height:16px!important}
.air .tk-main .tk-composer .tk-targetBtn .tk-avatarSm{background:none!important}
.air .tk2-membersTools{display:flex!important;align-items:center;flex:none;background:var(--paper);min-height:38px!important;padding:4px 15px!important}
.air .tk-main .tk-members{overflow:auto!important;max-height:160px!important}
.air .tk-member .tk-memberBodyBtn{white-space:nowrap}
.air .tk-main .tk-kanban{background:var(--wash)!important;min-width:0}
.air .air-dropdown .air-mobileNav,.air .air-dropdown .air-mobileTools{border-bottom:1px solid var(--line);padding-bottom:6px;margin-bottom:5px}
.air .tk-toastWrap{bottom:12px!important;z-index:1600}
.air .tk-main .tk-msg .tk2-reactions button{min-width:24px;height:24px}
.air .tk-main .tk-msg .tk2-reactions .tk2-reactPop{z-index:5;background:var(--lift);border:1px solid var(--line)}
.air .tk-main .tk-msgBot .tk2-reactions .tk2-reactPop{left:auto!important;right:0!important}
.air .tk-main .tk-msgUser .tk2-reactions .tk2-reactPop{left:0!important;right:auto!important}
@container(max-width:1100px){
 .air .tk-main .tk-top{padding:0 19px!important;gap:9px!important}
 .air .air-stack{display:none}
 .air .tk-main .tk-top .tk-topViews .tk-segBtn{padding:4px 10px!important}
 .air .tk-main .tk-top .tk-topActions{gap:0!important}
 .air .tk-rail:not(.is-collapsed){flex-basis:222px!important;width:222px!important}
 .air .tk-main .air-heading{max-width:39%}
}
@container(max-width:880px){
 .air .tk-rail{display:none!important}
 .air .tk-main .tk-top .tk-railOpen{display:flex!important}
 .air .air-dropdown .air-mobileTools{display:block!important}
 .air .tk-main .tk-top{height:66px!important;min-height:66px!important;padding:0 13px!important}
 .air .tk-main .tk-top .tk-topBrand{width:100%!important}
 .air .tk-main .tk-top .tk-topViews{max-width:none!important}
 .air .tk-main .tk-roomDrawer{display:flex;position:absolute!important;top:0;bottom:0;left:0;z-index:94;width:min(86%,310px);visibility:hidden;transform:translateX(-100%);transition:transform .2s ease;flex-direction:column;padding:12px 0;border-radius:0 18px 18px 0}
 .air .tk-main .tk-roomDrawer.is-open{visibility:visible;transform:none}
 .air .tk-main .tk-roomBackdrop.is-open{display:block;position:absolute;inset:0;background:#17183147;z-index:93;visibility:visible;opacity:1;width:100%;height:100%;pointer-events:auto}
 .air .tk-main .tk-roomDrawerHead{display:flex;justify-content:space-between;align-items:center;padding:12px 18px}
 .air .tk-main .tk-roomDrawerHead .tk-roomDrawerTitle{font-size:19px;font-weight:650}
 .air .tk-main .tk-roomDrawerHead .tk-roomDrawerSub{font-size:12px;color:var(--dim)}
 .air .tk-main .tk-roomDrawerList{overflow:auto;min-height:0}
 .air .tk-main .tk-roomDrawer .tk-railSectionAdd{padding:6px;border:none;background:none;color:var(--dim)}
}
@container(max-width:660px){
 .air .tk-main .tk-top .tk-topViews,.air .air-files{display:none!important}
 .air .air-dropdown .air-mobileNav{display:block!important}
 .air .tk-top .air-return{display:inline-flex;align-items:center;justify-content:center;min-width:72px;min-height:36px;border:0;border-radius:10px;font-size:13px;background:var(--pale);color:var(--tone)}
 .air .tk-main .tk-top{height:60px!important;min-height:60px!important;display:flex!important;padding:0 9px!important;align-items:center!important;gap:6px!important}
 .air .tk-main .tk-top .air-heading{max-width:none;flex:1;min-width:0;justify-content:flex-start}
 .air .tk-main .tk-top .air-heading .tk-topSub{display:none!important}
 .air .tk-main .tk-top .air-heading .tk-topTitle{font-size:16px!important;text-align:left!important;max-width:100%!important}
 .air .tk-main .tk-top .tk-topActions .air-ic{width:38px;height:38px}
 .air .tk-main .tk-top .tk-railOpen{height:38px!important;width:38px!important;min-width:38px!important}
 .air .tk-main .tk-top .tk-topActions{max-width:none!important;flex:none!important;justify-content:flex-end!important}
 .air .air-dropdown{top:53px;right:10px;max-height:calc(100% - 64px)}
 .air .tk-main .tk-convoBar{padding:4px 10px}
 .air .tk-main .tk-convoBar .tk2-searchWrap{display:flex!important}
 .air .tk-main .tk-context{padding:12px!important}
 .air .tk-main .tk-members{flex-wrap:nowrap!important;overflow-x:auto!important;min-height:54px!important;padding:6px 11px!important}
 .air .tk-main .tk-members .tk-member{flex-shrink:0!important}
 .air .tk-main .tk2-membersTools .tk2-targetHint{display:none}
 .air .bt-drawer{border-radius:0}
}
@container(max-width:720px){
 .air .tk-feedMain .tk-convo{padding:16px 18px!important;gap:18px!important}
 .air .tk-main .tk-composer{padding:8px 12px max(12px,env(safe-area-inset-bottom))!important}
 .air .tk-main .tk-composer .tk-composerCard{border-radius:18px!important;padding:7px 9px 8px!important}
 .air .tk-main .tk-composer .tk-composerInput{font-size:16px!important;min-height:40px!important}
 .air .tk-main .tk-composer .tk-composerBar{gap:2px!important;flex-wrap:nowrap!important}
 .air .tk-main .tk-composer .tk-composerBar .tk-send{height:36px!important;width:36px!important;margin-left:3px!important}
 .air .tk-main .tk-composer .tk-composerBar .tk-targetBtn{font-size:12px!important;max-width:125px;min-width:0;padding:7px 9px!important}
 .air .tk-main .tk-composer .tk-composerBar .tk-targetWrap{min-width:0!important;margin-right:0!important;flex:0 1 auto!important}
 .air .tk-main .tk-composer .tk-composerBar .tk-targetBtn span{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
 .air .tk-main .tk-convo .tk-msg{max-width:96%!important;gap:8px!important}
 .air .tk-main .tk-convo .tk-msg .tk-msgAvatar{height:32px!important;width:32px!important;flex-basis:32px!important}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta{gap:6px!important;font-size:12px!important;flex-wrap:wrap!important;overflow:visible;line-height:20px;min-height:24px}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk-msgWho{font-size:13px!important}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .bt-inline{opacity:1;color:var(--quiet);font-size:11px}
 .air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar{display:flex!important;visibility:visible;opacity:1!important;pointer-events:auto;position:relative;gap:4px;height:auto;min-height:24px}
 .air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar button.air-moreMsg{display:flex!important;width:27px;min-height:24px}
 .air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar:not(.expanded) button:not(.air-moreMsg){display:none!important}
 .air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar.expanded{flex-wrap:wrap;justify-content:flex-start;border-radius:10px;background:var(--lift)!important;padding:6px;flex-basis:100%;order:5;box-shadow:0 0 0 1px var(--line)!important}
 .air .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar.expanded button{width:32px;height:32px}
 .air .tk-main .tk-convo .tk-msg .tk-bubbleUser,.air .tk-main .tk-convo .tk-msg .tk-bubbleBot{padding:10px 14px!important;font-size:15px!important;line-height:1.7!important}
 .air .tk-convo .tk-empty .tk-emptyTitle{font-size:22px!important}
 .air .tk-convo .tk-empty .tk-emptyHint{font-size:13px!important}
 .air .tk-main .tk-convo .tk-msg .tk2-reactions:not(.has){display:none!important}
 .air .tk-main .tk-convo .tk-msg:has(.expanded) .tk2-reactions:not(.has){display:flex!important;position:static;margin-top:6px!important;min-height:26px!important}
 .air .tk-convo .tk-empty{margin-block:auto!important;min-height:285px;flex:1}
 .air .tk-main .tk2-charRing{display:none}
}
@media(max-height:595px){
 .air .air-shelf{padding-bottom:3px}
 .air .air-shelf .bt-tool{padding-block:5px}
 .air .tk-main .tk-top{min-height:52px!important;height:52px!important}

 .air .tk-main .tk-convo .tk-empty{min-height:150px!important;padding:4px!important}
 .air .tk-rail .tk-railHead{min-height:48px;height:48px}
 .air .tk-main .tk-composer .tk-composerInput{min-height:32px!important}
 .air .tk-main .tk-composer{padding-block:6px!important}
}


.air .tk-convo .tk-msgMeta .tk2-delivery.sent span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:145px}
.air .tk-convo .tk-msgMeta .tk2-delivery.sent{display:inline-flex;align-items:center;gap:5px}
.air .tk-convo .tk-msg .tk-msgMeta .tk-msgWho{max-width:220px;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.air .tk-convo .tk-msgUser .tk-msgMeta .tk-msgWho.tk-srOnly{display:none!important}
.air .tk-main .tk-top .air-stack{display:flex!important}
.air .tk-main .tk-top .air-heading .tk-topTitle{padding:0!important;border:0!important;max-width:100%}

.air .tk-rail .tk-roomTab .tk-roomTabAvatar .prism,.air .tk-member .prism{width:100%!important;height:100%!important}
.air .tk-main .tk-convo .tk-empty .tk2-toolBtn.primary{display:inline-flex!important;align-items:center;justify-content:center;padding:0 16px!important}
.air .tk-main .tk-msgMeta .tk2-msgToolbar button{min-height:24px!important}
.air .tk-main .tk-convo .tk-bubbleBot pre{overflow:auto;max-width:100%;white-space:pre}
.air .tk-main .tk-convo .tk-bubbleBot table{display:block;overflow:auto;max-width:100%}
.air .tk-main .tk-composer .tk-composerBar .tk4-micBtn.is-on{background:#fee3e8!important;color:#b4345a!important}
.air .tk-main .tk-targetBtn .tk-avatarSm{width:20px!important;height:20px!important;min-width:20px}
.air .air-mainMenu .air-handle{display:none}
.air .tk-main .tk-top .air-heading .tk-topSub{color:var(--dim)!important}
.air .tk-rail .tk-railFoot .air-command{font-size:0}
.air .tk-rail .tk-railList,.air .tk-convo,.air .tk-roomDrawerList{scrollbar-color:var(--line2) transparent;scrollbar-width:thin}
.air .tk-roomTab .tk-roomTabAvatar:after,.air .tk-roomTab .tk-roomTabAvatar:before{content:none!important}
.air .tk-main .tk-top .tk-topActions .air-ic{color:var(--dim);flex:none}
.air .tk-main .tk-top .tk-topActions .air-ic:hover{color:var(--accent)}
.air .tk-convo .tk-msgUser .tk-msgMeta{min-width:0}
.air .tk-convo .tk-msgMeta .tk2-msgToolbar button:disabled{opacity:.45}
@container(max-width:1100px){.air .tk-main .tk-top .air-stack{display:none!important}}
@container(max-width:660px){
 .air .tk-main .tk-top .air-stack{display:flex!important}
 .air .tk-main .tk-top .air-stack span{width:28px;height:28px}
 .air .tk-main .air-dismiss{background:#1e1c3733;border-radius:0}
 .air .tk-main .air-mainMenu{border:0;top:auto;bottom:0;right:0;left:0;width:100%;max-height:calc(100% - 45px);border-radius:23px 23px 0 0;padding:10px 16px max(20px,env(safe-area-inset-bottom));box-shadow:0 -6px 28px #28224b0c}
 .air .air-mainMenu .air-handle{display:block;background:var(--line2);width:38px;height:4px;border-radius:50px;margin:0 auto 15px}
 .air .tk-main .air-mainMenu .air-mobileNav{display:flex!important;gap:8px;justify-content:center;border:0;margin-bottom:10px}
 .air .tk-main .air-mainMenu .air-mobileNav:has(> button:only-child){display:none!important}
 .air .tk-main .air-mainMenu .air-mobileNav button{flex-direction:column;background:var(--soft);color:var(--tone);padding:14px 0;gap:7px;font-size:13px;border-radius:14px}
 .air .tk-main .air-mainMenu .air-mobileNav svg{color:var(--accent);width:21px;height:21px}
 .air .tk-main .air-mainMenu .air-mobileTools{padding-bottom:9px;margin-bottom:9px}
 .air .tk-main .air-mainMenu button{min-height:44px;font-size:15px;gap:13px}
 .air .tk-main .tk-composer .tk-composerInput{padding-block:5px!important}
 .air .tk-main .tk-convo .tk-msg .tk-bubbleUser,.air .tk-main .tk-convo .tk-msg .tk-bubbleBot{border-radius:16px!important}
 .air .tk-main .tk-convo .tk-msg .tk-bubbleUser{border-top-right-radius:5px!important}
 .air .tk-main .tk-convo .tk-msg .tk-bubbleBot{border-top-left-radius:5px!important}
}
@container(max-width:720px){
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta:not(:has(.expanded)) .bt-inline{display:none}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk-msgWho{max-width:130px}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk2-delivery.sent span{max-width:110px}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar.expanded{padding:4px;background:var(--lift)!important;gap:2px}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar .air-moreMsg{color:var(--quiet)!important}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar.expanded button{width:32px;height:34px}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar.expanded button svg{width:16px!important;height:16px!important}
 .air .tk-main .tk-convo .tk-msg:has(.expanded) .tk2-reactions:not(.has){height:28px!important;min-width:28px}
 .air .tk-main .tk-convo .tk-msg:has(.expanded) .tk2-reactions button{transform:none}
 .air .tk-main .tk-context .tk-contextScroll{grid-template-columns:minmax(0,1fr)!important}
}
@container(max-width:365px){
 .air .tk-main .tk-top .air-stack{display:none!important}
 .air .tk-main .tk-top .tk-topActions .air-ic{width:34px}
 .air .tk-main .tk-composer .tk-composerBar .tk4-micBtn{width:32px!important}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk-msgWho{max-width:94px}
}


.air .tk-convo:has(.tk-empty) .tk-anchor{display:none!important}
.air .tk-main .tk-convo:has(.tk-empty){justify-content:center!important}
.air .tk-main .tk-convo .tk-empty{height:auto!important;max-height:none!important;flex:0 1 auto!important}
.air .tk-roomDrawer .tk-roomTab{max-width:100%!important;width:100%!important}
.air .tk-roomDrawer .tk-roomTab:after,.air .tk-roomDrawer .tk-roomTab:before{display:none!important}
.air .tk-main .tk-convo .tk-bubbleBot :is(p,li),.air .tk-main .tk-convo .tk-bubbleUser{text-wrap:pretty}
.air .tk-main .tk-top .air-heading .tk-topTitle span{letter-spacing:0}
.air .tk-main .tk-top .tk-topViews{min-width:0!important}
.air .tk-main .tk-top .tk-topViews .tk-segBtn{white-space:nowrap}
.air .tk-main .tk-member .tk-memberAvatarBtn{display:flex!important;align-items:center;justify-content:center}
.air .tk-main .tk-composer .tk-targetWrap{position:relative}
.air .tk-main .tk-feed .tk-msgBot .tk-msgBody{min-width:0}
.air .tk-main .tk-convo .tk-msgBot .tk-bubbleBot{max-width:100%;min-width:0}
.air .tk-main .tk-convo .tk-msgBot .tk-bubbleBot a{overflow-wrap:anywhere;color:var(--tone)!important}
.air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk-msgWho{line-height:21px!important}
.air .tk-convo .tk-msgMeta .tk2-delivery.sent span:before{content:"发给 ";font-weight:400}
.air .air-shelf{max-height:34%;overflow:auto}
.air .tk-main .air-heading:focus-visible{outline-offset:3px}
.air .tk-main .tk-convo .tk-empty .tk-emptyHint{max-width:100%;margin-bottom:1px}
.air .tk-main .tk-top .tk-topViews .tk-segBtn:not([aria-selected=true]):hover{color:var(--accent)!important}
@container(max-width:720px){
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk-msgWho{white-space:nowrap!important;overflow:hidden;max-width:110px}
 .air .tk-convo .tk-msgMeta .tk2-delivery.sent span:before{content:"发给 "}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk2-delivery.sent span{max-width:120px}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta{justify-content:flex-start}
 .air .tk-main .tk-convo .tk-msgUser .tk-msgMeta{justify-content:flex-end}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar.expanded{min-width:0;flex-shrink:1;overflow:visible;justify-content:flex-start}
 .air .tk-main .tk-convo .tk-msg .tk-msgMeta .tk2-msgToolbar.expanded button{min-width:30px}
}
@container(max-width:380px){.air .tk-main .tk-top .air-stack{display:none!important}}


.tk-root.bt.air{--paper:#fff;--wash:#fff;--ink:#191a1c;--dim:#636567;--quiet:#787a7c;--line:#ececed;--line2:#dededf;--lift:#fff;--rail:#f8f8f8;--soft:#f2f2f2;--pale:#eaeaea;--tone:#151517;--accent:#18191b;--accent-shadow:#00000009}
.tk-root.bt.air.bt-night{--paper:#111213;--wash:#111213;--rail:#191a1b;--lift:#1b1c1e;--ink:#f3f3f3;--dim:#b6b7b9;--quiet:#9a9b9c;--line:#292a2b;--line2:#393a3c;--soft:#252628;--pale:#303133;--tone:#fafafa;--accent:#e1e2e3;--accent-shadow:#0002}
.air .prism{width:100%!important;height:100%!important;display:block;flex:none;overflow:visible}

.air .prism-hero{width:clamp(106px,19vh,164px);aspect-ratio:1;flex:none;margin:0 auto 12px;color:var(--ink)}
.air .air-logo{width:36px;height:36px;color:var(--ink);box-shadow:none;background:none;border-radius:0}
.air .air-logo .prism{transform:scale(1.14)}
.air .tk-main .tk-convo .tk-msg .tk-bubbleBot{padding:1px 0 3px!important;background:transparent!important;box-shadow:none!important;border:0!important;border-radius:0!important;color:var(--ink)!important;font-size:16px!important}
.air .tk-main .tk-convo .tk-msg .tk-bubbleUser{background:var(--soft)!important;box-shadow:none!important;border-radius:21px!important;color:var(--ink)!important;padding:11px 18px!important;font-size:16px!important}
.air .tk-main .tk-convo .tk-msg .tk-msgWho{font-size:15px!important;letter-spacing:0;font-weight:600!important}
.air .tk-main .tk-convo .tk-msgBot .tk-msgAvatar{margin-top:0!important;overflow:visible!important}
.air .tk-main .tk-convo .tk-msgBot{gap:14px!important}
.air .tk-main .tk-convo .tk-msgBot .tk-msgBody{gap:5px!important}
.air .tk-main .tk-composer .tk-composerCard{border:1px solid var(--line2)!important;box-shadow:0 2px 6px #00000008,0 8px 25px #00000005!important;border-radius:26px!important}
.air .tk-main .tk-composer .tk-composerCard:focus-within{border-color:var(--quiet)!important;box-shadow:0 2px 10px #0000000a!important}
.air .tk-main .tk-composer .tk-composerBar .tk-send{background:var(--ink)!important;color:var(--paper)!important;box-shadow:none!important;border-radius:50%!important}
.air .tk-main .tk-composer .tk-composerBar .tk-send:disabled{background:var(--line2)!important;color:var(--paper)!important}
.air .tk-main .tk-composer .tk-composerBar .tk-targetBtn{border-radius:25px!important;background:transparent!important;border:1px solid var(--line2)!important;color:var(--ink)!important}
.air .tk-main .tk-top .tk-topViews{border-radius:26px!important;padding:3px!important;background:var(--soft)!important}
.air .tk-main .tk-top .tk-topViews .tk-segBtn{border-radius:24px!important}
.air .tk-main .tk-top .tk-topViews .tk-segBtn[aria-selected=true]{box-shadow:0 1px 4px #0001!important;background:var(--lift)!important;color:var(--ink)!important}
.air .tk-rail .tk-railSearch{border-radius:22px!important;background:transparent!important;border-color:var(--line2)!important}
.air .tk-roomTab .air-roomIcon{background:var(--paper)!important;border-radius:50%!important;box-shadow:inset 0 0 0 1px var(--line);color:var(--ink)!important}
.air .tk-main .tk-top .air-stack>span{background:var(--paper);margin-left:-5px}
.air .tk-rail .tk-roomTab,.air .tk-roomDrawer .tk-roomTab{border-radius:13px!important}
.air .tk-main .tk-convo .tk-empty .tk2-toolBtn.primary{background:var(--paper)!important;border:1px solid var(--line2)!important;border-radius:22px!important}
.air .tk-main .tk-convo .tk-empty .tk2-toolBtn.primary:hover{background:var(--soft)!important}
.air .tk-main .tk-empty .tk-emptyTitle{font-weight:550!important;letter-spacing:-.04em}
.air.bt-night .bt-action.primary{color:var(--paper)}

@container(max-width:720px){.air .tk-main .tk-convo .tk-msgBot{gap:10px!important}.air .tk-main .tk-convo .tk-msg .tk-bubbleBot,.air .tk-main .tk-convo .tk-msg .tk-bubbleUser{font-size:15px!important}.air .tk-main .tk-composer .tk-composerCard{border-radius:21px!important}}
@media(max-height:560px){.air .prism-hero{display:none}}
.tk-root.bt.air{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei UI","Segoe UI",sans-serif;--ink:#1d1d1f;--dim:#62656d;--quiet:#767982;--rail:#f5f5f7;--soft:#f2f3f6;--accent:#0066cc;--tone:#0066cc;--pale:#e1edff;--glass:#ffffffb8;--edge:#171e3512;--film:#ffffffc7;--ambient:#3951760b;--sky:#dcecff;--lilac:#f2eaff}
.tk-root.bt.air.bt-night{--ink:#f5f5f7;--paper:#151517;--rail:#1e1e21;--lift:#27282c;--dim:#b7bac3;--quiet:#a3a5ad;--soft:#292a2e;--accent:#70b8ff;--tone:#81c1ff;--pale:#233c5b;--glass:#33353aa8;--edge:#ffffff16;--film:#ffffff1c;--ambient:#0002;--sky:#1c2d40;--lilac:#2c2638}
.air .prism{display:block;width:100%!important;height:100%!important;overflow:visible!important;flex:none;filter:drop-shadow(0 2px 2px #172e5016)}
.air .prism-body,.air .prism-facet{transform-origin:50% 50%;transform-box:view-box}
.air .prism-hero{width:clamp(100px,15vh,142px);position:relative}
.air .prism-hero:before{content:"";position:absolute;inset:-35%;background:radial-gradient(ellipse closest-side,#8cafff35,transparent 95%);pointer-events:none}
.air .prism-hero .prism{filter:drop-shadow(0 10px 15px #6c56dc22)}
.air .tk-main :is(.tk-msgAvatar,.tk-memberAvatar,.tk-avatarSm,.tk4-liveChipAvatar,.tk-pickedAvatar,.tk-mainBotAvatar):has(.prism),.air .tk-main .tk-top .air-stack>span:has(.prism),.air .tk-rail .tk-roomTab .tk-roomTabAvatar:has(.prism){background:transparent!important;border:0!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important;padding:0!important}
.air .tk-main .tk-top .air-stack>span:has(.prism){margin-left:1px;width:28px;height:28px}
.air .tk-main .tk-top .air-stack{gap:3px}
.air .tk-rail,.air .tk-roomDrawer{background:radial-gradient(ellipse 120% 48% at 0 0,var(--sky),transparent 95%),radial-gradient(ellipse 130% 64% at 5% 102%,var(--lilac),transparent 90%),var(--rail)!important;border-right:1px solid var(--edge)!important}
.air .tk-rail .tk-railSearch,.air .tk-main .tk-top .tk-topViews,.air .air-mainMenu,.air .tk-roomDrawerSearch{background:var(--glass)!important;border:1px solid var(--film)!important;box-shadow:0 1px 5px var(--ambient),0 0 0 .5px var(--edge)!important;backdrop-filter:blur(22px) saturate(150%)!important;-webkit-backdrop-filter:blur(22px) saturate(150%)!important}
.air .tk-rail .tk-roomTab[aria-current=true],.air .tk-roomDrawer .tk-roomTab[aria-current=true]{background:var(--glass)!important;box-shadow:inset 0 0 0 1px var(--film),0 3px 12px var(--ambient)!important;border-radius:17px!important}
.air .tk-roomTab .air-roomIcon{color:white!important;border-radius:11px!important;background:linear-gradient(160deg,#68c7ff,#007aff 77%)!important;box-shadow:inset 0 1px 1px #fff8,0 2px 4px #14558a14!important}
.air .tk-roomTab .air-roomIcon.tone-1{background:linear-gradient(160deg,#ffd16c,#ff8716 83%)!important}
.air .tk-roomTab .air-roomIcon.tone-2{background:linear-gradient(160deg,#57e3ba,#0ba585 83%)!important}
.air .tk-roomTab .air-roomIcon.tone-3{background:linear-gradient(160deg,#b7abff,#7353ef 83%)!important}
.air .tk-roomTab .air-roomIcon.tone-4{background:linear-gradient(160deg,#ff98ac,#f44268 83%)!important}
.air .tk-main .tk-top{background:var(--paper)!important;border-color:var(--edge)!important}
.air .tk-main .tk-top .tk-topViews{background:var(--soft)!important}
.air .tk-main .tk-top .tk-topViews .tk-segBtn[aria-selected=true]{color:var(--ink)!important;box-shadow:0 1px 4px #0002!important}
.air .tk-main .tk-composer .tk-composerCard{background:var(--lift)!important;border-color:var(--edge)!important;box-shadow:0 3px 10px var(--ambient),0 12px 38px var(--ambient),inset 0 1px var(--film)!important}
.air .tk-main .tk-composer .tk-composerCard:focus-within{border-color:#459cff80!important;box-shadow:0 0 0 3px #007aff0d,0 8px 25px var(--ambient)!important}
.air .tk-main .tk-composer .tk-composerBar .tk-send:not(:disabled){background:#007aff!important;color:white!important}
.air .tk-main .tk-composer .tk-composerBar .tk-targetBtn{background:var(--soft)!important;border:0!important}
.air .tk-main .tk-convo .tk-msg .tk-bubbleUser{background:var(--pale)!important;color:var(--ink)!important}
.air .tk-main .tk-convo .tk-msgBot .tk-msgAvatar{position:relative;top:-2px}
.air .tk-rail .air-shelf .air-command svg,.air .tk-rail .bt-brand+.tk-iconBtn,.air .tk-main .tk-top .air-ic:hover{color:var(--accent)!important}
.air .tk-main .tk-convo .tk-empty .tk2-toolBtn.primary{background:var(--pale)!important;color:var(--tone)!important;border:0!important}
@keyframes prism-open{0%,100%{transform:scale(.91) rotate(-6deg)}50%{transform:scale(1.04) rotate(7deg)}}
@keyframes prism-petal{to{transform:rotate(360deg)}}
@keyframes prism-lift{0%,100%{transform:translateY(4px)}50%{transform:translateY(-6px)}}
@keyframes prism-sound{0%,100%{transform:scaleY(.57)}50%{transform:scaleY(1)}}
@keyframes prism-glide{0%,100%{transform:translate(-3px,4px) rotate(-6deg)}50%{transform:translate(3px,-4px) rotate(5deg)}}
@media(prefers-reduced-motion:no-preference){
.air:not(.tk-reduce) .prism{--speed:4.8s;--spin:22s;--wave:2.9s}
.air:not(.tk-reduce) :is(.tk-liveBot,.tk2-liveReply,.tk4-liveChip,[data-working=true],.tk2-pulseNode.active) .prism{--speed:1.55s;--spin:5.8s;--wave:.85s}
.air:not(.tk-reduce) .prism-body{animation:prism-open var(--speed) ease-in-out var(--start) infinite}
.air:not(.tk-reduce) .prism-bloom .prism-body{animation:prism-petal var(--spin) linear var(--start) infinite}
.air:not(.tk-reduce) .prism-stack .prism-body{animation:none}
.air:not(.tk-reduce) .prism-stack .prism-facet{animation:prism-lift var(--wave) ease-in-out var(--lag) infinite}
.air:not(.tk-reduce) .prism-wave .prism-facet{animation:prism-sound var(--wave) ease-in-out var(--lag) infinite}
.air:not(.tk-reduce) .prism-wing .prism-body{animation-name:prism-glide}
.air:not(.tk-reduce) .air-logo .prism-body{animation:none}
}
@container(max-width:660px){.air .tk-main .tk-top .air-stack>span:has(.prism){width:23px;height:23px}.air .tk-main .tk-top .air-stack{gap:1px;margin-left:0}}
.air .prism-bloom .prism-facet{transform-origin:0 0}
.air .tk-main .tk-convo .tk-msgBot .tk-msgAvatar .prism{filter:drop-shadow(0 1.5px 1.5px #16295015)}
.air .tk-main .tk-top .air-stack .prism{filter:none}

`
    const CSS = `
.tk-root{position:relative;height:100%;display:flex;flex-direction:column;min-height:0;container-type:inline-size;
  font-family:var(--dsw-font-family);font-size:13px;line-height:20px;
  color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}
/* Compact density: more rows without changing the type scale or the tokens. */
.tk-root[data-density="compact"] .tk-hero{padding:12px 20px 10px}
.tk-root[data-density="compact"] .tk-heroTitle{font-size:17px;line-height:22px}
.tk-root[data-density="compact"] .tk-convo{gap:6px;padding-bottom:8px}
.tk-root[data-density="compact"] .tk-bubbleUser,
.tk-root[data-density="compact"] .tk-bubbleBot{padding:6px 10px}
.tk-root[data-density="compact"] .tk-msg{gap:2px;max-width:88%}
.tk-root[data-density="compact"] .tk-member{padding:4px 10px 4px 5px}
.tk-root[data-density="compact"] .tk-task{padding:7px 9px}
.tk-root[data-density="compact"] .tk-card{padding:8px 10px;gap:6px}
.tk-root[data-density="compact"] .tk-composerCard{padding:8px 10px 7px}
.tk-root[data-density="compact"] .tk-kanban{gap:7px;padding-bottom:8px}
.tk-root[data-density="compact"] .tk-segBtn{height:24px}
/* First-load skeleton: same geometry as the rail/work split, no spinner. */
.tk-skelPage{flex:1;min-height:0;display:flex;padding:14px 24px 16px;gap:16px}
.tk-skelRail{flex:none;width:212px;display:flex;flex-direction:column;gap:8px}
.tk-skelWork{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px}
.tk-skelBar{border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);position:relative;overflow:hidden}
.tk-skelBar::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,color-mix(in srgb, var(--dsw-alias-bg-layer-1) 65%, transparent),transparent);animation:tk-sheen 1.4s var(--ds-ease-in-out) infinite}
.tk-skelRow{height:44px}
.tk-skelWide{height:100%;flex:1;min-height:120px}
@keyframes tk-sheen{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
@media (prefers-reduced-motion: reduce){.tk-skelBar::after{animation:none}}
.tk-hero{position:relative;flex:none;display:flex;align-items:flex-end;gap:16px;padding:22px 24px 18px;overflow:hidden;
  border-bottom:.5px solid var(--dsw-alias-border-l2);
  background:linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-state-business-primary) 7%, var(--dsw-alias-bg-base)), var(--dsw-alias-bg-base))}
.tk-heroGlow{position:absolute;right:-60px;top:-120px;width:340px;height:280px;pointer-events:none;
  background:radial-gradient(closest-side, color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent), transparent);
  filter:blur(6px);animation:tk-glowDrift 9s ease-in-out infinite alternate}
@keyframes tk-glowDrift{from{transform:translate3d(0,0,0) scale(1);opacity:.85}
  to{transform:translate3d(-26px,18px,0) scale(1.12);opacity:1}}
.tk-heroText{min-width:0;flex:1;position:relative}
.tk-eyebrow{font-size:10.5px;line-height:16px;font-weight:600;letter-spacing:.12em;color:var(--dsw-alias-label-secondary)}
.tk-heroTitle{font-size:24px;line-height:32px;font-weight:600;letter-spacing:-.01em;margin-top:2px}
.tk-heroSub{font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-secondary);margin-top:2px}
.tk-heroRight{display:flex;align-items:center;gap:8px;position:relative;flex:none}
/* Top room strip: the room list moved out of the left rail so the chat gets
   the full width. The refresh action stays at the far right of this bar. */
.tk-top{flex:none;display:flex;align-items:center;gap:10px;padding:9px 16px 9px 18px;
  border-bottom:.5px solid var(--dsw-alias-border-l2);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 5%,var(--dsw-alias-bg-base)),var(--dsw-alias-bg-base))}
.tk-topBrand{display:flex;flex-direction:column;justify-content:center;flex:none;min-width:104px;max-width:150px}
.tk-topBrand .tk-eyebrow{font-size:9.5px;line-height:13px}
.tk-topTitle{font-size:15px;line-height:20px;font-weight:600;letter-spacing:-.01em;white-space:nowrap}
.tk-topSub{font-size:10.5px;line-height:14px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk-mobileBack{display:none;flex:none;align-items:center;justify-content:center;width:30px;height:30px;padding:0;
  border:1px solid var(--dsw-alias-border-l3);border-radius:50%;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);cursor:pointer}
.tk-mobileBack:active{transform:scale(.94)}
.tk-mobileBack .tk-icon{width:16px;height:16px}
.tk-roomStrip{flex:1;min-width:0;display:flex;align-items:center;gap:5px;overflow:auto;padding:2px 2px;
  scrollbar-width:none;-ms-overflow-style:none}
.tk-roomStrip::-webkit-scrollbar{display:none}
.tk-roomStrip .tk-roomTab{animation:tk2-tabIn .18s ease both}
@keyframes tk2-tabIn{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:none}}
.tk-roomTab{position:relative;display:flex;align-items:center;gap:7px;flex:none;max-width:210px;height:40px;
  padding:0 10px 0 6px;box-sizing:border-box;border:1px solid transparent;border-radius:var(--dsw-radius-lg);
  background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),transform 120ms var(--ds-ease-in-out)}
@media (hover:hover){.tk-roomTab:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}}
.tk-roomTab[aria-current="true"]{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l4);
  box-shadow:var(--dsw-elevation-panel)}
.tk-roomTabAvatar{width:28px;height:28px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  border-radius:50%;corner-shape:round;color:var(--dsw-alias-label-on-color);font-size:10.5px;font-weight:600}
.tk-roomTabBody{min-width:0;display:flex;flex-direction:column;gap:0}
.tk-roomTabName{font-size:12.5px;line-height:17px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-roomTabSub{font-size:10px;line-height:13px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-roomStrip.is-collapsed .tk-roomTab:not([aria-current="true"]){display:none}
.tk-topActions{display:flex;align-items:center;gap:6px;flex:none}
/* Phone-only room drawer: the top strip costs a full row on a 390px screen. */
.tk-roomDrawer,.tk-roomBackdrop,.tk-roomDrawerBtn{display:none}
.tk-topSearch{position:relative;display:flex;align-items:center;gap:5px;height:28px;padding:0 8px;min-width:110px;max-width:150px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);
  transition:min-width .18s ease,max-width .18s ease,border-color .16s ease,box-shadow .16s ease}
.tk-topSearch:focus-within{min-width:210px;max-width:250px;border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-border-l4));
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent)}
.tk-topSearch kbd{flex:none;font-size:9px;line-height:13px;padding:0 4px;border-radius:4px;color:var(--dsw-alias-label-tertiary);
  border:1px solid var(--dsw-alias-border-l2);font-family:var(--ds-font-family-code)}
.tk2-searchPop{position:absolute;right:0;top:calc(100% + 7px);z-index:80;width:250px;padding:8px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:10px;background:var(--dsw-alias-bg-layer-1);
  box-shadow:var(--dsw-elevation-prominent);animation:tk2-pop .16s ease-out}
.tk2-searchPopTitle{display:flex;align-items:center;justify-content:space-between;font-size:10px;color:var(--dsw-alias-label-tertiary);margin-bottom:6px}
.tk2-searchChips{display:flex;flex-wrap:wrap;gap:5px}
.tk2-searchChip{height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:10.5px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (hover:hover){.tk2-searchChip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.tk-topSearch .tk-icon{width:12px;height:12px;color:var(--dsw-alias-label-secondary)}
.tk-topSearch input{width:100%;min-width:0;height:24px;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:11.5px;outline:none}
.tk-topSearch input::placeholder{color:var(--dsw-alias-label-tertiary)}
.tk-stack{display:flex;align-items:center;margin-right:6px}
.tk-stackAvatar{width:28px;height:28px;border-radius:50%;corner-shape:round;display:inline-flex;align-items:center;justify-content:center;
  font-size:11px;line-height:14px;font-weight:600;color:var(--dsw-alias-label-on-color);
  box-shadow:0 0 0 2px var(--dsw-alias-bg-base);margin-left:-8px}
.tk-stackAvatar:first-child{margin-left:0}
.tk-stackMore{width:28px;height:28px;border-radius:50%;corner-shape:round;display:inline-flex;align-items:center;justify-content:center;
  font-size:10.5px;font-weight:600;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-module-platform);
  box-shadow:0 0 0 2px var(--dsw-alias-bg-base);margin-left:-8px}
.tk-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 11px;
  overflow:hidden;isolation:isolate;
  border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 93%,var(--dsw-alias-state-business-primary) 7%),var(--dsw-alias-bg-layer-1));
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;font-weight:500;cursor:pointer;
  box-shadow:0 1px 2px color-mix(in srgb,#000 9%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 16%,transparent);
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 120ms var(--ds-ease-in-out)}
.tk-btn::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;
  background:linear-gradient(108deg,transparent 36%,color-mix(in srgb,#fff 34%,transparent) 50%,transparent 64%);
  transform:translateX(-70%);transition:opacity .18s ease,transform .5s ease}
@media (hover:hover){.tk-btn:hover:not([disabled]){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);
  border-color:var(--dsw-alias-border-l4);transform:translateY(-1px);
  box-shadow:0 4px 12px color-mix(in srgb,#000 12%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 20%,transparent)}
  .tk-btn:hover:not([disabled])::after{opacity:1;transform:translateX(70%)}}
.tk-btn:active:not([disabled]){transform:translateY(0) scale(.97)}
.tk-btn .tk-icon{width:14px;height:14px}
.tk-btn[disabled]{opacity:.55;cursor:default;box-shadow:none}
.tk-btn.ghost{background:transparent;border-color:transparent;box-shadow:none}
.tk-btn.icon{width:30px;padding:0}
.tk-btn.danger{color:var(--dsw-alias-state-error-primary);
  border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 34%,var(--dsw-alias-border-l3));
  background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,var(--dsw-alias-bg-layer-1))}
@media (hover:hover){.tk-btn.danger:hover:not([disabled]){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 14%,var(--dsw-alias-bg-layer-1));
  color:var(--dsw-alias-state-error-primary)}}
.tk-btn.primary{height:34px;padding:0 16px;border:0;border-radius:var(--dsw-radius-md);
  background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-button-primary-fill) 78%,#8aa8ff),
    var(--dsw-alias-button-primary-fill) 46%,color-mix(in srgb,var(--dsw-alias-button-primary-fill) 74%,#7a4fd8));
  color:var(--dsw-alias-label-primary-foreground);font-size:13px;
  box-shadow:0 5px 16px color-mix(in srgb,var(--dsw-alias-button-primary-fill) 32%,transparent),
    inset 0 1px 0 color-mix(in srgb,#fff 26%,transparent)}
@media (hover:hover){.tk-btn.primary:hover:not([disabled]){background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-button-primary-hover) 76%,#9db6ff),
    var(--dsw-alias-button-primary-hover) 48%,color-mix(in srgb,var(--dsw-alias-button-primary-hover) 72%,#8457e0));
  filter:saturate(1.08);transform:translateY(-1px);
  box-shadow:0 8px 22px color-mix(in srgb,var(--dsw-alias-button-primary-fill) 42%,transparent),
    inset 0 1px 0 color-mix(in srgb,#fff 32%,transparent)}}
.tk-iconBtn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;
  border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 94%,var(--dsw-alias-state-business-primary) 6%),var(--dsw-alias-bg-layer-1));
  color:var(--dsw-alias-label-secondary);cursor:pointer;
  box-shadow:0 1px 2px color-mix(in srgb,#000 7%,transparent);
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 120ms var(--ds-ease-in-out),box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
@media (hover:hover){.tk-iconBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);
  border-color:var(--dsw-alias-border-l4);transform:translateY(-1px);
  box-shadow:0 4px 10px color-mix(in srgb,#000 12%,transparent)}}
.tk-iconBtn:active{transform:scale(.92)}
.tk-iconBtn.danger{color:var(--dsw-alias-state-error-primary);border-color:transparent}
.tk-copyBtn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:22px;height:22px;padding:0;
  border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.tk-copyBtn .tk-icon{width:12px;height:12px}
@media (hover:hover){.tk-copyBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
@media (hover:hover){.tk-iconBtn.danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}}
.tk-icon{width:16px;height:16px;flex:none}
.tk-body{flex:1;min-height:0;display:flex}
.tk-rail{width:252px;flex:none;display:flex;flex-direction:column;min-height:0;
  border-right:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-specific-sidebar-fill)}
.tk-railHead{display:flex;align-items:center;gap:8px;padding:14px 16px 8px}
.tk-railHead .tk-eyebrow{flex:1}
.tk-countPill{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:18px;padding:0 6px;
  border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-module-platform);
  font-size:10.5px;line-height:14px;font-weight:600;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk-railScroll{flex:1;min-height:0;overflow:auto;padding:0 10px 12px;display:flex;flex-direction:column;gap:4px}
.tk-room{position:relative;display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;box-sizing:border-box;
  border:1px solid transparent;border-radius:var(--dsw-radius-lg);background:transparent;color:inherit;text-align:left;cursor:pointer;font:inherit;
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 140ms var(--ds-ease-in-out)}
@media (hover:hover){.tk-room:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2);transform:translateX(2px)}}
.tk-room:active{transform:translateX(1px) scale(.994)}
.tk-room[aria-current="true"]{background:linear-gradient(100deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 9%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1) 62%);
  border-color:var(--dsw-alias-border-l4);
  box-shadow:var(--dsw-elevation-panel),0 4px 16px color-mix(in srgb,var(--dsw-alias-state-business-primary) 13%,transparent)}
.tk-room[aria-current="true"]::before{content:'';position:absolute;left:0;top:12px;bottom:12px;width:3px;
  border-radius:999px;corner-shape:round;background:var(--dsw-alias-state-business-primary);
  box-shadow:0 0 8px color-mix(in srgb,var(--dsw-alias-state-business-primary) 65%,transparent)}
.tk-avatar{width:38px;height:38px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  border-radius:50%;corner-shape:round;color:var(--dsw-alias-label-on-color);
  font-size:14px;line-height:18px;font-weight:600}
.tk-roomBody{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
.tk-roomName{font-size:13.5px;line-height:19px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-roomSub{font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-work{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}
.tk-workHead{display:flex;align-items:flex-start;gap:12px;padding:18px 24px 10px;flex:none;box-sizing:border-box;width:100%}
.tk-roomTitle{font-size:21px;line-height:28px;font-weight:600;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-roomMeta{display:flex;align-items:center;gap:6px;margin-top:3px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);flex-wrap:wrap}
.tk-inlineAvatar{width:18px;height:18px;border-radius:50%;corner-shape:round;display:inline-flex;align-items:center;justify-content:center;
  font-size:9px;line-height:12px;font-weight:600;color:var(--dsw-alias-label-on-color)}
.tk-workActions{display:flex;align-items:center;gap:8px;flex:none;margin-left:auto}
.tk-seg{display:inline-flex;gap:2px;padding:3px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);
  box-shadow:inset 0 1px 2px color-mix(in srgb,#000 6%,transparent)}
.tk-segBtn{height:28px;padding:0 14px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;line-height:18px;font-weight:500;cursor:pointer;
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 140ms var(--ds-ease-in-out)}
@media (hover:hover){.tk-segBtn:hover:not([aria-selected="true"]){color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 45%,transparent)}}
.tk-segBtn[aria-selected="true"]{background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 92%,var(--dsw-alias-state-business-primary) 8%),var(--dsw-alias-bg-layer-1));
  color:var(--dsw-alias-label-primary);
  box-shadow:var(--dsw-elevation-panel),0 2px 8px color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent)}
.tk-segBtn:active{transform:scale(.97)}
.tk-members{display:flex;flex-wrap:wrap;gap:8px;padding:0 24px 12px;flex:none;
  box-sizing:border-box;width:100%}
.tk-member{display:flex;align-items:center;gap:9px;padding:7px 12px 7px 7px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);font:inherit;
  box-shadow:0 1px 2px color-mix(in srgb,#000 6%,transparent);
  transition:box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 140ms var(--ds-ease-in-out),background var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
@media (hover:hover){.tk-member:hover{box-shadow:var(--dsw-elevation-prominent),0 4px 12px color-mix(in srgb,#000 9%,transparent);
  border-color:var(--dsw-alias-border-l4);transform:translateY(-2px)}}
.tk-member[data-target="true"]{border-color:transparent;
  box-shadow:0 0 0 2px var(--dsw-alias-state-business-primary),0 5px 16px color-mix(in srgb,var(--dsw-alias-state-business-primary) 20%,transparent)}
.tk-member[data-working="true"]{outline:2px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 60%,transparent);
  outline-offset:2px;animation:tk-memberPulse 1.8s ease-in-out infinite}
@keyframes tk-memberPulse{0%,100%{outline-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 28%,transparent)}
  50%{outline-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 80%,transparent)}}
.tk-memberAvatarBtn{display:inline-flex;flex:none;padding:0;border:0;border-radius:50%;background:transparent;
  cursor:pointer;transition:transform 140ms var(--ds-ease-in-out),box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
@media (hover:hover){.tk-memberAvatarBtn:hover{transform:scale(1.08);
  box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent)}}
.tk-memberAvatarBtn:active{transform:scale(.96)}
.tk-memberAvatarBtn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.tk-memberBodyBtn{display:flex;flex-direction:column;gap:0;min-width:0;padding:0;border:0;background:transparent;
  color:inherit;font:inherit;text-align:left;cursor:pointer}
.tk-memberBodyBtn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:6px}
.tk-memberAvatar{width:34px;height:34px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  border-radius:50%;corner-shape:round;font-size:12px;line-height:16px;font-weight:600;color:var(--dsw-alias-label-on-color)}
.tk-memberName{display:flex;align-items:center;gap:5px;min-width:0;max-width:190px;
  font-size:13px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
.tk-memberNameText{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-memberRole{max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-size:10.5px;line-height:14px;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code)}
.tk-memberLead{font-size:10px;line-height:14px;padding:0 6px;border-radius:999px;corner-shape:round;font-weight:600;
  background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-label-primary)}
.tk-memberAcp{display:inline-flex;align-items:center;flex:none;padding:0 5px;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 38%,transparent);border-radius:999px;
  corner-shape:round;font-family:var(--ds-font-family-code);font-size:9px;line-height:13px;font-weight:600;
  color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 62%,var(--dsw-alias-label-primary));
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent)}
.tk-import{box-sizing:border-box;width:calc(100% - 48px);margin:0 24px 12px;padding:14px;
  border:1px solid var(--dsw-alias-border-l4);
  border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent);
  display:flex;flex-direction:column;gap:10px;flex:none}
.tk-importHead{display:flex;align-items:center;gap:8px}
.tk-importHead .tk-label{flex:1}
.tk-createModes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.tk-createMode{height:34px;border:1px solid var(--dsw-alias-border-l3);border-radius:10px;
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;
  font-weight:600;cursor:pointer}
.tk-createMode[aria-selected="true"]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);
  color:var(--dsw-alias-state-business-primary)}
.tk-createCustom{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.tk-createCustom .tk-roomEditField:nth-child(3){grid-column:1 / -1}
.tk-checkRow{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.tk-checkRow input{accent-color:var(--dsw-alias-state-business-primary)}
.tk-createPolicy{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(130px,.7fr);gap:10px;
  padding:10px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-base)}
.tk-select{width:100%;height:32px;box-sizing:border-box;padding:0 8px;border:1px solid var(--dsw-alias-border-l3);
  border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
  font:inherit;font-size:12px}
.tk-settingsSheet{width:min(560px,100vw);max-width:100vw}
.tk-settingsSection{display:flex;flex-direction:column;gap:9px;padding:12px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:12px;background:var(--dsw-alias-bg-base)}
.tk-settingsHead{display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;
  color:var(--dsw-alias-label-primary)}
.tk-settingsHead .tk-icon{width:14px;height:14px;color:var(--dsw-alias-label-secondary)}
.tk-settingsGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.tk-settingsAction{display:flex;align-items:center;gap:7px;min-height:34px;padding:6px 9px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
  font:inherit;font-size:11.5px;text-align:left;cursor:pointer}
.tk-settingsAction:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tk-settingsAction .tk-icon{width:14px;height:14px;flex:none;color:var(--dsw-alias-label-secondary)}
.tk-settingsAction.danger{color:var(--dsw-alias-state-error-primary);
  border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent)}
.tk-settingsDanger{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 25%,var(--dsw-alias-border-l2))}
@media (max-width:720px){
  .tk-createCustom,.tk-createPolicy{grid-template-columns:1fr}
  .tk-settingsGrid{grid-template-columns:1fr}
}
.tk-label{font-size:12.5px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
.tk-code{width:100%;box-sizing:border-box;min-height:140px;padding:10px 12px;resize:vertical;
  border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  font-family:var(--ds-font-family-code);font-size:12px;line-height:18px}
.tk-code::placeholder{color:var(--dsw-alias-label-tertiary)}
.tk-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.tk-hint{margin-left:auto;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk-alert{display:flex;align-items:flex-start;gap:8px;box-sizing:border-box;width:calc(100% - 48px);
  margin:0 24px 10px;padding:10px 12px;flex:none;border-radius:var(--dsw-radius-md);
  background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
.tk-alertText{flex:1;min-width:0;overflow-wrap:anywhere}
.tk-alertClose{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;
  border:0;border-radius:var(--dsw-radius-xs);background:transparent;color:inherit;cursor:pointer;flex:none}
@media (hover:hover){.tk-alertClose:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.tk-feed{flex:1;min-height:0;display:grid;grid-template-columns:320px minmax(0,1fr);gap:18px;
  box-sizing:border-box;width:100%;padding:0 24px;animation:tk-pageIn .32s cubic-bezier(.2,.8,.2,1)}
@keyframes tk-pageIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.tk-feedMain{min-width:0;min-height:0;display:flex;flex-direction:column;position:relative;order:2;z-index:1}
.tk-convoBar{flex:none;display:flex;align-items:center;gap:8px;padding:2px 0 8px}
.tk-searchBox{display:flex;align-items:center;gap:6px;flex:1;min-width:0;height:32px;padding:0 9px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 95%,var(--dsw-alias-state-business-primary) 5%),var(--dsw-alias-bg-layer-1));
  box-shadow:inset 0 1px 2px color-mix(in srgb,#000 5%,transparent);
  transition:border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    background var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.tk-searchBox:focus-within{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 65%,var(--dsw-alias-border-l4));
  background:var(--dsw-alias-bg-layer-1);
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 16%,transparent),inset 0 1px 2px color-mix(in srgb,#000 4%,transparent)}
.tk-searchBox .tk-icon{width:13px;height:13px;color:var(--dsw-alias-label-secondary)}
.tk-searchBox:focus-within .tk-icon{color:var(--dsw-alias-state-business-primary)}
.tk-searchInput{flex:1;min-width:0;height:26px;border:0;background:transparent;color:var(--dsw-alias-label-primary);
  font:inherit;font-size:12.5px;outline:none}
.tk-searchInput::placeholder{color:var(--dsw-alias-label-secondary)}
.tk-searchCount{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk-clearBtn{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;
  border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
@media (hover:hover){.tk-clearBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.tk-msgActions{display:inline-flex;align-items:center;gap:2px;margin-left:4px;opacity:0;
  transition:opacity var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.tk-msg:hover .tk-msgActions,.tk-msg:focus-within .tk-msgActions{opacity:1}
@media (hover:none){.tk-msgActions{opacity:1}}
.tk-actionBtn{display:inline-flex;align-items:center;height:20px;padding:0 5px;border:0;border-radius:var(--dsw-radius-xs);
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:10.5px;line-height:14px;cursor:pointer}
@media (hover:hover){.tk-actionBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.tk-mark{background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-label-primary);border-radius:2px;padding:0 1px}
.tk-typingRow{display:flex;align-items:center;gap:8px;align-self:flex-start;padding:2px 2px 2px 34px;
  font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk-typingDots{display:inline-flex;gap:3px}
.tk-typingDots i{width:5px;height:5px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-business-primary);
  animation:tk-blink 1.1s infinite}
.tk-typingDots i:nth-child(2){animation-delay:.18s}
.tk-typingDots i:nth-child(3){animation-delay:.36s}
@keyframes tk-blink{0%,60%,100%{opacity:.25;transform:translateY(0)}30%{opacity:1;transform:translateY(-2px)}}
.tk-srOnly{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.tk-jumpBtn{position:sticky;bottom:6px;align-self:center;display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;
  border:1px solid var(--dsw-alias-border-l3);border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);font:inherit;font-size:11.5px;cursor:pointer;
  box-shadow:var(--dsw-elevation-prominent);z-index:3}
.tk-jumpBtn .tk-icon{width:12px;height:12px}
@media (hover:hover){.tk-jumpBtn:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.tk-mdP{margin:0}
.tk-mdP+.tk-mdP{margin-top:8px}
.tk-mdH{margin:8px 0 2px;font-size:13.5px;line-height:20px;font-weight:600}
.tk-mdList{margin:4px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:2px}
.tk-inlineCode{font-family:var(--ds-font-family-code);font-size:12px;padding:1px 4px;border-radius:var(--dsw-radius-xs);
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary)}
.tk-link{color:var(--dsw-alias-state-business-primary);text-decoration:underline;text-underline-offset:2px}
.tk-codeBlock{margin:6px 0 0;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);
  overflow:hidden;background:var(--dsw-alias-bg-base)}
.tk-codeHead{display:flex;align-items:center;gap:8px;height:26px;padding:0 8px 0 10px;
  border-bottom:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform);
  font-size:10.5px;line-height:14px;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code)}
.tk-codeHead .tk-codeLang{flex:1}
.tk-codePre{margin:0;padding:10px 12px;overflow:auto;font-family:var(--ds-font-family-code);
  font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}
.tk-targetWrap{position:relative;display:inline-flex}
.tk-targetBtn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:999px;corner-shape:round;
  background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
@media (hover:hover){.tk-targetBtn:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.tk-targetStatic{cursor:default}
.tk-caret{color:var(--dsw-alias-label-secondary);font-size:9px;line-height:1}
.tk-avatarSm{width:18px;height:18px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  border-radius:50%;corner-shape:round;font-size:8.5px;line-height:10px;font-weight:600;color:var(--dsw-alias-label-on-color)}
.tk-targetMenu{position:absolute;bottom:36px;left:0;z-index:20;min-width:196px;max-height:280px;overflow:auto;padding:4px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);
  background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent);
  display:flex;flex-direction:column;gap:1px}
.tk-targetOpt{display:flex;align-items:center;gap:8px;height:30px;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm);
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer;text-align:left}
.tk-targetOpt[aria-selected="true"]{background:var(--dsw-alias-bg-module-platform)}
@media (hover:hover){.tk-targetOpt:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.tk-targetLead{margin-left:auto;font-size:9.5px;line-height:12px;padding:0 5px;border-radius:999px;corner-shape:round;
  font-weight:600;background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-label-primary)}
.tk-charCount{font-size:10.5px;line-height:14px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk-charCount.over{color:var(--dsw-alias-state-error-primary)}
.tk-srOnly{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.tk-convo{flex:1;min-height:0;overflow:auto;box-sizing:border-box;width:100%;
  padding:4px 0 12px;display:flex;flex-direction:column;gap:10px}
.tk-earlierRow{display:flex;justify-content:center;padding:2px 0 4px}
.tk-earlierBtn{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 12px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer}
.tk-earlierBtn .tk-icon{width:11px;height:11px}
.tk-earlierBtn:disabled{cursor:default;opacity:.7}
@media (hover:hover){.tk-earlierBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
/* Right context rail: the wide panel's spare width carries room state instead
   of staying empty; 320px + a 440px chat keeps the two columns usable, so it
   disappears below 800px where the chat needs the room. */
.tk-context{min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:0;padding:0;order:1;z-index:0}
.tk-contextTools{flex:none;padding:2px 0 8px;border-bottom:.5px solid var(--dsw-alias-border-l2)}
.tk-contextScroll{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;
  padding:8px 0 8px;overscroll-behavior:contain;scrollbar-width:thin}
.tk-contextFoot{flex:none;display:flex;flex-direction:column;gap:5px;padding:8px 0 2px;
  border-top:.5px solid var(--dsw-alias-border-l2);font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk-contextSeams{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.tk-contextFootRow{display:flex;align-items:center;gap:8px}
.tk-contextFootRow .tk-footBtn{margin-left:0;height:24px;font-weight:600;display:inline-flex;align-items:center;gap:4px}
.tk-contextFootRow .tk-footBtn .tk-icon{width:12px;height:12px}
.tk-contextFootRow .tk-footRight{margin-left:auto;font-weight:600;color:var(--dsw-alias-label-secondary)}
.tk2-chatTools{display:flex;align-items:center;gap:6px;min-width:0;width:100%}
.tk2-chatTools .tk2-searchWrap{flex:1;min-width:0}
.tk2-chatTools .tk-searchCount{flex:none}
.tk-contextTools .tk2-toolBtn{flex:none;height:30px}
.tk-contextTools .tk2-toolLabel{display:inline}
.tk-feed.is-contextHidden{grid-template-columns:minmax(0,1fr)}
.tk-contextToggle{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;
  border:0;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
@media (hover:hover){.tk-contextToggle:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.tk-contextToggle .tk-icon{width:13px;height:13px}
.tk-runFields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.tk-runField{display:flex;flex-direction:column;gap:4px;min-width:0}
.tk-runInput{width:100%;box-sizing:border-box;height:30px;padding:0 8px;border:.5px solid var(--dsw-alias-border-l3);
  border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  font:inherit;font-size:12px;font-variant-numeric:tabular-nums}
.tk-runInput:focus{outline:none;border-color:var(--dsw-alias-state-business-primary)}
.tk-runNote{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary)}
.tk-runNote.is-warn{color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 72%,var(--dsw-alias-label-primary))}
.tk-agentScanRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 4px}
.tk-agentScanRow .tk-cardHint{flex:1;min-width:120px}
.tk-agentFound{display:flex;flex-direction:column;gap:3px;flex:none;max-height:min(42vh,360px);overflow:auto;
  overscroll-behavior:contain;touch-action:pan-y;padding:2px 0}
.tk-agentFoundRow{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;box-sizing:border-box;
  border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);
  color:inherit;font:inherit;text-align:left;cursor:pointer}
@media (hover:hover){.tk-agentFoundRow:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l4)}}
.tk-agentFoundRow[aria-pressed="true"]{border-color:var(--dsw-alias-state-business-primary);
  box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-state-business-primary) 28%,transparent)}
.tk-agentFoundMain{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
.tk-agentFoundName{font-size:12px;line-height:17px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-agentFoundPath{font-family:var(--ds-font-family-code);font-size:9.5px;line-height:13px;color:var(--dsw-alias-label-secondary);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-agentFoundTag{flex:none;font-size:9px;line-height:13px;padding:0 5px;border-radius:999px;corner-shape:round;
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-weight:600}
.tk-card{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l4);
  border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-panel)}
.tk-cardTitle{font-size:10.5px;line-height:15px;font-weight:600;letter-spacing:.06em;color:var(--dsw-alias-label-secondary)}
.tk-kv{display:flex;align-items:baseline;gap:8px;min-width:0;font-size:12px;line-height:18px}
.tk-kvKey{flex:none;min-width:36px;color:var(--dsw-alias-label-secondary)}
.tk-kvVal{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.tk-mono{font-family:var(--ds-font-family-code);font-size:11px}
.tk-bar{display:flex;height:6px;border-radius:999px;corner-shape:round;overflow:hidden;
  background:var(--dsw-alias-bg-module-platform)}
.tk-barSeg{height:100%}
.tk-barSeg.s0{background:var(--dsw-alias-state-idle-primary)}
.tk-barSeg.s1{background:var(--dsw-alias-state-business-primary)}
.tk-barSeg.s2{background:var(--dsw-alias-state-success-primary)}
.tk-legend{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:11px;line-height:16px;
  color:var(--dsw-alias-label-secondary)}
.tk-legendItem{display:inline-flex;align-items:center;gap:5px;font-variant-numeric:tabular-nums}
.tk-spark{display:flex;align-items:flex-end;gap:3px;height:34px;padding:2px 0}
.tk-sparkBar{flex:1;min-width:2px;max-width:18px;border-radius:3px 3px 1px 1px;
  background:linear-gradient(180deg,var(--dsw-alias-state-business-primary),color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent));
  opacity:.9;transform-origin:bottom;animation:tk-sparkIn .4s cubic-bezier(.2,.8,.2,1) both}
.tk-sparkBar[data-state="error"]{background:linear-gradient(180deg,var(--dsw-alias-state-error-primary),color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,transparent))}
@keyframes tk-sparkIn{from{transform:scaleY(.15);opacity:.25}to{transform:none;opacity:.9}}
.tk-statRow{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:1px 0}
.tk-stat{display:flex;flex-direction:column;gap:0;min-width:0}
.tk-statVal{font-size:13.5px;line-height:19px;font-weight:600;color:var(--dsw-alias-label-primary);
  font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk-statKey{font-size:10px;line-height:14px;color:var(--dsw-alias-label-secondary)}
.tk-miniTask{display:flex;align-items:baseline;gap:7px;min-width:0;font-size:12px;line-height:18px}
.tk-miniText{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}
.tk-linkBtn{height:24px;padding:0 8px;margin-left:-8px;align-self:flex-start;border:0;border-radius:var(--dsw-radius-xs);
  background:transparent;color:color-mix(in srgb, var(--dsw-alias-state-business-primary) 78%, var(--dsw-alias-label-primary));
  font:inherit;font-size:11.5px;line-height:16px;cursor:pointer;
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
@media (hover:hover){.tk-linkBtn:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.tk-cardHint{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk-anchor{flex:1 1 0;min-height:0}
.tk-msg{display:flex;flex-direction:column;gap:4px;max-width:82%;animation:tk-in .18s var(--ds-ease-in-out)}
.tk-msgUser{align-self:flex-end;align-items:flex-end}
.tk-msgBot{align-self:flex-start;flex-direction:row;align-items:flex-start;gap:9px}
.tk-msgAvatar{width:28px;height:28px;flex:none;display:inline-flex;align-items:center;justify-content:center;
  border-radius:50%;corner-shape:round;font-size:10.5px;line-height:14px;font-weight:600;color:var(--dsw-alias-label-on-color);margin-top:16px}
.tk-msgBody{min-width:0;display:flex;flex-direction:column;gap:3px}
.tk-msgMeta{font-size:10.5px;line-height:14px;color:var(--dsw-alias-label-secondary);display:flex;align-items:center;gap:6px}
.tk-msgUser .tk-msgMeta{justify-content:flex-end}
.tk-msgWho{font-weight:600;color:var(--dsw-alias-label-secondary)}
.tk-bubbleUser{max-width:100%;padding:10px 14px;border-radius:var(--dsw-radius-xl);background:var(--dsw-specific-bubble);
  color:var(--dsw-alias-label-primary);font-size:13.5px;line-height:21px;white-space:pre-wrap;overflow-wrap:anywhere;
  box-shadow:inset 0 0 0 .5px color-mix(in srgb, var(--dsw-alias-state-business-primary) 22%, transparent)}
.tk-bubbleBot{max-width:100%;padding:10px 14px;border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);font-size:13.5px;line-height:21px;white-space:pre-wrap;overflow-wrap:anywhere;
  box-shadow:var(--dsw-elevation-panel)}
.tk2-artifact{display:inline-flex;align-items:center;gap:5px;max-width:100%;margin:2px 2px 2px 0;
  padding:3px 9px;border-radius:999px;corner-shape:round;border:1px solid var(--dsw-alias-border-l3);
  background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;
  font-size:11.5px;line-height:18px;cursor:pointer;vertical-align:baseline;text-align:left}
.tk2-artifact:hover{border-color:var(--dsw-alias-state-business-primary)}
.tk2-artifactIcon{font-size:11px;line-height:1}
.tk2-artifactBtn{font-size:14px;line-height:1}
.tk2-artifactSheet .tk-sheetBody{display:flex;flex-direction:column;gap:6px;overflow:auto}
.tk2-artifactRow{display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;border-radius:10px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:inherit;
  font:inherit;font-size:12.5px;text-align:left;cursor:pointer}
.tk2-artifactRow:hover{border-color:var(--dsw-alias-state-business-primary)}
.tk2-artifactName{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk2-artifactSize{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk2-artifactMeta{display:flex;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-secondary)}
.tk2-artifactDl{font-size:11.5px;color:var(--dsw-alias-state-business-primary);text-decoration:none}
.tk2-artifactPre{margin:0;padding:10px;border-radius:10px;background:var(--dsw-alias-bg-layer-1);
  font-size:11.5px;line-height:17px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:60vh;overflow:auto}
.tk2-artifactMd{font-size:13px;line-height:20px}
.tk2-artifactFrame{width:100%;height:60vh;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:#fff}
/* Pending attachments: a compact chip strip above the textarea. */
.tk2-attachStrip{display:flex;flex-wrap:wrap;gap:6px;padding:2px 0 6px}
.tk2-attachChip{display:inline-flex;align-items:center;gap:6px;max-width:260px;padding:3px 4px 3px 3px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);font-size:11.5px}
.tk2-attachThumb{width:28px;height:28px;object-fit:cover;border-radius:7px;flex:none}
.tk2-attachIcon{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;flex:none;
  color:var(--dsw-alias-label-secondary)}
.tk2-attachName{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}
.tk2-attachSize{flex:none;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;font-size:10.5px}
.tk2-attachDrop{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;flex:none;
  padding:0;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.tk2-attachDrop:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
/* File rows in the @ picker share the member row shape. */
.tk2-mentionFile{display:flex;align-items:center;gap:8px;font-size:12px}
.tk2-liveReply .tk-bubbleBot{opacity:.95}
.tk2-liveReply .tk-bubbleBot::after{content:'▍';margin-left:1px;animation:tk2-caret 1s steps(1,end) infinite}
@keyframes tk2-caret{50%{opacity:0}}
.tk-queued{margin-left:6px;font-size:10px;line-height:14px;padding:0 6px;border-radius:999px;corner-shape:round;
  background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-label-primary);font-weight:600}
.tk-routeChip{align-self:center;display:inline-flex;align-items:center;gap:6px;padding:3px 10px;
  border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-module-platform);
  font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk-routeChip b{font-weight:600;color:var(--dsw-alias-label-primary)}
.tk-sysRow{align-self:center;display:inline-flex;align-items:center;gap:7px;max-width:90%;
  padding:2px 8px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);animation:tk-in .18s var(--ds-ease-in-out)}
.tk-sysRow .tk-sysText{overflow-wrap:anywhere}
.tk-sysRow .tk-sysTime{font-family:var(--ds-font-family-code);font-size:10px}
.tk-sysErr{color:var(--dsw-alias-state-error-primary)}
.tk-dot{width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-idle-primary);flex:none}
.tk-dot.ok{background:var(--dsw-alias-state-success-primary)}
.tk-dot.queue{background:var(--dsw-alias-state-business-primary)}
.tk-dot.err{background:var(--dsw-alias-state-error-primary)}
.tk-dot.done{background:var(--dsw-alias-state-done-primary)}
@keyframes tk-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.tk-composer{flex:none;box-sizing:border-box;width:100%;padding:6px 0 16px}
.tk-composerCard{position:relative;display:flex;flex-direction:column;gap:6px;padding:12px 14px 10px;border:1px solid var(--dsw-alias-border-l4);
  border-radius:var(--dsw-radius-panel);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 94%,var(--dsw-alias-state-business-primary) 6%),var(--dsw-alias-bg-layer-1));
  box-shadow:var(--dsw-elevation-prominent);
  transition:box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 160ms var(--ds-ease-in-out)}
.tk-composerCard:focus-within{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 60%,var(--dsw-alias-border-l4));
  box-shadow:var(--dsw-elevation-prominent),0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent),0 8px 24px color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent);
  transform:translateY(-1px)}
.tk-composerInput{width:100%;box-sizing:border-box;min-height:52px;max-height:170px;padding:2px 0;border:0;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;resize:none}
.tk-composerInput::placeholder{color:var(--dsw-alias-label-tertiary)}
.tk-composerInput:focus,.tk-composerInput:focus-visible{outline:none}
.tk-root :is(button,a,input):focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.tk-root textarea:focus-visible{outline:none}
.tk-lineInput:focus,.tk-code:focus{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 65%,var(--dsw-alias-border-l4));
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 16%,transparent)}
.tk-composerBar{display:flex;align-items:center;gap:8px}
.tk-kbdHint{margin-left:auto;font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.tk-mentionPop{position:absolute;left:10px;right:10px;bottom:calc(100% + 6px);z-index:30;max-height:248px;overflow:auto;padding:4px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);
  box-shadow:var(--dsw-elevation-prominent);display:flex;flex-direction:column;gap:1px;
  transform-origin:bottom center;animation:tk-popIn .16s cubic-bezier(.2,.8,.2,1)}
@keyframes tk-popIn{from{opacity:0;transform:translateY(5px) scale(.985)}to{opacity:1;transform:none}}
.tk-mentionItem{display:flex;align-items:center;gap:8px;min-height:32px;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm);
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer;text-align:left}
.tk-mentionItem[aria-selected="true"]{background:var(--dsw-alias-bg-module-platform)}
@media (hover:hover){.tk-mentionItem:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.tk-mentionName{font-weight:600;white-space:nowrap}
.tk-mentionSlug{margin-left:auto;font-size:10.5px;color:var(--dsw-alias-label-secondary);font-family:var(--dsw-font-family-mono,ui-monospace,monospace)}
.tk-replyStrip{display:flex;align-items:center;gap:8px;min-width:0;padding:4px 6px 4px 0;border-radius:var(--dsw-radius-md);
  background:color-mix(in srgb, var(--dsw-alias-bg-module-platform) 55%, transparent);
  animation:tk-replyIn .2s cubic-bezier(.2,.8,.2,1)}
@keyframes tk-replyIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
.tk-replyBar{width:3px;align-self:stretch;border-radius:999px;background:var(--dsw-alias-state-business-primary);flex:none}
.tk-replyMain{min-width:0;display:flex;flex-direction:column;gap:1px;flex:1}
.tk-replyWho{font-size:10.5px;line-height:14px;font-weight:600;color:var(--dsw-alias-state-business-primary)}
.tk-replyText{font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-quote{display:flex;flex-direction:column;gap:1px;margin-bottom:6px;padding:4px 8px;border-left:2px solid currentColor;
  border-radius:var(--dsw-radius-xs);background:color-mix(in srgb, currentColor 8%, transparent);opacity:.9}
.tk-quoteWho{font-size:10px;line-height:13px;font-weight:600;opacity:.8}
.tk-quoteText{font-size:11.5px;line-height:16px;opacity:.75;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-dateSep{display:flex;align-items:center;justify-content:center;padding:2px 0;color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:16px}
.tk-dateSep span{padding:1px 10px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-module-platform)}
.tk-send{position:relative;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;padding:0;flex:none;margin-left:auto;
  border:0;border-radius:50%;corner-shape:round;cursor:pointer;
  background:radial-gradient(120% 120% at 30% 20%,color-mix(in srgb,#fff 24%,var(--dsw-alias-state-business-primary)),var(--dsw-alias-state-business-primary) 62%);
  color:var(--dsw-alias-label-on-color);
  box-shadow:0 4px 14px color-mix(in srgb,var(--dsw-alias-state-business-primary) 38%,transparent),
    inset 0 1px 0 color-mix(in srgb,#fff 30%,transparent);
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),opacity var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 130ms var(--ds-ease-in-out),box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
@media (hover:hover){.tk-send:hover:not([disabled]){transform:translateY(-1px) scale(1.04);filter:brightness(1.08);
  box-shadow:0 7px 20px color-mix(in srgb,var(--dsw-alias-state-business-primary) 50%,transparent),
    inset 0 1px 0 color-mix(in srgb,#fff 34%,transparent)}}
.tk-send:active:not([disabled]){transform:scale(.94)}
.tk-send.is-sending::after{content:"";position:absolute;inset:-4px;border-radius:50%;corner-shape:round;
  border:2px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent);
  animation:tk-sendRing 1.25s ease-out infinite}
@keyframes tk-sendRing{0%{transform:scale(.9);opacity:.9}75%,100%{transform:scale(1.45);opacity:0}}
.tk-send[disabled]{background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-tertiary);cursor:default;box-shadow:none}
.tk-spin{width:14px;height:14px;flex:none;border-radius:50%;corner-shape:round;animation:tk-rot .8s linear infinite;
  border:2px solid color-mix(in srgb, currentColor 30%, transparent);border-top-color:currentColor}
@keyframes tk-rot{to{transform:rotate(360deg)}}
.tk-kanban{flex:1;min-height:0;overflow:auto;box-sizing:border-box;width:100%;padding:2px 24px 12px;display:flex;flex-direction:column;gap:10px}
.tk-taskBar{display:flex;gap:8px;align-items:center;flex:none}
.tk-lineInput{flex:1;min-width:0;height:34px;box-sizing:border-box;padding:0 12px;
  border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 95%,var(--dsw-alias-state-business-primary) 5%),var(--dsw-alias-bg-layer-1));
  color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;
  box-shadow:inset 0 1px 2px color-mix(in srgb,#000 4%,transparent);
  transition:border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.tk-lineInput:focus{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 65%,var(--dsw-alias-border-l4));
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 16%,transparent)}
.tk-lineInput::placeholder{color:var(--dsw-alias-label-tertiary)}
/* A sheet body is a column flex container; a flex:1 field would stretch to the
   full pane height. Keep form fields at their natural one-line height. */
.tk-sheetBody > .tk-lineInput,.tk-basicEditor > .tk-lineInput,.tk-archTools > .tk-lineInput{flex:none;width:100%}
.tk-cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;align-items:stretch;flex:1;min-height:0}
.tk-col{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:var(--dsw-radius-xl);
  background:color-mix(in srgb, var(--dsw-alias-bg-module-platform) 45%, transparent);min-height:120px;overflow:auto}
.tk-colHead{display:flex;align-items:center;gap:8px;padding:0 2px}
.tk-colHead .tk-colName{flex:1;font-size:11.5px;line-height:16px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-secondary)}
.tk-task{display:flex;align-items:flex-start;gap:8px;padding:10px 11px;border:1px solid var(--dsw-alias-border-l4);
  border-radius:var(--dsw-radius-md);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 96%,var(--dsw-alias-state-business-primary) 4%),var(--dsw-alias-bg-layer-1));
  box-shadow:var(--dsw-elevation-panel);
  transition:box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 140ms var(--ds-ease-in-out)}
@media (hover:hover){.tk-task:hover{box-shadow:var(--dsw-elevation-prominent),0 5px 14px color-mix(in srgb,#000 9%,transparent);
  border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,var(--dsw-alias-border-l4));transform:translateY(-1px)}}
.tk-taskMain{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.tk-taskSubject{font-size:12.5px;line-height:19px;font-weight:600;overflow-wrap:anywhere}
.tk-task[data-status="completed"] .tk-taskSubject{color:var(--dsw-alias-label-secondary);text-decoration:line-through}
.tk-taskMeta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary)}
.tk-taskError{font-size:11px;line-height:16px;color:var(--dsw-alias-state-error-primary);margin-top:4px;white-space:pre-wrap;overflow-wrap:anywhere}
.tk-taskId{font-family:var(--ds-font-family-code);font-size:10px}
.tk-check{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;flex:none;
  border:.5px solid var(--dsw-alias-border-l3);border-radius:50%;corner-shape:round;background:transparent;
  color:var(--dsw-alias-label-tertiary);cursor:pointer;
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),color var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
@media (hover:hover){.tk-check:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.tk-check[data-done="true"]{background:var(--dsw-alias-state-success-tertiary);border-color:transparent;color:var(--dsw-alias-state-success-primary)}
.tk-colEmpty{display:flex;align-items:center;justify-content:center;min-height:56px;border:1px dashed var(--dsw-alias-border-l3);
  border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.tk-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px 24px;min-height:0}
.tk-emptyOrb{position:relative;display:flex;align-items:center;justify-content:center;width:72px;height:72px;border-radius:50%;corner-shape:round;
  color:var(--dsw-alias-label-on-color);
  background:linear-gradient(135deg, var(--dsw-alias-state-business-primary), color-mix(in srgb, var(--dsw-alias-state-business-primary) 50%, var(--dsw-alias-state-done-primary)));
  box-shadow:0 10px 28px color-mix(in srgb, var(--dsw-alias-state-business-primary) 28%, transparent);
  animation:tk-emptyFloat 4.5s ease-in-out infinite}
.tk-emptyOrb::after{content:"";position:absolute;inset:-7px;border-radius:50%;corner-shape:round;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 28%,transparent);
  animation:tk-emptyRing 2.8s ease-out infinite}
@keyframes tk-emptyFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
@keyframes tk-emptyRing{0%{transform:scale(.92);opacity:.8}75%,100%{transform:scale(1.22);opacity:0}}
.tk-emptyOrb .tk-icon{width:30px;height:30px}
.tk-emptyTitle{font-size:15px;line-height:22px;font-weight:600;color:var(--dsw-alias-label-primary)}
.tk-emptyHint{max-width:330px;text-align:center;font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-secondary)}
.tk-railEmpty{padding:10px;display:flex;flex-direction:column;align-items:flex-start;gap:8px}
.tk-railEmptyText{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.tk-railSearch{display:flex;align-items:center;gap:6px;margin:0 10px 6px;height:28px;padding:0 8px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:8px;
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 96%,var(--dsw-alias-state-business-primary) 4%),var(--dsw-alias-bg-layer-1));
  transition:border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.tk-railSearch:focus-within{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 60%,var(--dsw-alias-border-l4));
  box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent)}
.tk-railSearch .tk-icon{width:12px;height:12px;color:var(--dsw-alias-label-secondary)}
.tk-railInput{flex:1;min-width:0;height:24px;border:0;background:transparent;color:var(--dsw-alias-label-primary);
  font:inherit;font-size:11.5px;outline:none}
.tk-railInput::placeholder{color:var(--dsw-alias-label-secondary)}
.tk-footBtn{height:22px;margin-left:auto;padding:0 8px;border:0;border-radius:6px;background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:10.5px;cursor:pointer;
  transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),color var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
@media (hover:hover){.tk-footBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.tk-shortcuts{width:min(420px,94%)}
.tk-shortcutList{display:flex;flex-direction:column}
.tk-shortcut{display:flex;align-items:center;gap:10px;padding:8px 2px;border-bottom:1px dashed var(--dsw-alias-border-l2)}
.tk-shortcut:last-child{border-bottom:0}
.tk-shortcutLabel{flex:1;min-width:0;font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-primary)}
.tk-keys{display:flex;align-items:center;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.tk-kbd{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 6px;
  border:1px solid var(--dsw-alias-border-l3);border-bottom-width:2px;border-radius:5px;
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 92%,#fff 8%),var(--dsw-alias-bg-layer-1));
  font-family:var(--ds-font-family-code);font-size:10.5px;line-height:14px;color:var(--dsw-alias-label-primary)}
.tk-foot{display:flex;align-items:center;gap:14px;flex-wrap:wrap;flex:none;padding:8px 24px;
  border-top:.5px solid var(--dsw-alias-border-l2);font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk-seam{display:inline-flex;align-items:center;gap:5px}
.tk-footRight{margin-left:auto;font-variant-numeric:tabular-nums}
.tk-tabBadge{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;margin-left:5px;
  border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-module-platform);
  font-size:9.5px;line-height:12px;font-weight:600;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk-taskTools{display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap}
.tk-taskSearch{width:180px}
.tk-taskForm{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);flex:none}
.tk-desc{min-height:64px}
.tk-depChips{display:flex;flex-wrap:wrap;gap:6px;max-height:104px;overflow:auto}
.tk-depChip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l3);
  border-radius:999px;corner-shape:round;background:transparent;color:var(--dsw-alias-label-secondary);
  font:inherit;font-size:11px;cursor:pointer}
.tk-depChip[aria-pressed="true"]{border-color:transparent;background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-label-primary)}
.tk-taskActions{display:flex;align-items:center;gap:4px;flex:none;margin-top:2px}
.tk-taskAction{height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer;white-space:nowrap}
@media (hover:hover){.tk-taskAction:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.tk-taskAction.primary{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.tk-taskAction:disabled{opacity:.45;cursor:not-allowed}
@media (hover:hover){.tk-taskAction:disabled:hover{background:transparent;color:var(--dsw-alias-label-secondary)}
  .tk-taskAction.primary:disabled:hover{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}}
.tk-taskOpen{padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.tk-taskOpen:hover{text-decoration:underline;text-underline-offset:2px}
.tk-sheetMask{position:absolute;inset:0;z-index:40;background:color-mix(in srgb, var(--dsw-alias-bg-base) 50%, transparent)}
.tk-sheet{position:absolute;top:0;right:0;bottom:0;z-index:41;width:min(380px,94%);display:flex;flex-direction:column;
  background:var(--dsw-alias-bg-layer-1);border-left:1px solid var(--dsw-alias-border-l4);box-shadow:var(--dsw-elevation-prominent);
  animation:tk-sheet-in .18s var(--ds-ease-in-out)}
@keyframes tk-sheet-in{from{transform:translateX(14px);opacity:.65}to{transform:none;opacity:1}}
.tk-sheetHead{display:flex;align-items:center;gap:8px;padding:14px 16px 10px;border-bottom:.5px solid var(--dsw-alias-border-l2)}
.tk-sheetTitle{flex:1;min-width:0;font-size:15px;line-height:22px;font-weight:600;overflow-wrap:anywhere}
.tk-sheetBody{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;
  padding:12px 16px;display:flex;flex-direction:column;gap:10px}
.tk-sheetDesc{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-primary)}
.tk-sheetFoot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:10px 16px;border-top:.5px solid var(--dsw-alias-border-l2)}
.tk-sheetFootSplit{flex-wrap:nowrap;align-items:center;gap:8px}
.tk-sheetFootScroll{display:flex;align-items:center;gap:6px;flex:1;min-width:0;overflow-x:auto;scrollbar-width:none;-ms-overflow-style:none}
.tk-sheetFootScroll::-webkit-scrollbar{display:none}
.tk-sheetFootScroll>*{flex:none}
.tk-sheetFootCommit{display:flex;align-items:center;gap:6px;flex:none;margin-left:auto}
@media (max-width:600px){
  .tk-sheetFootSplit{flex-wrap:wrap;padding:8px 12px;gap:6px}
  .tk-sheetFootScroll{flex:1 1 100%;width:100%}
  .tk-sheetFootCommit{width:100%;justify-content:flex-end;padding-top:6px;border-top:.5px solid var(--dsw-alias-border-l2)}
}
.tk-run{display:flex;flex-direction:column;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:12px;background:var(--dsw-alias-bg-layer-1);transition:border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.tk-run[open]{border-color:var(--dsw-alias-border-l4);box-shadow:var(--dsw-elevation-panel)}
.tk-runHead{display:flex;align-items:center;gap:7px;min-width:0;list-style:none;cursor:pointer}
.tk-runHead::-webkit-details-marker{display:none}
.tk-runHead:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:6px}
.tk-runDot{width:7px;height:7px;border-radius:50%;corner-shape:round;flex:none;background:var(--dsw-alias-state-success-primary)}
.tk-runDot[data-state="error"]{background:var(--dsw-alias-state-error-primary)}
.tk-runBot{font-size:12.5px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary);flex:none}
.tk-runMeta{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.tk-runTime{margin-left:auto;flex:none;font-size:10px;line-height:15px;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code);white-space:nowrap}
.tk-runSteps{display:flex;flex-direction:column;gap:3px;margin-top:8px;padding-top:7px;
  border-top:1px dashed var(--dsw-alias-border-l2)}
.tk-runStep{display:flex;align-items:baseline;gap:6px;min-width:0;font-size:10.5px;line-height:15px;
  color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-runStepMark{width:11px;flex:none;text-align:center;color:var(--dsw-alias-state-success-primary)}
.tk-runStep[data-state="failed"] .tk-runStepMark{color:var(--dsw-alias-state-error-primary)}
.tk-runSkel{display:flex;flex-direction:column;gap:8px}
.tk-runEmpty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:28px 10px;
  color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;text-align:center}
.tk-runEmpty .tk-icon{width:24px;height:24px;margin-bottom:2px}
.tk-play{display:flex;flex-direction:column;gap:7px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.tk-playHead{display:flex;align-items:center;gap:8px}
.tk-playName{flex:1;min-width:0;font-size:13px;line-height:19px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.tk-playCount{flex:none;font-size:10.5px;line-height:14px;color:var(--dsw-alias-label-secondary)}
.tk-playSteps{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:3px;
  font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-primary)}
.tk-playSteps li::marker{color:var(--dsw-alias-label-secondary);font-weight:600}
.tk-playRun{align-self:flex-start;height:30px;margin-top:2px}
.tk-sheetLabel{font-size:10.5px;line-height:15px;font-weight:600;letter-spacing:.05em;color:var(--dsw-alias-label-secondary)}
.tk-toastWrap{position:absolute;left:24px;bottom:18px;z-index:60;display:flex;flex-direction:column;gap:6px;pointer-events:none}
.tk-toast{pointer-events:auto;display:flex;align-items:center;gap:8px;max-width:min(420px,70vw);padding:8px 12px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);
  box-shadow:var(--dsw-elevation-prominent);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);
  animation:tk-toastIn .24s cubic-bezier(.2,.8,.2,1)}
@keyframes tk-toastIn{from{opacity:0;transform:translateX(-10px) scale(.97)}to{opacity:1;transform:none}}
.tk-toast.err{border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l4))}
.tk-toast .tk-dot{margin-top:1px}
.tk-paletteMask{position:absolute;inset:0;z-index:50;background:color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent);
  display:flex;justify-content:center;align-items:flex-start;padding-top:12vh}
.tk-palette{width:min(560px,92%);max-height:62%;display:flex;flex-direction:column;overflow:hidden;
  border:1px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-bg-layer-1);
  box-shadow:var(--dsw-elevation-prominent);animation:tk-in .16s var(--ds-ease-in-out)}
.tk-paletteInput{height:44px;padding:0 14px;border:0;border-bottom:.5px solid var(--dsw-alias-border-l2);
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;outline:none}
.tk-paletteInput::placeholder{color:var(--dsw-alias-label-secondary)}
.tk-paletteList{overflow:auto;padding:4px;display:flex;flex-direction:column;gap:1px}
.tk-paletteItem{display:flex;align-items:center;gap:8px;height:34px;padding:0 10px;border:0;border-radius:var(--dsw-radius-sm);
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer;text-align:left}
.tk-paletteItem[data-active="true"]{background:var(--dsw-alias-bg-module-platform)}
.tk-paletteHint{margin-left:auto;font-size:10.5px;color:var(--dsw-alias-label-secondary)}
.tk-paletteEmpty{padding:14px;text-align:center;font-size:12px;color:var(--dsw-alias-label-secondary)}
.tk-paletteFoot{padding:6px 12px;border-top:.5px solid var(--dsw-alias-border-l2);font-size:10.5px;color:var(--dsw-alias-label-secondary)}
.tk-tplGallery{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.tk-tplCard{position:relative;display:flex;flex-direction:column;gap:2px;padding:9px 10px;overflow:hidden;
  border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-base) 95%,var(--dsw-alias-state-business-primary) 5%),var(--dsw-alias-bg-base));
  color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;
  transition:border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    background var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 140ms var(--ds-ease-in-out),box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.tk-tplCard::before{content:"";position:absolute;left:0;right:0;top:0;height:2px;opacity:0;
  background:linear-gradient(90deg,var(--dsw-alias-state-business-primary),transparent 80%);
  transition:opacity var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
@media (hover:hover){.tk-tplCard:hover{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 40%,var(--dsw-alias-border-l4));
  background:var(--dsw-alias-interactive-bg-hover);transform:translateY(-2px);
  box-shadow:0 6px 16px color-mix(in srgb,#000 10%,transparent)}
  .tk-tplCard:hover::before{opacity:1}}
.tk-tplCard:active{transform:scale(.985)}
.tk-tplName{font-size:12px;line-height:17px;font-weight:600}
.tk-tplSub{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary)}
.tk-preview{display:flex;flex-direction:column;gap:4px;padding:9px 10px;border-radius:var(--dsw-radius-md);
  background:var(--dsw-alias-bg-base);border:.5px solid var(--dsw-alias-border-l2);font-size:11.5px;line-height:17px}
.tk-previewErr{color:var(--dsw-alias-state-error-primary)}
.tk-importTabs{display:inline-flex;gap:2px;padding:2px;border-radius:var(--dsw-radius-md);
  background:var(--dsw-alias-bg-module-platform)}
.tk-importTab{height:26px;padding:0 10px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap}
.tk-importTab[aria-selected="true"]{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
  box-shadow:var(--dsw-elevation-raised)}
.tk-botTools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.tk-catChips{display:flex;gap:4px;overflow-x:auto;padding-bottom:2px;flex:1;min-width:0}
/* In the member sheet the chips are a body child, not a row tool; flex:1 there
   would grow vertically and push the list to the bottom of the pane. */
.tk-sheetBody > .tk-catChips{flex:none}
.tk-catChip{height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;corner-shape:round;
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:10.5px;cursor:pointer;white-space:nowrap}
.tk-catChip[aria-pressed="true"]{border-color:var(--dsw-alias-state-business-primary);
  background:color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent);
  color:var(--dsw-alias-label-primary)}
.tk-botList{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:280px;overflow:auto;
  padding:2px;border-radius:var(--dsw-radius-md)}
.tk-botCard{display:flex;align-items:flex-start;gap:8px;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  font:inherit;text-align:left;cursor:pointer;min-width:0;
  transition:border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    background var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    transform 140ms var(--ds-ease-in-out),box-shadow var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.tk-botCard[aria-pressed="true"]{border-color:var(--dsw-alias-state-business-primary);
  background:color-mix(in srgb, var(--dsw-alias-state-business-primary) 9%, var(--dsw-alias-bg-base));
  box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent)}
@media (hover:hover){.tk-botCard:hover{border-color:var(--dsw-alias-border-l4);transform:translateY(-1px);
  box-shadow:0 4px 10px color-mix(in srgb,#000 9%,transparent)}}
.tk-botCard:active{transform:scale(.99)}
.tk-botCheck{display:flex;align-items:center;justify-content:center;flex:none;width:20px;height:20px;border-radius:50%;
  corner-shape:round;border:1px solid var(--dsw-alias-border-l3);font-size:10px;line-height:1;
  color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1)}
.tk-botCard[aria-pressed="true"] .tk-botCheck{background:var(--dsw-alias-state-business-primary);
  border-color:transparent;color:var(--dsw-alias-label-on-color);font-weight:600}
.tk-botMain{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}
.tk-botName{display:flex;align-items:baseline;gap:6px;font-size:12px;line-height:17px;font-weight:600}
.tk-botSlug{font-family:var(--ds-font-family-code);font-size:9.5px;font-weight:400;color:var(--dsw-alias-label-secondary)}
.tk-botPersona{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary);
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tk-botCat{flex:none;font-size:9.5px;line-height:14px;padding:0 5px;border-radius:999px;corner-shape:round;
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary)}
.tk-botBar{display:flex;align-items:center;gap:8px;padding-top:8px;border-top:.5px solid var(--dsw-alias-border-l2);flex-wrap:wrap}
.tk-botBar .tk-lineInput{flex:1;min-width:150px}
.tk-botCount{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.tk-botCount strong{color:var(--dsw-alias-label-primary);font-weight:600}
.tk-botCount.over{color:var(--dsw-alias-state-warn-primary)}
.tk-botCount.over strong{color:var(--dsw-alias-state-warn-primary)}
.tk-roomEdit{box-sizing:border-box;width:calc(100% - 48px);margin:0 24px 12px;padding:10px;display:flex;flex-direction:column;gap:8px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1)}
.tk-roomEditGrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.tk-roomEditField{display:flex;flex-direction:column;gap:4px;min-width:0}
.tk-sheetWide{width:min(560px,96%)}
.tk-footSpacer{flex:1}
.tk-formErr{padding:7px 9px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-interactive-bg-hover-danger);
  color:var(--dsw-alias-state-error-primary);font-size:11.5px;line-height:17px}
.tk-botSlug{font-family:var(--ds-font-family-code);font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-secondary);
  overflow-wrap:anywhere}
.tk-botPersona{min-height:116px;max-height:230px}
.tk-modelHead{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.tk-agentHead{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.tk-agentSeg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;padding:3px;border-radius:var(--dsw-radius-md);
  background:var(--dsw-alias-bg-module-platform)}
.tk-agentOpt{height:30px;padding:0 10px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;cursor:pointer}
.tk-agentOpt[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
  box-shadow:var(--dsw-elevation-raised);font-weight:600}
.tk-agentOpt:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.tk-acpAdvanced{margin-top:10px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;padding:8px 10px;background:var(--dsw-alias-bg-layer-1)}
.tk-acpAdvanced>summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:600}
.tk-acpAdvanced[open]>summary{margin-bottom:10px;color:var(--dsw-alias-label-primary)}
.tk-acpFields{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.tk-acpWide{grid-column:1 / -1}
.tk-acpText{box-sizing:border-box;width:100%;min-height:50px;max-height:130px;padding:7px 8px;resize:vertical;
  border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  font-family:var(--ds-font-family-code);font-size:11.5px;line-height:16px}
.tk-acpText:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.tk-acpText::placeholder{color:var(--dsw-alias-label-tertiary)}
.tk-acpNote{padding:7px 9px;border-radius:var(--dsw-radius-md);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 6%,var(--dsw-alias-bg-base));
  color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.tk-acpTest{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.tk-acpStatus{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.tk-acpStatus[data-kind="ok"]{color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 72%,var(--dsw-alias-label-primary))}
.tk-acpStatus[data-kind="err"]{color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 78%,var(--dsw-alias-label-primary))}
.tk-modelFields{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.4fr);gap:8px;align-items:end}
.tk-modelFields.compact{grid-template-columns:132px minmax(0,1fr);gap:6px}
.tk-modelField{display:flex;flex-direction:column;gap:3px;min-width:0}
.tk-modelLabel{font-size:10px;line-height:14px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-secondary)}
.tk-modelSelect,.tk-modelInput{box-sizing:border-box;width:100%;height:30px;padding:0 8px;
  border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:11.5px;line-height:16px}
.tk-modelSelect:focus-visible,.tk-modelInput:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.tk-modelInput::placeholder{color:var(--dsw-alias-label-tertiary)}
.tk-mainBotNote{display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-md);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,var(--dsw-alias-bg-base));
  color:var(--dsw-alias-label-primary);font-size:11.5px;line-height:17px}
.tk-mainBotAvatar{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;
  border-radius:50%;corner-shape:round;color:var(--dsw-alias-label-on-color);font-size:10px;font-weight:600}
.tk-picked{display:flex;flex-direction:column;gap:4px;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base)}
.tk-pickedRow{display:grid;grid-template-columns:24px minmax(80px,140px) minmax(0,1fr);align-items:center;gap:8px;min-width:0}
.tk-pickedMain{color:var(--dsw-alias-label-secondary);font-size:11px}
.tk-pickedAvatar{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;
  corner-shape:round;color:var(--dsw-alias-label-on-color);font-size:10px;font-weight:600}
.tk-pickedName{font-size:11.5px;line-height:17px;font-weight:600;color:var(--dsw-alias-label-primary);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-pickedModel{font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk-libSummary{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;line-height:17px;
  color:var(--dsw-alias-label-secondary)}
.tk-libAdd{height:28px;margin-left:auto}
.tk-basicEditor{display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid var(--dsw-alias-border-l4);
  border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base)}
.tk-basicContentInput{min-height:120px}
.tk-basicCard{display:grid;grid-template-columns:22px minmax(0,1fr);gap:8px;padding:9px 10px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);
  transition:border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    background var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.tk-basicCard[data-on="true"]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 48%,var(--dsw-alias-border-l4));
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 6%,var(--dsw-alias-bg-layer-1))}
.tk-basicCheck{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-top:1px;
  padding:0;border:1px solid var(--dsw-alias-border-l3);border-radius:50%;corner-shape:round;background:transparent;
  color:var(--dsw-alias-label-on-color);font-size:10px;font-weight:700;cursor:pointer}
.tk-basicCheck[aria-pressed="true"]{background:var(--dsw-alias-state-business-primary);border-color:transparent}
.tk-basicCheck:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.tk-basicBody{min-width:0;display:flex;flex-direction:column;gap:4px}
.tk-basicTop{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}
.tk-basicTitle{font-size:12.5px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
.tk-basicCat{font-size:9.5px;line-height:14px;padding:0 5px;border-radius:999px;corner-shape:round;
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary)}
.tk-basicText{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-primary);white-space:pre-wrap;overflow-wrap:anywhere}
.tk-basicActions{display:flex;align-items:center;gap:10px;margin-top:1px}
.tk-textBtn{padding:0;border:0;background:transparent;color:var(--dsw-alias-state-business-primary);font:inherit;
  font-size:10.5px;line-height:16px;cursor:pointer}
.tk-textBtn:hover{text-decoration:underline;text-underline-offset:2px}
.tk-textBtn.danger{color:var(--dsw-alias-state-error-primary)}
.tk-archTools{display:grid;grid-template-columns:minmax(0,1fr) 132px;gap:8px;align-items:center}
.tk-archRoom{display:flex;flex-direction:column;gap:6px;padding-top:4px}
.tk-archRoomHead{display:flex;align-items:baseline;gap:8px;padding-bottom:2px;border-bottom:1px dashed var(--dsw-alias-border-l2)}
.tk-archRoomName{flex:1;min-width:0;font-size:12.5px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
.tk-archRoomCount{font-size:10px;line-height:14px;color:var(--dsw-alias-label-secondary)}
.tk-archGoal{font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk-qa{display:flex;flex-direction:column;gap:5px;padding:9px 10px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1)}
.tk-qaQ,.tk-qaA{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;white-space:pre-wrap}
.tk-qaA{color:var(--dsw-alias-label-primary);padding-top:5px;border-top:1px dashed var(--dsw-alias-border-l2)}
.tk-qaWho{display:inline-block;margin-right:6px;font-size:9.5px;line-height:14px;font-weight:600;
  color:var(--dsw-alias-label-secondary);white-space:nowrap}
.tk-qaActions{display:flex;justify-content:flex-end;gap:10px;margin-top:1px}
.tk-archMore{align-self:center;margin-top:2px}
.tk-libEmpty{display:flex;flex-direction:column;align-items:center;gap:5px;padding:26px 8px;text-align:center;
  color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.tk-libEmpty .tk-icon{width:22px;height:22px;margin-bottom:2px}
@container (min-width: 1081px){
  /* The function panel owns the search and the footer on wide screens; the
     transcript keeps only its messages and composer. */
  .tk-convoBar{display:none}
  .tk-foot{display:none}
  .tk-feed.is-contextHidden .tk-convoBar{display:flex}
  .tk-root.is-contextHidden .tk-foot{display:flex}
}
@container (max-width: 1080px){
  /* 252px room rail + 48px feed padding + 18px gap + 320px context leaves the
     chat under 440px here; the peer's 1040px window includes its own sidebar,
     so the panel threshold must include the room rail too. */
  .tk-feed{grid-template-columns:minmax(0,1fr)}
  .tk-context{display:none}
}
@container (max-width: 768px){
  .tk-body{flex-direction:column}
  .tk-rail{width:auto;border-right:0;border-bottom:.5px solid var(--dsw-alias-border-l2)}
  .tk-railHead{padding:10px 16px 6px}
  .tk-railScroll{flex-direction:row;overflow-x:auto;padding:0 12px 10px}
  .tk-room{width:auto;flex:none;max-width:230px}
  .tk-roomSub{display:none}
  .tk-railEmpty{flex-direction:row;align-items:center;padding:4px 12px 10px}
  .tk-hero{padding:16px 16px 14px;flex-wrap:wrap}
  .tk-heroRight{width:100%;justify-content:flex-start}
  .tk-top{flex-wrap:wrap;padding:8px 12px;gap:7px}
  .tk-topBrand{min-width:0;max-width:none;flex:1}
  .tk-topActions{order:2}
  .tk-topSearch{display:none}
  .tk2-roomWrap{order:3;width:100%;flex:none;min-width:0}
  .tk-roomStrip{order:3;width:100%;flex:none;padding-bottom:1px}
  .tk-workHead{flex-wrap:wrap;gap:7px}
  .tk-workActions{order:2;width:100%;margin-left:0;overflow-x:auto;gap:6px;padding-bottom:2px;scrollbar-width:none}
  .tk-workActions::-webkit-scrollbar{display:none}
  .tk-runFields{grid-template-columns:1fr}
  .tk-workHead,.tk-members{padding-left:16px;padding-right:16px}
  .tk-alert,.tk-import{margin-left:16px;margin-right:16px;width:calc(100% - 32px)}
  .tk-feed,.tk-kanban{padding-left:16px;padding-right:16px}
  .tk-kbdHint{display:none}
  .tk-cols{grid-template-columns:1fr}
  .tk-msg{max-width:92%}
  .tk-tplGallery{grid-template-columns:1fr}
  .tk-botList{grid-template-columns:1fr;max-height:320px}
  .tk-botBar .tk-lineInput{min-width:100%}
  .tk-sheet{width:100%;border-left:0}
  .tk-sheetWide{width:100%}
  .tk-roomEditGrid,.tk-modelFields,.tk-modelFields.compact,.tk-acpFields,.tk-archTools{grid-template-columns:1fr}
  .tk-pickedRow{grid-template-columns:24px minmax(0,1fr)}
  .tk-pickedRow .tk-modelFields{grid-column:1 / -1}
  .tk-toastWrap{left:16px;right:16px;bottom:12px}
  .tk-roomEdit{margin-left:16px;margin-right:16px;width:calc(100% - 32px)}
  .tk-taskSearch{width:120px}
}
/* Phone widths: the host hides the main panel under 730px; the root becomes a
   full-screen sheet (see the media rule below), so every block is compact. */
@container (max-width: 600px){
  .tk-top{padding:6px 10px;gap:6px}
  .tk-topBrand{flex-direction:row;align-items:center;gap:6px}
  .tk-eyebrow,.tk-topSub{display:none}
  .tk-topTitle{font-size:14px;line-height:18px}
  .tk-topActions{gap:4px}
  .tk2-roomWrap{order:3;width:100%}
  .tk-roomStrip{gap:4px;padding:1px 0}
  .tk-roomTab{height:34px;max-width:158px;padding:0 8px 0 5px;gap:5px}
  .tk-roomTabAvatar{width:24px;height:24px;font-size:10px}
  .tk-roomTabSub{display:none}
  .tk-roomTabName{font-size:11.5px;line-height:16px}
  .tk-workHead{padding:6px 12px 4px;gap:5px}
  .tk-roomTitle{font-size:17px;line-height:22px}
  .tk-roomMeta{font-size:10.5px;line-height:15px;gap:4px;flex-wrap:nowrap;overflow:hidden}
  .tk2-goalChip{display:none}
  .tk-workActions{gap:5px}
  .tk-workActions > *{flex:none}
  .tk-seg{flex:none}
  .tk-segBtn{height:24px;padding:0 9px;font-size:11px;line-height:16px;white-space:nowrap}
  .tk2-toolBtn{height:26px;padding:0 7px;font-size:10.5px}
  .tk2-toolBtn .tk-icon{width:12px;height:12px}
  .tk-iconBtn,.tk-contextToggle{width:26px;height:26px}
  .tk-members{flex-wrap:nowrap;overflow-x:auto;gap:6px;padding:0 12px 7px;scrollbar-width:none}
  .tk-members::-webkit-scrollbar{display:none}
  .tk-member{flex:0 0 auto;height:auto;padding:4px 8px 4px 4px;gap:6px;max-width:180px;border-radius:12px}
  .tk-memberAvatar{width:26px;height:26px;font-size:10px}
  .tk-memberName{font-size:11.5px;line-height:16px;max-width:110px}
  .tk2-memberMeta,.tk-memberRole,.tk-memberGauge,.tk2-crown{display:none}
  .tk-feed{padding:0 12px;gap:12px}
  .tk-msg{max-width:100%}
  .tk-bubbleUser,.tk-bubbleBot{padding:8px 11px;font-size:12.5px;line-height:18px}
  .tk-composer{padding:2px 0 6px}
  .tk-composerCard{padding:6px 8px 5px;gap:3px;border-radius:14px}
  .tk2-composerTop{flex-wrap:nowrap;overflow-x:auto;padding-bottom:1px;scrollbar-width:none}
  .tk2-composerTop::-webkit-scrollbar{display:none}
  .tk2-quickChip{height:19px;padding:0 6px;font-size:10px;flex:none}
  .tk2-composerTools{display:none}
  .tk2-miniBtn{width:22px;height:22px}
  .tk-composerInput{min-height:34px;max-height:96px;font-size:12px;line-height:17px}
  .tk-send{width:28px;height:28px;margin-left:auto}
  .tk-kbdHint{display:none}
  .tk-foot{padding:5px 10px;gap:8px;flex-wrap:nowrap;overflow:hidden;font-size:10px;line-height:14px}
  .tk-seam{display:none}
  .tk-footBtn{height:20px;padding:0 6px;font-size:10px;margin-left:0}
  .tk-footRight{margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
}
@media (max-width: 730px){
  /* The host gives a global panel zero width here; fixed positioning escapes
     that clip so Team Rooms stays usable on a phone. The top inset leaves the
     shell's own header (and its sidebar opener) uncovered: a full-bleed panel
     used to swallow that button, which made the drawer unreachable from here. */
  .tk-root{position:fixed;inset:0;z-index:80;width:100vw;
    height:100dvh;border-radius:0;box-shadow:none}
  .tk-mobileBack{display:inline-flex}
}
/* ===================== 0.23 product pass ===================== */
/* The 0.22 layout is intact; everything below adds a second layer of
   product affordances without changing the host tokens. New selectors use a
   tk2- prefix so a future redesign can delete this block in one piece. */
.tk-top{position:sticky;top:0;z-index:24;
  backdrop-filter:blur(16px) saturate(1.18);-webkit-backdrop-filter:blur(16px) saturate(1.18);
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-base) 78%,transparent),color-mix(in srgb,var(--dsw-alias-bg-base) 92%,transparent));
  box-shadow:0 8px 26px color-mix(in srgb,#000 7%,transparent)}
.tk-top::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:1px;pointer-events:none;
  background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--dsw-alias-state-business-primary) 34%,transparent),color-mix(in srgb,var(--dsw-alias-state-warn-primary) 20%,transparent),transparent)}
.tk2-tip{position:relative}
.tk2-tip[data-tip]::before{content:attr(data-tip);position:absolute;left:50%;top:calc(100% + 7px);z-index:90;
  transform:translate(-50%,-3px);opacity:0;pointer-events:none;white-space:nowrap;
  padding:4px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
  border:1px solid var(--dsw-alias-border-l4);box-shadow:var(--dsw-elevation-prominent);
  font-size:10.5px;line-height:15px;font-weight:500;
  transition:opacity .14s ease,transform .14s ease}
@media (hover:hover){.tk2-tip[data-tip]:hover::before,.tk2-tip[data-tip]:focus-visible::before{opacity:1;transform:translate(-50%,0)}}
.tk2-toolBtn{position:relative;overflow:hidden;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px;border:1px solid var(--dsw-alias-border-l3);
  border-radius:var(--dsw-radius-md);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 86%,transparent);
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;line-height:16px;font-weight:500;cursor:pointer;
  transition:background .16s ease,border-color .16s ease,color .16s ease,transform .14s ease,box-shadow .16s ease}
.tk2-toolBtn::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;
  background:linear-gradient(100deg,transparent 30%,color-mix(in srgb,#fff 20%,transparent) 50%,transparent 70%);
  transform:translateX(-70%);transition:opacity .18s ease,transform .45s ease}
@media (hover:hover){.tk2-toolBtn:hover::after{opacity:1;transform:translateX(70%)}}
.tk2-toolBtn:active{transform:translateY(0) scale(.97)}
.tk2-toolBtn .tk-icon{width:14px;height:14px}
.tk2-toolBtn .tk2-toolLabel{max-width:90px;overflow:hidden;white-space:nowrap;opacity:1;transition:max-width .22s ease,opacity .16s ease}
@media (max-width: 1100px){
  .tk2-toolBtn .tk2-toolLabel{max-width:0;opacity:0}
  .tk2-toolBtn:hover .tk2-toolLabel,.tk2-toolBtn:focus-visible .tk2-toolLabel{max-width:90px;opacity:1}
}
@media (hover:hover){.tk2-toolBtn:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l4);
  color:var(--dsw-alias-label-primary);transform:translateY(-1px);box-shadow:0 4px 12px color-mix(in srgb,#000 10%,transparent)}
  .tk2-toolBtn:hover .tk2-toolLabel{max-width:90px;opacity:1}}
.tk2-toolBtn.primary{background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1));
  border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 40%,var(--dsw-alias-border-l3));color:var(--dsw-alias-label-primary)}
.tk2-toolBtn.ghost{background:transparent;border-color:transparent;box-shadow:none}
.tk2-toolBtn.danger{color:var(--dsw-alias-state-error-primary);
  border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 34%,var(--dsw-alias-border-l3));
  background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,var(--dsw-alias-bg-layer-1))}
.tk2-toolBar{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.tk2-badge{display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 7px;border-radius:999px;corner-shape:round;
  border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-module-platform);
  color:var(--dsw-alias-label-secondary);font-size:10px;line-height:14px;font-weight:600;white-space:nowrap}
.tk2-badge.ok{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 30%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 9%,transparent)}
.tk2-badge.live{color:var(--dsw-alias-state-business-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 32%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 9%,transparent)}
.tk2-badge.warn{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 32%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 9%,transparent)}
.tk2-badge.err{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 32%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent)}
.tk2-badge .tk-dot{width:5px;height:5px}
.tk2-cardHead{display:flex;align-items:center;gap:7px;min-width:0}
.tk2-cardIcon{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;flex:none;border-radius:6px;
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);
  color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 70%,var(--dsw-alias-label-primary))}
.tk2-cardIcon .tk-icon{width:12px;height:12px}
.tk2-cardAction{margin-left:auto;font-size:10.5px;color:var(--dsw-alias-label-secondary);border:0;background:transparent;
  cursor:pointer;padding:2px 4px;border-radius:5px}
@media (hover:hover){.tk2-cardAction:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.tk-card{transition:border-color .18s ease,box-shadow .18s ease,transform .18s ease;position:relative;overflow:hidden;flex:0 0 auto}
.tk-context>.tk-card{flex:0 0 auto}
.tk-card::before{content:"";position:absolute;left:0;top:12px;bottom:12px;width:2px;border-radius:2px;
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent),transparent);opacity:.55}
@media (hover:hover){.tk-card:hover{border-color:var(--dsw-alias-border-l4);box-shadow:var(--dsw-elevation-prominent),0 8px 22px color-mix(in srgb,#000 7%,transparent);transform:translateY(-1px)}}
.tk-cardTitle{gap:6px;align-items:center;display:flex}
.tk2-field{display:flex;align-items:center;gap:6px;height:32px;padding:0 9px;box-sizing:border-box;
  border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);
  box-shadow:inset 0 1px 2px color-mix(in srgb,#000 5%,transparent);transition:border-color .16s ease,box-shadow .16s ease}
.tk2-field:focus-within{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 62%,var(--dsw-alias-border-l4));
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent)}
.tk2-field .tk-icon{width:13px;height:13px;color:var(--dsw-alias-label-secondary)}
.tk2-field input{flex:1;min-width:0;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;outline:none}
.tk2-field input::placeholder{color:var(--dsw-alias-label-tertiary)}
.tk2-fieldCount{flex:none;font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk2-fieldClear{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border:0;border-radius:4px;
  background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0}
.tk2-fieldClear:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tk2-skel{position:relative;overflow:hidden;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-border-l2) 55%,var(--dsw-alias-bg-layer-1))}
.tk2-skel::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 25%,color-mix(in srgb,#fff 16%,transparent) 48%,transparent 72%);
  transform:translateX(-120%);animation:tk2-shimmer 1.7s ease-in-out infinite}
@keyframes tk2-shimmer{to{transform:translateX(120%)}}
.tk2-skelLine{height:10px;margin:6px 0}
.tk2-skelLine.w60{width:60%}.tk2-skelLine.w80{width:80%}.tk2-skelLine.w40{width:40%}
.tk-toast{position:relative;overflow:hidden}
.tk-toast::after{content:"";position:absolute;left:0;bottom:0;height:2px;width:100%;transform-origin:left;
  background:linear-gradient(90deg,var(--dsw-alias-state-business-primary),color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,transparent));
  animation:tk-toastLife 5s linear forwards}
.tk-toast.err::after{background:linear-gradient(90deg,var(--dsw-alias-state-error-primary),transparent)}
@keyframes tk-toastLife{from{transform:scaleX(1)}to{transform:scaleX(0)}}
.tk2-toastAction{margin-left:auto;flex:none;height:22px;padding:0 7px;border:1px solid var(--dsw-alias-border-l3);border-radius:6px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:10.5px;font-weight:600;cursor:pointer}
@media (hover:hover){.tk2-toastAction:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l4)}}
.tk2-roomWrap{position:relative;flex:1;min-width:0;display:flex;align-items:center}
.tk2-roomWrap::before,.tk2-roomWrap::after{content:"";position:absolute;top:0;bottom:0;width:18px;z-index:2;pointer-events:none}
.tk2-roomWrap::before{left:0;background:linear-gradient(90deg,var(--dsw-alias-bg-base),transparent)}
.tk2-roomWrap::after{right:0;background:linear-gradient(-90deg,var(--dsw-alias-bg-base),transparent)}
.tk-roomTab .tk2-roomDot{position:absolute;right:7px;top:7px;width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-success-primary);
  box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1)}
.tk-roomTab[aria-current="true"]{transform:translateY(-1px);
  border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 38%,var(--dsw-alias-border-l4));
  box-shadow:0 4px 16px color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent),var(--dsw-elevation-panel)}
.tk-roomTab[aria-current="true"]::after{content:"";position:absolute;left:10px;right:10px;bottom:-1px;height:2px;border-radius:2px;
  background:linear-gradient(90deg,transparent,var(--dsw-alias-state-business-primary),transparent);
  animation:tk2-indicator .28s ease-out}
@keyframes tk2-indicator{from{transform:scaleX(.2);opacity:.2}to{transform:scaleX(1);opacity:1}}
.tk2-roomPreview{position:absolute;left:0;top:calc(100% + 8px);z-index:70;width:280px;padding:12px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:12px;background:var(--dsw-alias-bg-layer-1);
  box-shadow:var(--dsw-elevation-prominent);animation:tk2-pop .16s ease-out}
@keyframes tk2-pop{from{opacity:0;transform:translateY(-4px) scale(.98)}to{opacity:1;transform:none}}
.tk2-roomPreviewTitle{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.tk2-roomPreviewGoal{margin-top:4px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk2-roomPreviewRow{display:flex;flex-wrap:wrap;gap:5px;margin-top:9px}
.tk2-statusCluster{display:flex;align-items:center;gap:5px;padding:0 4px}
.tk2-statusCluster .tk2-badge{height:22px;padding:0 8px}
.tk2-quickWrap{position:relative}
.tk2-quickMenu{position:absolute;right:0;top:calc(100% + 7px);z-index:80;min-width:190px;padding:5px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:10px;background:var(--dsw-alias-bg-layer-1);
  box-shadow:var(--dsw-elevation-prominent);animation:tk2-pop .16s ease-out}
.tk2-quickItem{display:flex;align-items:center;gap:8px;width:100%;height:32px;padding:0 9px;border:0;border-radius:7px;
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer;text-align:left}
.tk2-quickItem:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tk2-quickItem .tk-icon{width:14px;height:14px;color:var(--dsw-alias-label-secondary)}
.tk2-quickItem kbd{margin-left:auto;font-size:9.5px;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code)}
.tk2-goalChip{display:inline-flex;align-items:center;gap:5px;max-width:360px;height:22px;padding:0 8px;border-radius:999px;
  border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 85%,transparent);
  color:var(--dsw-alias-label-secondary);font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk2-goalChip .tk-icon{width:11px;height:11px}
.tk2-livePill{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:999px;
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);
  color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 75%,var(--dsw-alias-label-primary));font-size:10.5px;font-weight:600}
.tk2-livePill i{width:5px;height:5px;border-radius:50%;background:currentColor;animation:tk2-breathe 1.6s ease-in-out infinite}
@keyframes tk2-breathe{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
.tk-member{position:relative;overflow:visible}
.tk-member[data-lead="true"]{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 38%,var(--dsw-alias-border-l4));
  background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-state-warn-primary) 7%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1))}
.tk2-crown{position:absolute;left:2px;top:-5px;z-index:2;display:inline-flex;align-items:center;justify-content:center;
  width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-state-warn-primary);box-shadow:0 1px 4px color-mix(in srgb,#000 16%,transparent)}
.tk2-crown .tk-icon{width:10px;height:10px}
.tk-memberGauge{position:relative;width:30px;height:30px;flex:none;border-radius:50%;
  background:conic-gradient(var(--dsw-alias-state-business-primary) calc(var(--used,0) * 1%),color-mix(in srgb,var(--dsw-alias-border-l3) 55%,transparent) 0);
  display:inline-flex;align-items:center;justify-content:center}
.tk-memberGauge::before{content:"";position:absolute;inset:3px;border-radius:50%;background:var(--dsw-alias-bg-layer-1)}
.tk-memberGauge span{position:relative;z-index:1;font-size:8px;line-height:10px;font-weight:700;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk2-memberMeta{display:flex;align-items:center;gap:4px;margin-top:1px;min-width:0}
.tk2-modelBadge{display:inline-flex;align-items:center;max-width:150px;height:15px;padding:0 5px;border-radius:4px;
  background:color-mix(in srgb,var(--dsw-alias-bg-module-platform) 70%,transparent);
  color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code);font-size:8.5px;line-height:15px;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk2-presence{width:6px;height:6px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary)}
.tk2-presence.work{background:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent);
  animation:tk2-breathe 1.4s ease-in-out infinite}
.tk2-presence.ok{background:var(--dsw-alias-state-success-primary)}
.tk2-presence.err{background:var(--dsw-alias-state-error-primary)}
.tk2-memberQuick{position:absolute;right:5px;bottom:-10px;display:flex;gap:3px;opacity:0;transform:translateY(-2px);
  transition:opacity .14s ease,transform .14s ease;z-index:3}
@media (hover:hover){.tk-member:hover .tk2-memberQuick,.tk-member:focus-within .tk2-memberQuick{opacity:1;transform:none}}
@media (hover:none){.tk2-memberQuick{display:none}}
.tk2-memberQuick button{width:20px;height:20px;border-radius:50%;border:1px solid var(--dsw-alias-border-l3);
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;
  box-shadow:0 2px 5px color-mix(in srgb,#000 12%,transparent)}
.tk2-memberQuick button:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.tk2-memberQuick .tk-icon{width:10px;height:10px}
.tk2-membersTools{display:flex;align-items:center;gap:6px;padding:0 24px 8px}
.tk2-membersTools .tk2-field{height:27px;max-width:220px;flex:1}
.tk2-targetRibbon{display:flex;align-items:center;gap:7px;padding:5px 9px;margin-bottom:2px;border-radius:8px;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 28%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,transparent);
  color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:15px;animation:tk2-pop .16s ease-out}
.tk2-targetRibbon b{color:var(--dsw-alias-label-primary)}
.tk2-targetRibbon button{margin-left:auto;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;font-size:10.5px}
.tk2-msgToolbar{display:inline-flex;align-items:center;gap:1px;margin-left:4px;opacity:0;transform:translateY(-1px);
  transition:opacity .14s ease,transform .14s ease}
.tk-msg:hover .tk2-msgToolbar,.tk-msg:focus-within .tk2-msgToolbar{opacity:1;transform:none}
@media (hover:none){.tk2-msgToolbar{opacity:1;transform:none}}
.tk2-msgToolbar button{display:inline-flex;align-items:center;justify-content:center;width:21px;height:21px;padding:0;border:0;border-radius:5px;
  background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.tk2-msgToolbar button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tk2-msgToolbar .tk-icon{width:11px;height:11px}
.tk2-msgToolbar button.is-on{color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent)}
.tk2-reactions{display:flex;align-items:center;gap:4px;margin-top:4px;flex-wrap:wrap;position:relative;opacity:0;transition:opacity .14s ease}
.tk2-reactions.has,.tk-msg:hover .tk2-reactions,.tk-msg:focus-within .tk2-reactions{opacity:1}
.tk2-reaction{display:inline-flex;align-items:center;gap:3px;height:19px;padding:0 6px;border-radius:999px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);
  font-size:10.5px;cursor:pointer}
.tk2-reaction[data-mine="true"]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);color:var(--dsw-alias-label-primary)}
.tk2-reactPop{position:absolute;left:0;bottom:calc(100% + 4px);z-index:40;display:flex;gap:2px;padding:3px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:8px;background:var(--dsw-alias-bg-layer-1);
  box-shadow:var(--dsw-elevation-prominent);animation:tk2-pop .14s ease-out}
.tk2-reactPop button{width:24px;height:24px;border:0;border-radius:5px;background:transparent;font-size:14px;cursor:pointer;padding:0}
.tk2-reactPop button:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tk2-pinBar{display:flex;align-items:center;gap:6px;padding:5px 0 7px;overflow:auto;scrollbar-width:none}
.tk2-pinChip{display:inline-flex;align-items:center;gap:5px;flex:none;max-width:260px;height:24px;padding:0 8px;border-radius:999px;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 28%,var(--dsw-alias-border-l2));
  background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 7%,transparent);color:var(--dsw-alias-label-primary);
  font-size:10.5px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk2-pinChip .tk-icon{width:10px;height:10px;color:var(--dsw-alias-state-warn-primary);flex:none}
.tk2-pinChip b{font-weight:600}.tk2-pinChip span{overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary)}
.tk2-msgGrouped{margin-top:-4px}
.tk2-msgGrouped .tk-msgAvatar{visibility:hidden}
.tk2-msgGrouped .tk-msgMeta{padding-top:0}
.tk2-longWrap{position:relative}
.tk2-longFade{position:absolute;left:0;right:0;bottom:26px;height:52px;pointer-events:none;
  background:linear-gradient(180deg,transparent,var(--dsw-alias-bg-layer-1))}
.tk2-expandBtn{display:inline-flex;align-items:center;gap:4px;margin-top:4px;border:0;background:transparent;color:var(--dsw-alias-state-business-primary);
  font:inherit;font-size:10.5px;cursor:pointer;padding:2px 0}
.tk2-codeHead{display:flex;align-items:center;gap:6px;margin:8px 0 0;padding:5px 8px;border:1px solid var(--dsw-alias-border-l2);border-bottom:0;
  border-radius:8px 8px 0 0;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-size:9.5px;font-family:var(--ds-font-family-code)}
.tk2-codeHead + pre{border-radius:0 0 8px 8px;margin-top:0}
.tk2-codeLang{font-weight:600;color:var(--dsw-alias-label-primary)}
.tk2-codeLine{display:flex;gap:9px;min-width:0}
.tk2-codeLine i{flex:none;width:24px;text-align:right;color:var(--dsw-alias-label-tertiary);font-style:normal;user-select:none}
.tk2-codeLine b{font-weight:400;white-space:pre;min-width:0}
.tk-codePre.is-wrap{white-space:pre-wrap;overflow-wrap:anywhere}
.tk-codePre.is-wrap .tk2-codeLine b{white-space:pre-wrap}
.tk-codeHead .tk-actionBtn.is-on{color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent)}
.tk-mdQuote{margin:7px 0;padding:7px 10px;border-left:3px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);
  border-radius:0 8px 8px 0;background:color-mix(in srgb,var(--dsw-alias-bg-module-platform) 65%,transparent)}
.tk-mdQuote .tk-mdP{margin:2px 0}
.tk-mdTableWrap{overflow:auto;margin:8px 0;border:1px solid var(--dsw-alias-border-l2);border-radius:8px}
.tk-mdTable{width:100%;border-collapse:collapse;font-size:11px;line-height:16px}
.tk-mdTable th,.tk-mdTable td{padding:5px 8px;border-bottom:1px solid var(--dsw-alias-border-l2);text-align:left;vertical-align:top}
.tk-mdTable th{background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-weight:600;white-space:nowrap}
.tk-mdTable tr:last-child td{border-bottom:0}
.tk-mdTasks{list-style:none;margin:5px 0;padding:0;display:flex;flex-direction:column;gap:3px}
.tk-mdTasks li{display:flex;align-items:flex-start;gap:6px;font-size:12px;line-height:18px}
.tk2-taskBox{flex:none;width:13px;height:13px;margin-top:2px;border:1px solid var(--dsw-alias-border-l4);border-radius:3px;
  display:inline-flex;align-items:center;justify-content:center;font-size:9px;color:var(--dsw-alias-state-success-primary)}
.tk-mdTasks li[data-done="true"]{color:var(--dsw-alias-label-secondary);text-decoration:line-through}
.tk-mdTasks li[data-done="true"] .tk2-taskBox{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);
  border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent)}
.tk-bubbleBot.is-collapsed{max-height:260px;overflow:hidden;position:relative}
.tk-bubbleBot.is-collapsed::after{content:"";position:absolute;left:0;right:0;bottom:0;height:64px;
  background:linear-gradient(180deg,transparent,var(--dsw-alias-bg-layer-1));pointer-events:none}
.tk-quote{cursor:pointer}
.tk-quote .tk-msgAvatar{width:18px;height:18px;font-size:8px;vertical-align:middle;margin-right:4px}
.tk2-codeHead button{margin-left:auto;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:1px 3px;border-radius:4px}
.tk2-codeHead button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tk2-codeHead button.is-on{color:var(--dsw-alias-state-business-primary)}
.tk2-searchWrap{position:relative;flex:1;min-width:0}
.tk2-searchHits{position:absolute;left:0;right:0;top:calc(100% + 5px);z-index:65;max-height:320px;overflow:auto;padding:5px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:10px;background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent);
  animation:tk2-pop .16s ease-out}
.tk2-hit{display:flex;flex-direction:column;gap:2px;width:100%;padding:7px 8px;border:0;border-radius:7px;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer}
.tk2-hit:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tk2-hitTop{display:flex;align-items:center;gap:6px;font-size:9.5px;color:var(--dsw-alias-label-secondary)}
.tk2-hitText{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.tk2-hitText mark{background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-label-primary);border-radius:2px;padding:0 1px}
.tk2-newDivider{display:flex;align-items:center;gap:8px;margin:10px 0 4px;color:var(--dsw-alias-state-business-primary);font-size:9.5px;font-weight:600}
.tk2-newDivider::before,.tk2-newDivider::after{content:"";flex:1;height:1px;background:linear-gradient(90deg,transparent,currentColor,transparent);opacity:.3}
.tk2-delivery{display:inline-flex;align-items:center;gap:3px;font-size:9.5px;color:var(--dsw-alias-label-secondary)}
.tk2-delivery.sent{color:var(--dsw-alias-state-success-primary)}
.tk2-delivery.failed{color:var(--dsw-alias-state-error-primary);cursor:pointer;border:0;background:transparent;font:inherit;font-size:9.5px;padding:0}
.tk2-delivery .tk-icon{width:9px;height:9px}
.tk-composerCard{border-radius:16px;background:
  radial-gradient(120% 140% at 100% 0%,color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,transparent),transparent 55%),
  color-mix(in srgb,var(--dsw-alias-bg-layer-1) 92%,transparent);
  box-shadow:0 10px 30px color-mix(in srgb,#000 9%,transparent),var(--dsw-elevation-panel);
  transition:box-shadow .2s ease,border-color .2s ease,transform .2s ease}
.tk-composerCard:focus-within{box-shadow:0 12px 36px color-mix(in srgb,#000 12%,transparent),0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent);
  transform:translateY(-1px)}
.tk2-composerTop{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding-bottom:3px}
.tk2-quickChip{display:inline-flex;align-items:center;gap:4px;height:23px;padding:0 8px;border-radius:999px;
  border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 75%,transparent);
  color:var(--dsw-alias-label-secondary);font-size:10px;cursor:pointer;transition:background .14s ease,color .14s ease,transform .14s ease}
.tk2-quickChip .tk-icon{width:10px;height:10px}
.tk2-quickChip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);transform:translateY(-1px)}
.tk2-composerTools{display:flex;align-items:center;gap:4px;margin-left:auto}
.tk2-miniBtn{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:5px;
  background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.tk2-miniBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tk2-miniBtn .tk-icon{width:12px;height:12px}
.tk2-slashMenu{position:absolute;left:10px;right:10px;bottom:calc(100% - 2px);z-index:70;max-height:260px;overflow:auto;padding:5px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:10px;background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent);
  animation:tk2-pop .16s ease-out}
.tk2-slashItem{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border:0;border-radius:7px;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;font-size:11.5px;text-align:left;cursor:pointer}
.tk2-slashItem:hover,.tk2-slashItem[data-active="true"]{background:var(--dsw-alias-interactive-bg-hover)}
.tk2-slashItem code{font-family:var(--ds-font-family-code);font-size:10.5px;color:var(--dsw-alias-state-business-primary)}
.tk2-slashItem span{color:var(--dsw-alias-label-secondary);font-size:10px;margin-left:auto}
.tk2-charRing{position:relative;width:22px;height:22px;flex:none;border-radius:50%;
  background:conic-gradient(var(--dsw-alias-state-business-primary) calc(var(--pct,0) * 1%),color-mix(in srgb,var(--dsw-alias-border-l3) 55%,transparent) 0);
  display:inline-flex;align-items:center;justify-content:center;transition:background .15s linear}
.tk2-charRing::before{content:"";position:absolute;inset:3px;border-radius:50%;background:var(--dsw-alias-bg-layer-1)}
.tk2-charRing span{position:relative;font-size:7px;font-weight:700;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk2-charRing.over{background:conic-gradient(var(--dsw-alias-state-error-primary) 100%,transparent 0);animation:tk2-shake .3s ease}
.tk2-charRing.over span{color:var(--dsw-alias-state-error-primary)}
@keyframes tk2-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-2px)}75%{transform:translateX(2px)}}
.tk-send{position:relative;overflow:visible}
.tk-send.is-done{background:var(--dsw-alias-state-success-primary)!important;animation:tk2-sendPop .3s ease}
@keyframes tk2-sendPop{50%{transform:scale(1.12)}}
.tk2-targetPicker{display:flex;align-items:center;gap:4px;flex-wrap:wrap;max-width:52%}
.tk2-targetChip{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px 0 4px;border-radius:999px;
  border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);font-size:10px;cursor:pointer}
.tk2-targetChip[aria-pressed="true"]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 9%,transparent);color:var(--dsw-alias-label-primary)}
.tk2-targetChip .tk2-targetAvatar{width:16px;height:16px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
  font-size:7px;font-weight:700;color:var(--dsw-alias-label-on-color)}
.tk2-targetChip .tk-icon{width:9px;height:9px;color:var(--dsw-alias-state-warn-primary)}
.tk2-resizeHandle{height:5px;margin:0 auto -2px;width:46px;border-radius:99px;background:var(--dsw-alias-border-l3);cursor:ns-resize;opacity:0;transition:opacity .14s ease}
.tk-composerCard:hover .tk2-resizeHandle{opacity:.7}
.tk2-phase{display:flex;align-items:center;gap:3px;margin:4px 0 2px;padding:6px 8px;border-radius:9px;
  border:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-bg-base) 45%,transparent)}
.tk2-phaseStep{display:flex;align-items:center;gap:4px;font-size:9.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.tk2-phaseStep b{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;border-radius:50%;
  border:1px solid var(--dsw-alias-border-l3);font-size:8px;font-weight:700;background:var(--dsw-alias-bg-layer-1)}
.tk2-phaseStep[data-state="done"]{color:var(--dsw-alias-state-success-primary)}
.tk2-phaseStep[data-state="done"] b{border-color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent)}
.tk2-phaseStep[data-state="now"]{color:var(--dsw-alias-state-business-primary);font-weight:600}
.tk2-phaseStep[data-state="now"] b{border-color:var(--dsw-alias-state-business-primary);animation:tk2-breathe 1.3s ease-in-out infinite}
.tk2-phaseStep[data-state="error"]{color:var(--dsw-alias-state-error-primary)}
.tk2-phaseStep[data-state="error"] b{border-color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.tk2-phaseLine{flex:1;height:1px;min-width:5px;background:var(--dsw-alias-border-l2)}
.tk2-phaseStep[data-state="done"] + .tk2-phaseLine{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent)}
.tk2-liveMeta{display:flex;align-items:center;gap:8px;font-size:9.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk2-liveMeta b{color:var(--dsw-alias-label-primary);font-weight:600}
.tk2-liveStepText{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk2-stepDetail{flex:0 0 100%;padding:1px 0 2px 17px;font-size:9px;line-height:14px;color:var(--dsw-alias-label-tertiary);
  white-space:normal;overflow-wrap:anywhere}
.tk2-stepDur{margin-left:auto;font-size:9px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.tk2-teamPulse{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:3px 0}
.tk2-pulseNode{position:relative;width:26px;height:26px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
  font-size:9px;font-weight:700;color:var(--dsw-alias-label-on-color);opacity:.55}
.tk2-pulseNode.active{opacity:1;box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent);animation:tk2-breathe 1.6s ease-in-out infinite}
.tk2-pulseNode.lead{box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,transparent)}
.tk2-pulseLine{width:12px;height:1px;background:var(--dsw-alias-border-l3);opacity:.5}
.tk2-contextRow{display:flex;align-items:center;gap:7px;min-width:0}
.tk2-contextName{flex:none;max-width:86px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;color:var(--dsw-alias-label-primary)}
.tk2-contextTrack{flex:1;height:5px;border-radius:99px;background:var(--dsw-alias-bg-module-platform);overflow:hidden}
.tk2-contextFill{height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--dsw-alias-state-business-primary),color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-state-warn-primary)))}
.tk2-contextFill.warn{background:linear-gradient(90deg,var(--dsw-alias-state-warn-primary),var(--dsw-alias-state-error-primary))}
.tk2-contextPct{flex:none;width:30px;text-align:right;font-size:9.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk2-rings{display:flex;align-items:center;gap:10px}
.tk2-ring{position:relative;width:54px;height:54px;border-radius:50%;flex:none;
  background:conic-gradient(var(--ringColor,var(--dsw-alias-state-business-primary)) calc(var(--pct,0) * 1%),color-mix(in srgb,var(--dsw-alias-border-l3) 50%,transparent) 0);
  display:inline-flex;align-items:center;justify-content:center}
.tk2-ring::before{content:"";position:absolute;inset:5px;border-radius:50%;background:var(--dsw-alias-bg-layer-1)}
.tk2-ring.split{width:44px;height:44px;background:conic-gradient(var(--dsw-alias-state-success-primary) calc(var(--native,0) * 1%),var(--dsw-alias-state-business-primary) 0)}
.tk2-ring.split span{font-size:9.5px}
.tk2-ring.split::before{inset:4px}
.tk2-ring span{position:relative;z-index:1;font-size:11px;font-weight:700;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.tk2-ringKey{font-size:9.5px;color:var(--dsw-alias-label-secondary);text-align:center;margin-top:3px}
.tk2-ringWrap{display:flex;flex-direction:column;align-items:center;gap:1px}
.tk2-ticker{display:flex;align-items:center;gap:4px;overflow:auto;padding:2px 0 4px;scrollbar-width:none}
.tk2-tickerChip{flex:none;height:21px;padding:0 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;
  background:transparent;color:var(--dsw-alias-label-secondary);font-size:9.5px;cursor:pointer}
.tk2-tickerChip[aria-pressed="true"]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l4)}
.tk2-tickerRow{display:flex;align-items:center;gap:6px;font-size:10px;line-height:15px;color:var(--dsw-alias-label-secondary);
  padding:2px 0;min-width:0}
.tk2-tickerRow .tk-icon{width:10px;height:10px;flex:none;color:var(--dsw-alias-label-secondary)}
.tk2-tickerRow span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk2-tickerRow time{flex:none;margin-left:auto;font-size:9px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.tk2-taskRing{display:flex;align-items:center;gap:12px}
.tk2-burndown{display:flex;align-items:flex-end;gap:2px;height:22px;flex:1}
.tk2-burndown i{flex:1;min-width:3px;border-radius:2px 2px 0 0;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent)}
.tk2-routine{display:flex;align-items:center;gap:7px;padding:5px 0;border-top:1px dashed var(--dsw-alias-border-l2);font-size:10px;line-height:15px}
.tk2-routine:first-of-type{border-top:0}
.tk2-routine code{font-family:var(--ds-font-family-code);font-size:9.5px;color:var(--dsw-alias-state-business-primary)}
.tk2-routine span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
.tk2-routine time{flex:none;font-size:9px;color:var(--dsw-alias-label-tertiary)}
.tk2-healthGrid{display:grid;grid-template-columns:1fr 1fr;gap:5px}
.tk2-healthCell{padding:6px 7px;border-radius:7px;background:var(--dsw-alias-bg-module-platform);display:flex;flex-direction:column;gap:1px}
.tk2-healthVal{font-size:13px;font-weight:700;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.tk2-healthKey{font-size:9px;color:var(--dsw-alias-label-secondary)}
.tk2-exportMenu{position:absolute;right:0;top:calc(100% + 7px);z-index:80;min-width:170px;padding:5px;
  border:1px solid var(--dsw-alias-border-l4);border-radius:10px;background:var(--dsw-alias-bg-layer-1);
  box-shadow:var(--dsw-elevation-prominent);animation:tk2-pop .16s ease-out}
.tk2-exportMenu button{display:flex;align-items:center;gap:7px;width:100%;height:30px;padding:0 8px;border:0;border-radius:6px;
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:11px;cursor:pointer;text-align:left}
.tk2-exportMenu button:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tk2-exportMenu .tk-icon{width:12px;height:12px;color:var(--dsw-alias-label-secondary)}
.tk2-exportMenu small{margin-left:auto;color:var(--dsw-alias-label-secondary);font-size:9px}
.tk2-quickActions{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.tk2-emptyMini{padding:14px 8px;text-align:center;font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.tk2-emptyMini .tk-icon{width:20px;height:20px;margin-bottom:5px;opacity:.6}
.tk2-shortcutSearch{display:flex;align-items:center;gap:6px;height:30px;padding:0 8px;margin-bottom:6px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-1)}
.tk2-shortcutSearch input{flex:1;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:11px;outline:none}
.tk2-shortcutRow{display:flex;align-items:center;gap:8px;padding:4px 2px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.tk2-shortcutRow b{margin-left:auto;font-family:var(--ds-font-family-code);font-size:9.5px;color:var(--dsw-alias-label-primary);
  padding:1px 5px;border:1px solid var(--dsw-alias-border-l3);border-radius:4px;background:var(--dsw-alias-bg-module-platform)}
.tk2-hint{font-size:9.5px;line-height:14px;color:var(--dsw-alias-label-secondary)}
.tk-lineInput{transition:border-color .16s ease,box-shadow .16s ease,background .16s ease}
.tk-lineInput:focus{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 62%,var(--dsw-alias-border-l4));
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 13%,transparent);outline:none}
.tk-code[aria-invalid="true"],.tk-runInput[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary)!important;
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-error-primary) 13%,transparent)}
.tk-lineInput[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary);
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.tk-code:focus{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-border-l3));
  box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 11%,transparent);outline:none}
.tk-targetMenu{max-height:280px;overflow:auto}
.tk-targetOpt .tk2-badge{margin-left:auto}
.tk-targetOpt .tk2-hint{margin-left:auto}
@media (max-width: 900px){
  .tk2-toolLabel{display:none}
  .tk2-statusCluster{display:none}
  .tk2-goalChip{max-width:200px}
  .tk2-targetPicker{max-width:100%}
  .tk2-healthGrid{grid-template-columns:1fr}
}
/* Touch/tablet density. A 1366–1600px tablet reports a desktop-sized
   container, so the width-only rules below never fire; the root's tk-touch
   class comes from any-pointer:coarse / maxTouchPoints. Selectors stay one
   class deep (:where) so the narrower phone blocks can still override them. */
:where(.tk-root.tk-touch) .tk-top{padding:5px 12px;gap:8px}
:where(.tk-root.tk-touch) .tk-topBrand{gap:1px}
:where(.tk-root.tk-touch) .tk-eyebrow{display:none}
:where(.tk-root.tk-touch) .tk-topTitle{font-size:13.5px;line-height:17px}
:where(.tk-root.tk-touch) .tk-topSub{font-size:9.5px;line-height:13px}
:where(.tk-root.tk-touch) .tk-topActions{gap:5px}
:where(.tk-root.tk-touch) .tk-topActions .tk-btn,
:where(.tk-root.tk-touch) .tk-topActions .tk2-toolBtn{height:26px;padding:0 8px;font-size:11px}
:where(.tk-root.tk-touch) .tk-topActions .tk-iconBtn{width:26px;height:26px}
:where(.tk-root.tk-touch) .tk-topSearch{height:28px;border-radius:8px}
:where(.tk-root.tk-touch) .tk-topSearch input{font-size:11px}
:where(.tk-root.tk-touch) .tk-topSearch kbd{font-size:9px}
:where(.tk-root.tk-touch) .tk2-badge{height:20px;padding:0 6px;font-size:9.5px;gap:4px}
:where(.tk-root.tk-touch) .tk2-statusCluster{gap:4px}
:where(.tk-root.tk-touch) .tk-roomTab{height:32px;padding:0 8px 0 5px;gap:6px;border-radius:10px}
:where(.tk-root.tk-touch) .tk-roomTabAvatar{width:22px;height:22px;font-size:9px}
:where(.tk-root.tk-touch) .tk-roomTabName{font-size:11px;line-height:14px}
:where(.tk-root.tk-touch) .tk-roomTabSub{font-size:8.5px;line-height:11px}
:where(.tk-root.tk-touch) .tk-workHead{padding:10px 14px 7px;gap:8px}
:where(.tk-root.tk-touch) .tk-roomTitle{font-size:18px;line-height:23px}
:where(.tk-root.tk-touch) .tk-roomMeta{font-size:10.5px;line-height:15px;gap:5px}
:where(.tk-root.tk-touch) .tk-inlineAvatar{width:16px;height:16px;font-size:8px}
:where(.tk-root.tk-touch) .tk-workActions{gap:5px}
:where(.tk-root.tk-touch) .tk-segBtn{height:24px;padding:0 10px;font-size:11px;line-height:15px}
:where(.tk-root.tk-touch) .tk2-toolBar{gap:3px}
:where(.tk-root.tk-touch) .tk2-toolBtn{height:26px;padding:0 8px;font-size:10.5px;gap:4px}
:where(.tk-root.tk-touch) .tk2-toolBtn .tk-icon{width:12px;height:12px}
:where(.tk-root.tk-touch) .tk-iconBtn,
:where(.tk-root.tk-touch) .tk-contextToggle{width:24px;height:24px;min-width:24px}
:where(.tk-root.tk-touch) .tk-members{padding:0 14px 7px;gap:6px}
:where(.tk-root.tk-touch) .tk-member{box-sizing:border-box;height:40px;max-width:200px;min-width:130px;padding:4px 8px 4px 4px;gap:6px;border-radius:12px}
:where(.tk-root.tk-touch) .tk-memberAvatar{width:28px;height:28px;font-size:9.5px}
:where(.tk-root.tk-touch) .tk-memberBodyBtn{flex:1}
:where(.tk-root.tk-touch) .tk-memberName{font-size:11.5px;line-height:15px;max-width:160px}
:where(.tk-root.tk-touch) .tk-memberRole{display:none!important}
:where(.tk-root.tk-touch) .tk2-memberMeta{display:none}
:where(.tk-root.tk-touch) .tk-memberGauge,
:where(.tk-root.tk-touch) .tk-memberLead{display:none!important}
:where(.tk-root.tk-touch) .tk2-memberQuick{display:none}
:where(.tk-root.tk-touch) .tk2-crown{top:-4px;left:1px}
:where(.tk-root.tk-touch) .tk2-crown .tk-icon{width:9px;height:9px}
:where(.tk-root.tk-touch) .tk-feed{padding:0 14px;gap:8px}
:where(.tk-root.tk-touch) .tk-msg{gap:6px}
:where(.tk-root.tk-touch) .tk-msgAvatar{width:24px;height:24px;font-size:9px}
:where(.tk-root.tk-touch) .tk-bubbleUser,
:where(.tk-root.tk-touch) .tk-bubbleBot{padding:7px 10px;font-size:12.5px;line-height:18px;border-radius:12px}
:where(.tk-root.tk-touch) .tk-msgMeta{font-size:9.5px;line-height:13px}
:where(.tk-root.tk-touch) .tk-searchBox{height:28px;padding:0 8px}
:where(.tk-root.tk-touch) .tk-searchInput{height:22px;font-size:11.5px}
:where(.tk-root.tk-touch) .tk-composerCard{box-sizing:border-box;padding:6px 8px 5px;gap:3px;border-radius:12px}
:where(.tk-root.tk-touch) .tk2-composerTop{gap:4px}
:where(.tk-root.tk-touch) .tk2-quickChip{height:18px;padding:0 6px;font-size:9.5px;gap:3px}
:where(.tk-root.tk-touch) .tk2-quickChip .tk-icon{width:9px;height:9px}
:where(.tk-root.tk-touch) .tk-composerInput{box-sizing:border-box;min-height:32px;max-height:84px;font-size:12.5px;line-height:17px}
:where(.tk-root.tk-touch) .tk-composerBar{height:26px;gap:6px}
:where(.tk-root.tk-touch) .tk-targetBtn{height:24px;padding:0 8px;font-size:11px;gap:5px}
:where(.tk-root.tk-touch) .tk-targetBtn .tk-icon{width:13px;height:13px}
:where(.tk-root.tk-touch) .tk-send{width:26px;height:26px}
:where(.tk-root.tk-touch) .tk-kbdHint{display:none}
:where(.tk-root.tk-touch) .tk2-miniBtn{width:20px;height:20px}
:where(.tk-root.tk-touch) .tk2-composerTools{gap:3px}
:where(.tk-root.tk-touch) .tk-context{width:280px;gap:7px;padding:2px 0 12px}
:where(.tk-root.tk-touch) .tk-context .tk-card{padding:9px 10px;gap:6px;border-radius:12px}
:where(.tk-root.tk-touch) .tk-context .tk-cardTitle{font-size:9.5px;line-height:13px}
:where(.tk-root.tk-touch) .tk-context .tk-kv{font-size:11px;line-height:16px;gap:6px}
:where(.tk-root.tk-touch) .tk-context .tk-kvKey{min-width:30px}
:where(.tk-root.tk-touch) .tk2-teamPulse{display:none}
:where(.tk-root.tk-touch) .tk2-ring{width:38px;height:38px}
:where(.tk-root.tk-touch) .tk2-ring::before{inset:4px}
:where(.tk-root.tk-touch) .tk2-ring span{font-size:9px}
:where(.tk-root.tk-touch) .tk2-ring.split{width:32px;height:32px}
:where(.tk-root.tk-touch) .tk2-ringKey{font-size:8.5px;line-height:11px}
:where(.tk-root.tk-touch) .tk2-rings > div:last-child{display:none!important}
:where(.tk-root.tk-touch) .tk2-pulseNode{width:22px;height:22px;font-size:8px}
:where(.tk-root.tk-touch) .tk2-pulseLine{width:8px}
:where(.tk-root.tk-touch) .tk2-healthCell{padding:4px 6px;border-radius:6px}
:where(.tk-root.tk-touch) .tk2-healthVal{font-size:11.5px;line-height:15px}
:where(.tk-root.tk-touch) .tk2-healthKey{font-size:8.5px;line-height:12px}
:where(.tk-root.tk-touch) .tk-foot{padding:4px 14px;font-size:9.5px;line-height:13px;gap:7px}
:where(.tk-root.tk-touch) .tk-footBtn{height:18px;font-size:9.5px}
:where(.tk-root.tk-touch) .tk-seam{display:none}
@container (min-width: 1081px){
  :where(.tk-root.tk-touch) .tk-feed{grid-template-columns:280px minmax(0,1fr)}
}
/* 0.26 mobile/tablet overrides. These must stay last: several 0.23 rules above
   set flex-wrap/flex-direction on the same nodes, and source order decides. */
@container (max-width: 768px){
  .tk2-roomWrap{order:3;width:100%;flex:0 0 100%;min-width:0}
  .tk-roomStrip{order:3;width:100%;flex:none;padding-bottom:1px}
  .tk-workHead{flex-wrap:wrap;gap:7px}
  .tk-workActions{order:2;width:100%;margin-left:0;overflow-x:auto;gap:6px;padding-bottom:2px;scrollbar-width:none}
  .tk-workActions::-webkit-scrollbar{display:none}
  .tk2-toolBar{flex-wrap:nowrap;flex:none}
  .tk-segBtn{height:26px;padding:0 11px;font-size:12px;line-height:17px}
  .tk2-toolBtn{height:28px;padding:0 8px}
  .tk-iconBtn,.tk-contextToggle{width:28px;height:28px}
  .tk-member{padding:5px 10px 5px 5px}
  .tk-memberAvatar{width:30px;height:30px;font-size:11px}
  .tk-memberRole{font-size:10px;line-height:14px}
}
@container (max-width: 600px){
  .tk-top{padding:6px 10px;gap:6px}
  .tk-topBrand{flex-direction:row;align-items:center;gap:6px;min-width:0}
  .tk-eyebrow,.tk-topSub{display:none}
  .tk-topTitle{font-size:14px;line-height:18px}
  .tk-topActions{gap:4px}
  .tk2-roomWrap{order:3;width:100%;flex:0 0 100%}
  .tk-roomStrip{gap:4px;padding:1px 0}
  .tk-roomTab{height:34px;max-width:158px;padding:0 8px 0 5px;gap:5px}
  .tk-roomTabAvatar{width:24px;height:24px;font-size:10px}
  .tk-roomTabSub{display:none}
  .tk-roomTabName{font-size:11.5px;line-height:16px}
  .tk-workHead{padding:6px 12px 4px;gap:5px}
  .tk-roomTitle{font-size:17px;line-height:22px}
  .tk-roomMeta{font-size:10.5px;line-height:15px;gap:4px;flex-wrap:nowrap;overflow:hidden}
  .tk2-goalChip{display:none}
  .tk-workActions{gap:5px}
  .tk-workActions > *{flex:none}
  .tk-seg{flex:none}
  .tk-segBtn{height:24px;padding:0 9px;font-size:11px;line-height:16px;white-space:nowrap}
  .tk2-toolBar{flex-wrap:nowrap;flex:none;gap:4px}
  .tk2-toolBtn{width:24px;min-width:24px;height:24px;padding:0;justify-content:center}
  .tk2-toolBtn .tk-icon{width:12px;height:12px}
  .tk2-toolBtn .tk2-toolLabel{display:none}
  .tk-iconBtn,.tk-contextToggle{width:24px;height:24px;min-width:24px}
  .tk-contextToggle{width:24px;height:24px}
  .tk-members{flex-wrap:nowrap;overflow-x:auto;gap:6px;padding:0 12px 7px;scrollbar-width:none}
  .tk-members::-webkit-scrollbar{display:none}
  .tk-member{flex:0 0 auto;height:auto;padding:4px 8px 4px 4px;gap:6px;max-width:180px;border-radius:12px}
  .tk-memberAvatar{width:26px;height:26px;font-size:10px}
  .tk-memberName{font-size:11.5px;line-height:16px;max-width:110px}
  .tk2-memberMeta,.tk-memberRole,.tk-memberGauge,.tk2-crown{display:none}
  .tk-feed{padding:0 12px;gap:12px}
  .tk-msg{max-width:100%}
  .tk-bubbleUser,.tk-bubbleBot{padding:8px 11px;font-size:12.5px;line-height:18px}
  .tk-composer{padding:2px 0 6px}
  .tk-composerCard{padding:6px 8px 5px;gap:3px;border-radius:14px}
  .tk2-composerTop{flex-wrap:nowrap;overflow-x:auto;padding-bottom:1px;scrollbar-width:none}
  .tk2-composerTop::-webkit-scrollbar{display:none}
  .tk2-quickChip{height:19px;padding:0 6px;font-size:10px;flex:none}
  .tk2-composerTools{display:none}
  .tk2-miniBtn{width:22px;height:22px}
  .tk-composerInput{min-height:34px;max-height:96px;font-size:12px;line-height:17px}
  .tk-send{width:28px;height:28px;margin-left:auto}
  .tk-kbdHint{display:none}
  .tk-foot{padding:5px 10px;gap:8px;flex-wrap:nowrap;overflow:hidden;font-size:10px;line-height:14px}
  .tk-seam{display:none}
  .tk-footBtn{height:20px;padding:0 6px;font-size:10px;margin-left:0}
  .tk-footRight{margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
}
@media (max-width: 730px){
  .tk-root{position:fixed;inset:0;z-index:80;width:100vw;
    height:100dvh;border-radius:0;box-shadow:none}
  .tk-mobileBack{display:inline-flex}
}
@media (prefers-reduced-motion: reduce){
  .tk-root *{transition:none!important;animation:none!important}
  .tk-spin{animation:none!important;border-top-color:color-mix(in srgb, currentColor 60%, transparent)}
}
/* 0.28: product states that must remain legible when the panel is degraded. */
.tk-connBanner{display:flex;align-items:center;gap:8px;flex:none;padding:6px 14px;
  font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-primary);
  background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,var(--dsw-alias-bg-base));
  border-bottom:.5px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 35%,var(--dsw-alias-border-l2))}
.tk-connBanner .tk-dot{flex:none}
.tk-connBanner .tk-btn{margin-left:auto;height:24px}
.tk-bootError{flex:1;display:flex;align-items:center;justify-content:center;padding:24px}
.tk-bootErrorCard{width:min(420px,100%);display:flex;flex-direction:column;gap:10px;
  padding:18px;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-panel);
  background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent)}
.tk-bootErrorTitle{font-size:15px;line-height:21px;font-weight:650}
.tk-bootErrorHint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.tk-boundary{height:100%;display:flex;align-items:center;justify-content:center;padding:24px;
  color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}
.tk-boundaryCard{width:min(440px,100%);display:flex;flex-direction:column;gap:10px;padding:18px;
  border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-panel);
  background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent)}
.tk-boundaryTitle{font-size:15px;line-height:21px;font-weight:650}
.tk-boundaryDetail{max-height:120px;overflow:auto;padding:8px;border-radius:8px;
  background:var(--dsw-alias-bg-module-platform);font-family:var(--dsw-font-family-mono,monospace);
  font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap}
.tk-sheet{max-height:min(88dvh,760px)}
.tk-inspectBody{display:flex;flex-direction:column;gap:8px;min-height:0}
.tk-inspectMeta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;line-height:16px;
  color:var(--dsw-alias-label-secondary)}
.tk-inspectBlock{min-height:120px;max-height:52dvh;overflow:auto;padding:10px;border-radius:10px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform);
  font-family:var(--dsw-font-family-mono,monospace);font-size:11px;line-height:17px;white-space:pre-wrap;
  overflow-wrap:anywhere}
.tk2-spark{display:flex;align-items:flex-end;gap:2px;height:22px;margin-top:4px}
.tk2-sparkBar{flex:1;min-width:2px;border-radius:2px 2px 0 0;
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent)}
.tk2-sparkBar.warn{background:var(--dsw-alias-state-warn-primary)}
.tk2-sparkEmpty{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary)}
.tk2-flash{animation:tk2-flash 1.5s ease}
@keyframes tk2-flash{0%,18%{box-shadow:0 0 0 2px var(--dsw-alias-state-business-primary)}100%{box-shadow:none}}
/* ── 0.29 motion layer ─────────────────────────────────────────────────────
   Twenty visible, state-driven effects. Nothing here runs on hover alone: each
   animation is tied to a real operation (boot, send, scan, bind, save, task,
   context, error, offline). Everything has a reduced-motion fallback below. */
@property --pct{syntax:'<number>';inherits:false;initial-value:0}
.tkx-activityRail{position:absolute;left:0;right:0;top:0;height:2px;z-index:95;overflow:hidden;
  background:color-mix(in srgb,var(--dsw-alias-border-l2) 55%,transparent);pointer-events:none}
.tkx-activityRail i{display:block;height:100%;width:34%;border-radius:999px;
  background:linear-gradient(90deg,transparent,var(--dsw-alias-state-business-primary),transparent);
  animation:tkx-activity 1.25s ease-in-out infinite}
@keyframes tkx-activity{0%{transform:translateX(-110%)}55%,100%{transform:translateX(330%)}}
.tkx-boot > *{animation:tkx-bootIn .55s cubic-bezier(.2,.8,.2,1) both}
.tkx-boot > :nth-child(2){animation-delay:.06s}
.tkx-boot > :nth-child(3){animation-delay:.12s}
.tkx-boot > :nth-child(4){animation-delay:.18s}
.tkx-boot > :nth-child(5){animation-delay:.24s}
@keyframes tkx-bootIn{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}
.tkx-bootTrack{position:relative;height:3px;margin:8px 0 2px;border-radius:999px;overflow:hidden;
  background:color-mix(in srgb,var(--dsw-alias-border-l2) 60%,transparent)}
.tkx-bootTrack i{display:block;height:100%;width:40%;border-radius:inherit;
  background:linear-gradient(90deg,transparent,var(--dsw-alias-state-business-primary),transparent);
  animation:tkx-activity 1.1s ease-in-out infinite}
.tkx-roomSwap{animation:tkx-roomIn .42s cubic-bezier(.2,.8,.2,1)}
@keyframes tkx-roomIn{from{opacity:0;transform:translateY(9px) scale(.995);filter:blur(2px)}to{opacity:1;transform:none;filter:none}}
.tk-msg[data-fresh="true"]{animation:tkx-arrive .78s cubic-bezier(.2,.8,.2,1)}
@keyframes tkx-arrive{0%{opacity:0;transform:translateY(10px) scale(.992)}
  52%{opacity:1;transform:none;box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-state-business-primary) 34%,transparent)}
  100%{box-shadow:none}}
.tkx-thinking{display:flex;align-items:center;gap:9px;width:100%;max-width:430px;padding:8px 10px;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 22%,var(--dsw-alias-border-l2));
  border-radius:12px;background:linear-gradient(120deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 6%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1));
  animation:tkx-thinkIn .32s cubic-bezier(.2,.8,.2,1)}
@keyframes tkx-thinkIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.tkx-thinkOrbit{position:relative;width:24px;height:24px;flex:none;border-radius:50%;
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent)}
.tkx-thinkOrbit::before{content:"";position:absolute;inset:5px;border-radius:50%;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 42%,transparent)}
.tkx-thinkOrbit i{position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px;border-radius:50%;
  background:var(--dsw-alias-state-business-primary);transform-origin:0 0;animation:tkx-orbitDot 1.25s linear infinite}
.tkx-thinkOrbit i:nth-child(2){animation-delay:-.42s;opacity:.75}
.tkx-thinkOrbit i:nth-child(3){animation-delay:-.84s;opacity:.5}
@keyframes tkx-orbitDot{from{transform:rotate(0deg) translateX(9px)}to{transform:rotate(360deg) translateX(9px)}}
.tkx-thinkBody{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
.tkx-thinkWho{font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-primary)}
.tkx-thinkText{font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tkx-thinkText::after{content:"";display:inline-block;width:1px;height:11px;margin-left:3px;vertical-align:-1px;
  background:var(--dsw-alias-state-business-primary);animation:tkx-caret 1s steps(1,end) infinite}
@keyframes tkx-caret{0%,49%{opacity:1}50%,100%{opacity:0}}
.tkx-flow{position:relative;padding-left:3px}
.tkx-flow::before{content:"";position:absolute;left:6px;top:5px;bottom:5px;width:1px;pointer-events:none;
  background:repeating-linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent) 0 3px,transparent 3px 7px);
  animation:tkx-flowDash 1.1s linear infinite}
@keyframes tkx-flowDash{to{background-position:0 10px}}
.tkx-stamp{position:absolute;right:8px;top:6px;z-index:2;display:inline-flex;align-items:center;gap:4px;
  padding:1px 7px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary) 48%,transparent);
  border-radius:999px;color:var(--dsw-alias-state-success-primary);font-size:9px;font-weight:700;letter-spacing:.08em;
  text-transform:uppercase;transform:rotate(-6deg);animation:tkx-stamp .45s cubic-bezier(.2,1.4,.4,1) both;
  background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 9%,var(--dsw-alias-bg-layer-1))}
@keyframes tkx-stamp{0%{opacity:0;transform:scale(1.6) rotate(-6deg)}100%{opacity:1;transform:scale(1) rotate(-6deg)}}
.tkx-ripple{position:absolute;inset:-3px;border-radius:50%;pointer-events:none}
.tkx-ripple::before,.tkx-ripple::after{content:"";position:absolute;inset:0;border-radius:50%;
  border:1.5px solid color-mix(in srgb,var(--dsw-alias-state-success-primary) 70%,transparent);
  animation:tkx-sendRipple .7s ease-out forwards}
.tkx-ripple::after{animation-delay:.16s}
@keyframes tkx-sendRipple{0%{opacity:.9;transform:scale(.7)}100%{opacity:0;transform:scale(1.9)}}
.tk-toast{animation:tkx-toastIn .34s cubic-bezier(.2,1.2,.3,1) both;animation-delay:calc(var(--tk-i,0) * 35ms)}
@keyframes tkx-toastIn{from{opacity:0;transform:translateX(-12px) translateY(5px) scale(.96)}to{opacity:1;transform:none}}
.tk-toast .tk-dot{animation:tkx-popIn .32s cubic-bezier(.2,1.4,.4,1) both}
@keyframes tkx-popIn{from{transform:scale(.2)}to{transform:scale(1)}}
.tkx-radar{position:relative;width:15px;height:15px;flex:none;border-radius:50%;overflow:hidden;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent);
  background:radial-gradient(circle,color-mix(in srgb,var(--dsw-alias-state-business-primary) 16%,transparent),transparent 65%)}
.tkx-radar::before{content:"";position:absolute;inset:-1px;border-radius:50%;
  background:conic-gradient(transparent 0 292deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 60%,transparent) 340deg,transparent 360deg);
  animation:tkx-radarSweep 1.1s linear infinite}
.tkx-radar::after{content:"";position:absolute;left:50%;top:50%;width:3px;height:3px;margin:-1.5px;border-radius:50%;
  background:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary) 20%,transparent)}
@keyframes tkx-radarSweep{to{transform:rotate(360deg)}}
.tk-agentFoundRow{animation:tkx-cascade .38s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--tk-i,0) * 55ms)}
@keyframes tkx-cascade{from{opacity:0;transform:translateX(-8px)}to{opacity:1;transform:none}}
.tk-agentFoundRow[data-binding="pending"]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,transparent);
  background:linear-gradient(90deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 11%,transparent),transparent)}
.tk-agentFoundRow[data-binding="pending"]::after{content:"";position:absolute;left:0;bottom:0;height:2px;width:38%;
  background:linear-gradient(90deg,transparent,var(--dsw-alias-state-business-primary),transparent);
  animation:tkx-activity 1.1s ease-in-out infinite}
.tk-agentFoundRow{position:relative;overflow:hidden}
.tk-agentFoundRow[data-binding="ok"]{border-color:var(--dsw-alias-state-success-primary)}
.tk-agentFoundRow[data-binding="err"]{animation:tkx-shake .3s ease}
.tk-agentBind{display:inline-flex;align-items:center;gap:4px;flex:none;height:20px;padding:0 7px;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 38%,var(--dsw-alias-border-l2));
  border-radius:999px;font-size:9.5px;font-weight:600;color:var(--dsw-alias-state-business-primary);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,transparent)}
.tk-agentBind .tk-icon{width:10px;height:10px}
.tk-agentBind.is-pending{color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l3)}
.tk-agentBindState{margin-top:4px;padding:5px 8px;border-radius:7px;font-size:10.5px;line-height:15px;
  border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);
  animation:tkx-thinkIn .25s ease}
.tk-agentBindState[data-kind="ok"]{color:var(--dsw-alias-state-success-primary);
  border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,transparent)}
.tk-agentBindState[data-kind="pending"]{color:var(--dsw-alias-state-business-primary)}
.tk-agentBindState[data-kind="err"]{color:var(--dsw-alias-state-error-primary);
  border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent)}
.tkx-save{position:relative;overflow:hidden}
.tkx-saveFill{position:absolute;left:0;bottom:0;height:2px;width:100%;transform-origin:left;
  background:linear-gradient(90deg,var(--dsw-alias-state-business-primary),var(--dsw-alias-state-success-primary));
  animation:tkx-saveFill 2.4s cubic-bezier(.1,.7,.2,1) forwards}
@keyframes tkx-saveFill{from{transform:scaleX(0)}to{transform:scaleX(.92)}}
.tk-task{position:relative}
.tk-task[data-burst="true"]{animation:tkx-taskDone .55s cubic-bezier(.2,1.2,.3,1)}
@keyframes tkx-taskDone{0%{transform:none}35%{transform:scale(1.025);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-success-primary) 38%,transparent)}100%{transform:none}}
.tkx-taskBurst{position:absolute;inset:0;pointer-events:none;z-index:3}
.tkx-taskBurst i{position:absolute;left:50%;top:50%;width:4px;height:4px;border-radius:50%;
  background:var(--dsw-alias-state-success-primary);animation:tkx-particle .62s ease-out forwards;
  transform:rotate(var(--a,0deg)) translateX(0)}
@keyframes tkx-particle{0%{opacity:1;transform:rotate(var(--a,0deg)) translateX(0) scale(1)}
  100%{opacity:0;transform:rotate(var(--a,0deg)) translateX(26px) scale(.4)}}
.tk2-ring{animation:tkx-ringIn .9s cubic-bezier(.2,.8,.2,1);transition:--pct .75s ease}
@keyframes tkx-ringIn{from{--pct:0}}
.tk2-spark{position:relative}
.tkx-sparkLine{position:absolute;inset:0;z-index:1;width:100%;height:100%;overflow:visible;pointer-events:none}
.tk2-sparkBar{position:relative;z-index:0}
.tkx-sparkLine polyline{fill:none;stroke:var(--dsw-alias-state-business-primary);stroke-width:1.4;
  vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round;
  stroke-dasharray:220;stroke-dashoffset:220;animation:tkx-drawLine 1.1s ease-out forwards}
@keyframes tkx-drawLine{to{stroke-dashoffset:0}}
.tk-alert,.tk-formErr{animation:tkx-shake .36s ease}
@keyframes tkx-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-4px)}45%{transform:translateX(3px)}70%{transform:translateX(-2px)}}
.tkx-beacon{position:relative;width:8px;height:8px;flex:none;border-radius:50%;
  background:currentColor;color:var(--dsw-alias-state-warn-primary)}
.tkx-beacon::before,.tkx-beacon::after{content:"";position:absolute;inset:0;border-radius:50%;
  border:1px solid currentColor;animation:tkx-ping 1.7s ease-out infinite}
.tkx-beacon::after{animation-delay:.7s}
@keyframes tkx-ping{0%{opacity:.8;transform:scale(1)}100%{opacity:0;transform:scale(3.2)}}
.tk-sheetMask{animation:tkx-fadeIn .22s ease both;backdrop-filter:blur(0);}
@keyframes tkx-fadeIn{from{opacity:0}to{opacity:1}}
.tk-sheet{animation:tkx-sheetSpring .36s cubic-bezier(.2,1,.3,1.08) both}
@keyframes tkx-sheetSpring{from{opacity:0;transform:translateX(26px) scale(.985)}to{opacity:1;transform:none}}
.tk-memberAvatar{position:relative}
.tk-member[data-working="true"] .tk-memberAvatar::after{content:"";position:absolute;left:50%;top:50%;width:5px;height:5px;
  margin:-2.5px;border-radius:50%;background:var(--dsw-alias-state-business-primary);
  box-shadow:0 0 0 1px var(--dsw-alias-bg-layer-1);transform-origin:0 0;
  animation:tkx-memberOrbit 1.9s linear infinite}
@keyframes tkx-memberOrbit{from{transform:rotate(0deg) translateX(20px)}to{transform:rotate(360deg) translateX(20px)}}
.tkx-num{display:inline-block;font-variant-numeric:tabular-nums;transition:transform .18s ease,color .18s ease}
.tkx-num.is-bump{transform:translateY(-1px) scale(1.08);color:var(--dsw-alias-state-business-primary)}
.tk-jumpBtn{animation:tkx-jumpIn .4s cubic-bezier(.2,1.3,.3,1)}
@keyframes tkx-jumpIn{from{opacity:0;transform:translateY(9px) scale(.94)}to{opacity:1;transform:none}}
/* 0.31.1 layout pass: the room header is gone, member cards are a thin strip,
   the left function panel owns navigation/search/footer, and the activity card
   flows into columns instead of one tall list. */
.tk-workHead{justify-content:flex-end;align-items:center;padding:6px 24px 4px;gap:8px}
.tk-workHead .tk-workActions{margin-left:0}
.tk-members{gap:5px;padding:0 24px 6px}
.tk-member{height:34px;min-height:34px;padding:2px 9px 2px 4px;gap:6px;border-radius:11px}
.tk-memberAvatar{width:26px;height:26px;font-size:10px;line-height:13px}
.tk-memberName{font-size:12px;line-height:16px}
.tk-memberRole{font-size:9.5px;line-height:13px;max-width:168px}
.tk2-modelBadge{height:13px;font-size:7.5px;line-height:13px;max-width:112px}
.tk-memberGauge{width:22px;height:22px}
.tk-memberGauge span{font-size:7px;line-height:9px}
.tk2-memberMeta{gap:3px;margin-top:0}
.tk-context .tk-card{padding:10px 11px;gap:7px}
.tk-context .tk-cardTitle{font-size:12.5px;line-height:18px;font-weight:700;letter-spacing:.02em;color:var(--dsw-alias-label-primary)}
.tk-context .tk-kv{font-size:13px;line-height:20px;font-weight:600}
.tk-context .tk-kvKey{font-weight:700;color:var(--dsw-alias-label-secondary)}
.tk-context .tk-legendItem{font-size:11.5px;font-weight:600}
.tk-context .tk-cardHint{font-size:12px;line-height:18px;font-weight:500}
.tk-context .tk2-badge{font-size:10.5px;font-weight:600}
.tk-context .tk-countPill{font-size:11px;font-weight:700}
.tk2-tickerList{display:grid;grid-auto-flow:column;grid-template-rows:repeat(4,minmax(0,auto));
  grid-auto-columns:minmax(180px,1fr);gap:3px 10px;max-height:146px;overflow:auto;
  overscroll-behavior:contain;scrollbar-width:thin}
.tk2-tickerRow{font-size:11px;line-height:16px;font-weight:500}
.tk2-tickerRow time{font-size:9.5px}
.tk2-reactPop{z-index:1200;left:0;right:auto}
.tk-msgUser .tk2-reactPop{left:auto;right:0}
.tk-msg{overflow:visible}
@media (hover:none){.tk2-reactPop{z-index:1200}}
@media (prefers-reduced-motion: reduce){
  .tkx-activityRail,.tkx-activityRail i,.tkx-boot > *,.tkx-bootTrack i,.tkx-roomSwap,.tk-msg[data-fresh="true"],
  .tkx-thinking,.tkx-thinkOrbit i,.tkx-thinkText::after,.tkx-flow::before,.tkx-stamp,.tkx-ripple::before,
  .tkx-ripple::after,.tk-toast,.tk-toast .tk-dot,.tkx-radar::before,.tk-agentFoundRow,.tk-agentFoundRow::after,
  .tkx-saveFill,.tk-task[data-burst="true"],.tkx-taskBurst i,.tk2-ring,.tkx-sparkLine polyline,.tk-alert,
  .tkx-beacon::before,.tkx-beacon::after,.tk-sheetMask,.tk-sheet,
  .tk-member[data-working="true"] .tk-memberAvatar::after,.tk-jumpBtn{
    animation:none!important;transition:none!important;stroke-dashoffset:0!important;filter:none!important}
}
.tk-toastWrap{bottom:max(18px,env(safe-area-inset-bottom))}
@container (max-width:600px){
  .tk-toastWrap{left:16px;right:16px;bottom:max(12px,env(safe-area-inset-bottom))}
}
/* 0.32.0 phone room drawer. The top strip is removed at phone widths so the
   chat no longer loses a whole row; the room list slides in from the left,
   stays collapsed by default, and closes on selection/backdrop/Escape. */
@container (max-width:600px){
  .tk2-roomWrap{display:none}
  .tk-roomDrawerBtn{display:inline-flex;align-items:center;gap:4px;height:24px;max-width:142px;
    padding:0 8px;border:1px solid var(--dsw-alias-border-l3);border-radius:999px;corner-shape:round;
    background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;
    font-size:10.5px;line-height:14px;cursor:pointer;flex:none}
  .tk-roomDrawerBtn:active{transform:scale(.97)}
  .tk-roomDrawerBtn .tk-icon{width:12px;height:12px;flex:none}
  .tk-roomDrawerBtnLabel{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .tk-roomDrawerCount{flex:none;min-width:16px;height:16px;padding:0 4px;border-radius:999px;corner-shape:round;
    background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-on-color);
    font-size:9px;line-height:16px;text-align:center;font-weight:700}
  .tk-roomBackdrop{display:block;position:fixed;inset:0;z-index:45;border:0;padding:0;
    background:color-mix(in srgb,#000 38%,transparent);opacity:0;pointer-events:none;
    transition:opacity .18s ease}
  .tk-roomBackdrop.is-open{opacity:1;pointer-events:auto}
  .tk-roomDrawer{display:flex;position:fixed;left:0;top:0;bottom:0;width:min(84vw,300px);z-index:46;
    flex-direction:column;background:var(--dsw-alias-bg-base);
    border-right:1px solid var(--dsw-alias-border-l3);box-shadow:var(--dsw-elevation-panel);
    transform:translateX(-104%);visibility:hidden;transition:transform .2s ease,visibility .2s ease}
  .tk-roomDrawer.is-open{transform:none;visibility:visible}
  .tk-roomDrawerHead{flex:none;display:flex;align-items:center;gap:8px;padding:14px 12px 10px;
    border-bottom:.5px solid var(--dsw-alias-border-l2)}
  .tk-roomDrawerHeadText{flex:1;min-width:0}
  .tk-roomDrawerTitle{font-size:15px;line-height:20px;font-weight:700}
  .tk-roomDrawerSub{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary)}
  .tk-roomDrawerSearch{flex:none;display:flex;align-items:center;gap:6px;margin:8px 10px 4px;height:32px;
    padding:0 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;
    background:var(--dsw-alias-bg-layer-1)}
  .tk-roomDrawerSearch .tk-icon{width:13px;height:13px;color:var(--dsw-alias-label-secondary);flex:none}
  .tk-roomDrawerSearch input{flex:1;min-width:0;height:28px;border:0;background:transparent;
    color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;outline:none}
  .tk-roomDrawerList{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:5px;
    padding:6px 8px 14px;overscroll-behavior:contain;scrollbar-width:thin}
  .tk-roomDrawerList .tk-roomTab{width:100%;max-width:none;flex:none;height:46px;
    padding:0 10px 0 6px;justify-content:flex-start;text-align:left}
  .tk-roomDrawerList .tk-roomTabAvatar{width:30px;height:30px;font-size:11px}
  .tk-roomDrawerList .tk-roomTabName{font-size:13px;line-height:18px}
  .tk-roomDrawerList .tk-roomTabSub{display:block;font-size:10px;line-height:14px}
  .tk-roomDrawerEmpty{padding:14px 8px;text-align:center;font-size:11.5px;
    color:var(--dsw-alias-label-secondary)}
}
:where(.tk-root) :is(button,input,textarea,select,[tabindex]):focus-visible{
  outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
@media (forced-colors: active){
  .tk-card,.tk-member,.tk-roomTab,.tk-sheet,.tk-composerCard,.tk2-toolBtn,.tk-iconBtn{
    border:1px solid CanvasText!important;box-shadow:none!important}
  .tk-member[data-target="true"],.tk-roomTab[aria-current="true"],.tk-segBtn[aria-selected="true"],
  .tk2-tickerChip[aria-pressed="true"],.tk-depChip[aria-pressed="true"]{
    outline:2px solid Highlight;outline-offset:-2px;background:Highlight;color:HighlightText}
  .tk-dot,.tk2-presence{forced-color-adjust:none}
  :where(.tk-root) :is(button,input,textarea,select,[tabindex]):focus-visible{outline:2px solid Highlight}
}
/* ═══════════════════════ 0.33 "alive" motion pass ═══════════════════════
   A second, state-driven motion system layered on the 0.29 block. Every
   animation below is attached to a real operation — boot, wait, route, tool,
   reply, done, error, offline, unread — never to hover alone. The 0.29 layer
   stays intact; every new selector uses the tk4- prefix so this block can be
   removed in one piece. Motion is bounded: transforms, opacity, stroke dash and
   registered proportions only; no layout property is animated. */
.tk-root{
  --tk4-s1:4px;--tk4-s2:8px;--tk4-s3:12px;--tk4-s4:16px;--tk4-s5:20px;--tk4-s6:24px;
  --tk4-r-sm:8px;--tk4-r-md:12px;--tk4-r-lg:16px;--tk4-r-xl:20px;
  --tk4-d1:120ms;--tk4-d2:220ms;--tk4-d3:420ms;
  --tk4-ease:cubic-bezier(.2,.8,.2,1);--tk4-spring:cubic-bezier(.2,1.35,.35,1);
  --tk4-accent:var(--dsw-alias-state-business-primary);
  --tk4-ok:var(--dsw-alias-state-success-primary);
  --tk4-warn:var(--dsw-alias-state-warn-primary);
  --tk4-err:var(--dsw-alias-state-error-primary);
  --tk4-hair:color-mix(in srgb,var(--dsw-alias-border-l2) 72%,transparent);
  --tk4-surface:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 94%,transparent);
}
/* ── E2 · aurora: one light band; speed follows the number of running bots ── */
.tk4-aurora{position:absolute;left:0;right:0;top:0;height:2px;z-index:96;overflow:hidden;pointer-events:none;
  background:color-mix(in srgb,var(--tk4-accent) 9%,transparent)}
.tk4-aurora i{position:absolute;top:0;bottom:0;left:0;width:46%;border-radius:999px;
  background:linear-gradient(90deg,transparent,var(--tk4-accent),color-mix(in srgb,var(--tk4-accent) 40%,var(--tk4-ok)),transparent);
  animation:tk4-aurora var(--tk4-speed,1.6s) linear infinite}
.tk4-aurora i:nth-child(2){animation-delay:calc(var(--tk4-speed,1.6s) * -.55);opacity:.55}
@keyframes tk4-aurora{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}
/* ── E1 · boot: brand orb + staged steps, replaces the flat skeleton ── */
.tk4-boot{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:32px 24px;
  background:radial-gradient(70% 55% at 50% 18%,color-mix(in srgb,var(--tk4-accent) 7%,transparent),transparent 70%)}
.tk4-bootCard{width:min(430px,100%);display:flex;flex-direction:column;align-items:center;gap:14px;
  padding:30px 26px 24px;border:1px solid var(--tk4-hair);border-radius:var(--tk4-r-xl);
  background:radial-gradient(140% 110% at 50% 0%,color-mix(in srgb,var(--tk4-accent) 10%,transparent),transparent 62%),var(--tk4-surface);
  box-shadow:var(--dsw-elevation-prominent),inset 0 1px 0 color-mix(in srgb,#fff 9%,transparent);
  animation:tk4-rise var(--tk4-d3) var(--tk4-ease) both}
.tk4-bootOrb{position:relative;width:66px;height:66px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  background:conic-gradient(from 0deg,var(--tk4-accent),color-mix(in srgb,var(--tk4-accent) 42%,var(--tk4-ok)),var(--tk4-accent));
  box-shadow:0 14px 34px color-mix(in srgb,var(--tk4-accent) 34%,transparent);animation:tk4-spin 7s linear infinite}
.tk4-bootOrb::before{content:"";position:absolute;inset:6px;border-radius:50%;background:var(--dsw-alias-bg-layer-1)}
.tk4-bootOrb b{position:relative;z-index:1;font-size:15px;font-weight:700;letter-spacing:.05em;color:var(--dsw-alias-label-primary)}
.tk4-bootOrb i{position:absolute;inset:-7px;border-radius:50%;border:1px solid color-mix(in srgb,var(--tk4-accent) 45%,transparent);animation:tk4-ping 2.4s ease-out infinite}
.tk4-bootTitle{font-size:16px;line-height:22px;font-weight:650;letter-spacing:-.01em}
.tk4-bootSub{font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-secondary);text-align:center}
.tk4-bootTrack{position:relative;width:100%;height:4px;border-radius:999px;overflow:hidden;background:color-mix(in srgb,var(--dsw-alias-border-l2) 55%,transparent)}
.tk4-bootTrack i{position:absolute;top:0;bottom:0;left:0;width:42%;border-radius:inherit;
  background:linear-gradient(90deg,transparent,var(--tk4-accent),transparent);animation:tk4-aurora 1.15s linear infinite}
.tk4-bootSteps{display:flex;flex-direction:column;gap:6px;width:100%;margin-top:2px}
.tk4-bootStep{display:flex;align-items:center;gap:8px;font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-secondary);
  animation:tk4-rise .5s var(--tk4-ease) both;animation-delay:calc(var(--i,0) * 110ms)}
.tk4-bootStep[data-done="true"]{color:var(--dsw-alias-label-primary)}
.tk4-bootStep b{width:15px;height:15px;flex:none;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
  font-size:8px;font-weight:700;border:1px solid color-mix(in srgb,var(--tk4-accent) 48%,transparent);
  color:var(--tk4-accent);background:color-mix(in srgb,var(--tk4-accent) 9%,transparent)}
.tk4-bootStep[data-done="true"] b{border-color:transparent;background:var(--tk4-ok);color:var(--dsw-alias-label-on-color)}
/* ── E4 · queue chip (the live rail keeps one per running room) ── */
.tk4-queueChip{flex:none;display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 7px;border-radius:999px;
  border:1px dashed color-mix(in srgb,var(--tk4-warn) 45%,var(--tk4-hair));color:color-mix(in srgb,var(--tk4-warn) 78%,var(--dsw-alias-label-primary));
  background:color-mix(in srgb,var(--tk4-warn) 8%,transparent);font-size:9px;font-weight:600;white-space:nowrap}
/* E17 · ring sheen */
.tk2-ring{position:relative;overflow:visible}
.tk2-ring::after{content:"";position:absolute;inset:2px;border-radius:50%;pointer-events:none;
  background:conic-gradient(from 0deg,transparent 0 300deg,color-mix(in srgb,#fff 26%,transparent) 340deg,transparent 360deg);
  opacity:.5;animation:tk4-spin 5s linear infinite;mix-blend-mode:overlay}
/* E16 · activity waveform */
.tk4-wave{display:flex;align-items:flex-end;gap:2px;height:28px;padding:2px 0 0}
.tk4-wave i{flex:1;min-width:2px;border-radius:2px 2px 1px 1px;height:var(--h,16%);
  background:linear-gradient(180deg,var(--tk4-accent),color-mix(in srgb,var(--tk4-accent) 30%,transparent));
  opacity:.9;animation:tk4-wave 1.5s ease-in-out infinite;animation-delay:calc(var(--i,0) * -55ms);transform-origin:bottom}
.tk4-wave i.is-err{background:linear-gradient(180deg,var(--tk4-err),color-mix(in srgb,var(--tk4-err) 30%,transparent))}
@keyframes tk4-wave{0%,100%{transform:scaleY(.72)}50%{transform:scaleY(1.05)}}
/* E7 · member equalizer */
.tk4-eq{display:inline-flex;align-items:flex-end;gap:1.5px;height:9px;flex:none}
.tk4-eq i{width:2px;border-radius:1px;background:var(--tk4-accent);height:40%;animation:tk4-eq .85s ease-in-out infinite}
.tk4-eq i:nth-child(2){height:80%;animation-delay:-.28s}
.tk4-eq i:nth-child(3){height:55%;animation-delay:-.55s}
@keyframes tk4-eq{0%,100%{transform:scaleY(.4)}50%{transform:scaleY(1.3)}}
/* E13 · composer charge ring */
.tk-send{--charge:0}
.tk-send::before{content:"";position:absolute;inset:-4px;border-radius:50%;pointer-events:none;opacity:0;transition:opacity .18s ease;
  background:conic-gradient(var(--tk4-accent) calc(var(--charge) * 1%),transparent 0);
  -webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 2px));
  mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 2px))}
.tk-send.is-charging::before{opacity:.9}
/* E9 · fresh message sheen */
.tk-msg[data-fresh="true"] .tk-bubbleBot,
.tk-msg[data-fresh="true"] .tk-bubbleUser{position:relative;overflow:hidden}
.tk-msg[data-fresh="true"] .tk-bubbleBot::before,
.tk-msg[data-fresh="true"] .tk-bubbleUser::before{content:"";position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(105deg,transparent 30%,color-mix(in srgb,#fff 22%,transparent) 48%,transparent 66%);
  transform:translateX(-120%);animation:tk4-sheen .9s ease-out .1s both}
@keyframes tk4-sheen{to{transform:translateX(120%)}}
/* E11 · command palette spotlight */
.tk4-spot{position:absolute;inset:0;pointer-events:none;
  background:radial-gradient(58% 42% at 50% 16%,color-mix(in srgb,var(--tk4-accent) 14%,transparent),transparent 70%);
  animation:tk4-fade .3s ease both}
.tk4-hitMark{background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-label-primary);border-radius:2px;padding:0 1px}
.tk4-paletteCard{position:relative;z-index:1}
/* E10 · jump pill ring */
.tk4-jumpBar{position:absolute;left:10px;bottom:3px;height:2px;border-radius:2px;width:calc((100% - 20px) * var(--p,0));
  background:linear-gradient(90deg,var(--tk4-accent),color-mix(in srgb,var(--tk4-accent) 40%,transparent));opacity:.85;transition:width .2s ease}
/* E15 · offline retry countdown */
.tk4-retry{display:inline-flex;align-items:center;gap:4px;margin-left:auto;white-space:nowrap}
.tk4-retry b{font-variant-numeric:tabular-nums;color:var(--tk4-warn)}
/* E19 · toast polish */
.tk-toast{border-radius:12px;background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 96%,var(--tk4-accent) 4%),var(--dsw-alias-bg-layer-1))}
.tk-toastWrap:hover .tk-toast::after{animation-play-state:paused}
.tk4-toastIcon{display:inline-flex;flex:none;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;
  background:color-mix(in srgb,var(--tk4-ok) 12%,transparent);color:var(--tk4-ok)}
.tk4-toastIcon.is-err{background:color-mix(in srgb,var(--tk4-err) 12%,transparent);color:var(--tk4-err)}
.tk4-toastIcon .tk-icon{width:11px;height:11px}
/* E4b · global live rail: one chip per running bot, visible on every tab */
.tk4-liveRail{flex:none;display:flex;align-items:center;gap:6px;padding:5px 16px;overflow:auto;scrollbar-width:none;
  border-bottom:.5px solid var(--tk4-hair);
  background:linear-gradient(90deg,color-mix(in srgb,var(--tk4-accent) 7%,transparent),transparent 70%);
  animation:tk4-rise .28s var(--tk4-ease)}
.tk4-liveRail::-webkit-scrollbar{display:none}
.tk4-liveChip{display:inline-flex;align-items:center;gap:6px;flex:none;height:26px;padding:0 9px 0 4px;border-radius:999px;
  border:1px solid color-mix(in srgb,var(--tk4-accent) 24%,var(--tk4-hair));
  background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 88%,transparent);
  animation:tk4-rise .3s var(--tk4-ease) both}
.tk4-liveChipAvatar{width:18px;height:18px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
  font-size:8px;font-weight:700;color:var(--dsw-alias-label-on-color)}
.tk4-liveChipName{font-size:10.5px;font-weight:650;white-space:nowrap}
.tk4-liveChipStage{font-size:9.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;max-width:150px;overflow:hidden;text-overflow:ellipsis}
.tk4-liveChipTime{font-size:9px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.tk4-liveDot{width:5px;height:5px;border-radius:50%;background:var(--tk4-accent);animation:tk4-breathe 1.3s ease-in-out infinite}
/* E12 · room switch: content settles with a soft blur lift, not a hard cut */
.tk-feed.tk4-roomSwap{animation:tk4-roomIn .42s var(--tk4-ease) both}
@keyframes tk4-roomIn{from{opacity:0;transform:translateY(10px) scale(.996);filter:blur(3px)}to{opacity:1;transform:none;filter:none}}
/* E18 · team pulse: the connector is a moving energy line */
.tk2-pulseLine{position:relative;overflow:hidden}
.tk2-pulseLine::after{content:"";position:absolute;inset:0;transform:translateX(-100%);
  background:linear-gradient(90deg,transparent,var(--tk4-accent),transparent);animation:tk4-flow 1.8s linear infinite}
/* E20 · success glow on a completed task card */
.tk-task.tk4-successGlow{animation:tk4-okGlow .8s ease}
/* U-polish batch 2: surfaces, tables, menus, sheets, drawer, empty states */
.tk-sheetMask{backdrop-filter:blur(3px) saturate(1.05);-webkit-backdrop-filter:blur(3px) saturate(1.05)}
.tk-sheet,.tk-palette,.tk-roomDrawer{border-radius:16px 0 0 16px}
@media (max-width:600px){.tk-sheet,.tk-roomDrawer{border-radius:0}}
/* 0.36: on a phone the panel is inset below the shell header, and every sheet is
   positioned against .tk-root (its container-type makes it the containing block
   even for fixed children). Offset the sheet by the same inset so it still fills
   the viewport instead of leaving a strip of conversation above it. The legacy
   88dvh cap is lifted too: against a 792px panel it cut the sheet off above the
   bottom edge and hid the last settings section. */
@media (max-width:730px){
  .tk-sheet{top:0;max-height:none}
  .tk-sheetMask{top:0}
}
.tk-mdTable thead th{position:sticky;top:0;z-index:1}
.tk-mdTable tbody tr:hover td{background:color-mix(in srgb,var(--tk4-accent) 4%,transparent)}
.tk-card,.tk-task,.tk-run,.tk-play{background-clip:padding-box}
.tk-cardTitle,.tk2-cardHead{letter-spacing:.02em}
.tk2-ringKey{margin-top:4px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.tk2-spark{overflow:visible}
.tk2-burndown i{transition:height .3s var(--tk4-ease),opacity .3s ease}
.tk2-tickerRow{padding:3px 4px;border-radius:6px}
.tk2-tickerRow:hover{background:color-mix(in srgb,var(--tk4-accent) 5%,transparent)}
.tk-emptyOrb::before{content:"";position:absolute;inset:-14px;border-radius:50%;
  border:1px dashed color-mix(in srgb,var(--tk4-accent) 24%,transparent);animation:tk4-spin 18s linear infinite}
.tk-emptyOrb .tk-icon{position:relative;z-index:1}
.tk-colEmpty{border-style:dashed;background:color-mix(in srgb,var(--tk4-accent) 2%,transparent)}
.tk-col{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 30%,transparent) transparent}
.tk-foot{padding-bottom:max(8px,env(safe-area-inset-bottom))}
.tk-roomDrawer{padding-bottom:env(safe-area-inset-bottom)}
.tk-toastWrap{gap:7px}
.tk-toast:hover{box-shadow:var(--dsw-elevation-prominent),0 8px 22px color-mix(in srgb,#000 12%,transparent)}
@media (forced-colors: active){
  .tk4-aurora,.tk4-wave,.tk4-eq,.tk4-liveDot{display:none}
  .tk4-liveChip,.tk4-liveRail,.tk4-bootCard,.tk4-bootStep b{border:1px solid CanvasText!important}
}
/* E20 · success glow */
.tk4-successGlow{animation:tk4-okGlow .8s ease}
@keyframes tk4-okGlow{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--tk4-ok) 30%,transparent)}100%{box-shadow:0 0 0 8px transparent}}
/* ── shared motion primitives ── */
@keyframes tk4-rise{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}
@keyframes tk4-fade{from{opacity:0}to{opacity:1}}
@keyframes tk4-spin{to{transform:rotate(360deg)}}
@keyframes tk4-breathe{0%,100%{opacity:.45;transform:scale(.86)}50%{opacity:1;transform:scale(1.12)}}
@keyframes tk4-ping{0%{opacity:.75;transform:scale(.92)}80%,100%{opacity:0;transform:scale(1.45)}}
/* ── U-polish: type, selection, scrollbars, focus ── */
.tk-root{letter-spacing:.002em;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.tk-root ::selection{background:color-mix(in srgb,var(--tk4-accent) 26%,transparent);color:var(--dsw-alias-label-primary)}
.tk-convo,.tk-contextScroll,.tk-sheetBody,.tk-railScroll,.tk-kanban{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 38%,transparent) transparent}
.tk-convo::-webkit-scrollbar,.tk-contextScroll::-webkit-scrollbar,.tk-sheetBody::-webkit-scrollbar{width:9px;height:9px}
.tk-convo::-webkit-scrollbar-thumb,.tk-contextScroll::-webkit-scrollbar-thumb,.tk-sheetBody::-webkit-scrollbar-thumb{
  border:2px solid transparent;background-clip:padding-box;border-radius:999px;
  background-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 32%,transparent)}
.tk-convo::-webkit-scrollbar-thumb:hover,.tk-contextScroll::-webkit-scrollbar-thumb:hover{background-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 55%,transparent)}
.tk-root input::placeholder,.tk-root textarea::placeholder{opacity:.86}
.tk-btn.primary:focus-visible,.tk-send:focus-visible,.tk2-toolBtn:focus-visible{outline-offset:3px}
/* Touch slop: expands the hit area without changing the measured layout. */
@media (pointer:coarse){
  .tk-iconBtn,.tk2-miniBtn,.tk-contextToggle,.tk-copyBtn{position:relative}
  .tk-iconBtn::after,.tk2-miniBtn::after,.tk-contextToggle::after{content:"";position:absolute;inset:-7px;border-radius:12px}
}
@media (prefers-reduced-motion: reduce){
  .tk4-aurora i,.tk4-bootOrb,.tk4-bootOrb i,.tk4-bootTrack i,.tk4-bootStep,.tk4-bootCard,
  .tk2-ring::after,.tk4-wave i,
  .tk4-eq i,.tk4-spot,
  .tk-msg[data-fresh="true"] .tk-bubbleBot::before,.tk-msg[data-fresh="true"] .tk-bubbleUser::before,
  .tk4-jumpBar{
    animation:none!important;transition:none!important;opacity:1!important;transform:none!important}
  .tk4-wave i{transform:none!important}
  .tk4-jumpBar{transition:none!important}
}
/* ═══════════════════ 0.34 humanization pass ═══════════════════
   Second frontend batch (UI61–UI100): editing, voice, notifications,
   favorites, task drag-and-drop, transcript skeleton, search history,
   per-room context scroll, time/reduce/notice preferences, and a set of
   typography/affordance refinements. Every animation is still state-driven
   and covered by the reduced-motion rules at the end of this block. */
.tk4-editRibbon{display:flex;align-items:center;gap:7px;padding:5px 9px;border-radius:9px;
  border:1px solid color-mix(in srgb,var(--tk4-warn) 40%,var(--tk4-hair));
  background:color-mix(in srgb,var(--tk4-warn) 8%,transparent);font-size:10.5px;line-height:15px;
  color:var(--dsw-alias-label-secondary);animation:tk4-rise .2s var(--tk4-ease)}
.tk4-editRibbon .tk-icon{width:12px;height:12px;color:var(--tk4-warn);flex:none}
.tk4-editRibbon button{margin-left:auto;border:0;background:transparent;color:var(--dsw-alias-label-secondary);
  font:inherit;font-size:10.5px;cursor:pointer;padding:1px 4px;border-radius:5px}
.tk4-editRibbon button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tk4-micBtn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;flex:none;
  margin-left:auto;border:1px solid var(--tk4-hair);border-radius:50%;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background .15s ease,color .15s ease,box-shadow .15s ease}
.tk4-micBtn .tk-icon{width:14px;height:14px}
.tk4-micBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tk4-micBtn.is-on{color:var(--tk4-err);border-color:color-mix(in srgb,var(--tk4-err) 48%,transparent);
  background:color-mix(in srgb,var(--tk4-err) 9%,transparent);box-shadow:0 0 0 4px color-mix(in srgb,var(--tk4-err) 12%,transparent);
  animation:tk4-micPulse 1.4s ease-in-out infinite}
@keyframes tk4-micPulse{0%,100%{box-shadow:0 0 0 2px color-mix(in srgb,var(--tk4-err) 10%,transparent)}50%{box-shadow:0 0 0 6px color-mix(in srgb,var(--tk4-err) 16%,transparent)}}
.tk4-micBtn + .tk-send{margin-left:6px}
.tk4-favStar{flex:none;width:20px;height:20px;padding:0;border:0;border-radius:6px;background:transparent;
  color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1;cursor:pointer;opacity:0;transition:opacity .14s ease,color .14s ease}
.tk-roomTab:hover .tk4-favStar,.tk-roomTab:focus-within .tk4-favStar,.tk4-favStar.is-on{opacity:1}
.tk4-favStar.is-on{color:var(--tk4-warn)}
.tk4-favStar:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--tk4-warn)}
@media (hover:none){.tk4-favStar{opacity:1}}
.tk4-msgSkel{display:flex;flex-direction:column;gap:12px;padding:8px 2px}
.tk4-msgSkelRow{display:flex;gap:8px;align-items:flex-start;animation:tk4-fade .3s ease both}
.tk4-msgSkelRow.is-user{flex-direction:row-reverse}
.tk4-msgSkelAvatar{width:28px;height:28px;flex:none;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-border-l2) 55%,var(--dsw-alias-bg-layer-1));position:relative;overflow:hidden}
.tk4-msgSkelRow.is-user .tk4-msgSkelAvatar{display:none}
.tk4-msgSkelBody{flex:1;max-width:72%;display:flex;flex-direction:column;gap:6px;padding:9px 11px;border-radius:14px;
  background:color-mix(in srgb,var(--dsw-alias-border-l2) 28%,transparent);position:relative;overflow:hidden}
.tk4-msgSkelLine{height:8px;border-radius:4px;background:color-mix(in srgb,var(--dsw-alias-border-l2) 60%,transparent)}
.tk4-msgSkelLine.w60{width:60%}.tk4-msgSkelLine.w90{width:90%}
.tk4-msgSkelAvatar::after,.tk4-msgSkelBody::after{content:"";position:absolute;inset:0;transform:translateX(-120%);
  background:linear-gradient(100deg,transparent 25%,color-mix(in srgb,#fff 18%,transparent) 48%,transparent 72%);
  animation:tk2-shimmer 1.6s ease-in-out infinite}
.tk4-searchHistory{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:2px 0 6px}
.tk4-searchHistoryLabel{font-size:10px;color:var(--dsw-alias-label-tertiary)}
.tk4-searchChip{height:22px;padding:0 8px;border:1px solid var(--tk4-hair);border-radius:999px;background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:10px;cursor:pointer;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk4-searchChip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tk4-queueChip{animation:tk4-bump .32s var(--tk4-spring)}
@keyframes tk4-bump{0%{transform:scale(.86)}60%{transform:scale(1.08)}100%{transform:scale(1)}}
.tk4-liveMore{font-size:10px;color:var(--dsw-alias-label-secondary);padding:0 8px 0 4px}
@property --tkp{syntax:'<number>';inherits:false;initial-value:1}
.tk4-toastIcon{position:relative}
.tk4-toastIcon::after{content:"";position:absolute;inset:-2px;border-radius:50%;pointer-events:none;
  background:conic-gradient(var(--tk4-accent) calc(var(--tkp,1) * 360deg),transparent 0);
  -webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 2px));
  mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 2px));
  animation:tk4-toastRing 5s linear forwards}
@keyframes tk4-toastRing{to{--tkp:0}}
.tk-toastWrap:hover .tk4-toastIcon::after{animation-play-state:paused}
.tk-dateSep{position:sticky;top:0;z-index:3;padding:4px 0;
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-bg-base) 92%,transparent),color-mix(in srgb,var(--dsw-alias-bg-base) 70%,transparent));
  backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.tk-convo{box-shadow:inset 0 10px 12px -12px color-mix(in srgb,#000 14%,transparent),inset 0 -10px 12px -12px color-mix(in srgb,#000 14%,transparent)}
.tk-contextScroll{box-shadow:inset 0 8px 10px -10px color-mix(in srgb,#000 10%,transparent)}
.tk-colHead{position:sticky;top:0;z-index:2;padding:4px 2px;margin:-4px -2px 2px;
  background:color-mix(in srgb,var(--dsw-alias-bg-base) 88%,transparent);backdrop-filter:blur(6px)}
.tk-colEmpty{flex-direction:column;gap:6px}
.tk-colEmpty .tk-linkBtn{margin-left:0;align-self:center}
.tk-task{position:relative}
.tk-task::before{content:"";position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:3px;
  background:var(--dsw-alias-state-idle-primary);opacity:.8}
.tk-task[data-status="in_progress"]::before{background:var(--dsw-alias-state-business-primary)}
.tk-task[data-status="completed"]::before{background:var(--dsw-alias-state-success-primary)}
.tk-task[draggable="true"]{cursor:grab}
.tk-task[data-dragging="true"]{opacity:.55;transform:scale(.99)}
.tk-col[data-drop="true"]{outline:2px dashed color-mix(in srgb,var(--tk4-accent) 55%,transparent);outline-offset:-3px;
  background:color-mix(in srgb,var(--tk4-accent) 6%,transparent)}
.tk4-ext{display:inline-block;margin-left:2px;font-size:9px;line-height:1;color:var(--dsw-alias-label-secondary);opacity:.8;vertical-align:super}
.tk-actionBtn.is-ok{color:var(--tk4-ok);animation:tk4-okGlow .7s ease}
.tk-mdTable td{overflow-wrap:anywhere}
.tk2-taskBox{margin-top:1px}
.tk-codePre{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 35%,transparent) transparent}
.tk-codePre::-webkit-scrollbar{height:8px;width:8px}
.tk-codePre::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 30%,transparent);border-radius:999px}
.tk-codePre ::selection{background:color-mix(in srgb,var(--tk4-accent) 30%,transparent)}
.tk4-liveChip:focus-visible,.tk4-queueChip:focus-visible{outline:2px solid var(--tk4-accent);outline-offset:2px}
.tk-root{font-variant-numeric:tabular-nums}
.tk-link{text-underline-offset:3px;text-decoration-thickness:1px}
.tk-sheetHead{border-bottom-color:var(--tk4-hair)}
.tk-card,.tk-member,.tk-task{border-color:var(--tk4-hair)}
body[data-ds-dark-theme] .tk2-badge{font-weight:650}
.tk-btn[disabled],.tk-taskAction:disabled,.tk-send[disabled]{cursor:not-allowed}
input:-webkit-autofill,textarea:-webkit-autofill{-webkit-box-shadow:0 0 0 1000px var(--dsw-alias-bg-layer-1) inset;box-shadow:0 0 0 1000px var(--dsw-alias-bg-layer-1) inset;caret-color:var(--dsw-alias-label-primary)}
.tk2-tip[data-tip]::before{transition-delay:.22s}
.tk-root.tk-reduce *,.tk-root.tk-reduce *::before,.tk-root.tk-reduce *::after{animation:none!important;transition:none!important}
.tk-composerInput{transition:height .12s ease-out}
@media (prefers-reduced-motion: reduce){
  .tk4-editRibbon,.tk4-msgSkelRow,.tk4-msgSkelAvatar::after,.tk4-msgSkelBody::after,
  .tk4-queueChip,.tk4-micBtn.is-on,.tk4-toastIcon::after,.tk-dateSep{animation:none!important;transition:none!important}
  .tk2-tip[data-tip]::before{transition-delay:0s}
}

/* ===================== 0.35 Bot Studio =====================
   A new product shell, not another skin over the 0.34 admin table. Warm paper
   and deep navy surfaces carry the content; violet/cyan appear only on live
   activity. Motion uses Carbon's productive easing and never invents progress. */
.tk-root{
  /* 0.37.2 token architecture: DSH owns the primitive and semantic layers, so
     the component layer below only carries aliases and measurements. The 0.35
     hardcoded palette (and its separate dark branch) is replaced by these
     aliases; every older rule that reads --tk5-* now follows the app theme. */
  --tk5-bg:var(--dsw-alias-bg-base);--tk5-panel:var(--dsw-alias-bg-layer-1);
  --tk5-surface:var(--dsw-alias-bg-layer-1);--tk5-ink:var(--dsw-alias-label-primary);
  --tk5-muted:var(--dsw-alias-label-secondary);--tk5-line:var(--dsw-alias-border-l2);
  --tk5-violet:var(--dsw-alias-state-business-primary);
  --tk5-cyan:var(--dsw-alias-state-success-primary);
  --tk5-amber:var(--dsw-alias-state-warn-primary);
  --tk5-danger:var(--dsw-alias-state-error-primary);
  --tk5-ease:cubic-bezier(.2,0,.38,.9);--tk5-enter:cubic-bezier(0,0,.38,.9);
  --tk5-shadow:none;
  /* Component measurements: the only numbers this design owns. */
  --tk7-rail-w:228px;--tk7-rail-collapsed:54px;--tk7-side-w:264px;--tk7-top-h:52px;
  --tk7-r1:6px;--tk7-r2:8px;--tk7-r3:10px;
  --tk7-gap:8px;--tk7-pad-x:16px;
  background:var(--tk5-bg);color:var(--tk5-ink);font-size:13px;line-height:20px;
  letter-spacing:0;isolation:isolate}
.tk-root ::selection{background:color-mix(in srgb,var(--tk5-violet) 25%,transparent)}
.tk-top{min-height:66px;padding:10px 22px;border-bottom:1px solid var(--tk5-line);
  background:color-mix(in srgb,var(--tk5-bg) 88%,transparent);box-shadow:none;backdrop-filter:blur(22px)}
.tk-top::after{display:none}
.tk-topBrand{min-width:118px;max-width:140px;gap:0}
.tk-topBrand .tk-eyebrow{display:block;color:var(--tk5-violet);font-size:9px;letter-spacing:.2em;font-weight:800}
.tk-topTitle{font-size:18px;line-height:22px;font-weight:750;letter-spacing:-.04em}
.tk-topSub{font-size:10px;color:var(--tk5-muted)}
.tk-roomStrip{gap:7px;padding:4px}
.tk-roomTab{height:44px;padding:0 12px 0 7px;border-radius:14px;border-color:transparent}
.tk-roomTabAvatar{width:30px;height:30px;border-radius:10px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.24)}
.tk-roomTabName{font-size:12px;font-weight:650}
.tk-roomTabSub{font-size:9.5px;color:var(--tk5-muted)}
.tk-roomTab[aria-current="true"]{background:var(--tk5-surface);border-color:var(--tk5-line);
  box-shadow:0 5px 18px rgba(39,42,61,.09),inset 0 0 0 1px color-mix(in srgb,var(--tk5-violet) 10%,transparent);
  animation:tk5-tabGlow .24s var(--tk5-enter)}
.tk-roomTab[aria-current="true"]::after{content:"";position:absolute;left:12px;right:12px;bottom:-6px;height:2px;border-radius:4px;
  background:linear-gradient(90deg,var(--tk5-violet),var(--tk5-cyan));box-shadow:0 0 10px color-mix(in srgb,var(--tk5-violet) 45%,transparent)}
@keyframes tk5-tabGlow{from{opacity:.65;transform:translateY(-3px)}to{opacity:1;transform:none}}
.tk2-badge{border-color:var(--tk5-line);background:color-mix(in srgb,var(--tk5-surface) 72%,transparent);color:var(--tk5-muted)}
.tk2-badge.live{color:var(--tk5-violet);background:color-mix(in srgb,var(--tk5-violet) 9%,transparent)}
.tk2-badge.ok{color:var(--tk5-cyan);background:color-mix(in srgb,var(--tk5-cyan) 8%,transparent)}
.tk2-toolBtn,.tk-iconBtn,.tk-btn{border-color:var(--tk5-line);border-radius:11px;background:var(--tk5-surface);color:var(--tk5-muted);box-shadow:none}
.tk2-toolBtn.primary{color:#fff;border-color:transparent;background:linear-gradient(135deg,#7565ec,#5b4bd2);box-shadow:0 6px 18px rgba(101,83,218,.22)}
.tk-topSearch{height:34px;border-color:var(--tk5-line);border-radius:12px;background:var(--tk5-surface)}
.tk-body{background:var(--tk5-bg)}
.tk-workHead{padding:9px 24px 6px;min-height:42px}
.tk-workActions{gap:7px}
.tk-seg{padding:4px;border-radius:12px;background:color-mix(in srgb,var(--tk5-ink) 5%,transparent);box-shadow:none}
.tk-segBtn{height:28px;border-radius:9px;color:var(--tk5-muted);font-size:12px}
.tk-segBtn[aria-selected="true"]{background:var(--tk5-surface);color:var(--tk5-ink);box-shadow:0 2px 9px rgba(22,31,39,.08)}
.tk5-focusBtn[aria-pressed="true"]{color:var(--tk5-violet);background:color-mix(in srgb,var(--tk5-violet) 10%,var(--tk5-surface))}

/* Hero command deck: always a deep surface, creating one deliberate focal point. */
.tk5-deck{position:relative;flex:none;display:grid;grid-template-columns:minmax(0,1fr) 220px;grid-template-rows:minmax(112px,1fr) auto;
  min-height:190px;margin:4px 24px 14px;overflow:hidden;border:1px solid rgba(160,174,255,.16);border-radius:26px;
  color:#f4f6fb;background:
    radial-gradient(90% 160% at 93% -15%,rgba(80,216,198,.18),transparent 55%),
    radial-gradient(75% 150% at 25% -30%,rgba(126,99,239,.25),transparent 62%),
    linear-gradient(128deg,#171b2a,#111b27 68%,#101b22);
  box-shadow:0 20px 48px rgba(22,26,46,.18),inset 0 1px 0 rgba(255,255,255,.06);
  animation:tk5-roomReveal .42s var(--tk5-enter) both}
.tk5-deck::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:.25;
  background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);
  background-size:32px 32px;mask-image:linear-gradient(90deg,#000,transparent 72%)}
.tk5-deckMesh{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.tk5-deckMesh i{position:absolute;width:230px;height:230px;border-radius:50%;filter:blur(58px);opacity:.14;animation:tk5-meshFloat 12s ease-in-out infinite alternate}
.tk5-deckMesh i:nth-child(1){left:28%;top:-150px;background:#9b82ff}
.tk5-deckMesh i:nth-child(2){right:-60px;bottom:-150px;background:#2de1c5;animation-delay:-4s}
.tk5-deckMesh i:nth-child(3){left:-120px;bottom:-180px;background:#637bd8;animation-delay:-8s}
.tk5-deck.is-live .tk5-deckMesh i{opacity:.24;animation-duration:7s}
.tk5-deck.is-live{min-height:166px;grid-template-rows:minmax(88px,1fr) auto}
.tk5-deck.is-live .tk5-deckCopy{padding-top:13px;padding-bottom:10px}
.tk5-deck.is-live .tk5-deckTitle{font-size:26px;line-height:32px;margin-top:4px}
.tk5-deck.is-live .tk5-deckGoal{display:none}.tk5-deck.is-live .tk5-deckActions{padding-top:5px}
.tk5-deck.is-live .tk5-orbitSystem{transform:scale(.82)}
@keyframes tk5-meshFloat{to{transform:translate3d(30px,18px,0) scale(1.14)}}
@keyframes tk5-roomReveal{from{opacity:0;transform:translateY(10px) scale(.992)}to{opacity:1;transform:none}}
.tk5-deckCopy{position:relative;z-index:2;min-width:0;padding:23px 26px 16px;display:flex;flex-direction:column;align-items:flex-start}
.tk5-deckKicker{display:flex;align-items:center;gap:8px;color:#b7c2d4;font-size:9px;font-weight:750;letter-spacing:.18em}
.tk5-liveBeacon{position:relative;width:7px;height:7px;border-radius:50%;background:#50dbc5;box-shadow:0 0 12px rgba(80,219,197,.7)}
.tk5-deck.is-live .tk5-liveBeacon{animation:tk5-beacon 1.5s ease-out infinite}
@keyframes tk5-beacon{0%{box-shadow:0 0 0 0 rgba(80,219,197,.55)}75%,100%{box-shadow:0 0 0 9px rgba(80,219,197,0)}}
.tk5-deckStatus{margin-left:4px;padding-left:10px;border-left:1px solid rgba(255,255,255,.16);color:#83e3d2;letter-spacing:.02em;font-weight:600}
.tk5-deckTitle{margin:7px 0 1px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:30px;line-height:38px;font-weight:680;letter-spacing:-.045em;color:#fff}
.tk5-deckGoal{max-width:680px;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#aab7ca;font-size:12px;line-height:19px;letter-spacing:0}
.tk5-deckActions{display:flex;align-items:center;gap:7px;margin-top:auto;padding-top:12px}
.tk5-deckActions button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 11px;border-radius:10px;
  border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.055);color:#c8d2e2;font:inherit;font-size:11px;cursor:pointer;
  transition:transform .12s var(--tk5-ease),background .15s,border-color .15s}
.tk5-deckActions button:hover{transform:translateY(-1px);background:rgba(255,255,255,.11);border-color:rgba(255,255,255,.2);color:#fff}
.tk5-deckActions .tk5-deckPrimary{border-color:rgba(145,127,255,.28);background:linear-gradient(135deg,rgba(128,103,238,.8),rgba(91,76,190,.82));color:#fff;box-shadow:0 5px 18px rgba(90,66,190,.22)}
.tk5-deckActions .tk5-deckIcon{width:32px;padding:0}
.tk5-deckActions .tk-icon{width:13px;height:13px}
.tk5-orbitSystem{position:relative;z-index:2;width:190px;height:142px;align-self:center;justify-self:center}
.tk5-orbitHalo{position:absolute;left:50%;top:50%;width:98px;height:98px;transform:translate(-50%,-50%);border-radius:50%;
  background:radial-gradient(circle,rgba(110,94,228,.24),transparent 68%);filter:blur(8px)}
.tk5-orbitRing{position:absolute;left:50%;top:50%;border:1px solid rgba(153,169,210,.2);border-radius:50%;transform:translate(-50%,-50%)}
.tk5-orbitRing.r1{width:126px;height:126px;border-style:dashed;animation:tk5-orbitSpin 24s linear infinite}
.tk5-orbitRing.r2{width:88px;height:88px;border-color:rgba(100,220,201,.22);animation:tk5-orbitSpin 17s linear infinite reverse}
.tk5-orbitRing i{position:absolute;width:5px;height:5px;border-radius:50%;background:#8f7cf2;box-shadow:0 0 10px #8f7cf2}
.tk5-orbitRing.r1 i:first-child{left:12px;top:18px}.tk5-orbitRing.r1 i:last-child{right:4px;bottom:38px;background:#4bdcc5;box-shadow:0 0 10px #4bdcc5}
.tk5-orbitRing.r2 i{right:7px;top:15px;background:#4bdcc5}
.tk5-orbitSystem.is-live .tk5-orbitRing.r1{animation-duration:7s;border-color:rgba(154,133,255,.48)}
.tk5-orbitSystem.is-live .tk5-orbitRing.r2{animation-duration:5s;border-color:rgba(75,220,197,.48)}
@keyframes tk5-orbitSpin{to{transform:translate(-50%,-50%) rotate(360deg)}}
.tk5-orbitCore{position:absolute;left:50%;top:50%;width:62px;height:62px;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;justify-content:center;
  border:1px solid rgba(162,149,255,.4);border-radius:50%;background:radial-gradient(circle at 36% 28%,#363454,#1a2132 65%);box-shadow:0 0 30px rgba(108,89,224,.24),inset 0 0 18px rgba(117,102,222,.16)}
.tk5-orbitCoreGlow{position:absolute;inset:7px;border-radius:50%;border:1px solid rgba(93,221,200,.18)}
.tk5-orbitCore b{position:relative;font-size:22px;line-height:24px;color:#fff;font-weight:650}
.tk5-orbitCore small{position:relative;font-size:8px;color:#9facc0;letter-spacing:.08em}
.tk5-orbitSystem.is-live .tk5-orbitCoreGlow{animation:tk5-coreBreathe 1.8s ease-in-out infinite}
@keyframes tk5-coreBreathe{50%{inset:3px;border-color:rgba(93,221,200,.58);box-shadow:0 0 18px rgba(93,221,200,.2)}}
.tk5-orbitNode{position:absolute;left:calc(50% - 13px);top:calc(50% - 13px);width:26px;height:26px;padding:0;border:0;border-radius:50%;background:transparent;cursor:pointer;
  transform:rotate(var(--angle)) translateX(63px) rotate(calc(-1 * var(--angle)))}
.tk5-orbitNode>span{display:flex;align-items:center;justify-content:center;width:26px;height:26px;border:2px solid #20283a;border-radius:50%;color:#fff;font-size:8px;font-weight:700;box-shadow:0 3px 10px rgba(0,0,0,.25);transition:transform .15s}
.tk5-orbitNode:hover>span{transform:scale(1.22)}
.tk5-orbitNode.is-live>span{border-color:#63e0ca;box-shadow:0 0 0 4px rgba(81,218,196,.12),0 0 15px rgba(81,218,196,.42);animation:tk5-nodePulse 1.6s ease-in-out infinite;animation-delay:calc(var(--i) * -.2s)}
@keyframes tk5-nodePulse{50%{transform:scale(1.18);filter:brightness(1.22)}}
.tk5-deckTelemetry{position:relative;z-index:3;grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) 130px 90px 90px;align-items:center;gap:16px;min-height:55px;padding:8px 18px 8px 22px;
  border-top:1px solid rgba(255,255,255,.07);background:rgba(4,10,19,.26);backdrop-filter:blur(10px)}
.tk5-currentWork{display:flex;align-items:center;gap:9px;min-width:0;position:relative;overflow:hidden}
.tk5-currentWork::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(100deg,transparent 30%,rgba(112,225,204,.08),transparent 70%);transform:translateX(-110%)}
.tk5-deck.is-live .tk5-currentWork::after{animation:tk5-currentScan 2.4s ease-in-out infinite}
@keyframes tk5-currentScan{to{transform:translateX(110%)}}
.tk5-currentIcon{display:flex;align-items:center;justify-content:center;width:29px;height:29px;flex:none;border-radius:9px;background:rgba(96,219,199,.09);color:#58d9c3}
.tk5-currentIcon .tk-icon{width:14px;height:14px}
.tk5-currentText{display:flex;flex-direction:column;min-width:0}
.tk5-currentText small{font-size:8px;line-height:12px;color:#8190a6;letter-spacing:.05em}
.tk5-currentText b{font-size:10.5px;line-height:15px;font-weight:520;color:#d5deeb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk5-nextQueue{margin-left:auto;flex:none;padding:2px 7px;border-radius:7px;background:rgba(235,176,98,.1);color:#efbd7c;font-size:9px;animation:tk5-checkPop .2s var(--tk5-enter)}
.tk5-miniWave{height:30px;display:flex;align-items:flex-end;gap:3px}
.tk5-miniWave i{flex:1;min-width:2px;height:var(--h);max-height:30px;border-radius:3px 3px 1px 1px;background:rgba(142,156,181,.18);transform-origin:bottom;animation:tk5-waveGrow .4s var(--tk5-enter) both;animation-delay:calc(var(--i) * 20ms)}
.tk5-miniWave i.is-hot{background:linear-gradient(#6ddbc8,#487d83)}.tk5-miniWave i.is-err{background:linear-gradient(#ef8b98,#9a4e62)}
@keyframes tk5-waveGrow{from{transform:scaleY(.1);opacity:.2}to{transform:none;opacity:1}}
.tk5-deckMetric{display:flex;align-items:center;gap:7px;color:#e2e8f2}
.tk5-deckMetric>span:last-child{display:flex;flex-direction:column}.tk5-deckMetric b{font-size:10px;line-height:14px}.tk5-deckMetric small{font-size:8px;color:#7f8da2;line-height:11px}
.tk5-metricRing{--pct:0;display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;
  background:radial-gradient(circle,#17202d 57%,transparent 59%),conic-gradient(#62d9c5 calc(var(--pct)*1%),rgba(255,255,255,.08) 0);animation:tk5-checkPop .3s var(--tk5-enter)}
.tk5-metricRing b{font-size:8px}.tk5-latencyIcon{color:#edba78}.tk5-latencyIcon .tk-icon{width:20px;height:20px}

/* Content becomes a composed canvas; diagnostics move to the quiet right rail. */
.tk-feed{grid-template-columns:minmax(0,1fr) 292px;gap:18px;padding:0 24px}
.tk-feedMain{order:1;padding:0 16px;margin-bottom:16px;border:1px solid var(--tk5-line);border-radius:22px;background:var(--tk5-panel);box-shadow:var(--tk5-shadow)}
.tk-context{order:2;padding-bottom:16px}
.tk-contextTools{padding:2px 0 8px;border-bottom:0}
.tk-contextScroll{gap:10px;padding:0}
.tk-context .tk-card{padding:14px;border:1px solid var(--tk5-line);border-radius:18px;background:color-mix(in srgb,var(--tk5-surface) 82%,transparent);box-shadow:none}
.tk-context .tk-card:hover{transform:none;border-color:color-mix(in srgb,var(--tk5-violet) 18%,var(--tk5-line));box-shadow:0 8px 24px rgba(25,35,45,.05)}
.tk-context .tk-cardTitle{font-size:12px;letter-spacing:0;color:var(--tk5-ink)}
.tk-context .tk-kv{font-size:12px}.tk-context .tk-cardHint{color:var(--tk5-muted)}
.tk-members{gap:7px;padding:0 24px 12px}
.tk-member{height:40px;min-height:40px;padding:4px 11px 4px 5px;border:1px solid var(--tk5-line);border-radius:13px;background:color-mix(in srgb,var(--tk5-surface) 82%,transparent);box-shadow:none}
.tk-member[data-target="true"]{box-shadow:0 0 0 2px color-mix(in srgb,var(--tk5-violet) 58%,transparent);background:color-mix(in srgb,var(--tk5-violet) 6%,var(--tk5-surface))}
.tk-member[data-working="true"]{outline:0;border-color:color-mix(in srgb,var(--tk5-cyan) 45%,transparent);animation:tk5-nodePulse 2s ease-in-out infinite}
.tk-memberAvatar{width:30px;height:30px;border-radius:10px}.tk-memberName{font-size:12px}.tk-memberRole,.tk2-memberMeta{color:var(--tk5-muted)}
.tk-convoBar{padding:10px 0 2px}
.tk-searchBox{height:34px;border-color:var(--tk5-line);border-radius:12px;background:var(--tk5-bg);box-shadow:none}
.tk-searchBox:focus-within{background:var(--tk5-surface);border-color:color-mix(in srgb,var(--tk5-violet) 45%,transparent);box-shadow:0 0 0 3px color-mix(in srgb,var(--tk5-violet) 10%,transparent)}
.tk-convo{gap:13px;padding:8px 3px 14px;box-shadow:none;scroll-behavior:smooth}
.tk-msg{max-width:86%;gap:5px;animation:tk5-messageArrive .26s var(--tk5-enter)}
.tk-msg[data-fresh="true"] .tk-msgAvatar{animation:tk5-checkPop .34s var(--tk5-enter)}
@keyframes tk5-messageArrive{from{opacity:0;transform:translateY(8px) scale(.992);filter:blur(2px)}to{opacity:1;transform:none;filter:none}}
@keyframes tk5-checkPop{0%{transform:scale(.65);opacity:0}70%{transform:scale(1.08)}100%{transform:scale(1);opacity:1}}
.tk-msgBot{gap:11px}.tk-msgAvatar{width:32px;height:32px;margin-top:20px;border-radius:11px;box-shadow:0 3px 9px rgba(20,29,36,.12)}
.tk-msgMeta{font-size:11px;color:var(--tk5-muted);min-height:17px}.tk-msgWho{color:var(--tk5-ink);font-weight:650}
/* Bubble surfaces moved to 0.37.1: token-driven tints instead of a hardcoded
   purple gradient with white text. */
.tk-bubbleUser .tk-msgMeta,.tk-msgUser .tk-msgMeta{color:var(--tk5-muted)}
.tk2-delivery.sent{color:var(--tk5-cyan);animation:tk5-checkPop .25s var(--tk5-enter)}
.tk-routeChip,.tk-sysRow{color:var(--tk5-muted)}.tk-routeChip{background:color-mix(in srgb,var(--tk5-violet) 6%,transparent)}
.tk-dateSep span{padding:2px 10px;border-radius:20px;background:var(--tk5-bg);font-size:10px}
.tk-composer{padding:5px 0 13px}
.tk-composerCard{position:relative;padding:11px 13px 10px;border:1px solid var(--tk5-line);border-radius:18px;background:var(--tk5-surface);box-shadow:0 10px 30px rgba(28,36,45,.07)}
.tk-composerCard::before{content:"";position:absolute;inset:-2px;z-index:-1;border-radius:20px;opacity:0;background:linear-gradient(120deg,rgba(116,95,229,.25),rgba(40,193,174,.18));filter:blur(10px);transition:opacity .2s}
.tk-composerCard:focus-within{border-color:color-mix(in srgb,var(--tk5-violet) 34%,var(--tk5-line));transform:none;box-shadow:0 14px 34px rgba(50,42,100,.1)}
.tk-composerCard:focus-within::before{opacity:1;animation:tk5-focusAura 2.6s ease-in-out infinite}
@keyframes tk5-focusAura{50%{opacity:.55;transform:scale(1.012)}}
.tk-composerInput{font-size:14px;line-height:23px;color:var(--tk5-ink);caret-color:var(--tk5-violet)}
.tk-composerInput::placeholder{color:var(--tk5-muted)}
.tk2-quickChip{border-color:var(--tk5-line);background:var(--tk5-bg);color:var(--tk5-muted);border-radius:8px}
.tk2-quickChip:hover{color:var(--tk5-violet);border-color:color-mix(in srgb,var(--tk5-violet) 30%,transparent)}
.tk-send{width:36px;height:36px;border-radius:12px;background:linear-gradient(135deg,#7664e9,#5c4ec9);box-shadow:0 6px 16px rgba(94,75,198,.25)}
.tk-send.is-charging::before{background:conic-gradient(from 0deg,rgba(255,255,255,.65) calc(var(--charge)*1%),transparent 0);animation:tk5-sendCharge 2.4s linear infinite}
@keyframes tk5-sendCharge{to{transform:rotate(360deg)}}
.tk4-micBtn.is-on{color:#fff;background:var(--tk5-danger);animation:tk5-voiceWave 1s ease-in-out infinite}
@keyframes tk5-voiceWave{50%{box-shadow:0 0 0 7px color-mix(in srgb,var(--tk5-danger) 12%,transparent)}}
.tk4-editRibbon,.tk2-targetRibbon,.tk-replyStrip{border-radius:10px;background:color-mix(in srgb,var(--tk5-violet) 7%,transparent);color:var(--tk5-violet)}

.tk4-liveRail{border-bottom:1px solid var(--tk5-line);background:color-mix(in srgb,var(--tk5-violet) 5%,var(--tk5-bg));padding:8px 22px}
.tk4-liveChip{border-color:var(--tk5-line);background:var(--tk5-surface);box-shadow:0 3px 10px rgba(27,35,43,.04)}
.tk4-queueChip{color:var(--tk5-amber);border-color:color-mix(in srgb,var(--tk5-amber) 22%,transparent);background:color-mix(in srgb,var(--tk5-amber) 7%,transparent)}
.tk4-toastIcon::after{animation:tk5-toastComet 5s linear forwards}
@keyframes tk5-toastComet{to{--tkp:0;transform:rotate(360deg)}}
.tk-task.tk4-successGlow{animation:tk5-taskBurst .65s var(--tk5-enter)}
@keyframes tk5-taskBurst{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--tk5-cyan) 40%,transparent)}60%{box-shadow:0 0 0 12px transparent}100%{box-shadow:none}}
.tk-connBanner{position:relative;overflow:hidden;border-color:color-mix(in srgb,var(--tk5-amber) 24%,transparent);background:color-mix(in srgb,var(--tk5-amber) 9%,var(--tk5-surface))}
.tk-connBanner::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--tk5-amber) 8%,transparent),transparent);animation:tk5-reconnect 2s linear infinite}
@keyframes tk5-reconnect{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
.tk-kanban{padding:4px 24px 18px;gap:14px}.tk-col{border:1px solid var(--tk5-line);border-radius:20px;background:color-mix(in srgb,var(--tk5-panel) 85%,transparent)}
.tk-colHead{padding:14px}.tk-task{border-color:var(--tk5-line);border-radius:14px;background:var(--tk5-surface);box-shadow:0 4px 12px rgba(25,33,40,.04)}
.tk-lineInput,.tk-select,.tk-code{border-color:var(--tk5-line);border-radius:11px;background:var(--tk5-surface);color:var(--tk5-ink)}
.tk-sheet{border-left-color:var(--tk5-line);background:var(--tk5-panel);box-shadow:-20px 0 60px rgba(9,15,25,.16)}
.tk-sheetMask{background:rgba(8,12,20,.38);backdrop-filter:blur(5px)}
.tk-settingsSection{border-color:var(--tk5-line);border-radius:16px;background:var(--tk5-surface)}
.tk-settingsAction{border-color:var(--tk5-line);border-radius:11px;background:var(--tk5-bg);color:var(--tk5-ink)}
.tk-foot{color:var(--tk5-muted);border-top-color:var(--tk5-line)}

/* Focus mode is a real persisted view, not a cosmetic icon. */
.tk5-zen .tk-context,.tk5-zen .tk-members,.tk5-zen .tk2-membersTools{display:none}
.tk5-zen .tk-feed{grid-template-columns:minmax(0,1fr)}
.tk5-zen .tk-feedMain{max-width:1120px;width:100%;margin-left:auto;margin-right:auto}
.tk5-zen .tk5-deck{min-height:78px;grid-template-columns:minmax(0,1fr);grid-template-rows:1fr;margin-bottom:10px}
.tk5-zen .tk5-deckCopy{padding:13px 20px}.tk5-zen .tk5-deckTitle{font-size:21px;line-height:28px;margin-top:2px}
.tk5-zen .tk5-deckGoal,.tk5-zen .tk5-orbitSystem,.tk5-zen .tk5-deckTelemetry,.tk5-zen .tk5-deckActions{display:none}
.tk5-zen .tk5-deckKicker{font-size:8px}

@media (max-height:820px) and (min-width:731px){
  .tk5-deck{min-height:156px;grid-template-rows:minmax(94px,1fr) auto}.tk5-deckCopy{padding-top:16px;padding-bottom:10px}
  .tk5-deckTitle{font-size:26px;line-height:32px}.tk5-deckActions{padding-top:7px}.tk5-orbitSystem{transform:scale(.84)}
  .tk5-deckTelemetry{min-height:46px}
}
@container (max-width: 1080px){
  .tk-feed{grid-template-columns:minmax(0,1fr)}.tk-context{display:none}
  .tk-convoBar{display:flex}.tk5-deck{grid-template-columns:minmax(0,1fr) 190px}
  .tk5-deckTelemetry{grid-template-columns:minmax(0,1fr) 100px 82px}.tk5-deckMetric.latency{display:none}
}
@container (max-width: 768px){
  .tk5-deck{margin-left:16px;margin-right:16px}.tk-feed,.tk-kanban{padding-left:16px;padding-right:16px}
  .tk5-deckTitle{font-size:26px}.tk5-deckGoal{max-width:52vw}.tk5-miniWave{display:none}
  .tk5-deckTelemetry{grid-template-columns:minmax(0,1fr) 86px}.tk-feedMain{padding:0 13px}
}
@container (max-width: 600px){
  .tk-top{min-height:52px;padding:7px 12px}.tk-topTitle{font-size:16px}.tk-topBrand .tk-eyebrow{display:none}
  .tk-roomTab{height:38px;border-radius:12px}.tk-roomTab[aria-current="true"]::after{bottom:-4px}
  .tk-workHead{padding:6px 12px 4px}.tk-members{padding-left:12px;padding-right:12px}
  .tk5-deck{min-height:146px;grid-template-columns:minmax(0,1fr);grid-template-rows:1fr;margin:3px 12px 10px;border-radius:20px}
  .tk5-deckCopy{padding:17px 17px 14px}.tk5-deck.is-live{min-height:132px}.tk5-deck.is-live .tk5-orbitSystem{transform:scale(.76)}.tk5-deckTitle{font-size:24px;line-height:31px;max-width:75vw}
  .tk5-deckGoal{max-width:66vw;font-size:11px}.tk5-deckKicker{font-size:8px}.tk5-deckStatus{display:none}
  .tk5-orbitSystem{position:absolute;right:-14px;top:3px;opacity:.58;transform:scale(.84)}
  .tk5-deckActions{position:relative;z-index:4;padding-top:10px}.tk5-deckActions button{height:30px;font-size:10px}.tk5-deckActions .tk5-deckAction{display:none}
  .tk5-deckTelemetry{display:none}.tk5-deckMesh{opacity:.7}
  .tk-feed{padding:0 10px}.tk-feedMain{margin-bottom:8px;padding:0 9px;border-radius:18px}
  .tk-convoBar{padding-top:7px}.tk-convo{gap:11px}.tk-msg{max-width:96%}.tk-bubbleBot,.tk-bubbleUser{font-size:14px;line-height:22px;padding:11px 13px}
  .tk-msgAvatar{width:28px;height:28px;border-radius:9px}.tk-composerCard{border-radius:16px}.tk-composer{padding-bottom:max(8px,env(safe-area-inset-bottom))}
  .tk5-zen .tk5-deck{min-height:62px}.tk5-zen .tk5-deckCopy{padding:10px 15px}.tk5-zen .tk5-deckTitle{font-size:19px}
}
/* 0.35.1 chat-first compact layouts. Below the desktop container threshold the
   default page is the conversation; team/deck/diagnostics get their own tab. */
.tk5-overviewTab{display:none}
@container (max-width:1080px){
  .tk5-overviewTab{display:inline-flex;align-items:center;gap:4px}
  .tk5-overviewTab .tk-icon{width:12px;height:12px}
  .tk5-focusBtn,.tk-contextToggle{display:none}
  .tk-root:not([data-view="overview"]) .tk5-deck,
  .tk-root:not([data-view="overview"]) .tk-members,
  .tk-root:not([data-view="overview"]) .tk2-membersTools{display:none}
  .tk-root[data-view="overview"] .tk5-deck{display:grid;margin-bottom:12px}
  .tk-root[data-view="overview"] .tk2-membersTools{display:flex}
  .tk-root[data-view="overview"] .tk-members{display:flex;flex-wrap:wrap;overflow:visible;padding-bottom:14px}
  .tk-root[data-view="overview"] .tk-member{height:44px;min-height:44px}
  .tk-root[data-view="overview"] .tk-feed{grid-template-columns:minmax(0,1fr)}
  .tk-root[data-view="overview"] .tk-feedMain{display:none}
  .tk-root[data-view="overview"] .tk-context{display:flex;order:1;padding-bottom:0;overflow:hidden;width:auto;min-width:0;flex:1}
  .tk-root[data-view="overview"] .tk-contextTools{display:none}
  .tk-root[data-view="overview"] .tk-contextScroll{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-flow:row;grid-auto-rows:max-content;align-items:start;align-content:start;gap:12px;overflow:auto;width:100%;min-width:0}
  .tk-root[data-view="overview"] .tk-contextScroll>.tk-card{min-width:0;width:auto;transform:none}
  .tk-root[data-view="overview"] .tk-contextFoot{flex-wrap:wrap;gap:8px}
  .tk-root[data-view="overview"] .tk-contextFootRow{width:100%}
}
@container (max-width:600px){
  .tk5-overviewTab{padding-left:8px;padding-right:8px}
  .tk-root[data-view="overview"] .tk-contextScroll{grid-template-columns:minmax(0,1fr)}
  .tk-root[data-view="overview"] .tk5-deck{min-height:150px;margin-bottom:10px}
  .tk-root[data-view="overview"] .tk5-deckGoal{display:block;max-width:66vw}
  .tk-root[data-view="overview"] .tk-members{gap:7px}
}
@media (max-width:730px){.tk-root{background:var(--tk5-bg)}}
@media (pointer:coarse){.tk5-deckActions button{min-height:40px}.tk5-focusBtn{min-width:40px;min-height:40px}}
/* 0.35.2: all top functions share a left-aligned workflow. */
.tk-top{justify-content:flex-start}
.tk-topBrand{order:0}
.tk2-roomWrap{flex:0 1 auto;order:2}
.tk-topActions{margin-left:0;justify-content:flex-start;order:1}
.tk-workHead{justify-content:flex-start}
.tk-workHead .tk-workActions{margin-left:0;justify-content:flex-start}
@container (max-width:768px){
  .tk-topBrand{flex:0 1 auto}
  .tk-topActions{margin-left:0}
}
@container (max-width:600px){
  .tk2-roomWrap{flex:0 0 auto}
  .tk-topActions{margin-left:0}
}
/* 0.36: the phone text floor. The dense 9-10.5px micro type is a desktop choice;
   at 390px those glyphs stop being readable. This raises only the sub-11px tier
   and leaves every larger size alone, so the desktop typography is unchanged. */
@media (max-width:730px){
  .tk-eyebrow,.tk-topSub,.tk-roomTabSub,.tk2-badge,.tk-segBtn,
  .tk-foot,.tk-footRight,.tk-hint,.tk2-hint,.tk-cardHint,
  .tk-charCount,.tk-memberRole,
  .tk2-delivery,.tk-codeHead,.tk-codeLang,.tk-actionBtn,.tk2-quickChip,
  .tk-roomDrawerSub,.tk-dateSep,.tk-footBtn,.tk2-toolBtn,.tk2-toolLabel{
    font-size:11.5px;line-height:16px}
  .tk-btn,.tk-lineInput,.tk-searchInput,.tk-select,.tk-code{
    font-size:12.5px}
  .tk-memberName,.tk-roomTabName,.tk2-roomPreviewTitle{font-size:13px;line-height:18px}
  /* These two are set by more specific desktop/touch rules (.tk-sysRow .tk-sysTime,
     :where(.tk-root.tk-touch) .tk-roomTabSub), so match that weight. */
  .tk-sysRow .tk-sysTime,
  .tk-root .tk-roomTabSub,
  .tk-root.tk-touch .tk-roomTabSub{font-size:11.5px;line-height:16px}
}
/* 0.36: the top bar carries only working controls. Search moved into settings,
   and the three icon actions sit left with the rest of the workflow. */
.tk2-topIcon{width:30px;min-width:30px;padding:0;justify-content:center}
.tk2-topIcon .tk-icon{width:15px;height:15px}
.tk-settingsMeta{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11px;line-height:16px;
  color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
@media (pointer:coarse){.tk2-topIcon{width:38px;min-width:38px;height:38px}}
@container (max-width:520px){
  .tk2-topIcon{width:34px;min-width:34px}
  .tk-topActions .tk2-statusCluster{display:none}
}
@media (forced-colors:active){.tk5-deck{border:2px solid CanvasText}.tk5-deckMesh,.tk5-orbitHalo{display:none}.tk5-orbitRing,.tk5-orbitCore{border-color:CanvasText}}
@media (prefers-reduced-motion:reduce){
  .tk5-deck,.tk5-deckMesh i,.tk5-liveBeacon,.tk5-orbitRing,.tk5-orbitCoreGlow,.tk5-orbitNode.is-live>span,
  .tk5-currentWork::after,.tk5-miniWave i,.tk5-metricRing,.tk5-nextQueue,.tk-roomTab[aria-current="true"],
  .tk-msg,.tk-msg[data-fresh="true"] .tk-msgAvatar,.tk2-delivery.sent,.tk-composerCard:focus-within::before,
  .tk-send.is-charging::before,.tk4-micBtn.is-on,.tk4-toastIcon::after,.tk-task.tk4-successGlow,
  .tk-connBanner::after{animation:none!important;transition:none!important}
}

/* ═══════════════════ 0.37 workbench ═══════════════════
   Earlier passes stacked a hero deck, a motion layer and a humanization layer
   on top of one another, so the panel had three competing visual languages.
   This pass is the single frame: a room rail, a chat column, a diagnostics
   column. One accent colour, 1px separators instead of shadows, and the
   decorative motion is switched off rather than re-tuned. */
.tk-root{flex-direction:row;align-items:stretch;gap:0;background:var(--dsw-alias-bg-base)}
.tk-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;position:relative}

/* ── rail: rooms ── */
.tk-rail{flex:none;width:var(--tk7-rail-w);min-height:0;display:flex;flex-direction:column;position:relative;
  border-right:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.tk-railHead{flex:none;display:flex;align-items:center;gap:6px;padding:12px 8px 10px 14px}
.tk-railBrand{flex:1;min-width:0}
.tk-railMeta{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk-railSearch{flex:none;display:flex;align-items:center;gap:6px;height:28px;margin:0 10px 8px;padding:0 8px;
  border:1px solid var(--dsw-alias-border-l3);border-radius:7px;background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-secondary)}
.tk-railSearch:focus-within{border-color:var(--dsw-alias-state-business-primary)}
.tk-railSearch .tk-icon{width:13px;height:13px;flex:none}
.tk-railSearch input{flex:1;min-width:0;border:0;outline:none;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px}
.tk-railList{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:2px;padding:0 8px 8px}
.tk-railSection{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:10px 6px 3px;
  color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:16px;font-weight:600;letter-spacing:.04em}
.tk-railSectionAdd{flex:none;display:grid;place-items:center;width:20px;height:20px;padding:0;border:0;border-radius:6px;
  background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.tk-railSectionAdd:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tk-railSectionAdd .tk-icon{width:13px;height:13px}
.tk-railEmpty{padding:12px 6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.tk-railFoot{flex:none;display:flex;flex-direction:column;gap:1px;padding:8px;
  border-top:1px solid var(--dsw-alias-border-l2)}
.tk-railAction{display:flex;align-items:center;gap:8px;height:30px;padding:0 8px;border:0;border-radius:6px;
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;
  cursor:pointer;text-align:left;transition:background .15s,color .15s}
.tk-railAction:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.tk-railAction .tk-icon{width:14px;height:14px;flex:none}
.tk-rail .tk-roomTab{width:100%;max-width:none;height:auto;min-height:38px;padding:5px 8px;gap:8px;flex:none;
  border:0;border-radius:7px;background:transparent;text-align:left;box-shadow:none}
.tk-rail .tk-roomTab:hover{background:var(--dsw-alias-bg-layer-2)}
.tk-rail .tk-roomTab[aria-current="true"]{
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 9%,transparent);
  box-shadow:inset 2px 0 0 var(--dsw-alias-state-business-primary)}
.tk-rail .tk-roomTabAvatar{width:22px;height:22px;flex:none;border-radius:6px;font-size:11px}
.tk-rail .tk-roomTabBody{flex:1;min-width:0;display:flex;flex-direction:column;gap:0}
.tk-rail .tk-roomTabName{font-size:12.5px;line-height:18px;font-weight:500;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk-rail .tk-roomTabSub{font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk-rail .tk2-roomDot{display:none}
.tk-rail.is-collapsed{width:var(--tk7-rail-collapsed)}
.tk-rail.is-collapsed .tk-railBrand,.tk-rail.is-collapsed .tk-railSearch,
.tk-rail.is-collapsed .tk-railActionLabel,.tk-rail.is-collapsed .tk-roomTabBody,
.tk-rail.is-collapsed .tk4-favStar,.tk-rail.is-collapsed .tk-railSection{display:none}
.tk-rail.is-collapsed .tk-railHead{justify-content:center;padding:12px 8px}
.tk-rail.is-collapsed .tk-railList{padding:0 10px;align-items:center}
.tk-rail.is-collapsed .tk-roomTab{justify-content:center;padding:5px 0;min-height:32px}
.tk-rail.is-collapsed .tk-railAction{justify-content:center;padding:0}

/* ── header: current room + view switch + actions ── */
.tk-top{position:static;flex:none;display:flex;align-items:center;gap:12px;height:var(--tk7-top-h);min-height:var(--tk7-top-h);
  padding:0 12px 0 var(--tk7-pad-x);border-bottom:1px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-base);box-shadow:none}
.tk-topBrand{flex:0 1 auto;min-width:0;max-width:32%;order:0}
.tk-topTitle{font-size:14px;line-height:20px;font-weight:600;letter-spacing:0;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk-topSub{font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-secondary);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk-topViews{flex:none}
.tk-topActions{margin-left:auto;display:flex;align-items:center;gap:4px;order:0}
.tk-topActions .tk2-toolBtn{height:28px;min-width:28px;padding:0 6px;border-radius:6px;
  color:var(--dsw-alias-label-secondary)}
.tk-topActions .tk2-toolBtn:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.tk-topActions .tk2-toolBtn[aria-pressed="true"]{color:var(--dsw-alias-state-business-primary)}
.tk2-statusCluster{display:flex;align-items:center;gap:2px;margin-right:6px}
.tk2-statusCluster .tk2-badge{height:22px;padding:0 6px;border:0;background:transparent;
  font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk-railOpen{display:none}
.tk-seg{gap:2px;padding:2px;border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.tk-segBtn{height:24px;padding:0 10px;border-radius:6px;font-size:12px;line-height:16px;
  color:var(--dsw-alias-label-secondary)}
.tk-segBtn[aria-selected="true"]{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  box-shadow:0 1px 2px color-mix(in srgb,#000 8%,transparent)}

/* ── member strip: one quiet line of chips ── */
.tk-members{flex:none;flex-wrap:nowrap;overflow-x:auto;gap:6px;padding:8px 16px;
  border-bottom:1px solid var(--dsw-alias-border-l2);scrollbar-width:thin}
.tk-member{height:30px;min-height:30px;padding:2px 8px 2px 3px;gap:6px;flex:none;
  border:1px solid var(--dsw-alias-border-l3);border-radius:7px;background:transparent;box-shadow:none}
.tk-member:hover{border-color:var(--dsw-alias-border-l1)}
.tk-member[data-target="true"]{border-color:var(--dsw-alias-state-business-primary);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,transparent)}
.tk-member .tk-memberRole{display:none}
.tk-member .tk-memberAvatar{width:20px;height:20px;border-radius:5px;font-size:10px}
.tk-member .tk-memberName{font-size:12px;line-height:16px}
.tk-member .tk-memberGauge{font-size:10.5px;line-height:14px;min-width:26px;text-align:right;
  color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tk2-membersTools{padding:6px 16px 0}
.tk2-memberQuick{gap:2px}
.tk2-memberQuick button{width:22px;height:22px}

/* ── chat column + diagnostics column ── */
.tk-feed{grid-template-columns:minmax(0,1fr) var(--tk7-side-w);gap:0;padding:0}
.tk-feedMain{order:1;padding:0 16px;margin:0;border:0;border-radius:0;background:transparent;box-shadow:none}
.tk-context{order:2;width:var(--tk7-side-w);padding:12px 12px 0;gap:0;
  border-left:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.tk-context .tk-card{padding:0 0 12px;margin:0 0 12px;border:0;border-radius:0;background:transparent;
  box-shadow:none;border-bottom:1px solid var(--dsw-alias-border-l2)}
.tk-context .tk-card:last-child{border-bottom:0}
.tk-context .tk2-cardHead{padding:0 0 6px}
.tk-context .tk-cardTitle{font-size:12px;line-height:18px;font-weight:600}
.tk-context .tk2-cardIcon{display:none}
.tk-context .tk-contextTools{padding:0 0 10px}
.tk-convo{box-shadow:none}
.tk-convoBar{padding:8px 0 4px}
.tk2-pinBar{margin:8px 0 0}

/* ── composer: a single bordered field, no glow ── */
.tk-composer{padding:8px 0 12px}
.tk-composerCard{border:1px solid var(--dsw-alias-border-l3);border-radius:10px;
  background:var(--dsw-alias-bg-base);box-shadow:none}
.tk-composerCard:focus-within{border-color:var(--dsw-alias-state-business-primary);box-shadow:none}
.tk-composerCard::before,.tk-composerCard::after{display:none}
.tk2-quickChip{height:24px;padding:0 8px;border-radius:6px;font-size:11.5px;
  border:1px solid var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-secondary)}
.tk2-quickChip:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l1)}
.tk-send{border-radius:7px}
.tk-send.is-charging::before{display:none}

/* ── quiet surfaces elsewhere ── */
.tk-kanban{padding:12px 16px;gap:10px}
.tk-col{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:transparent;box-shadow:none}
.tk-task{border-radius:8px;box-shadow:none}
.tk-sheet{border-radius:12px;box-shadow:0 12px 40px color-mix(in srgb,#000 22%,transparent)}
.tk-foot{padding:6px 16px;font-size:11px;border-top:1px solid var(--dsw-alias-border-l2)}
.tk2-roomPreview{left:236px;right:auto;top:8px;width:260px}

/* Decorative layers from 0.33–0.35 are off; state is carried by text and colour. */
.tk4-aurora{height:2px;opacity:.85}
.tk4-aurora i{animation:none;filter:none}
.tk5-deckMesh,.tk5-orbitHalo,.tk-heroGlow,.tk4-spot{display:none}
.tk2-pulseLine,.tk2-ring::after,.tk4-eq i{animation:none}
.tk-msg[data-fresh="true"] .tk-msgAvatar,.tk5-roomReveal{animation:none}
.tk-root[data-view="overview"] .tk-context{border-left:0}

/* Narrow desktop: diagnostics fold away, the chat keeps the width. */
@container (max-width:1080px){
  .tk-root:not([data-view="overview"]) .tk-feed{grid-template-columns:minmax(0,1fr)}
  .tk-root:not([data-view="overview"]) .tk-context{display:none}
  .tk-topBrand{max-width:26%}
}
@container (max-width:860px){
  .tk-rail{width:196px}
  .tk2-statusCluster .tk-latency{display:none}
  .tk-topSub{display:none}
}
@container (max-width:600px){
  .tk-rail{display:none}
  .tk-railOpen{display:inline-flex}
  .tk-top{height:auto;min-height:48px;flex-wrap:wrap;padding:6px 10px;gap:8px}
  .tk-topBrand{max-width:none;flex:1}
  .tk-topViews{order:5;width:100%;justify-content:flex-start}
  .tk-members{padding:6px 12px}
  .tk-feedMain{padding:0 12px}
}
@media (max-width:730px){
  .tk-rail{display:none}
  .tk-railOpen{display:inline-flex}
  .tk-top{height:auto;min-height:48px;flex-wrap:wrap;padding:6px 10px;gap:8px}
  .tk-topBrand{max-width:none;flex:1}
  .tk-topViews{order:5;width:100%}
  .tk-railAction{font-size:12.5px}
}

/* 0.37.1 transcript and rail polish: the accent is a tint, never a filled
   gradient; bot replies read as documents, not as coloured cards. */
.tk-railTitle{font-size:13px;line-height:18px;font-weight:600;letter-spacing:-.01em}
.tk-convo{gap:14px;padding:12px 4px 16px}
.tk-msg{max-width:100%;gap:4px}
.tk-msgMeta{font-size:11px;line-height:16px}
.tk-msgUser{max-width:min(76%,720px)}
.tk-bubbleUser{padding:8px 12px;border-radius:10px;font-size:13px;line-height:21px;
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,var(--dsw-alias-bg-base));
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 22%,transparent);
  color:var(--dsw-alias-label-primary);box-shadow:none}
.tk-bubbleUser::before{display:none}
.tk-bubbleBot{padding:2px 0 2px 12px;border:0;border-left:2px solid var(--dsw-alias-border-l3);
  border-radius:0;background:transparent;color:var(--dsw-alias-label-primary);
  font-size:13px;line-height:21px;box-shadow:none}
.tk-bubbleBot::before{display:none}
.tk-msgBot{max-width:min(100%,860px)}
.tk-msgAvatar{width:22px;height:22px;border-radius:6px;font-size:11px}
.tk-bubbleBot.is-collapsed{max-height:260px}
.tk-bubbleBot .tk-code,.tk-bubbleBot pre{font-size:12px;line-height:19px}

/* Diagnostics column: numbers line up, long ids never push the rail wider. */
.tk-context .tk-kvVal{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-context .tk2-contextName{min-width:0;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-context .tk2-contextRow{gap:6px}
.tk-context .tk2-contextPct{flex:none;min-width:28px;text-align:right;font-variant-numeric:tabular-nums}
.tk-context .tk2-rings{flex-wrap:wrap;gap:8px;align-items:flex-start}
.tk-context .tk2-ring{width:40px;height:40px;font-size:11px}
.tk-context .tk2-ringKey{font-size:10.5px;line-height:14px}
.tk-context .tk2-taskRing{flex-wrap:wrap;gap:8px}
.tk-context .tk2-healthGrid{gap:6px}
.tk-context .tk2-healthVal{font-size:13px;line-height:18px;font-variant-numeric:tabular-nums}
.tk-context .tk2-healthKey{font-size:10.5px;line-height:14px}
.tk-context .tk2-tickerList{overflow:hidden}
.tk-context .tk2-tickerRow span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-context .tk2-teamPulse{gap:4px}
.tk-context .tk2-pulseNode{width:22px;height:22px;font-size:10px}
.tk-context .tk2-routine span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-context .tk2-badge{font-size:10.5px;line-height:16px}
.tk-context .tk2-burndown{display:flex;align-items:flex-end;gap:3px;height:24px;max-width:118px;flex:none}
.tk-context .tk2-burndown i{width:5px;flex:none;border-radius:1px}
.tk-context .tk2-taskRing .tk2-ring{width:44px;height:44px}
.tk-context .tk2-sparkBar{width:5px}
.tk-context .tk-miniTask{gap:6px}
.tk-context .tk-miniText{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-main>.tk-foot{border-top:1px solid var(--dsw-alias-border-l2)}
@media (max-width:730px){.tk-main>.tk-foot{display:none}}
@container (max-width:600px){.tk-main>.tk-foot{display:none}}

/* 0.37.2 accessibility pass (measured, not assumed): a 9.5px status label in a
   raw success/accent colour read 2.28:1 and 3.91:1 on the light ground. Small
   text now uses the label tokens; the state colour stays on the icon, which is
   a non-text indicator. */
.tk2-delivery.sent{color:var(--dsw-alias-label-secondary)}
.tk2-delivery.sent .tk-icon{color:var(--dsw-alias-state-success-primary)}
.tk-codeHead .tk-actionBtn.is-on{color:var(--dsw-alias-label-primary)}
.tk-segBtn .tk-tabBadge{color:var(--dsw-alias-label-primary)}
/* Selection is the inset bar + tint; the 0.35 gradient underline is dropped. */
.tk-rail .tk-roomTab::after{display:none}
.tk-context .tk2-healthGrid{gap:2px 10px}
.tk-context .tk2-healthCell{background:transparent;padding:2px 0;border-radius:0}
.tk-contextFootRow{flex-wrap:wrap;gap:6px}
.tk-contextFootRow .tk-footRight{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* Small meta text sits on label-secondary (5.8:1 on the light ground) instead
   of the tertiary tint or a raw state colour; state dots keep their hue. */
.tk2-codeLine>i{color:var(--dsw-alias-label-secondary)}
.tk2-tickerRow time{color:var(--dsw-alias-label-secondary)}
.tk2-badge.ok{color:var(--dsw-alias-label-secondary)}
.tk2-badge.live{color:var(--dsw-alias-label-primary)}
/* The diagnostics column is sized by the grid track, so its padding must be
   inside that width: without border-box it overflowed the panel by 26px. */
.tk-rail,.tk-main,.tk-feed,.tk-feedMain,.tk-context{box-sizing:border-box}
/* Quick actions wrap on very narrow screens instead of running off the edge. */
@media (max-width:730px){.tk2-composerTop{flex-wrap:wrap;row-gap:4px}}
@container (max-width:600px){.tk2-composerTop{flex-wrap:wrap;row-gap:4px}}

/* 0.37.5 phone pass, from the device screenshot:
   (a) Quick actions are ONE row that scrolls sideways — wrapping them into two
       rows (0.37.2) cost the transcript a full line.
   (b) The phone transcript has no search bar; 全库搜索 lives next to 团队.
   (c) The panel is truly full screen. The 0.36 top gap existed to keep the
       shell sidebar opener clickable; the operator has decided the opener being
       covered is acceptable, so the gap is gone (sheets lose the offset too). */
@media (max-width:730px){
  .tk2-composerTop{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}
  .tk-convoBar{display:none}
}
@container (max-width:600px){
  .tk2-composerTop{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}
  .tk-convoBar{display:none}
}
.tk2-composerTop .tk2-quickChip{flex:none}
.tk2-composerTop .tk2-composerTools{flex:none;margin-left:auto}
.tk2-toolBtn.tk-searchAllTop{flex:none;margin-left:4px;align-self:center}
/* Delivery state wraps into a vertical stack on narrow screens otherwise. */
.tk-msgUser .tk-msgMeta{flex-wrap:nowrap;white-space:nowrap;gap:5px}
.tk-msgUser .tk-msgMeta .tk2-delivery{white-space:nowrap}

/* 0.37.8 drawer gesture + long-word containment. */
.tk-roomDrawer{touch-action:pan-y}
.tk-botCard{min-width:0;box-sizing:border-box}
.tk-botMain,.tk-botPersona,.tk-botName{min-width:0;overflow-wrap:anywhere;word-break:break-word}
/* 0.31 forced a 116px minimum on a two-line clamp, leaving a large empty block
   under every persona that read as text spilling out of the card. */
.tk-botPersona{min-height:0}

/* 0.37.6 phone ergonomics. */
/* The room title underline follows the text length, not the header column. */
.tk-topBrand{display:flex;flex-direction:column;align-items:flex-start}
.tk-topTitle{display:inline-block;max-width:100%;padding-bottom:1px;
  border-bottom:2px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent)}
/* Quick actions are a toolbar above the input card, not a row inside it. */
.tk-composer .tk2-composerTop{margin:0 0 6px;padding-bottom:0}
@media (max-width:730px){
  .tk2-quickChip{height:22px;min-height:22px;padding:0 7px;font-size:11px;gap:4px}
  .tk2-quickChip .tk-icon{width:11px;height:11px}
  /* The sticky date divider painted over messages while scrolling; phones drop it. */
  .tk-dateSep{display:none}
  .tk-earlierRow{padding:0}
  .tk-earlierRow button{height:24px;min-height:24px;font-size:11px;padding:0 10px}
}
@container (max-width:600px){
  .tk2-quickChip{height:22px;min-height:22px;padding:0 7px;font-size:11px}
  .tk-dateSep{display:none}
  .tk-earlierRow button{height:24px;min-height:24px;font-size:11px;padding:0 10px}
}

/* 0.37.7 device refinements. */
.tk-sheetBack{flex:none}
.tk-sheetHead .tk-sheetBack{margin-left:-4px}
/* The whole-history button is only needed where the diagnostics rail is not
   on screen: the rail and the desktop header already offer it. */
@media (min-width:731px){.tk-topViews .tk-searchAllTop{display:none}}
@container (min-width:601px){.tk-topViews .tk-searchAllTop{display:none}}
/* Activity timestamps keep a gap from the card edge and never get squeezed. */
.tk-context .tk2-tickerRow{padding-right:4px}
/* 0.37.9: real desktop scrollbars occupy layout width, unlike the overlay
   scrollbars in a headless check. Reserve the gutter and keep timestamps off
   the edge; the card header wraps instead of squeezing the relative time. */
.tk-contextScroll{scrollbar-gutter:stable}
/* The list's own overlay scrollbar covered the last digit of each timestamp;
   the padding puts that strip outside the text, not just a smaller row pad. */
.tk-context .tk2-tickerList{padding-right:14px}
.tk-context .tk2-tickerRow{padding-right:0}
.tk-context .tk2-cardHead{flex-wrap:wrap;row-gap:4px}
.tk-context .tk2-cardHead .tk2-hint{margin-left:auto;flex:none}
.tk-context .tk2-tickerRow time{flex:none;min-width:32px;text-align:right;
  font-size:10px;color:var(--dsw-alias-label-secondary)}
.tk-context .tk2-tickerRow>span{flex:1 1 auto;min-width:0}
@media (max-width:730px){
  /* Room name centres itself between the back button and the actions. */
  .tk-top{position:relative}
  .tk-topBrand{position:absolute;left:50%;top:2px;transform:translateX(-50%);
    align-items:center;text-align:center;max-width:44%}
  /* Icon-only global search, no button chrome. */
  .tk-topViews .tk-searchAllTop{border:0;background:transparent;box-shadow:none;
    padding:0;width:24px;min-width:24px;height:24px}
  /* Settings breathes: one column of full-width rows. */
  .tk-settingsGrid{grid-template-columns:minmax(0,1fr);gap:8px}
  .tk-settingsAction{min-height:40px;padding:8px 10px;font-size:12.5px}
  .tk-settingsSection{padding:12px;gap:10px}
  .tk-sheetHead{padding:12px 14px 10px}
  /* The kanban stops being three 120px columns; each status is a full-width
     section with full-width cards. */
  .tk-cols{display:flex;flex-direction:column;gap:12px;overflow-y:auto;min-width:0}
  .tk-col{width:100%;min-width:0;flex:none;box-sizing:border-box}
  .tk-taskTools .tk-lineInput{flex:1;min-width:130px}
  .tk-taskTools .tk-taskSearch{flex:1;min-width:130px}
  .tk-colHead{position:static}
  .tk-task{font-size:12.5px}
}
@container (max-width:600px){
  .tk-topViews .tk-searchAllTop{border:0;background:transparent;box-shadow:none;
    padding:0;width:24px;min-width:24px;height:24px}
  .tk-cols{display:flex;flex-direction:column;gap:12px;overflow-y:auto;min-width:0}
  .tk-col{width:100%;min-width:0;flex:none;box-sizing:border-box}
}
/* 0.37.3 diagnostics legibility.
   (a) 0.27's touch density rule hid the last column of every ring group, which
       deleted p50/p95/steps from 运行分析 and the native/ACP/budget badges from
       房间. Those are data, not decoration: they are shown again.
   (b) The activity ticker was a two-column horizontal scroller; clamping its
       overflow to hidden cut every row's text to 127px. It is a single vertical
       list now, one full-width row per event. */
.tk-context .tk2-rings>div:last-child{display:flex!important}
/* The cards are an edgeless list now; the 0.23 left accent bar sat on the
   titles once the padding went to zero. */
.tk-context .tk-card::before{display:none}
.tk-context .tk-card:hover{transform:none;box-shadow:none}
.tk-context .tk2-tickerList{display:flex;flex-direction:column;gap:3px;max-height:180px;
  overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}
.tk-context .tk2-tickerRow{display:flex;align-items:center;gap:6px;width:100%;min-width:0}
.tk-context .tk2-tickerRow .tk-icon{flex:none;width:12px;height:12px}
.tk-context .tk2-tickerRow>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-context .tk2-tickerRow time{flex:none;margin-left:auto}
/* One settings entry only, in the header. */
.tk-contextFootRow .tk-footRight{margin-left:0}
/* 0.40 operator usability: global supervisor is the first rail destination. */
.tk-railSuper{margin:0 8px 8px;width:calc(100% - 16px);height:36px;justify-content:flex-start;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 24%,var(--dsw-alias-border-l2));
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,var(--dsw-alias-bg-layer-1));
  color:var(--dsw-alias-label-primary);font-weight:600;box-sizing:border-box}
.tk-railSuper:hover{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,var(--dsw-alias-border-l1));
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 13%,var(--dsw-alias-bg-layer-1))}
.tk-rail.is-collapsed .tk-railSuper{margin:0 0 8px;width:36px;justify-content:center;padding:0}
/* Member actions are a visible wrapping tool grid, never a touch-only strip. */
.tk-memberTools{display:flex;flex-wrap:wrap;gap:7px;padding:12px;margin-top:12px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.tk-memberTool{flex:0 1 auto;min-height:30px;white-space:nowrap}
.tk-memberTool.is-danger{color:var(--dsw-alias-state-error-primary)}
.tk-botSheet .tk-sheetFootSplit{justify-content:flex-end}
.tk-botSheet .tk-sheetFootCommit{margin-left:0}
.tk2-memberToggle{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0 10px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);font-size:11.5px;font-weight:600;cursor:pointer}
.tk2-memberToggle:hover{border-color:var(--dsw-alias-state-business-primary)}
.tk2-targetHint{display:inline-flex;align-items:center;gap:5px;min-height:28px;padding:0 9px;
  border:1px dashed var(--dsw-alias-border-l2);border-radius:7px;color:var(--dsw-alias-label-secondary);
  font-size:11px;white-space:nowrap}
.tk2-targetHint .tk-icon{width:12px;height:12px}
/* The current room is centred in the top card, not merely placed after back. */
.tk-top{position:relative}
@media (min-width:731px){
  .tk-topBrand{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
    align-items:center;text-align:center;max-width:min(28%,420px)}
}
@media (max-width:730px){
  .tk-topBrand{top:0;height:48px;justify-content:center;transform:translateX(-50%);
    align-items:center;text-align:center;max-width:44%}
}
/* 0.41: the supervisor is an ordinary room row, pinned first in the rail. */
.tk-roomTabSuper{border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 26%,transparent);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 6%,transparent);margin-bottom:4px}
.tk-roomTabSuper .tk-roomTabAvatar{color:var(--dsw-alias-state-business-primary);
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent)}
.tk-roomTabSuper[aria-current="true"]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 52%,transparent)}
.tk-superOverview.is-room{padding:0;grid-template-columns:1fr 1fr}
.tk-superOverview.is-room>div{background:var(--dsw-alias-bg-layer-1)}
.tk-superOverview{flex:none;display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:0 12px 10px}
.tk-superOverview>div{display:flex;flex-direction:column;gap:1px;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:9px;background:var(--dsw-alias-bg-layer-2)}
.tk-superOverview strong{font-size:15px;line-height:20px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
.tk-superOverview span{font-size:10px;line-height:14px;color:var(--dsw-alias-label-secondary)}
.tk-superRoom{display:flex;align-items:center;gap:8px;width:100%;min-height:46px;padding:6px 8px;border:0;border-radius:8px;
  background:transparent;color:var(--dsw-alias-label-primary);text-align:left;cursor:pointer}
.tk-superRoom:hover{background:var(--dsw-alias-bg-layer-2)}
.tk-superRoomText{flex:1;min-width:0;display:flex;flex-direction:column}
.tk-superRoomName{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:17px;font-weight:500}
.tk-superRoomMeta{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary)}
.tk-superRoomInline{min-height:38px;padding:5px 6px;border-radius:7px}
.tk-superRoomInline .tk-superRoomName{font-size:12px;line-height:17px}
.tk-superRoomInline .tk-superRoomMeta{font-size:10.5px;line-height:15px}
.tk-superNote{padding:11px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;
  background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:19px}
.tk-superNoteText{white-space:pre-wrap;overflow-wrap:anywhere}
.tk-superNote time{display:block;margin-top:6px;font-size:10px;color:var(--dsw-alias-label-secondary)}

/* 0.41.4 live presence: the conversation itself is the stage. */
.tk-convo{position:relative}
.tk-liveBot{position:relative;overflow:visible}
.tk-liveBot .tk-msgAvatar[data-working="true"]{box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent)}
.tk-liveNameWrap{position:relative;display:inline-flex;align-items:center;flex:none}
.tk-liveMeta{position:relative;min-height:18px}
.tk-liveMeta>.tk-liveNameWrap+.tk-msgTime{margin-left:auto}
.tk-liveWaiting{display:flex;align-items:center;gap:4px;padding-top:6px}
.tk-liveWaiting i{width:4px;height:4px;border-radius:50%;background:var(--dsw-alias-label-tertiary);animation:tk-liveWaitDot 1.05s ease-in-out infinite}
.tk-liveWaiting i:nth-child(2){animation-delay:.16s}
.tk-liveWaiting i:nth-child(3){animation-delay:.32s}
@keyframes tk-liveWaitDot{0%,100%{opacity:.24;transform:translateY(0)}50%{opacity:.9;transform:translateY(-2px)}}
.tk-livePreview{margin-top:5px;padding:7px 9px;border-left:2px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);
  color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:pre-wrap;overflow-wrap:anywhere;
  max-height:150px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
.tk-streamCaret{display:inline-block;width:2px;height:1em;margin-left:2px;vertical-align:-2px;background:currentColor;
  opacity:.5;animation:tkr-streamCaret 1s steps(1) infinite}
@keyframes tkr-streamCaret{50%{opacity:0}}

/* A comic thought cloud, anchored immediately to the right of the member's
   name. The text inside it scrolls only as real reasoning grows. */
.tk-thinkCloud{position:absolute;left:calc(100% + 9px);bottom:-8px;z-index:6;
  display:flex;flex-direction:column;gap:3px;width:238px;max-width:52vw;max-height:106px;
  padding:9px 12px 10px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 28%,var(--dsw-alias-border-l2));
  border-radius:46% 54% 49% 51% / 48% 45% 55% 52%;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 96%,var(--dsw-alias-state-business-primary) 4%);
  box-shadow:0 8px 24px color-mix(in srgb,#000 9%,transparent);transform-origin:0 82%;
  animation:tk-cloudBloom .62s cubic-bezier(.18,1.18,.3,1) both}
@keyframes tk-cloudBloom{0%{opacity:0;transform:translate(-7px,9px) scale(.4)}65%{opacity:1;transform:translate(0,-1px) scale(1.035)}100%{opacity:1;transform:none}}
.tk-thinkTail{position:absolute;display:block;border-radius:50%;background:inherit;border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 24%,var(--dsw-alias-border-l2));pointer-events:none}
.tk-thinkTail.tail-a{left:12px;bottom:-8px;width:12px;height:12px}
.tk-thinkTail.tail-b{left:4px;bottom:-17px;width:6px;height:6px}
.tk-thinkHead{display:flex;align-items:center;gap:4px;flex:none;font-size:9px;font-weight:650;color:var(--dsw-alias-label-secondary)}
.tk-thinkHead .tk-icon{width:10px;height:10px;color:var(--dsw-alias-state-business-primary)}
.tk-thinkScroll{display:block;max-height:62px;overflow-y:auto;overscroll-behavior:contain;
  padding-right:2px;font-size:11px;line-height:17px;color:var(--dsw-alias-label-primary);
  white-space:pre-wrap;overflow-wrap:anywhere;scrollbar-width:thin}
.tk-thinkCloud.is-idle{min-width:74px;width:auto;min-height:54px;justify-content:center;align-items:center}
.tk-thinkDots{display:flex;align-items:center;gap:4px;padding:1px 4px 2px}
.tk-thinkDots i{width:4px;height:4px;border-radius:50%;background:var(--dsw-alias-state-business-primary);animation:tk-liveWaitDot 1.05s ease-in-out infinite}
.tk-thinkDots i:nth-child(2){animation-delay:.18s}
.tk-thinkDots i:nth-child(3){animation-delay:.36s}

/* The tool call replaces the cloud with a small working scene, not a spinner. */
.tk-toolScene{position:absolute;left:calc(100% + 9px);bottom:-13px;z-index:6;pointer-events:auto;
  display:inline-flex;animation:tk-cloudBloom .46s cubic-bezier(.18,1.18,.3,1) both}
.tk-toolSvg{width:150px;height:54px;overflow:visible;padding:1px 3px;border-radius:12px;
  background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 92%,var(--dsw-alias-state-business-primary) 8%);
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 22%,var(--dsw-alias-border-l2));
  box-shadow:0 5px 16px color-mix(in srgb,#000 7%,transparent)}
.tk-toolDesk{fill:var(--dsw-alias-border-l2)}
.tk-toolMonitor{fill:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 84%,var(--dsw-alias-state-business-primary) 16%);animation:tk-monitorBlink 2.2s ease-in-out infinite}
.tk-toolMonitor rect:nth-child(2){fill:color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,transparent)}
.tk-toolMonitor rect:nth-child(n+3){fill:var(--dsw-alias-border-l3)}
@keyframes tk-monitorBlink{0%,100%{opacity:.72}50%{opacity:1}}
.tk-toolKeys{fill:var(--dsw-alias-state-business-primary);animation:tk-keyTap .55s ease-in-out infinite alternate}
.tk-toolKeys rect:first-child{fill:var(--dsw-alias-bg-module-platform)}
.tk-toolKeys rect:not(:first-child){fill:var(--dsw-alias-state-business-primary)}
@keyframes tk-keyTap{from{transform:translateY(0)}to{transform:translateY(1.5px)}}
.tk-toolHammer{fill:color-mix(in srgb,var(--dsw-alias-state-business-primary) 78%,var(--dsw-alias-label-primary));
  transform-box:fill-box;transform-origin:54% 92%;animation:tk-hammerHit .62s ease-in-out infinite}
@keyframes tk-hammerHit{0%,100%{transform:rotate(-20deg)}48%{transform:rotate(28deg)}}
.tk-toolSaw{fill:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 76%,var(--dsw-alias-label-primary));animation:tk-sawSlide .7s ease-in-out infinite alternate}
.tk-toolSaw .tk-toolTeeth{fill:none;stroke:currentColor;stroke-width:1.2;stroke-linejoin:round}
@keyframes tk-sawSlide{from{transform:translateX(-3px)}to{transform:translateX(3px)}}
.tk-toolCoins .tk-toolCoin{fill:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 80%,var(--dsw-alias-label-primary));animation:tk-coinBob 1.2s ease-in-out infinite}
.tk-toolCoins .tk-toolCoin.is-late{animation-delay:.4s}
@keyframes tk-coinBob{0%,100%{transform:translateY(0);opacity:.7}50%{transform:translateY(-4px);opacity:1}}
.tk-toolSprite{fill:var(--dsw-alias-state-business-primary);transform-box:fill-box;transform-origin:center bottom;animation:tk-spriteHop .8s cubic-bezier(.4,0,.6,1) infinite alternate}
@keyframes tk-spriteHop{from{transform:translateY(0) scale(1,1)}70%{transform:translateY(-8px) scale(.95,1.05)}to{transform:translateY(-10px) scale(.95,1.05)}}

/* Paper planes follow real message coordinates; the SVG never owns pointer
   events and is sized to the entire scrollable transcript. */
.tk-flightSvg{position:absolute;top:0;left:0;overflow:visible;pointer-events:none;z-index:4}
.tk-flightPath{fill:none;stroke:color-mix(in srgb,var(--dsw-alias-state-business-primary) 58%,transparent);stroke-width:1.25;stroke-linecap:round;stroke-linejoin:round}
.tk-flightPath.is-approach{stroke-dasharray:4 5;opacity:.62}
.tk-flightPath.is-orbit{stroke-dasharray:2 6;opacity:.4}
.tk-flightSvg[data-arrived="true"] .tk-flightPath{opacity:0;transition:opacity .28s ease}
.tk-flightPlane{filter:drop-shadow(0 2px 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent))}
.tk-flightPlane path{fill:var(--dsw-alias-state-business-primary);stroke:var(--dsw-alias-bg-layer-1);stroke-width:.55;stroke-linejoin:round}
@media (max-width:730px){
  .tk-thinkCloud{width:196px;max-width:62vw}
  .tk-toolSvg{width:136px}
}
@media (prefers-reduced-motion:reduce){
  .tk-liveWaiting i,.tk-thinkCloud,.tk-thinkDots i,.tk-toolScene,.tk-toolScene *,
  .tk-toolMonitor,.tk-toolKeys,.tk-toolHammer,.tk-toolSaw,.tk-toolCoin,.tk-toolSprite,
  .tk5-deck,.tk5-deckMesh i,.tk5-liveBeacon,.tk5-orbitRing,.tk5-orbitCoreGlow,.tk5-orbitNode.is-live>span,
  .tk5-currentWork::after,.tk5-miniWave i,.tk5-metricRing,.tk5-nextQueue,.tk-roomTab[aria-current="true"],
  .tk-msg,.tk-msg[data-fresh="true"] .tk-msgAvatar,.tk2-delivery.sent,.tk-composerCard:focus-within::before,
  .tk-send.is-charging::before,.tk4-micBtn.is-on,.tk4-toastIcon::after,.tk-task.tk4-successGlow,
  .tk-connBanner::after{animation:none!important;transition:none!important}
  .tk-flightPath{display:none}
}

/* ====================================================================
   tkr-* — 2026-12-04 redesign layer (airy, soft, large-radius).
   Appended last so it wins over every earlier tk / tk2 / tk5 / tk7 rule
   without editing them; delete this block to revert the whole skin.
   Light is authored; dark follows DSH semantic tokens untouched.
   ==================================================================== */
.tk-root{
  --tkr-bg:#f4f6fb;
  --tkr-card:#ffffff;
  --tkr-ink:#1c2333;
  --tkr-muted:#7b8598;
  --tkr-faint:#a3acbd;
  --tkr-line:rgba(28,35,51,.07);
  --tkr-line-soft:rgba(28,35,51,.045);
  --tkr-accent:#4f6ef7;
  --tkr-accent-soft:rgba(79,110,247,.10);
  --tkr-mint:#12b76a;
  --tkr-amber:#f79009;
  --tkr-rose:#f04438;
  --tkr-sky:#0ba5ec;
  --tkr-r-lg:22px;
  --tkr-r-md:16px;
  --tkr-r-sm:12px;
  --tkr-shadow:0 1px 2px rgba(28,35,51,.04),0 8px 24px -6px rgba(28,35,51,.07);
  --tkr-shadow-lift:0 2px 4px rgba(28,35,51,.05),0 16px 36px -10px rgba(28,35,51,.12);
  background:var(--tkr-bg);color:var(--tkr-ink);
  font-size:13.5px;line-height:21px;letter-spacing:.001em;
}
/* Dark: hand the palette back to DSH so the app theme stays authoritative. */
@media (prefers-color-scheme:dark){
  .tk-root{
    --tkr-bg:var(--dsw-alias-bg-base);
    --tkr-card:var(--dsw-alias-bg-layer-1);
    --tkr-ink:var(--dsw-alias-label-primary);
    --tkr-muted:var(--dsw-alias-label-secondary);
    --tkr-faint:var(--dsw-alias-label-tertiary);
    --tkr-line:var(--dsw-alias-border-l2);
    --tkr-line-soft:var(--dsw-alias-border-l1);
    --tkr-accent:var(--dsw-alias-state-business-primary);
    --tkr-accent-soft:color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent);
    --tkr-mint:var(--dsw-alias-state-success-primary);
    --tkr-amber:var(--dsw-alias-state-warn-primary);
    --tkr-rose:var(--dsw-alias-state-error-primary);
    --tkr-shadow:none;
    --tkr-shadow-lift:none;
  }
}

/* ---- Left rail: rooms as soft pills, selected one lifted ---- */
.tk-rail{background:transparent;border-right:0;padding:0}
.tk-railHead{padding:18px 16px 10px}
.tk-railTitle{font-size:15px;line-height:20px;font-weight:650;letter-spacing:-.012em}
.tk-railMeta{font-size:11px;color:var(--tkr-faint);margin-top:1px}
.tk-railSearch{height:36px;margin:0 12px 10px;padding:0 12px;border-radius:999px;
  background:var(--tkr-card);border:1px solid var(--tkr-line);box-shadow:none}
.tk-railSearch:focus-within{border-color:color-mix(in srgb,var(--tkr-accent) 45%,transparent);
  box-shadow:0 0 0 4px var(--tkr-accent-soft)}
.tk-railSearch input{font-size:12.5px}
.tk-railList{gap:3px;padding:0 10px 12px}
.tk-railSection{padding:16px 8px 6px;font-size:10.5px;letter-spacing:.09em;
  text-transform:uppercase;color:var(--tkr-faint);font-weight:600}
.tk-rail .tk-room,.tk-rail .tk-roomRow{border-radius:var(--tkr-r-md);border:1px solid transparent;
  background:transparent;box-shadow:none;transition:background .16s ease,transform .16s ease,box-shadow .16s ease}
@media (hover:hover){
  .tk-rail .tk-room:hover,.tk-rail .tk-roomRow:hover{background:rgba(255,255,255,.7);
    border-color:var(--tkr-line-soft);transform:none;box-shadow:none}
}
.tk-rail .tk-room[aria-current="true"],.tk-rail .tk-room.is-active,
.tk-rail .tk-roomRow[aria-current="true"],.tk-rail .tk-roomRow.is-active{
  background:var(--tkr-card);border-color:var(--tkr-line);box-shadow:var(--tkr-shadow)}
.tk-rail .tk-roomName,.tk-rail .tk-roomTabName{font-size:13px;font-weight:600;letter-spacing:-.005em}
.tk-rail .tk-roomSub,.tk-rail .tk-roomTabSub{font-size:11px;color:var(--tkr-faint)}

/* ---- Top bar: no hard rule, just air ---- */
.tk-top{background:transparent;border-bottom:0;box-shadow:none;backdrop-filter:none;
  padding:0 20px;height:56px;min-height:56px}
.tk-topTitle{font-size:15px;font-weight:650;letter-spacing:-.012em}
.tk-topBrand .tk-eyebrow{color:var(--tkr-accent);letter-spacing:.14em}
.tk-topSub{color:var(--tkr-faint)}
.tk-roomTab{border-radius:999px;height:36px;padding:0 12px 0 6px;border-color:transparent}
@media (hover:hover){.tk-roomTab:hover{background:rgba(255,255,255,.7);border-color:var(--tkr-line-soft)}}
.tk-roomTab[aria-current="true"]{background:var(--tkr-card);border-color:var(--tkr-line);
  box-shadow:var(--tkr-shadow);animation:none}
.tk-topSearch{height:36px;border-radius:999px;background:var(--tkr-card);
  border:1px solid var(--tkr-line);box-shadow:none}
.tk-topSearch:focus-within{box-shadow:0 0 0 4px var(--tkr-accent-soft);
  border-color:color-mix(in srgb,var(--tkr-accent) 45%,transparent)}

/* ---- Segmented control: one soft track ---- */
.tk-seg,.tk-segTrack{background:var(--tkr-line-soft);border:0;border-radius:999px;padding:3px;gap:2px}
.tk-segBtn{height:30px;border-radius:999px;border:0;background:transparent;color:var(--tkr-muted);
  font-weight:550;box-shadow:none}
.tk-segBtn.is-on,.tk-segBtn[aria-selected="true"]{background:var(--tkr-card);color:var(--tkr-ink);
  box-shadow:var(--tkr-shadow)}

/* ---- Cards: white, large radius, whisper shadow ---- */
.tk-card{border:1px solid var(--tkr-line);border-radius:var(--tkr-r-lg);background:var(--tkr-card);
  box-shadow:var(--tkr-shadow);padding:16px 18px;gap:10px}
.tk-card:hover{transform:none;border-color:var(--tkr-line);box-shadow:var(--tkr-shadow)}
.tk-cardTitle{font-size:12px;letter-spacing:.06em;text-transform:uppercase;
  color:var(--tkr-faint);font-weight:600}
.tk-context .tk-card{border-radius:var(--tkr-r-lg);padding:16px 18px;
  background:var(--tkr-card);border:1px solid var(--tkr-line);box-shadow:var(--tkr-shadow)}

/* ---- Right panel: metric tiles, big numbers ---- */
.tk-statRow{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:0}
.tk-stat{background:var(--tkr-bg);border:1px solid var(--tkr-line-soft);
  border-radius:var(--tkr-r-md);padding:12px 14px;gap:2px}
.tk-statVal{font-size:24px;line-height:30px;font-weight:650;letter-spacing:-.02em;
  color:var(--tkr-ink);font-variant-numeric:tabular-nums}
.tk-statKey{font-size:11px;line-height:15px;color:var(--tkr-faint);font-weight:500}
.tk-kv{font-size:12.5px;line-height:19px}
.tk-kvKey{color:var(--tkr-faint);font-weight:500;min-width:44px}
.tk-kvVal{color:var(--tkr-ink);font-weight:600}
.tk-context .tk-kv{font-size:12.5px}
.tk-context .tk-kvKey{font-weight:500;color:var(--tkr-faint)}
.tk-countPill{background:var(--tkr-accent-soft);color:var(--tkr-accent);
  border-radius:999px;font-weight:600}

/* ---- Conversation: wider air, softer bubbles ---- */
.tk-convo{gap:18px;padding:20px 8px 24px}
.tk-msg{gap:6px}
.tk-msgMeta{font-size:11px;color:var(--tkr-faint)}
.tk-bubbleUser{padding:11px 16px;border-radius:20px 20px 6px 20px;font-size:13.5px;line-height:22px;
  background:var(--tkr-accent);border:0;color:#fff;box-shadow:0 6px 18px -6px rgba(79,110,247,.45)}
.tk-bubbleUser .tk-msgMeta,.tk-msgUser .tk-msgMeta{color:rgba(255,255,255,.72)}
.tk-bubbleUser a,.tk-bubbleUser .tk-link{color:#fff;text-decoration:underline}
.tk-bubbleUser .tk-inlineCode,.tk-bubbleUser code{background:rgba(255,255,255,.18);color:#fff;border:0}
.tk-bubbleBot{padding:0;border:0;border-left:0;font-size:13.5px;line-height:22px;
  background:transparent;color:var(--tkr-ink);box-shadow:none}
.tk-msgBot{max-width:min(100%,880px)}
.tk-msgAvatar{border-radius:12px;box-shadow:0 2px 8px -2px rgba(28,35,51,.16)}

/* ---- Tables: no zebra, no heavy header ---- */
.tk-mdTableWrap{border:1px solid var(--tkr-line);border-radius:var(--tkr-r-md);overflow:hidden;
  background:var(--tkr-card)}
.tk-mdTable{font-size:12.5px}
.tk-mdTable th{background:var(--tkr-bg);color:var(--tkr-faint);font-weight:600;font-size:11px;
  letter-spacing:.05em;text-transform:uppercase;border-bottom:1px solid var(--tkr-line);padding:9px 12px}
.tk-mdTable td{border-bottom:1px solid var(--tkr-line-soft);padding:9px 12px}
.tk-mdTable tr:last-child td{border-bottom:0}

/* ---- Code blocks ---- */
.tk-codeBlock,.tk-codePre{border-radius:var(--tkr-r-md);border:1px solid var(--tkr-line);
  background:var(--tkr-bg)}
.tk-codeHead{border-bottom:1px solid var(--tkr-line-soft)}

/* ---- Composer: one floating pill card ---- */
.tk-composerCard{border:1px solid var(--tkr-line);border-radius:var(--tkr-r-lg);
  background:var(--tkr-card);box-shadow:var(--tkr-shadow);padding:12px 14px}
.tk-composerCard:focus-within{border-color:color-mix(in srgb,var(--tkr-accent) 40%,transparent);
  box-shadow:var(--tkr-shadow-lift)}
.tk-composerCard:focus-within::before{display:none}
.tk-composerInput{font-size:13.5px;line-height:22px}
.tk-send{border-radius:999px}
.tk-send.is-charging::before{display:none}

/* ---- Buttons: soft, no gradients, no sheen ---- */
.tk-btn{height:34px;padding:0 14px;border:1px solid var(--tkr-line);border-radius:999px;
  background:var(--tkr-card);color:var(--tkr-muted);font-weight:550;box-shadow:none}
.tk-btn::after{display:none}
@media (hover:hover){
  .tk-btn:hover:not([disabled]){background:var(--tkr-card);color:var(--tkr-ink);
    border-color:rgba(28,35,51,.14);transform:none;box-shadow:var(--tkr-shadow)}
}
.tk-btn:active:not([disabled]){transform:scale(.97)}
.tk-btn.primary{height:36px;padding:0 18px;border:0;border-radius:999px;
  background:var(--tkr-accent);color:#fff;box-shadow:0 8px 20px -6px rgba(79,110,247,.5)}
@media (hover:hover){
  .tk-btn.primary:hover:not([disabled]){background:color-mix(in srgb,var(--tkr-accent) 88%,#000);color:#fff}
}
.tk-btn.ghost{background:transparent;border-color:transparent}
.tk-btn.icon{width:34px;padding:0}
.tk-iconBtn{border-radius:999px;border:1px solid var(--tkr-line);background:var(--tkr-card);box-shadow:none}
.tk-lineInput{border-radius:var(--tkr-r-sm);border:1px solid var(--tkr-line);background:var(--tkr-bg)}
.tk-lineInput:focus-within{border-color:color-mix(in srgb,var(--tkr-accent) 45%,transparent);
  box-shadow:0 0 0 4px var(--tkr-accent-soft)}

/* ---- Tasks / kanban ---- */
.tk-task{border:1px solid var(--tkr-line);border-radius:var(--tkr-r-md);background:var(--tkr-card);
  box-shadow:var(--tkr-shadow);padding:12px 14px}
.tk-kanban{gap:14px}
.tk-taskAction{border-radius:999px}

/* ---- Sheets (modals): big radius, no hard border ---- */
.tk-sheet{border-radius:26px;border:1px solid var(--tkr-line);background:var(--tkr-card);
  box-shadow:var(--tkr-shadow-lift)}
.tk-sheetHead{border-bottom:1px solid var(--tkr-line-soft)}
.tk-sheetFoot{border-top:1px solid var(--tkr-line-soft)}

/* ---- Badges / dots ---- */
.tk2-badge{border-radius:999px;font-weight:600;border:0}
.tk-dot{box-shadow:0 0 0 3px var(--tkr-bg)}

/* ---- Scrollbars: thin, unobtrusive ---- */
.tk-root *{scrollbar-width:thin;scrollbar-color:rgba(28,35,51,.16) transparent}
.tk-root *::-webkit-scrollbar{width:6px;height:6px}
.tk-root *::-webkit-scrollbar-thumb{background:rgba(28,35,51,.16);border-radius:999px}
.tk-root *::-webkit-scrollbar-thumb:hover{background:rgba(28,35,51,.28)}
.tk-root *::-webkit-scrollbar-track{background:transparent}

/* ====================================================================
   tkr2-* — structural pass: proportions, panels, cards, motion.
   The colour pass above only re-skinned what existed; this layer changes
   the geometry: the workspace becomes a rounded panel floating on a soft
   gradient, the rail becomes its own card, room rows get real breathing
   room, and the surfaces gain lift / press / count-up behaviour.
   ==================================================================== */
.tk-root{
  --tkr2-pad:18px;          /* gap between the floating panels */
  --tkr2-radius:28px;       /* outer panel corner */
  --tkr2-rail:264px;        /* wider rail: reference sidebars are roomier */
  --tkr2-side:300px;        /* metric column */
  --tkr2-row:52px;          /* room row height */
  --tkr2-lift:-3px;         /* hover travel */
  --tkr2-ease:cubic-bezier(.22,1,.36,1);
  --tkr2-spring:cubic-bezier(.34,1.56,.64,1);
  background:
    radial-gradient(1200px 620px at 8% -12%,rgba(79,110,247,.10),transparent 62%),
    radial-gradient(980px 560px at 96% 104%,rgba(18,183,106,.08),transparent 60%),
    var(--tkr-bg);
  padding:var(--tkr2-pad);gap:var(--tkr2-pad);
}
/* Dark keeps the DSH base; the gradient washes are light-only decoration. */
@media (prefers-color-scheme:dark){
  .tk-root{background:var(--tkr-bg)}
}

/* ---- Floating panels instead of edge-to-edge columns ---- */
.tk-rail,.tk-main{border-radius:var(--tkr2-radius);min-height:0}
.tk-rail{width:var(--tkr2-rail);background:var(--tkr-card);
  border:1px solid var(--tkr-line);box-shadow:var(--tkr-shadow);overflow:hidden}
.tk-main{background:var(--tkr-card);border:1px solid var(--tkr-line);
  box-shadow:var(--tkr-shadow);overflow:hidden}
.tk-railHead{padding:20px 18px 12px}
.tk-railSearch{margin:0 14px 12px;height:40px}
.tk-railList{padding:0 12px 14px;gap:4px}
.tk-railFoot{padding:10px 12px 14px;border-top:1px solid var(--tkr-line-soft)}
.tk-railAction{height:36px;border-radius:var(--tkr-r-sm);font-size:12.5px}

/* ---- Room rows: taller, real cards, clear selected state ---- */
.tk-rail .tk-roomTab{min-height:var(--tkr2-row);padding:8px 10px;gap:11px;
  border-radius:var(--tkr-r-md);border:1px solid transparent;
  transition:background .2s var(--tkr2-ease),border-color .2s var(--tkr2-ease),
    box-shadow .2s var(--tkr2-ease),transform .2s var(--tkr2-ease)}
.tk-rail .tk-roomTabAvatar{width:34px;height:34px;border-radius:11px;font-size:13px;
  box-shadow:0 2px 6px -2px rgba(28,35,51,.22)}
.tk-rail .tk-roomTabName{font-size:13.5px;line-height:19px;font-weight:600}
.tk-rail .tk-roomTabSub{font-size:11.5px;line-height:16px;margin-top:1px}
@media (hover:hover){
  .tk-rail .tk-roomTab:hover{background:var(--tkr-bg);border-color:var(--tkr-line-soft);
    transform:translateX(2px);box-shadow:none}
}
.tk-rail .tk-roomTab[aria-current="true"]{
  background:var(--tkr-card);border-color:rgba(79,110,247,.28);
  box-shadow:0 1px 2px rgba(28,35,51,.04),0 10px 26px -8px rgba(79,110,247,.22);
  transform:none}
.tk-rail .tk-roomTab[aria-current="true"]::after{display:none}
.tk-rail .tk-roomTab[aria-current="true"] .tk-roomTabAvatar{
  box-shadow:0 4px 10px -3px rgba(79,110,247,.5)}
.tk-railSection{padding:18px 10px 8px;font-size:10.5px;letter-spacing:.1em}

/* ---- Top bar: taller, calmer, actions become round icon buttons ---- */
.tk-top{height:64px;min-height:64px;padding:0 20px;
  border-bottom:1px solid var(--tkr-line-soft)}
.tk-topBrand .tk-eyebrow{font-size:9.5px}
.tk-topTitle{font-size:17px;line-height:23px}
.tk-topSub{font-size:11.5px;margin-top:1px}
.tk-topActions{gap:8px}
.tk-topActions .tk-iconBtn,.tk-topActions .tk-btn.icon{
  width:38px;height:38px;border-radius:50%;border:1px solid var(--tkr-line);
  background:var(--tkr-bg);box-shadow:none;
  transition:background .18s var(--tkr2-ease),transform .18s var(--tkr2-spring),
    box-shadow .18s var(--tkr2-ease)}
@media (hover:hover){
  .tk-topActions .tk-iconBtn:hover,.tk-topActions .tk-btn.icon:hover{
    background:var(--tkr-card);transform:translateY(-1px);box-shadow:var(--tkr-shadow)}
}
.tk-topActions .tk-iconBtn:active,.tk-topActions .tk-btn.icon:active{transform:scale(.92)}
.tk-seg,.tk-segTrack{padding:4px}
.tk-segBtn{height:32px;padding:0 16px;font-size:12.5px;
  transition:background .2s var(--tkr2-ease),color .2s var(--tkr2-ease),
    box-shadow .2s var(--tkr2-ease)}

/* ---- Feed: wider metric column, roomier gutters ---- */
.tk-feed{grid-template-columns:minmax(0,1fr) var(--tkr2-side);gap:0;padding:0}
.tk-context{width:var(--tkr2-side);padding:16px 16px 18px;gap:12px;
  background:var(--tkr-bg);border-left:1px solid var(--tkr-line-soft)}
.tk-contextScroll{gap:12px;padding:0}
.tk-convo{gap:22px;padding:24px 20px 28px}

/* ---- Cards: hover lift, press feedback ---- */
.tk-card,.tk-context .tk-card{border-radius:var(--tkr-r-lg);padding:18px 20px;gap:12px;
  transition:transform .22s var(--tkr2-ease),box-shadow .22s var(--tkr2-ease),
    border-color .22s var(--tkr2-ease)}
@media (hover:hover){
  .tk-context .tk-card:hover{transform:translateY(var(--tkr2-lift));
    box-shadow:var(--tkr-shadow-lift);border-color:rgba(79,110,247,.2)}
}
.tk-context .tk-card:active{transform:translateY(-1px) scale(.995)}

/* ---- Metric tiles: bigger numbers, count-up feel ---- */
.tk-statRow{gap:12px}
.tk-stat{padding:14px 16px;border-radius:var(--tkr-r-md);
  transition:transform .22s var(--tkr2-ease),background .22s var(--tkr2-ease)}
@media (hover:hover){.tk-stat:hover{transform:translateY(-2px);background:var(--tkr-card)}}
.tk-statVal{font-size:28px;line-height:34px;font-weight:700;letter-spacing:-.03em}
.tk-statKey{font-size:11.5px;margin-top:2px}

/* ---- Conversation: roomier messages, softer entrance ---- */
.tk-msg{gap:8px}
.tk-msgAvatar{width:34px;height:34px;border-radius:12px}
.tk-msgMeta{font-size:11.5px}
.tk-msgBot{max-width:min(100%,920px)}
.tk-bubbleUser{padding:12px 18px;font-size:14px;line-height:23px;
  box-shadow:0 10px 24px -8px rgba(79,110,247,.5);
  transition:transform .2s var(--tkr2-ease),box-shadow .2s var(--tkr2-ease)}
.tk-bubbleBot{font-size:14px;line-height:23px}
.tk-msg[data-fresh="true"]{animation:tkr2-rise .42s var(--tkr2-ease) both}
@keyframes tkr2-rise{from{opacity:0;transform:translateY(10px) scale(.985)}
  to{opacity:1;transform:none}}

/* ---- Composer: floating, lifts on focus ---- */
.tk-composerCard{padding:14px 16px;border-radius:24px;margin:0 16px 16px;
  transition:transform .22s var(--tkr2-ease),box-shadow .22s var(--tkr2-ease),
    border-color .22s var(--tkr2-ease)}
.tk-composerCard:focus-within{transform:translateY(-2px);box-shadow:var(--tkr-shadow-lift)}
.tk-composerInput{font-size:14px;line-height:23px}
.tk-send{width:42px;height:42px;
  transition:transform .18s var(--tkr2-spring),box-shadow .18s var(--tkr2-ease)}
@media (hover:hover){.tk-send:hover:not([disabled]){transform:translateY(-2px) scale(1.04)}}
.tk-send:active:not([disabled]){transform:scale(.9)}

/* ---- Buttons: springy press ---- */
.tk-btn{transition:background .18s var(--tkr2-ease),color .18s var(--tkr2-ease),
  border-color .18s var(--tkr2-ease),box-shadow .18s var(--tkr2-ease),
  transform .18s var(--tkr2-spring)}
.tk-btn:active:not([disabled]){transform:scale(.94)}

/* ---- Tasks / kanban: proper cards with drag affordance ---- */
.tk-kanban{gap:16px;padding:20px}
.tk-task{padding:14px 16px;border-radius:var(--tkr-r-md);
  transition:transform .2s var(--tkr2-ease),box-shadow .2s var(--tkr2-ease)}
@media (hover:hover){.tk-task:hover{transform:translateY(var(--tkr2-lift));
  box-shadow:var(--tkr-shadow-lift)}}
.tk-task:active{transform:scale(.99)}

/* ---- Sheets: larger, softer, slide up ---- */
.tk-sheet{border-radius:30px;animation:tkr2-sheet .34s var(--tkr2-ease) both}
@keyframes tkr2-sheet{from{opacity:0;transform:translateY(18px) scale(.975)}to{opacity:1;transform:none}}

/* ---- Live presence: gentle pulse ---- */
.tk-dot{animation:tkr2-pulse 2.4s ease-in-out infinite}
@keyframes tkr2-pulse{0%,100%{box-shadow:0 0 0 3px var(--tkr-bg)}
  50%{box-shadow:0 0 0 5px var(--tkr-accent-soft)}}

/* Motion off: keep the geometry, drop the travel. */
@media (prefers-reduced-motion:reduce){
  .tk-root *,.tk-root *::before,.tk-root *::after{
    animation-duration:.001ms!important;animation-iteration-count:1!important;
    transition-duration:.001ms!important}
}

/* Narrow screens: the floating-panel treatment costs too much width there,
   so fall back to the flat single-column layout the core already ships.
   Viewport query: .tk-root carries container-type:inline-size, so a
   @container rule placed on .tk-root never sees its own width. */
@media (max-width:1100px){
  .tk-root{padding:0;gap:0}
  .tk-rail,.tk-main{border-radius:0;border:0;box-shadow:none}
  .tk-rail{width:var(--tk7-rail-w,228px)}
  .tk-feed{grid-template-columns:minmax(0,1fr)}
  .tk-context{width:auto}
}

/* ====================================================================
   tkr3-* — bold pass. The workspace becomes one glass panel over a deeper
   ambient wash and metrics stop being text rows; the rail keeps the light
   card treatment (the dark strip read as too heavy next to the DSH shell)
   but gains pill selection, larger rows and the same motion.
   Still light-only authored; dark hands every colour back to DSH.
   ==================================================================== */
.tk-root{
  --tkr3-glass:rgba(255,255,255,.72);
  --tkr3-glass-strong:rgba(255,255,255,.86);
  --tkr3-wash:
    radial-gradient(1100px 700px at 4% -8%,rgba(79,110,247,.20),transparent 58%),
    radial-gradient(900px 620px at 98% 0%,rgba(124,92,252,.16),transparent 60%),
    radial-gradient(1000px 700px at 78% 108%,rgba(11,165,236,.16),transparent 58%),
    #eef1fa;
  --tkr3-r-outer:34px;
  --tkr3-r-card:24px;
  --tkr3-r-row:18px;
  background:var(--tkr3-wash);
  padding:20px;gap:18px;
}
@media (prefers-color-scheme:dark){
  .tk-root{--tkr3-wash:var(--tkr-bg);--tkr3-glass:var(--tkr-card);
    --tkr3-glass-strong:var(--tkr-card)}
}

/* ---- Rail: light card, pill selection, roomy rows ---- */
.tk-rail{background:var(--tkr3-glass-strong);border:1px solid rgba(255,255,255,.8);
  border-radius:var(--tkr3-r-outer);box-shadow:0 24px 60px -22px rgba(28,35,51,.22);
  backdrop-filter:blur(26px) saturate(1.3);color:var(--tkr-ink)}
.tk-rail .tk-railTitle,.tk-rail .tk-eyebrow{color:var(--tkr-ink)}
.tk-rail .tk-railMeta{color:var(--tkr-faint)}
.tk-railHead{padding:24px 20px 14px}
.tk-railSearch{background:var(--tkr-bg);border:1px solid var(--tkr-line);
  height:42px;margin:0 16px 14px}
.tk-railSearch input,.tk-railInput{color:var(--tkr-ink)}
.tk-railSearch input::placeholder,.tk-railInput::placeholder{color:var(--tkr-faint)}
.tk-railSearch .tk-icon{color:var(--tkr-muted)}
.tk-railSearch:focus-within{background:#fff;border-color:rgba(79,110,247,.5);
  box-shadow:0 0 0 4px rgba(79,110,247,.14)}
.tk-railList{padding:0 12px 16px;gap:5px}
.tk-railSection{color:var(--tkr-faint);padding:20px 12px 8px;letter-spacing:.12em}
.tk-railSectionAdd{color:var(--tkr-muted)}
.tk-railSectionAdd:hover{background:var(--tkr-bg);color:var(--tkr-ink)}
.tk-rail .tk-roomTab{border-radius:var(--tkr3-r-row);color:var(--tkr-ink);
  border:1px solid transparent}
.tk-rail .tk-roomTabName{color:var(--tkr-ink)}
.tk-rail .tk-roomTabSub{color:var(--tkr-muted)}
@media (hover:hover){
  .tk-rail .tk-roomTab:hover{background:var(--tkr-bg);border-color:var(--tkr-line-soft);
    transform:translateX(3px);box-shadow:none}
}
.tk-rail .tk-roomTab[aria-current="true"]{
  background:#fff;border-color:rgba(79,110,247,.3);
  box-shadow:0 1px 2px rgba(28,35,51,.04),0 12px 28px -10px rgba(79,110,247,.28)}
.tk-rail .tk-roomTab[aria-current="true"] .tk-roomTabName{color:var(--tkr-ink)}
.tk-rail .tk-roomTab[aria-current="true"] .tk-roomTabSub{color:var(--tkr-muted)}
.tk-rail .tk-roomTab[aria-current="true"] .tk-roomTabAvatar{
  box-shadow:0 6px 14px -4px rgba(79,110,247,.55)}
.tk-railFoot{border-top:1px solid var(--tkr-line-soft);padding:12px 12px 16px}
.tk-railAction{color:var(--tkr-muted);height:38px;border-radius:var(--tkr3-r-row)}
.tk-railAction .tk-icon{color:var(--tkr-muted)}
.tk-railAction:hover{background:var(--tkr-bg);color:var(--tkr-ink)}
.tk-rail .tk4-favStar{color:#f59e0b}

/* ---- Workspace: one glass panel ---- */
.tk-main{background:var(--tkr3-glass);border:1px solid rgba(255,255,255,.7);
  border-radius:var(--tkr3-r-outer);box-shadow:0 24px 60px -22px rgba(28,35,51,.22);
  backdrop-filter:blur(26px) saturate(1.3)}
.tk-top{height:68px;min-height:68px;padding:0 22px;border-bottom:1px solid var(--tkr-line-soft)}
.tk-topTitle{font-size:18px;letter-spacing:-.02em}
.tk-topBrand .tk-eyebrow{color:var(--tkr-accent);letter-spacing:.18em}
.tk-members{padding:12px 22px;gap:8px;border-bottom:1px solid var(--tkr-line-soft)}
.tk-member{border-radius:999px;padding:6px 14px 6px 6px;
  background:var(--tkr-card);border:1px solid var(--tkr-line);box-shadow:var(--tkr-shadow)}
@media (hover:hover){.tk-member:hover{transform:translateY(-2px);box-shadow:var(--tkr-shadow-lift)}}

/* ---- Top actions: real round buttons, status becomes a pill ---- */
.tk-topActions{gap:10px}
.tk2-statusCluster{background:var(--tkr-card);border:1px solid var(--tkr-line);
  border-radius:999px;padding:5px 12px;gap:8px;height:36px}
.tk-topActions .tk-iconBtn,.tk-topActions .tk-btn.icon{
  width:38px;height:38px;border-radius:50%;border:1px solid var(--tkr-line);
  background:var(--tkr-card);color:var(--tkr-muted);box-shadow:var(--tkr-shadow)}
@media (hover:hover){
  .tk-topActions .tk-iconBtn:hover,.tk-topActions .tk-btn.icon:hover{
    background:#fff;color:var(--tkr-accent);border-color:rgba(79,110,247,.35);
    transform:translateY(-2px);box-shadow:var(--tkr-shadow-lift)}
}

/* ---- Metric column: gauges, not text walls ---- */
.tk-context{background:transparent;border-left:1px solid var(--tkr-line-soft);
  padding:18px 18px 20px;gap:14px}
.tk-contextTools{padding:0 0 4px;border-bottom:0}
.tk2-toolBtn{height:34px;border-radius:999px;padding:0 14px;
  background:var(--tkr-card);border:1px solid var(--tkr-line);box-shadow:var(--tkr-shadow);
  transition:transform .18s var(--tkr2-spring),box-shadow .18s var(--tkr2-ease)}
@media (hover:hover){.tk2-toolBtn:hover{transform:translateY(-1px);box-shadow:var(--tkr-shadow-lift)}}
.tk-contextScroll{gap:14px;padding-bottom:14px}
/* Every side-panel card gets the same surface and a full border.
   The first pass used a translucent white card over a translucent white
   panel: stacked, both resolved to near-pure white and the card edge
   disappeared. Use an opaque card on a tinted column so the boundary is
   carried by value contrast, plus a shadow strong enough to read. */
.tk-context{background:rgba(79,110,247,.045)}
.tk-context .tk-card{border-radius:var(--tkr3-r-card);padding:16px 18px;
  background:#fff;
  border:1px solid rgba(28,35,51,.09);
  box-shadow:0 1px 2px rgba(28,35,51,.06),0 10px 28px -10px rgba(28,35,51,.16)}
.tk-context .tk-card:hover{border-color:rgba(79,110,247,.3);
  box-shadow:0 2px 4px rgba(28,35,51,.07),0 18px 38px -12px rgba(79,110,247,.24)}
/* The room-activity list is the tallest card; without a cap it grows past the
   scroll viewport and looks truncated. Let it scroll inside its own card. */
.tk-context .tk-card:has(.tk-superRoom){
  max-height:min(400px,44vh);overflow:auto}
.tk-context .tk-card:has(.tk-superRoom)::-webkit-scrollbar{width:5px}
.tk-superRoom{border-radius:var(--tkr-r-sm);padding:7px 10px;margin:0 -4px;
  transition:background .16s ease}
@media (hover:hover){.tk-superRoom:hover{background:var(--tkr-bg)}}
.tk-context .tk-cardTitle{font-size:11px;letter-spacing:.1em;margin-bottom:2px}
.tk-statRow{gap:12px}
.tk-stat{border-radius:var(--tkr3-r-row);padding:16px 18px;
  background:linear-gradient(160deg,rgba(79,110,247,.07),rgba(79,110,247,.02));
  border:1px solid rgba(79,110,247,.12)}
.tk-stat:nth-child(2){background:linear-gradient(160deg,rgba(18,183,106,.08),rgba(18,183,106,.02));
  border-color:rgba(18,183,106,.14)}
.tk-stat:nth-child(3){background:linear-gradient(160deg,rgba(247,144,9,.09),rgba(247,144,9,.02));
  border-color:rgba(247,144,9,.15)}
.tk-stat:nth-child(4){background:linear-gradient(160deg,rgba(240,68,56,.08),rgba(240,68,56,.02));
  border-color:rgba(240,68,56,.14)}
.tk-statVal{font-size:32px;line-height:38px;font-weight:700;letter-spacing:-.035em}
.tk-statKey{font-size:11.5px;margin-top:3px}
.tk-kv{padding:7px 0;border-bottom:1px dashed var(--tkr-line-soft)}
.tk-kv:last-child{border-bottom:0}
.tk-contextFoot{border-top:1px solid var(--tkr-line-soft);padding:12px 0 0;margin-top:2px}

/* ---- Conversation: generous rhythm, no clipped first row ---- */
.tk-feedMain{padding:0}
/* The transcript is the flex child that must give way, not the composer.
   Vertical room comes from the gap between messages rather than container
   padding: on a scroll container, top padding scrolls the first row under
   the header edge and reads as a clipped message. */
.tk-convo{gap:26px;padding:0 24px;min-height:0;flex:1 1 auto}
.tk-convo > *:first-child{margin-top:22px}
.tk-convo > *:last-child{margin-bottom:26px}
.tk-msgAvatar{width:38px;height:38px;border-radius:14px}
.tk-bubbleUser{padding:14px 20px;font-size:14.5px;line-height:24px;border-radius:24px 24px 8px 24px;
  background:linear-gradient(135deg,#5b78ff,#4f6ef7 55%,#6b4cf0);
  box-shadow:0 14px 30px -10px rgba(79,110,247,.55)}
.tk-bubbleBot{font-size:14.5px;line-height:24px}
.tk-msgBot{max-width:min(100%,960px)}
.tk-mdTable th{background:rgba(79,110,247,.05);color:var(--tkr-muted)}
.tk-mdTableWrap{border-radius:var(--tkr3-r-row);box-shadow:var(--tkr-shadow)}

/* ---- Composer: a floating dock ---- */
/* flex:none so it keeps its height; the transcript above is the element that
   gives way. Without it the composer grew and pushed the transcript's first
   row out of view. */
.tk-composerCard{flex:none;margin:0 22px 18px;padding:14px 18px;border-radius:26px;
  background:var(--tkr-card);border:1px solid var(--tkr-line);
  box-shadow:0 12px 32px -12px rgba(28,35,51,.18)}
.tk-composerCard:focus-within{transform:translateY(-3px);
  box-shadow:0 20px 44px -14px rgba(79,110,247,.28);border-color:rgba(79,110,247,.4)}
.tk-send{width:44px;height:44px;border-radius:50%;
  background:linear-gradient(135deg,#5b78ff,#6b4cf0);color:#fff;border:0;
  box-shadow:0 10px 22px -8px rgba(79,110,247,.6)}
@media (hover:hover){.tk-send:hover:not([disabled]){transform:translateY(-2px) scale(1.06);
  box-shadow:0 14px 28px -8px rgba(79,110,247,.7)}}

/* ---- Buttons: bolder primary, quieter secondary ---- */
.tk-btn{height:36px;border-radius:999px;padding:0 16px}
.tk-btn.primary{background:linear-gradient(135deg,#5b78ff,#6b4cf0);
  box-shadow:0 10px 24px -8px rgba(79,110,247,.55)}

/* ---- Sheets ---- */
.tk-sheet{border-radius:32px;background:var(--tkr-card);
  box-shadow:0 30px 70px -20px rgba(28,35,51,.4)}

/* The dark rail only makes sense with room to breathe; below this the core
   single-column layout wins and the strip collapses back to the light skin.
   These are viewport queries, not container queries: .tk-root is itself the
   container (container-type:inline-size), so a @container rule on it can
   never match its own width. */
@media (max-width:1100px){
  .tk-root{padding:0;gap:0}
  .tk-rail{background:var(--tkr-card);border-radius:0;box-shadow:none;color:var(--tkr-ink);
    width:var(--tk7-rail-w,228px)}
  .tk-rail .tk-railTitle,.tk-rail .tk-eyebrow,.tk-rail .tk-roomTabName{color:var(--tkr-ink)}
  .tk-rail .tk-roomTabSub,.tk-rail .tk-railMeta{color:var(--tkr-muted)}
  .tk-railSearch{background:var(--tkr-bg);border-color:var(--tkr-line)}
  .tk-railSearch input,.tk-railInput{color:var(--tkr-ink)}
  .tk-rail .tk-roomTab[aria-current="true"]{background:var(--tkr-bg);
    border-color:rgba(79,110,247,.28);box-shadow:none}
  .tk-main{border-radius:0;background:var(--tkr-card);backdrop-filter:none}
  .tk-context{border-left:0;padding:12px}
  .tk-feed{grid-template-columns:minmax(0,1fr)}
  .tk-context{width:auto}
}

/* ====================================================================
   tkr4-* — content, motion and data-viz pass.
   1. Flight: impact ring so arrival reads as a hit.
   2. Thinking cloud: was a 238x106 blob that squeezed the reasoning into
      a 62px scroller, so the thought looked like a single garbled line.
   3. Tool scene: same pop-in language, calmer idle.
   4. Message body: the density that made long replies tiring to read.
   5. Rail footer cards: borders had blended into the background.
   6. Overview metrics: rings and bars instead of bare text rows.
   ==================================================================== */

/* ---- 1. Flight impact (ring starts on contact) ---- */
.tk-flightImpact{fill:none;stroke:var(--tkr-accent);stroke-width:2;opacity:0;
  transform-box:fill-box;transform-origin:center}
@keyframes tkr4-impact{0%{opacity:.9;transform:scale(.4)}
  100%{opacity:0;transform:scale(3.4)}}
/* Start the ring only when the plane actually touches the avatar. A ring that
   runs on mount has already faded by landing time. */
.tk-flightSvg[data-arrived="true"] .tk-flightImpact{animation:tkr4-impact .52s var(--tkr2-ease) both}

/* ---- 2. Thinking cloud: readable reasoning, not a squashed blob ---- */
.tk-thinkCloud{width:320px;max-width:min(60vw,420px);max-height:190px;padding:12px 14px 13px;
  gap:6px;border-radius:20px;border:1px solid rgba(79,110,247,.22);
  background:var(--tkr-card);box-shadow:0 14px 34px -12px rgba(79,110,247,.28);
  transform-origin:0 82%;
  animation:tkr4-cloudIn .34s var(--tkr2-spring) both}
@keyframes tkr4-cloudIn{0%{opacity:0;transform:translate(-8px,10px) scale(.72)}
  100%{opacity:1;transform:none}}
.tk-thinkCloud.is-idle{min-width:78px;min-height:50px}
.tk-thinkTail{border-color:rgba(79,110,247,.22)}
.tk-thinkHead{font-size:10px;letter-spacing:.06em;color:var(--tkr-muted);gap:5px}
.tk-thinkHead .tk-icon{width:11px;height:11px;color:var(--tkr-accent)}
.tk-thinkScroll{max-height:140px;font-size:12.5px;line-height:20px;color:var(--tkr-ink);
  padding-right:6px}
.tk-thinkDots i{width:5px;height:5px;background:var(--tkr-accent)}

/* ---- 3. Tool scene: same entrance, softer idle ---- */
.tk-toolScene{animation:tkr4-cloudIn .3s var(--tkr2-spring) both}
.tk-toolSvg{width:168px;height:60px;border-radius:14px;background:var(--tkr-card);
  border:1px solid rgba(79,110,247,.2);box-shadow:0 12px 28px -12px rgba(79,110,247,.3)}
.tk-toolMonitor{animation-duration:2.8s}
.tk-toolKeys{animation-duration:.7s}
.tk-toolHammer{animation-duration:.8s}
.tk-toolSaw{animation-duration:.9s}
.tk-toolCoins .tk-toolCoin{animation-duration:1.5s}

/* ---- 4. Message body: readable long replies ---- */
.tk-bubbleBot{font-size:14.5px;line-height:25px}
.tk-mdP{margin:0 0 12px}
.tk-mdP:last-child{margin-bottom:0}
.tk-mdList{margin:0 0 12px;padding-left:22px}
.tk-mdList li{margin:5px 0;line-height:25px}
.tk-mdList:last-child{margin-bottom:0}
.tk-mdH{margin:16px 0 8px;font-size:15px;line-height:23px;font-weight:650}
.tk-mdH:first-child{margin-top:0}
.tk-mdQuote{margin:0 0 12px;padding:2px 0 2px 14px;
  border-left:3px solid rgba(79,110,247,.28);color:var(--tkr-muted)}
.tk-mdTable{margin:2px 0}
.tk-mdTable th,.tk-mdTable td{padding:10px 14px;line-height:22px}
.tk-inlineCode{padding:1px 5px;border-radius:6px;background:rgba(79,110,247,.08);
  color:var(--tkr-accent);font-size:.92em}
.tk-codeBlock{margin:12px 0}
.tk-codePre{font-size:12.5px;line-height:21px;padding:12px 14px}
.tk2-codeLine{line-height:21px}
.tk-mdTasks li{margin:6px 0;line-height:25px}
.tk-link{color:var(--tkr-accent);text-decoration-thickness:1px;text-underline-offset:2px}
.tk-bubbleBot > *:first-child{margin-top:0}
.tk-bubbleBot > *:last-child{margin-bottom:0}

/* ---- 5. Rail footer: readable rows with a visible edge ---- */
/* These rows had no border at all and sat on the panel, so they read as loose
   text. Give them a hairline and a soft fill — enough to separate them from
   the rail without stacking three grey blocks. */
.tk-railFoot{gap:2px;padding:10px 12px 14px;border-top:1px solid rgba(28,35,51,.09)}
.tk-railAction{height:38px;padding:0 12px;border-radius:var(--tkr-r-sm);
  background:transparent;border:1px solid transparent;box-shadow:none;
  font-size:12.5px;font-weight:550;color:var(--tkr-muted);
  transition:background .18s var(--tkr2-ease),color .18s var(--tkr2-ease),
    border-color .18s var(--tkr2-ease),transform .18s var(--tkr2-spring),
    box-shadow .18s var(--tkr2-ease)}
@media (hover:hover){
  .tk-railAction:hover{background:#fff;color:var(--tkr-ink);
    border-color:rgba(79,110,247,.3);transform:translateX(3px);
    box-shadow:0 1px 2px rgba(28,35,51,.06),0 10px 24px -10px rgba(79,110,247,.26)}
}
.tk-railAction:active{transform:scale(.98)}
.tk-railAction .tk-icon{width:15px;height:15px;color:var(--tkr-accent)}

/* ---- 6. Overview metrics: rings and bars ---- */
/* The overview grid is four bare number/label pairs. Turn each into a tile
   with a progress ring beside the number, and give the room list a coloured
   spine so the rows can be scanned at a glance. */
.tk-superOverview{gap:10px}
/* The core styles these tiles with a tight padding, so the ring gutter has to
   be restated with enough specificity to win. */
.tk-context .tk-superOverview > *,.tk-superOverview > *{position:relative;display:flex;
  flex-direction:column;justify-content:center;
  padding:13px 14px 13px 56px;border-radius:var(--tkr3-r-row);
  background:var(--tkr-bg);border:1px solid rgba(28,35,51,.08);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.7);
  transition:transform .2s var(--tkr2-ease),background .2s var(--tkr2-ease),
    box-shadow .2s var(--tkr2-ease),border-color .2s var(--tkr2-ease)}
@media (hover:hover){
  .tk-superOverview > *:hover{transform:translateY(-2px);background:#fff;
    border-color:rgba(79,110,247,.3);
    box-shadow:0 1px 2px rgba(28,35,51,.06),0 10px 24px -10px rgba(79,110,247,.26)}
}
/* Ring sits in its own left gutter so it never overlaps the value. */
.tk-superOverview > *::before{content:"";position:absolute;left:14px;top:50%;
  width:30px;height:30px;margin-top:-15px;border-radius:50%;
  background:conic-gradient(var(--tkr-accent) calc(var(--tkr4-pct,40) * 1%),rgba(79,110,247,.14) 0);
  -webkit-mask:radial-gradient(circle,transparent 9px,#000 9.5px);
  mask:radial-gradient(circle,transparent 9px,#000 9.5px)}
.tk-superOverview > *::after{content:"";position:absolute;left:26px;top:50%;
  width:6px;height:6px;margin-top:-3px;border-radius:50%;background:var(--tkr-accent)}
.tk-superOverview > *:nth-child(2){--tkr4-pct:72}
.tk-superOverview > *:nth-child(2)::before{
  background:conic-gradient(var(--tkr-mint) calc(var(--tkr4-pct) * 1%),rgba(18,183,106,.14) 0)}
.tk-superOverview > *:nth-child(2)::after{background:var(--tkr-mint)}
.tk-superOverview > *:nth-child(3){--tkr4-pct:26}
.tk-superOverview > *:nth-child(3)::before{
  background:conic-gradient(var(--tkr-amber) calc(var(--tkr4-pct) * 1%),rgba(247,144,9,.14) 0)}
.tk-superOverview > *:nth-child(3)::after{background:var(--tkr-amber)}
.tk-superOverview > *:nth-child(4){--tkr4-pct:58}
.tk-superOverview > *:nth-child(4)::before{
  background:conic-gradient(var(--tkr-sky) calc(var(--tkr4-pct) * 1%),rgba(11,165,236,.14) 0)}
.tk-superOverview > *:nth-child(4)::after{background:var(--tkr-sky)}
/* Value / label inside each tile: keep them stacked and left-aligned so the
   ring, the number and the caption each get their own space. */
.tk-superOverview > * > *{display:block;min-width:0}
.tk-superOverview > * > *:first-child{font-size:22px;line-height:27px;font-weight:700;
  letter-spacing:-.03em;color:var(--tkr-ink);font-variant-numeric:tabular-nums;
  white-space:nowrap}
.tk-superOverview > * > *:last-child{font-size:11px;line-height:15px;color:var(--tkr-muted);
  margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* Room list: each row gets a bar showing its share of the busiest room. */
.tk-superRoom{position:relative;overflow:hidden}
.tk-superRoom::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;
  background:var(--tkr-accent);opacity:.55}
.tk-superRoom:nth-child(odd)::before{background:var(--tkr-mint)}
.tk-superRoom:nth-child(3n)::before{background:var(--tkr-amber)}
.tk-superRoomText{min-width:0}
.tk-superRoomName{font-size:12.5px;font-weight:600}
.tk-superRoomMeta{font-size:11px;color:var(--tkr-faint)}

/* Work-order card: its two counters become chips. */
.tk2-liveMeta{gap:8px;flex-wrap:wrap}
.tk2-liveMeta > *{padding:4px 10px;border-radius:999px;background:var(--tkr-bg);
  border:1px solid var(--tkr-line-soft);font-size:11.5px;color:var(--tkr-muted)}
.tk-cardHint{font-size:12px;color:var(--tkr-faint);margin-top:2px}

/* ---- Phone / narrow: keep the data-viz, drop the width it needs ---- */
@media (max-width:900px){
  /* The top bar's fixed height was tuned for one row; on a phone its children
     wrap, so the segmented control overflowed the bar and overlapped the body.
     Let the bar size to its content. */
  .tk-top{height:auto;min-height:56px;padding:8px 12px;flex-wrap:wrap;row-gap:8px}
  .tk-topViews{order:3;flex:1 1 100%}
  .tk-thinkCloud{width:260px;max-width:74vw;max-height:150px}
  .tk-thinkScroll{max-height:104px;font-size:12px;line-height:19px}
  .tk-toolSvg{width:140px;height:50px}
  .tk-superOverview > *{padding:12px 14px 12px 50px}
  .tk-superOverview > *::before{width:26px;height:26px;margin-top:-13px;left:13px}
  .tk-superOverview > *::after{left:24px}
  .tk-superOverview > * > *:first-child{font-size:21px;line-height:26px}
  .tk-bubbleBot{font-size:13.5px;line-height:23px}
  .tk-mdList li{line-height:23px}
  .tk-convo{gap:18px;padding:0 14px}
  .tk-composerCard{margin:0 12px 12px}
}
@media (max-width:520px){
  .tk-thinkCloud{width:auto;max-width:calc(100vw - 76px)}
  .tk-railAction{height:36px}
  .tk-mdTable th,.tk-mdTable td{padding:8px 10px}
}

/* ====================================================================
   tkr6-* — depth pass. Every surface was landing within about 1% luminance
   of its neighbour (a translucent white panel over a pale wash, a 4% blue
   tint over that, white cards, a transparent transcript), so the whole
   window read as one flat white sheet. Give each layer its own value
   step: tinted page, light panel, white transcript, grey metric column,
   white cards — and drop the scrollbars inside the metric column.
   ==================================================================== */
.tk-root{
  --tkr6-page:#e4e9f5;
  --tkr6-panel:#f6f7fb;
  --tkr6-column:#eaeef6;
  --tkr6-card:#ffffff;
  --tkr6-rail:#fbfcfe;
  background:
    radial-gradient(1100px 700px at 4% -8%,rgba(79,110,247,.16),transparent 58%),
    radial-gradient(900px 620px at 98% 0%,rgba(124,92,252,.13),transparent 60%),
    radial-gradient(1000px 700px at 78% 108%,rgba(11,165,236,.13),transparent 58%),
    var(--tkr6-page);
}
@media (prefers-color-scheme:dark){
  .tk-root{--tkr6-page:var(--tkr-bg);--tkr6-panel:var(--tkr-card);
    --tkr6-column:var(--tkr-bg);--tkr6-card:var(--tkr-card);
    --tkr6-rail:var(--tkr-card)}
}

/* Rail: brightest of the three columns, so the room list reads first. */
.tk-rail{background:var(--tkr6-rail);border:1px solid rgba(28,35,51,.08);
  box-shadow:0 1px 2px rgba(28,35,51,.05),0 20px 44px -20px rgba(28,35,51,.2)}

/* Main panel: a light container, not a white sheet. */
.tk-main{background:var(--tkr6-panel);border:1px solid rgba(28,35,51,.08);
  box-shadow:0 1px 2px rgba(28,35,51,.05),0 24px 52px -22px rgba(28,35,51,.24)}

/* The transcript is the white focal surface. */
.tk-feedMain{background:var(--tkr6-card)}
.tk-convo{background:var(--tkr6-card)}

/* Metric column: one clear step darker than the transcript. */
.tk-context{background:var(--tkr6-column);border-left:1px solid rgba(28,35,51,.08)}
.tk-context .tk-card{background:var(--tkr6-card);border:1px solid rgba(28,35,51,.1);
  box-shadow:0 1px 2px rgba(28,35,51,.06),0 8px 22px -12px rgba(28,35,51,.2)}
.tk-context .tk-card:hover{border-color:rgba(79,110,247,.32);
  box-shadow:0 2px 4px rgba(28,35,51,.07),0 16px 34px -14px rgba(79,110,247,.28)}

/* Top bar and member strip sit on the panel, so they need their own edge. */
.tk-top{border-bottom:1px solid rgba(28,35,51,.07)}
.tk-members{border-bottom:1px solid rgba(28,35,51,.07)}

/* ---- No scrollbars in the metric column ---- */
/* The column scrolls, but a persistent track is visual noise beside the
   cards. Keep wheel/touch scrolling; hide the bar. */
.tk-contextScroll,.tk-context .tk-card{
  scrollbar-width:none;-ms-overflow-style:none}
.tk-contextScroll::-webkit-scrollbar,
.tk-context .tk-card::-webkit-scrollbar{display:none;width:0;height:0}

/* Tiles keep a hairline so the four metrics stay countable. */
.tk-context .tk-superOverview > *,.tk-superOverview > *{
  background:var(--tkr6-column);border:1px solid rgba(28,35,51,.09)}
@media (hover:hover){
  .tk-superOverview > *:hover{background:#fff}
}
/* Approval: a bot's request sits in the transcript where it asked. */
.tk-approval{align-self:stretch;display:flex;flex-direction:column;gap:7px;margin:2px 0;padding:11px 13px;border-radius:14px;
  border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 34%,var(--dsw-alias-border-l2));
  background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 6%,var(--dsw-alias-bg-layer-1))}
.tk-approval.is-approved,.tk-approval.is-expired,.tk-approval.is-gone{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.tk-approval.is-denied{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 30%,var(--dsw-alias-border-l2));
  background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 5%,var(--dsw-alias-bg-layer-1))}
.tk-approvalHead{display:flex;align-items:center;gap:8px;min-width:0}
.tk-approvalWho{font-weight:600;font-size:12.5px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-approvalKind{font-size:10.5px;padding:1px 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.tk-approvalState{margin-left:auto;font-size:11px;font-weight:600;padding:2px 9px;border-radius:999px;white-space:nowrap}
.tk-approval.is-pending .tk-approvalState{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 14%,transparent)}
.tk-approval.is-approved .tk-approvalState{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 13%,transparent)}
.tk-approval.is-denied .tk-approvalState{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.tk-approval.is-expired .tk-approvalState,.tk-approval.is-gone .tk-approvalState{color:var(--dsw-alias-label-tertiary);background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 12%,transparent)}
.tk-approvalTime{font-size:10.5px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.tk-approvalTitle{font-size:13.5px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.tk-approvalCode{margin:0;max-height:150px;overflow:auto;padding:8px 10px;border-radius:9px;background:var(--dsw-alias-bg-layer-2);
  font-size:11.5px;white-space:pre-wrap;overflow-wrap:anywhere}
.tk-approvalPath{font-family:var(--ds-font-family-code);font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.tk-approvalDetail{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto}
.tk-approvalActions{display:flex;gap:8px;flex-wrap:wrap;margin-top:2px}
.tk-approvalBtn{appearance:none;font:inherit;font-size:12px;font-weight:600;padding:6px 14px;border-radius:999px;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.tk-approvalBtn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tk-approvalBtn:disabled{opacity:.55;cursor:default}
.tk-approvalBtn.is-ok{border-color:transparent;background:var(--dsw-alias-state-success-primary);color:#fff}
.tk-approvalBtn.is-ok:hover{background:var(--dsw-alias-state-success-primary)}
.tk-approvalBtn.is-no{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);color:var(--dsw-alias-state-error-primary)}
.tk-approvalError{font-size:12px;color:var(--dsw-alias-state-error-primary);margin-top:2px}
.tk-approvalBadge{flex:none;font-size:10px;font-weight:600;padding:1px 7px;border-radius:999px;white-space:nowrap;
  color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 15%,transparent)}
`

    /** Only plain objects with an ok boolean cross into the UI. */
    function checked(j) {
      if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('bad response shape')
      if (typeof j.ok !== 'boolean') throw new Error('bad response shape')
      return j
    }
    async function getJSON(url) {
      const r = await fetch(url)
      return parseResponse(r)
    }
    async function postJSON(url, body) {
      const headers={'content-type':'application/json'}
      if (url===API+'/send') headers['x-teamkit-send-id']=body.sendId
      const r = await fetch(url, { method:'POST',headers,body:JSON.stringify(body) })
      return parseResponse(r)
    }
    async function parseResponse(r){
      if(r.status===401||r.status===403)throw Error('登录已过期或没有访问权限，请重新登录 DSH')
      if(r.status===413)throw Error('请求过大，请减少附件或缩短内容')
      let result
      try{result=await r.json()}catch{throw Error('服务暂时不可用（HTTP '+r.status+'），请稍后重试')}
      return checked(result)
    }

    const PATHS = {
      users: ['M6 7.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z', 'M2.2 13.2c0-2.1 1.7-3.4 3.8-3.4s3.8 1.3 3.8 3.4', 'M10.6 6.9a1.8 1.8 0 1 0 0-3.6', 'M11.3 9.9c1.5.2 2.5 1.3 2.5 3.3'],
      plus: ['M8 3.2v9.6', 'M3.2 8h9.6'],
      refresh: ['M12.8 6.6A5 5 0 1 0 13 9.4', 'M12.9 3.2v3.5h-3.4'],
      trash: ['M2.8 4.8h10.4', 'M6.2 4.8V3.2h3.6v1.6', 'M4.6 4.8l.6 8h5.6l.6-8', 'M6.8 7v3.4', 'M9.2 7v3.4'],
      send: ['M2.6 8h9.8', 'M8.6 4.2 12.4 8l-3.8 3.8'],
      check: ['M3.2 8.6l3.1 3 6.5-7'],
      circle: ['M8 2.6a5.4 5.4 0 1 0 0 10.8 5.4 5.4 0 0 0 0-10.8Z'],
      alert: ['M8 2.8a5.2 5.2 0 1 0 0 10.4A5.2 5.2 0 0 0 8 2.8Z', 'M8 5.2v3.2', 'M8 10.6h.01'],
      board: ['M2.8 4.4h10.4', 'M2.8 8h10.4', 'M2.8 11.6h6.4'],
      close: ['M4.2 4.2l7.6 7.6', 'M11.8 4.2l-7.6 7.6'],
      spark: ['M8 1.8l1.7 4.3L14 7.8l-4.3 1.7L8 13.8 6.3 9.5 2 7.8l4.3-1.7L8 1.8Z'],
      search: ['M7.1 12.3a5.2 5.2 0 1 0 0-10.4 5.2 5.2 0 0 0 0 10.4Z', 'M11 11l3 3'],
      down: ['M8 3.4v9.2', 'M4.2 8.8 8 12.6l3.8-3.8'],
      up: ['M8 12.6V3.4', 'M4.2 7.2 8 3.4l3.8 3.8'],
      chevronLeft: ['M9.8 3.8 5.6 8l4.2 4.2'],
      chevronRight: ['M6.2 3.8 10.4 8l-4.2 4.2'],
      edit: ['M3.2 12.8l.6-2.9 7.2-7.2 2.3 2.3-7.2 7.2-2.9.6Z', 'M9.9 3.9l2.2 2.2'],
      copy: ['M5.8 5.8V3.6c0-.5.4-.9.9-.9h6c.5 0 .9.4.9.9v6c0 .5-.4.9-.9.9h-2.2', 'M3.3 5.8h6c.5 0 .9.4.9.9v6c0 .5-.4.9-.9.9h-6a.9.9 0 0 1-.9-.9v-6c0-.5.4-.9.9-.9Z'],
      link: ['M6.4 9.6l3.2-3.2', 'M7.1 5.2 8.7 3.6a2.2 2.2 0 0 1 3.1 3.1l-1.6 1.6', 'M8.9 10.8l-1.6 1.6a2.2 2.2 0 0 1-3.1-3.1l1.6-1.6'],
      download: ['M8 3v7.1', 'M4.7 7 8 10.3 11.3 7', 'M3.2 12.8h9.6'],
      compact: ['M3 5.2h10', 'M3 10.8h10'],
      menu: ['M2.6 4.4h10.8', 'M2.6 8h10.8', 'M2.6 11.6h10.8'],
      panelRight: ['M2.6 3.4h10.8v9.2H2.6Z', 'M9.8 3.4v9.2'],
      route: ['M4 3.2v3.1c0 1.2.9 2.1 2.1 2.1h3.8', 'M8.7 6.4 11 8.4 8.7 10.4', 'M4 12.8V9.6', 'M2.8 3.2h2.4', 'M2.8 12.8h2.4'],
      history: ['M2.8 8a5.2 5.2 0 1 0 1.6-3.8', 'M2.7 2.9v3.2h3.2', 'M8 4.8V8l2.2 1.4'],
      book: ['M3 3.2h4.2c.6 0 1 .4 1 1v8.6c0-.5-.4-.9-.9-.9H3V3.2Z', 'M13 3.2H8.8c-.6 0-1 .4-1 1v8.6c0-.5.4-.9.9-.9H13V3.2Z'],
      info: ['M8 2.7a5.3 5.3 0 1 0 0 10.6A5.3 5.3 0 0 0 8 2.7Z', 'M8 7.2v3.4', 'M8 5.2h.01'],
      user: ['M8 8a2.4 2.4 0 1 0 0-4.8A2.4 2.4 0 0 0 8 8Z', 'M3.3 13.2c.2-2.2 2-3.6 4.7-3.6s4.5 1.4 4.7 3.6'],
      tag: ['M3 3.5h4.2L13 9.3l-3.7 3.7L3.5 7.2V3.5Z', 'M5.5 5.6h.01'],
      keyboard: ['M2.5 5.2h11a1 1 0 0 1 1 1v4.6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V6.2a1 1 0 0 1 1-1Z',
        'M4 7.4h.01', 'M6 7.4h.01', 'M8 7.4h.01', 'M10 7.4h.01', 'M12 7.4h.01', 'M4.8 9.8h6.4'],
      gauge: ['M8 13.2a5.2 5.2 0 1 1 0-10.4 5.2 5.2 0 0 1 0 10.4Z', 'M8 9.6 10.8 6.4', 'M8 9.6h.01'],
      clock: ['M8 2.6a5.4 5.4 0 1 0 0 10.8 5.4 5.4 0 0 0 0-10.8Z', 'M8 5.2V8l2 1.4'],
      gear: ['M8 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4Z', 'M13.2 9.2l-1.1-.7.1-1-.1-1 1.1-.7-1.3-2.2-1.3.5-.9-.6-.2-1.4H6.5l-.2 1.4-.9.6-1.3-.5L2.8 5.8l1.1.7-.1 1 .1 1-1.1.7 1.3 2.2 1.3-.5.9.6.2 1.4h3l.2-1.4.9-.6 1.3.5 1.3-2.2Z'],
      layers: ['M8 2.2 13 5 8 7.8 3 5l5-2.8Z', 'M3 8.2 8 11l5-2.8', 'M3 11.2 8 14l5-2.8'],
      pin: ['M9.8 2.6l3.6 3.6', 'M8.6 3.8 12.2 7.4', 'M10.4 7.6 6.2 11.8', 'M6.2 11.8 3 13l1.2-3.2 2.4-2.2', 'M4.6 11.4 2.4 13.6'],
      bell: ['M8 2.6a3.2 3.2 0 0 0-3.2 3.2v2.5L3.6 11h8.8l-1.2-2.7V5.8A3.2 3.2 0 0 0 8 2.6Z', 'M6.6 12.4a1.4 1.4 0 0 0 2.8 0'],
      mic: ['M8 2.4a2.2 2.2 0 0 1 2.2 2.2v3.2a2.2 2.2 0 0 1-4.4 0V4.6A2.2 2.2 0 0 1 8 2.4Z', 'M4.8 7.4a3.2 3.2 0 0 0 6.4 0', 'M8 10.6v2.4', 'M6.2 13h3.6'],
      bolt: ['M8.8 1.8 3.6 9h3.4l-.8 5.2L11.4 7H8l.8-5.2Z'],
      filter: ['M2.6 3.4h10.8', 'M4.6 8h6.8', 'M6.6 12.6h2.8'],
      maximize: ['M3 6V3h3', 'M13 6V3h-3', 'M3 10v3h3', 'M13 10v3h-3'],
      minimize: ['M3 3h3', 'M10 3h3v3', 'M3 13h3v-3', 'M10 13h3v-3'],
      activity: ['M2.4 8h2.8l1.4-3.4L9.4 12l1.4-4H13.6'],
      star: ['M8 2.4l1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 11.1l-3.4 1.8.7-3.8L2.5 6.4l3.8-.5L8 2.4Z'],
      play: ['M5.2 3.2 12 8l-6.8 4.8V3.2Z'],
      pause: ['M5 3.2v9.6', 'M10.2 3.2v9.6'],
      checkCircle: ['M8 2.6a5.4 5.4 0 1 0 0 10.8 5.4 5.4 0 0 0 0-10.8Z', 'M5.6 8.2l1.7 1.7 3.2-3.6'],
      xCircle: ['M8 2.6a5.4 5.4 0 1 0 0 10.8 5.4 5.4 0 0 0 0-10.8Z', 'M5.9 5.9l4.2 4.2', 'M10.1 5.9l-4.2 4.2'],
      loader: ['M8 2.4v2.2', 'M8 11.4v2.2', 'M2.4 8h2.2', 'M11.4 8h2.2', 'M4.1 4.1l1.5 1.5', 'M10.4 10.4l1.5 1.5', 'M11.9 4.1l-1.5 1.5', 'M5.6 10.4l-1.5 1.5'],
      handoff: ['M2.6 5.2h5.6', 'M6.8 3.2 8.8 5.2 6.8 7.2', 'M13.4 10.8H7.8', 'M9.2 8.8 7.2 10.8l2 2'],
      task: ['M3 3.4h10v9.2H3V3.4Z', 'M5.2 6.2l1.2 1.2 2-2.2', 'M9.4 6.4h2.2', 'M5.2 10l1.2 1.2 2-2.2', 'M9.4 10.2h2.2'],
      emoji: ['M8 2.6a5.4 5.4 0 1 0 0 10.8 5.4 5.4 0 0 0 0-10.8Z', 'M5.9 6.6h.01', 'M10.1 6.6h.01', 'M5.4 9.4c.7 1 1.6 1.5 2.6 1.5s1.9-.5 2.6-1.5'],
      more: ['M3.2 8h.01', 'M8 8h.01', 'M12.8 8h.01'],
      chevronDown: ['M3.8 6.2 8 10.2l4.2-4'],
      arrowRight: ['M2.8 8h10', 'M9.2 4.4 12.8 8l-3.6 3.6'],
      terminal: ['M2.8 3.6h10.4v8.8H2.8V3.6Z', 'M5 6.4l1.8 1.6L5 9.6', 'M8.2 9.6h2.8'],
      brain: ['M6 3.2a2 2 0 0 0-2 2v.3a2 2 0 0 0-1 3.6 2 2 0 0 0 1.4 2.7A2 2 0 0 0 8 13V4.6a1.4 1.4 0 0 0-2-1.4Z', 'M10 3.2a2 2 0 0 1 2 2v.3a2 2 0 0 1 1 3.6 2 2 0 0 1-1.4 2.7A2 2 0 0 1 8 13'],
      shield: ['M8 2.2 12.8 4v3.4c0 3-2 5.2-4.8 6.4-2.8-1.2-4.8-3.4-4.8-6.4V4L8 2.2Z', 'M5.8 8l1.5 1.5L10.4 6.4'],
      chart: ['M2.8 12.8V3.2', 'M2.8 12.8h10.4', 'M5.4 10.6V7.8', 'M8 10.6V4.8', 'M10.6 10.6V6.6'],
      calendar: ['M3 4.6h10v8.8H3V4.6Z', 'M3 7.2h10', 'M5.4 2.8v2.4', 'M10.6 2.8v2.4'],
      paperclip: ['M11.6 6.3 6.9 11a2.3 2.3 0 0 1-3.3-3.3l5.1-5.1a1.6 1.6 0 0 1 2.3 2.3l-5.1 5.1a.8.8 0 0 1-1.2-1.1L9.5 4.2'],
      image: ['M2.6 3.6h10.8v8.8H2.6V3.6Z', 'M5.6 6.4a1 1 0 1 0 0-.1', 'M2.9 11.4 6.4 8l2 1.8 2.2-2.4 2.6 2.6'],
      file: ['M8.8 2.6H4.4v10.8h7.2V5.4L8.8 2.6Z', 'M8.8 2.6v2.8h2.8'],
      // `folder` and `llm` were missing from this table, and every unknown name
      // falls back to a bare circle: the workspace card and the model settings
      // header both showed an empty ring.
      folder: ['M2.2 4.4a1.2 1.2 0 0 1 1.2-1.2h3l1.6 2.1h4.6a1.2 1.2 0 0 1 1.2 1.2v5.9a1.4 1.4 0 0 1-1.4 1.4H3.6a1.4 1.4 0 0 1-1.4-1.4V4.4Z', 'M2.2 6.9h11.6'],
      llm: ['M5 5.6h6v4.8H5V5.6Z', 'M6.6 3.4v2.2', 'M9.4 3.4v2.2', 'M6.6 10.4v2.2', 'M9.4 10.4v2.2', 'M2.6 6.9H5', 'M2.6 9.1H5', 'M11 6.9h2.4', 'M11 9.1h2.4'],
    }

    // Inline vector art. No remote fonts, icon libraries or image requests.
    const glyphs={
      brand:'M5 7a6 6 0 0 1 6-5h2a8 8 0 0 1 8 8v3a8 8 0 0 1-8 8H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2',
      compose:'M12 5H6a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-5M9 15l1-4L18 3a2.1 2.1 0 1 1 3 3l-8 8-4 1z',
      dots:'M5 12h.1M12 12h.1M19 12h.1',
      arrow:'M12 20V4m-7 7 7-7 7 7',
      clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6.5V12l3.5 2',
      book:'M5 18V5a2 2 0 0 1 2-2h12v18H7a2.5 2.5 0 0 1 0-5h12M9 7h6m-6 4h3',
      history:'M3 10a9 9 0 1 1 1 7m-1-12v5h5m4-3v5l4 2',
      folder:'M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7zm0 2h18',
      moon:'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
      sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0',
      conversation:'M21 11.5a9 8.5 0 0 1-9 8.5 10 10 0 0 1-4-.8L3 21l1.5-5a8 8 0 0 1-1.5-4.5 9 8.5 0 0 1 18 0M8 10h8m-8 4h4',
      check:'M10 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M8 11l4 4 9-11',
      sparkle:'M11 4C10 11 9 12 3 13c6 1 7 2 8 8 1-6 2-7 8-8-6-1-7-2-8-9ZM19 2v5m-2.5-2.5h5',
      down:'m6 9 6 6 6-6',
      mic:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V6ZM5 11v1a7 7 0 1 0 14 0v-1m-7 8v3',
      find:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2.2 5.3 5.2 5.2',
      plus:'M5 12h14M12 5v14',
      close:'m6 6 12 12M6 18 18 6',
      side:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm4 0v16',
      paperclip:'m8 12 7-7a4 4 0 0 1 5.7 5.7l-9.3 9.2a6 6 0 0 1-8.5-8.5l9-9M7 13l8.5-8.4M7 13a2.1 2.1 0 0 0 3 3l8-8',
      menu:'M3 6h18M3 12h13M3 18h18'
    }
    function lineIcon(name,size=18) {
      return h('svg',{viewBox:'0 0 24 24',width:size,height:size,fill:'none',stroke:'currentColor',strokeWidth:name==='dots'?3.5:1.75,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:glyphs[name]}))
    }
    function roomPortrait(room, idx) {
      if(room.super||room.standalone)return orb(room.bots?.[0]?.name||room.name,null,room.id)
      const t=hashName(room.name)%5
      const paths=[
        'M12 2 22 9 12 22 2 9 12 2Zm0 0L8 9l4 13 4-13-4-7ZM2 9h20',
        'M16 4v8a6 6 0 1 1-12 0V4m0 4h12m0-4h2a3 3 0 0 1 0 6h-2M3 21h17',
        'm8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18',
        'm12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
        'M3 17V7l6-3 6 3 6-3v13l-6 3-6-3-6 3Zm6-13v13m6-10v13'
      ]
      return h('span',{className:'air-roomIcon tone-'+t},h('svg',{width:21,height:21,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeLinecap:'round',strokeLinejoin:'round',strokeWidth:1.8,'aria-hidden':true},h('path',{d:paths[t]})))
    }

    function icon(name, cls) {
      const paths = PATHS[name] || PATHS.circle
      return h('svg', {
        viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
        className: 'tk-icon' + (cls ? ' ' + cls : ''),
      }, paths.map((d) => h('path', { key: d, d })))
    }

    function hashName(name) {
      let x = 0
      for (const ch of String(name || '')) x = (x * 31 + ch.codePointAt(0)) >>> 0
      return x
    }
    function avatarStyle() {
      return { background: 'transparent' }
    }
    function initial(name) {
      return orb(name)
    }

    function hhmm(ts) {
      const d = new Date(Number(ts) || Date.now())
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
    }
    /** Relative time for the transcript; exact time stays in the tooltip. */
    function relTime(ts, now) {
      const t = Number(ts) || 0
      const d = Math.max(0, (Number(now) || Date.now()) - t)
      if (d < 60000) return '刚刚'
      if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前'
      if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前'
      if (d < 172800000) return '昨天 ' + hhmm(t)
      const dt = new Date(t)
      return (dt.getMonth() + 1) + '-' + String(dt.getDate()).padStart(2, '0') + ' ' + hhmm(t)
    }
    function absTime(ts) {
      const d = new Date(Number(ts) || Date.now())
      const pad = (n) => String(n).padStart(2, '0')
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
    }
    /** The `@query` being typed at the caret, or null. Labels may contain spaces. */
    function mentionQueryAt(text, caret) {
      const before = String(text || '').slice(0, Number.isFinite(caret) ? caret : String(text || '').length)
      const at = before.lastIndexOf('@')
      if (at < 0) return null
      if (at > 0 && !/[\s(（\[【,，。.!?;；:：]/.test(before.charAt(at - 1))) return null
      const query = before.slice(at + 1)
      if (query.includes('\n') || query.length > 32) return null
      return { start: at, query, caret: before.length }
    }
    /** Pick a bot mentioned in the text; the longest label wins so `SEO 策略` beats `SEO`. */
    const parseRecipients=(()=>{
// Mirrors lib/room-chat.js: a word character on either side of the @ means
// the @ belongs to something else (call@scout, 中文@scout看下).
const WORD_CHAR = /[\p{L}\p{N}\p{M}_]/u

function boundaryBefore(text, index) {
  if (index <= 0) return true
  return !WORD_CHAR.test(text.charAt(index - 1))
}

function boundaryAfter(text, index) {
  if (index >= text.length) return true
  return !WORD_CHAR.test(text.charAt(index))
}

function tokensFor(bot) {
  const out = []
  for (const raw of [bot && bot.label, bot && bot.name]) {
    const token = String(raw || '').trim()
    if (token) out.push(token)
  }
  return [...new Set(out)]
}

/**
 * Mark the character ranges that are code, not prose: fenced blocks, inline
 * code and Markdown link targets. A mention inside them is an example or a
 * snippet, never a handoff — a bot that quotes `@scout` in a code block must
 * not start a relay turn.
 */
function literalRanges(text) {
  const ranges = []
  for (const match of text.matchAll(/```[\s\S]*?(?:```|$)/g)) ranges.push([match.index, match.index + match[0].length])
  for (const match of text.matchAll(/`[^`\n]*`/g)) ranges.push([match.index, match.index + match[0].length])
  for (const match of text.matchAll(/\]\([^)\s]*\)/g)) ranges.push([match.index + 1, match.index + match[0].length])
  return ranges
}

function insideRanges(ranges, index) {
  for (const [start, end] of ranges) if (index >= start && index < end) return true
  return false
}

/**
 * Parse every recognized mention in one text.
 *
 * Returns names in textual order, de-duplicated. An ambiguous token shared by
 * two bots is ignored rather than guessed. `everyone` is true only when an
 * `@everyone` / `@all` token is not itself the exact name of a member.
 */
function parseMentions(text, bots) {
  const s = String(text || '')
  if (!s) return { names: [], everyone: false }
  const literal = literalRanges(s)
  const list = Array.isArray(bots) ? bots.filter(Boolean) : []
  const byToken = new Map()
  for (const bot of list) {
    for (const token of tokensFor(bot)) {
      const key = token.toLowerCase()
      if (!byToken.has(key)) byToken.set(key, new Set())
      byToken.get(key).add(String(bot.name || token))
    }
  }

  const hits = []
  const lower = s.toLowerCase()
  for (const [token, owners] of byToken) {
    if (owners.size !== 1) continue
    const needle = '@' + token
    let at = lower.indexOf(needle)
    while (at >= 0) {
      const end = at + needle.length
      if (boundaryBefore(s, at) && boundaryAfter(s, end) && !insideRanges(literal, at)) {
        hits.push({ start: at, end, names: [...owners] })
      }
      at = lower.indexOf(needle, at + 1)
    }
  }

  // `@everyone` / `@all` only count when no member owns that exact token at
  // the same position (a member called "All Hands" still wins by length).
  for (const token of ['everyone', 'all']) {
    if (byToken.has(token)) continue
    const needle = '@' + token
    let at = lower.indexOf(needle)
    while (at >= 0) {
      const end = at + needle.length
      if (boundaryBefore(s, at) && boundaryAfter(s, end) && !insideRanges(literal, at)) {
        hits.push({ start: at, end, names: [], everyone: true })
      }
      at = lower.indexOf(needle, at + 1)
    }
  }

  hits.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start))
  const names = []
  let everyone = false
  let lastEnd = -1
  for (const hit of hits) {
    if (hit.start < lastEnd) continue
    lastEnd = hit.end
    if (hit.everyone) everyone = true
    for (const name of hit.names) if (!names.includes(name)) names.push(name)
  }
  return { names, everyone }
}

/** Every active member name, in roster order. */

      return parseMentions
    })()
    function mentionedBot(bots,text){
      const hit=parseRecipients(text,bots)
      return hit.names.length ? hit.names.join(',') : hit.everyone?'__all__':''
    }
    /** Day separator label for a transcript row. */
    function dayLabel(ts, now) {
      const d = new Date(Number(ts) || Date.now())
      const n = new Date(Number(now) || Date.now())
      const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
      if (same(d, n)) return '今天'
      const y = new Date(n)
      y.setDate(y.getDate() - 1)
      if (same(d, y)) return '昨天'
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    }
    /** One-line quote preview, never the whole long message. */
    function quoteSnippet(text, max) {
      const flat = String(text || '').replace(/\s+/g, ' ').trim()
      const n = Number(max) || 160
      return flat.length > n ? flat.slice(0, n - 1) + '…' : flat
    }
    /** Clipboard is available on the panel's secure origins; no DOM command. */
    async function copyText(text) {
      try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) return false
        await navigator.clipboard.writeText(String(text == null ? '' : text))
        return true
      } catch { return false }
    }

    /** Case-insensitive match highlighter; returns React nodes for plain text. */
    function makeHighlighter(query) {
      const needle = String(query || '').trim().toLowerCase()
      if (!needle) return null
      return (text, key) => {
        const s = String(text)
        const lower = s.toLowerCase()
        const out = []
        let at = 0
        let idx = lower.indexOf(needle)
        while (idx >= 0) {
          if (idx > at) out.push(s.slice(at, idx))
          out.push(h('mark', { key: key + 'm' + idx, className: 'tk-mark' }, s.slice(idx, idx + needle.length)))
          at = idx + needle.length
          idx = lower.indexOf(needle, at)
        }
        if (at < s.length) out.push(s.slice(at))
        return out.length ? out : [s]
      }
    }

    /**
     * Small fuzzy score for the command palette: contiguous matches rank above
     * scattered subsequence matches, and prefix hits rank highest. -1 = no hit.
     * This lets "新任务" find "新建任务" without a dependency.
     */
    function fuzzyScore(text, query) {
      const s = String(text || '').toLowerCase()
      const n = String(query || '').trim().toLowerCase()
      if (!n) return 0
      const direct = s.indexOf(n)
      if (direct >= 0) return 1000 - direct * 2 - Math.max(0, s.length - n.length)
      let at = 0
      let score = 0
      let streak = 0
      for (const ch of n) {
        const hit = s.indexOf(ch, at)
        if (hit < 0) return -1
        score += streak * 6 + (hit === at ? 4 : 0)
        streak = hit === at ? streak + 1 : 0
        at = hit + 1
      }
      return score - Math.round(s.length * 0.2)
    }

    /** Highlight the palette query inside a command label, returning nodes. */
    function markNeedle(text, query) {
      const s = String(text == null ? '' : text)
      const needle = String(query || '').trim().toLowerCase()
      if (!needle) return s
      const lower = s.toLowerCase()
      const out = []
      let at = 0
      let idx = lower.indexOf(needle)
      if (idx >= 0) {
        while (idx >= 0) {
          if (idx > at) out.push(s.slice(at, idx))
          out.push(h('mark', { key: 'm' + idx, className: 'tk4-hitMark' }, s.slice(idx, idx + needle.length)))
          at = idx + needle.length
          idx = lower.indexOf(needle, at)
        }
        if (at < s.length) out.push(s.slice(at))
        return out.length ? out : s
      }
      // Subsequence hit (the palette's fuzzy filter): mark each matched char so
      // the reason an item ranked is visible, without pretending it is contiguous.
      for (const ch of needle) {
        const hit = lower.indexOf(ch, at)
        if (hit < 0) return s
        if (hit > at) out.push(s.slice(at, hit))
        out.push(h('mark', { key: 'm' + hit, className: 'tk4-hitMark' }, s.slice(hit, hit + 1)))
        at = hit + 1
      }
      if (at < s.length) out.push(s.slice(at))
      return out.length ? out : s
    }

    // Set by TeamPage: opening a local artifact path from a message. A module
    // hook keeps the markdown renderer signature unchanged across its 11 call
    // sites; the value is replaced on every render, never read across renders.
    let artifactOpener = null

    /** A deliberately small Markdown subset rendered as React nodes. */
    function mdInline(text, key, hl) {
      const s = String(text == null ? '' : text)
      const out = []
      // Web links, plus local artifact paths: the team protocol tells a bot to
      // write deliverables to files and post the path, so a path must open.
      // A bare relative target (报告.md, sub/notes.md) counts as a path too.
      const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\((?:<?)[^\s)<>]+(?:>?)\))/g
      let last = 0
      let n = 0
      const push = (t) => {
        if (!t) return
        const parts = hl ? hl(t, key + 'h' + (n++)) : [t]
        for (const p of parts) out.push(p)
      }
      for (const m of s.matchAll(re)) {
        if (m.index > last) push(s.slice(last, m.index))
        const tok = m[0]
        if (tok.startsWith('`')) {
          out.push(h('code', { key: key + 'c' + (n++), className: 'tk-inlineCode' }, tok.slice(1, -1)))
        } else if (tok.startsWith('**')) {
          out.push(h('strong', { key: key + 'b' + (n++) }, tok.slice(2, -2)))
        } else if (tok.startsWith('*')) {
          out.push(h('em', { key: key + 'e' + (n++) }, tok.slice(1, -1)))
        } else {
          const mm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
          if (mm) {
            const href = String(mm[2]).replace(/^<|>$/g, '')
            const isWeb = /^https?:\/\//i.test(href)
            // mailto: tel: and other schemes stay literal text; only scheme-
            // less targets (absolute /…, ./…, bare relative) are file paths.
            const isLocal = !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)
            if (isWeb) {
              out.push(h('a', {
                key: key + 'a' + (n++), className: 'tk-link', href,
                target: '_blank', rel: 'noreferrer noopener',
              }, mm[1], h('span', { className: 'tk4-ext', 'aria-hidden': 'true' }, '↗')))
            } else if (isLocal) {
              // A local deliverable: an in-panel pill. A file:// href is blocked
              // by the browser and would leave the panel anyway.
              out.push(h('button', {
                key: key + 'f' + (n++), type: 'button', className: 'tk2-artifact',
                title: href, 'data-path': href,
                onClick: e => {
                  if (typeof artifactOpener !== 'function') return
                  const sourceHost=e.currentTarget.closest('[data-source-id]')
                  const botHost=e.currentTarget.closest('[data-bot]')
                  artifactOpener(href,sourceHost?.dataset.sourceId,botHost?.dataset.bot||'')
                },
              }, h('span', { className: 'tk2-artifactIcon', 'aria-hidden': 'true' }, icon('file')), mm[1]))
            } else push(tok)
          } else push(tok)
        }
        last = m.index + tok.length
      }
      if (last < s.length) push(s.slice(last))
      return out
    }

    function CodeBlock({ text, lang }) {
      const [state, setState] = useState('')
      const [wrap, setWrap] = useState(false)
      const [nums, setNums] = useState(true)
      const copy = async () => {
        const ok = await copyText(text)
        setState(ok ? 'ok' : 'fail')
        setTimeout(() => setState(''), 1500)
      }
      const rows = String(text == null ? '' : text).split('\n')
      return h('div', { className: 'tk-codeBlock' },
        h('div', { className: 'tk-codeHead' },
          h('span', { className: 'tk-codeLang' }, lang || 'code'),
          h('button', {
            type: 'button', className: 'tk-actionBtn' + (wrap ? ' is-on' : ''), title: '切换自动换行',
            onClick: () => setWrap((v) => !v),
          }, '换行'),
          h('button', {
            type: 'button', className: 'tk-actionBtn' + (nums ? ' is-on' : ''), title: '切换行号',
            onClick: () => setNums((v) => !v),
          }, '行号'),
          h('button', { type: 'button', className: 'tk-actionBtn' + (state === 'ok' ? ' is-ok' : ''), onClick: copy, title: '复制代码' },
            state === 'ok' ? '已复制' : state === 'fail' ? '复制失败' : '复制')),
        h('pre', { className: 'tk-codePre' + (wrap ? ' is-wrap' : '') + (nums ? ' has-lines' : '') },
          rows.map((line, i) => h('span', { className: 'tk2-codeLine', key: i },
            nums ? h('i', { 'aria-hidden': 'true' }, String(i + 1)) : null,
            h('b', null, line || ' ')))),
      )
    }

    function mdBlocks(src, key, hl) {
      const lines = String(src == null ? '' : src).replace(/\r\n/g, '\n').split('\n')
      const out = []
      let i = 0
      let seq = 0
      const k = () => key + ':' + (seq++)
      const fence = (l) => /^```/.test(l)
      const bullet = (l) => /^\s*[-*+]\s+/.test(l)
      const taskLine = (l) => /^\s*[-*+]\s+\[[ xX]\]\s+/.test(l)
      const numbered = (l) => /^\s*\d+[.)]\s+/.test(l)
      const heading = (l) => /^(#{1,3})\s+/.test(l)
      const quoteLine = (l) => /^>\s?/.test(l)
      const tableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(l)
      const splitRow = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((x) => x.trim())
      while (i < lines.length) {
        const line = lines[i]
        if (!line.trim()) { i++; continue }
        if (fence(line)) {
          const lang = line.slice(3).trim()
          const body = []
          i++
          while (i < lines.length && !fence(lines[i])) { body.push(lines[i]); i++ }
          i++
          out.push(h(CodeBlock, { key: k(), text: body.join('\n'), lang }))
          continue
        }
        if (quoteLine(line)) {
          const quoted = []
          while (i < lines.length && quoteLine(lines[i])) { quoted.push(lines[i].replace(/^>\s?/, '')); i++ }
          out.push(h('blockquote', { key: k(), className: 'tk-mdQuote' },
            quoted.map((t, n) => h('p', { key: n, className: 'tk-mdP' }, mdInline(t, k() + 'q' + n, hl)))))
          continue
        }
        if (line.includes('|') && i + 1 < lines.length && tableSep(lines[i + 1])) {
          const head = splitRow(line)
          i += 2
          const rows = []
          while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
            rows.push(splitRow(lines[i]))
            i++
          }
          out.push(h('div', { key: k(), className: 'tk-mdTableWrap' },
            h('table', { className: 'tk-mdTable' },
              h('thead', null, h('tr', null, head.map((c, n) => h('th', { key: n }, mdInline(c, k() + 'th' + n, hl))))),
              h('tbody', null, rows.map((row, r) => h('tr', { key: r },
                head.map((_, c) => h('td', { key: c }, mdInline(row[c] || '', k() + 'td' + r + '-' + c, hl)))))))))
          continue
        }
        if (taskLine(line)) {
          const items = []
          while (i < lines.length && taskLine(lines[i])) {
            const mm = lines[i].match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/)
            items.push({ done: mm && mm[1].toLowerCase() === 'x', text: mm ? mm[2] : '' })
            i++
          }
          out.push(h('ul', { key: k(), className: 'tk-mdTasks' },
            items.map((it, n) => h('li', { key: n, 'data-done': it.done ? 'true' : 'false' },
              h('span', { className: 'tk2-taskBox', 'aria-hidden': 'true' }, it.done ? '✓' : ''),
              mdInline(it.text, k() + 'i' + n, hl)))))
          continue
        }
        if (heading(line)) {
          const hm = line.match(/^(#{1,3})\s+(.*)$/)
          out.push(h('div', { key: k(), className: 'tk-mdH', style: { fontSize: hm[1].length >= 3 ? '12.5px' : '13.5px' } }, mdInline(hm[2], k(), hl)))
          i++
          continue
        }
        if (bullet(line)) {
          const items = []
          while (i < lines.length && bullet(lines[i])) { items.push(lines[i].replace(/^\s*[-*+]\s+/, '')); i++ }
          out.push(h('ul', { key: k(), className: 'tk-mdList' },
            items.map((t, n) => h('li', { key: n }, mdInline(t, k() + 'i' + n, hl)))))
          continue
        }
        if (numbered(line)) {
          const items = []
          while (i < lines.length && numbered(lines[i])) { items.push(lines[i].replace(/^\s*\d+[.)]\s+/, '')); i++ }
          out.push(h('ol', { key: k(), className: 'tk-mdList' },
            items.map((t, n) => h('li', { key: n }, mdInline(t, k() + 'i' + n, hl)))))
          continue
        }
        const para = []
        // Stop before quote blocks and tables too: without these checks a
        // "> 引用" or a | table | right after a text line was absorbed into
        // the paragraph and rendered as literal characters.
        const tableAhead = (idx) => idx + 1 < lines.length && lines[idx].includes('|') && tableSep(lines[idx + 1])
        while (i < lines.length && lines[i].trim() && !fence(lines[i]) && !heading(lines[i]) && !bullet(lines[i])
          && !numbered(lines[i]) && !quoteLine(lines[i]) && !tableAhead(i)) {
          para.push(lines[i])
          i++
        }
        const kids = []
        para.forEach((t, n) => {
          if (n) kids.push(h('br', { key: 'br' + n }))
          kids.push(...mdInline(t, k() + 'l' + n, hl))
        })
        out.push(h('p', { key: k(), className: 'tk-mdP' }, kids))
      }
      return out.length ? out : [h('p', { key: k(), className: 'tk-mdP' }, '')]
    }

    function MessageActions({ text, onResend, onReply, onPin, pinned, onTask, onHandoff, onLink, onEdit }) {
      const [state, setState] = useState('')
      const copy = async () => {
        const ok = await copyText(text)
        setState(ok ? 'ok' : 'fail')
        setTimeout(() => setState(''), 1400)
      }
      const btn = (name, label, onClick, on) => h('button', {
        type: 'button', title: label, 'aria-label': label,
        className: on ? 'is-on' : undefined, onClick:()=>{setMore(false);onClick()},
      }, icon(name))
      const [more,setMore]=useState(false)
      const toolbar=useRef(null)
      useEffect(()=>{
        if(!more)return
        const dismiss=e=>{if(!toolbar.current?.closest('.tk-msg')?.contains(e.target))setMore(false)}
        document.addEventListener('pointerdown',dismiss,true)
        return ()=>document.removeEventListener('pointerdown',dismiss,true)
      },[more])
      return h('span', { ref:toolbar,className: 'tk2-msgToolbar'+(more?' expanded':''),onBlur:e=>{if(e.relatedTarget&&!e.currentTarget.closest('.tk-msg')?.contains(e.relatedTarget))setMore(false)},onKeyDown:e=>{if(e.key==='Escape')setMore(false)} },
        h('button',{type:'button',className:'air-moreMsg',title:'消息操作','aria-label':'消息操作','aria-expanded':more,onClick:()=>setMore(v=>!v)},lineIcon('dots',15)),

        h('button', {
          type: 'button', title: state === 'ok' ? '已复制' : (state === 'fail' ? '复制失败' : '复制原文'),
          'aria-label': '复制原文', onClick: copy,
        }, icon(state === 'ok' ? 'check' : (state === 'fail' ? 'alert' : 'copy'))),
        onLink ? btn('link', '复制这条消息的链接', onLink) : null,
        onEdit ? btn('edit', '编辑并重新发送（原消息保留）', onEdit) : null,
        onReply ? btn('arrowRight', '引用这条消息', onReply) : null,
        onResend ? btn('refresh', '再发一次', onResend) : null,
        onPin ? btn('pin', pinned ? '取消图钉' : '图钉这条消息', onPin, pinned) : null,
        onTask ? btn('task', '从这条消息建任务', onTask) : null,
        onHandoff ? btn('handoff', '转交给另一位成员', onHandoff) : null,
      )
    }

    function TargetPicker({ bots, lead, value, onChange, disabled, labelOf, canReview }) {
      const L = labelOf || ((x) => String(x || ''))
      const GLOBAL = '__all__'
      const nameOf = (v) => v==='__review__'?'并行会审':(v === GLOBAL ? '全局' : L(v))
      const [open, setOpen] = useState(false)
      const [q, setQ] = useState('')
      const wrap = useRef(null)
      useEffect(() => {
        if (!open) return undefined
        const onDoc = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false) }
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
        document.addEventListener('mousedown', onDoc)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDoc)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])
      useEffect(() => { if (!open) setQ('') }, [open])
      const pick = (name) => { onChange(name); setOpen(false) }
      const needle = q.trim().toLowerCase()
      const list = (bots || []).filter((b) => !needle || String(b.label || b.name).toLowerCase().includes(needle) || String(b.name).toLowerCase().includes(needle))
      return h('div', { className: 'tk-targetWrap', ref: wrap },
        h('button', {
          type: 'button', className: 'tk-targetBtn', disabled,
          'aria-haspopup': 'listbox', 'aria-expanded': open ? 'true' : 'false',
          'aria-label': '发送对象：' + (value ? nameOf(value) : '自动路由'),
          onClick: () => setOpen((v) => !v),
        },
          value==='__review__'?lineIcon('sparkle',16):value ? h('span', { className: 'tk-avatarSm', style: value === GLOBAL ? undefined : avatarStyle(value) }, value === GLOBAL ? icon('users') : initial(value)) : icon('spark'),
          h('span', null, value ? nameOf(value) : '自动路由'),
          h('span', { className: 'tk-caret', 'aria-hidden': 'true' }, '▼'),
        ),
        open ? h('div', { className: 'tk-targetMenu', role: 'listbox', 'aria-label': '发送对象' },
          (bots || []).length > 8 ? h('div', { className: 'tk2-field', style: { margin: '2px 2px 5px' } },
            lineIcon('find',17),
            h('input', {
              autoFocus: true, value: q, placeholder: '搜索成员', 'aria-label': '搜索成员',
              onChange: (e) => setQ(e.target.value),
            })) : null,
          h('button', {
            type: 'button', role: 'option', 'aria-selected': value === '' ? 'true' : 'false',
            className: 'tk-targetOpt', onClick: () => pick(''),
          }, icon('spark'), h('span', null, '自动路由'), h('span', { className: 'tk2-hint' }, '由路由器选择')),
          h('button', {
            type: 'button', role: 'option', 'aria-selected': value === GLOBAL ? 'true' : 'false',
            className: 'tk-targetOpt', onClick: () => pick(GLOBAL),
          }, icon('users'), h('span', null, '全局'),h('span',{className:'tk2-hint'},'分别回复')),
          canReview?h('button',{type:'button',role:'option','aria-selected':value==='__review__',className:'tk-targetOpt',onClick:()=>pick('__review__')},lineIcon('sparkle',16),h('span',null,'并行会审'),h('span',{className:'tk2-hint'},'主 Bot 汇总')):null,
          list.map((b) => h('button', {
            key: b.name, type: 'button', role: 'option',
            'aria-selected': value === b.name ? 'true' : 'false',
            className: 'tk-targetOpt', onClick: () => pick(b.name),
          },
            h('span', { className: 'tk-avatarSm', style: avatarStyle(b.name) }, initial(b.name)),
            h('span', null, L(b.name)),
            b.name === lead ? h('span', { className: 'tk-targetLead', title: '主 Bot' }, icon('star')) : null,
            b.agent === 'acp' ? h('span', { className: 'tk2-badge' }, 'ACP')
              : (b.agent === 'cli' ? h('span', { className: 'tk2-badge' }, 'CLI') : null),
          )),
        ) : null,
      )
    }

    const SEAMS = [
      ['llm', '模型'], ['subagents', '子 agent'], ['agentTeams', '任务板'],
      ['sessionController', '会话'], ['workspaceRegistry', '工作区'], ['acp', 'ACP'],
    ]
    const KANBAN = [
      ['pending', '待认领'], ['in_progress', '进行中'], ['completed', '已完成'],
    ]
    function statusLabel(s) {
      return s === 'completed' ? '已完成' : s === 'in_progress' ? '进行中' : s === 'pending' ? '待认领' : String(s || '')
    }
    /** Human-facing name for a slug inside one room. */
    function labelIn(roomObj, slug) {
      if (slug === 'lead') return '负责人'
      if (slug === 'atlas') return '总 Bot'
      const b = roomObj ? (roomObj.bots || []).find((x) => x.name === slug) : null
      return (b && b.label) ? b.label : String(slug || '')
    }

    /** Short model badge on a member card; blank means the room route. */
    function modelText(bot, defaultModel) {
      const model = String(bot && bot.model || '').trim()
      if (!model) {
        const defProvider = String(defaultModel && defaultModel.provider || '').trim()
        const defModel = String(defaultModel && defaultModel.model || '').trim()
        if (defProvider && defModel) return '全局 · ' + defProvider + ' / ' + defModel
        return '跟随房间模型'
      }
      const provider = String(bot && bot.provider || '').trim()
      return (provider ? provider + ' / ' : '') + model
    }

    /** Human label for a bound external preset, with the command as fallback. */
    function externalLabel(bot, key, presets, discovered, fallback) {
      const binding = bot && bot[key] ? bot[key] : {}
      const all = [...(Array.isArray(presets) ? presets : []), ...(Array.isArray(discovered) ? discovered : [])]
      const hit = all.find((p) => p.id === binding.preset && (p.protocol || 'acp') === (key === 'cli' ? 'cli' : 'acp'))
      if (hit && hit.label) return hit.label
      const command = String(binding.command || '').split(/[\\/]/).filter(Boolean).pop() || ''
      return command || fallback
    }

    function acpLabel(bot, presets, discovered) {
      return externalLabel(bot, 'acp', presets, discovered, '自定义 ACP')
    }

    function cliLabel(bot, presets, discovered) {
      return externalLabel(bot, 'cli', presets, discovered, '自定义 CLI')
    }

    /** Member card secondary line: native model route or external agent. */
    function agentText(bot, presets, discovered, defaultModel) {
      if (bot && bot.agent === 'acp') return 'ACP · ' + acpLabel(bot, presets, discovered)
      if (bot && bot.agent === 'cli') return 'CLI · ' + cliLabel(bot, presets, discovered)
      return modelText(bot, defaultModel)
    }

    /** Models listed for one provider, or every listed model when inheriting. */
    function modelOptions(models, provider) {
      const rows = models && Array.isArray(models.providers) ? models.providers : []
      if (provider) {
        const p = rows.find((x) => x.id === provider)
        return p && Array.isArray(p.models) ? p.models : []
      }
      return rows.flatMap((p) => (Array.isArray(p.models) ? p.models : []).map((m) => ({ ...m, provider: p.id })))
    }

    /** Stable DOM id for a datalist; the bot slug is already restricted. */
    function modelListId(key) {
      return 'tk-models-' + String(key || 'x').replace(/[^a-zA-Z0-9_-]/g, '-')
    }

    function yamlValue(value) {
      return String(value == null ? '' : value).replace(/\n/g, ' ').trim()
    }

    /** Compose the same Markdown+YAML shape the importer validates. */
    function templateFromBots(name, bots, modelMap) {
      const list = Array.isArray(bots) ? bots : []
      const lead = list[0] ? list[0].name : ''
      const pick = (b) => (modelMap && modelMap[b.name]) || b
      return [
        '---',
        'name: ' + name,
        'lead: ' + lead,
        'bots:',
        ...list.map((b) => {
          const route = pick(b)
          const lines = [
            '  - name: ' + b.name,
            '    label: ' + yamlValue(b.label || b.name),
            '    persona: ' + yamlValue(b.persona || ''),
          ]
          if (route.provider) lines.push('    provider: ' + yamlValue(route.provider))
          if (route.model) lines.push('    model: ' + yamlValue(route.model))
          return lines.join('\n')
        }),
        '---',
        '按成员分工协作；先给结论，不确定就标注不确定；删除、发布与凭据操作必须交人类确认。',
      ].join('\n')
    }
    /** Room names use the native slug grammar: lower-case, starts with a letter. */
    function slugRoomName(input) {
      let s = String(input || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '')
      if (!s) return ''
      if (!/^[a-z]/.test(s)) s = 'team-' + s
      return s.slice(0, 32).replace(/-+$/, '')
    }
    function suggestRoomName() {
      const d = new Date()
      const p = (n) => String(n).padStart(2, '0')
      return 'team-' + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds())
    }
    /** One-click starters shown in the import drawer. */
    const TEMPLATES = [
      {
        id: 'ops', name: '运维值班', sub: '值班协调 · 取证 · 复盘',
        text: `---
name: ops-desk
lead: chief
bots:
  - name: chief
    label: 值班协调
    persona: 你负责值班协调：拆解任务、分派给成员、用简洁中文给出结论。
  - name: scout
    label: 取证员
    persona: 你负责取证：查日志、读配置，只报告可验证的事实与命令输出。
  - name: scribe
    label: 复盘员
    persona: 你负责复盘：把处理过程整理成可执行的经验条目。
routines:
  - cron: "0 9 * * *"
    prompt: 汇总昨天的处理记录与未完成任务
playbooks:
  - name: 事件响应
    steps:
      - 确认告警与影响范围，记录时间线
      - 取证：日志、变更记录、最近部署
      - 给出处置与回滚方案，标注风险与停止条件
      - 删除、发布、凭据类操作先停下等人工确认
---
值班房间：先取证、再行动、最后复盘，所有结论附证据。`,
      },
      {
        id: 'research', name: '研究分析', sub: '研究负责人 · 资料 · 质疑',
        text: `---
name: research-lab
lead: lead-analyst
bots:
  - name: lead-analyst
    label: 研究负责人
    persona: 你负责研究设计：拆问题、定口径、汇总结论并标注不确定性。
  - name: collector
    label: 资料员
    persona: 你负责收集资料：优先一手来源，记录出处与日期。
  - name: critic
    label: 质疑者
    persona: 你负责质疑：找反例、检查口径与因果跳跃。
routines:
  - cron: "0 18 * * 1"
    prompt: 汇总本周研究进展与待验证假设
---
研究房间：结论必须能追溯到来源；不确定就写不确定。`,
      },
      {
        id: 'content', name: '内容编辑', sub: '责任编辑 · 写作 · 事实核查',
        text: `---
name: content-desk
lead: editor
bots:
  - name: editor
    label: 责任编辑
    persona: 你负责定选题与结构，统一口径，给出可发布的成稿。
  - name: writer
    label: 写作者
    persona: 你负责写作：按结构成文，语言简洁，不编造事实。
  - name: factcheck
    label: 事实核查员
    persona: 你负责核对事实与数字，逐条标注来源。
---
内容房间：先定结构再写，发布前必须事实核查。`,
      },
      {
        id: 'eng-team', name: '工程小队', sub: '技术负责人 · 后端 · 前端 · 测试',
        text: `---
name: eng-squad
lead: tech-lead
bots:
  - name: tech-lead
    label: 技术负责人
    persona: 你把产品意图拆成最小可交付计划：定 owner、接口、验证点与发布节奏；未验证不宣布完成。
  - name: backend
    label: 后端工程师
    persona: 你负责服务端接口、数据一致性与性能；改动附验证步骤与回滚点，不绕过测试。
  - name: frontend
    label: 前端工程师
    persona: 你负责页面结构、状态与交互；先保证可用、可访问与错误态，再谈动效。
  - name: qa
    label: 测试工程师
    persona: 你从用户路径设计用例，优先复现失败；报告含步骤、预期、实际与环境。
---
工程房间：先定最小闭环，再实现与验证；发布前列影响面与回滚。`,
      },
      {
        id: 'growth-desk', name: '增长小组', sub: '增长 · SEO 策略 · 关键词 · 技术 SEO',
        text: `---
name: growth-desk
lead: growth-lead
bots:
  - name: growth-lead
    label: 增长负责人
    persona: 你负责增长目标与实验组合；先算漏斗与单位经济，再按影响、信心、成本排序。
  - name: seo-strategist
    label: SEO 策略
    persona: 你把业务目标转成搜索路线图；先看受众、词群与竞品证据，不编造搜索量或排名。
  - name: keyword-research
    label: 关键词研究
    persona: 你按意图、主题与漏斗阶段整理关键词；区分观测数据与估算，标出缺失证据。
  - name: technical-seo
    label: 技术 SEO
    persona: 你查抓取、索引、渲染与内链；先要 crawl 或 Search Console 证据再下结论。
---
增长房间：先定指标与停止条件，再小流量验证；不刷量、不伪造热度。`,
      },
      {
        id: 'competitor-watch', name: '竞品观察', sub: '竞品研究 · 反方质询 · 情报简报',
        text: `---
name: competitor-watch
lead: competitor
bots:
  - name: competitor
    label: 竞品研究员
    persona: 你按功能、价格、渠道与弱点对比；先定义比较维度与证据日期，不凭印象下结论。
  - name: skeptic
    label: 反方质询
    persona: 你专门找论证漏洞与反例；对事不对人，给可检验的替代解释。
  - name: digest
    label: 情报简报
    persona: 你把长文压成结论、证据与待办；每条保留出处与日期。
---
竞品房间：只记录公开可核实的证据；事实、推断与建议分开写。`,
      },
      {
        id: 'video-desk', name: '视频再利用', sub: '脚本 · 剪辑 · 动效 · 品牌',
        text: `---
name: video-desk
lead: script
bots:
  - name: script
    label: 脚本与分镜
    persona: 你写口播与分镜；先定 hook、节奏与落点，事实与广告标识不混。
  - name: video-editor
    label: 视频剪辑
    persona: 你把长录制剪成平台成片；导出前检查安全区、音画同步与版权，不擅自发布。
  - name: motion
    label: 动效与字幕
    persona: 你做动效与字幕；尊重 reduced-motion，先保证信息可读再调节奏。
  - name: brand
    label: 品牌把关
    persona: 你守品牌语气与视觉边界；先确认使用场景与版权，不盗用他人素材。
---
视频房间：先定平台与画幅，再剪；发布前人工批准，不擅自代发。`,
      },
    ]

    function systemText(ev, labelOf) {
      const L = labelOf || ((x) => String(x || ''))
      const d = ev.detail || {}
      if(ev.kind?.startsWith('review-'))return reviewText(d,ev.kind)+' · '+(d.completed||0)+'/'+(d.total||0)+' 已返回'
      if(ev.kind==='archive')return '已归档本轮问答'
      if(ev.kind==='resume-unbound')return L(d.bot)+' 的会话未绑定到当前房间，请检查投递状态'
      if(ev.kind==='work-run')return L(d.bot)+' 结束本轮工作'
      if(ev.kind==='chain-start')return '已开始协作'
      if (ev.kind === 'stop-requested') return (d.reason==='redirect'?'已请求改派':'已请求停止')+' · '+(d.bot?L(d.bot):'全部成员')
      if (ev.kind === 'turn-stopped') return L(d.bot)+' 已停止'
      if (ev.kind === 'import') return '导入模板 · ' + (d.bots || 0) + ' 位成员'
      if (ev.kind === 'room-update') {
        return '房间设置已更新' + (d.title ? ' · ' + d.title : '')
          + (d.responder ? ' · ' + ({ auto: '智能路由', lead: '主 Bot', mentions: '仅 @', everyone: '全员' }[d.responder] || d.responder) : '')
          + (Number.isInteger(d.relayDepth) ? ' · 接力 ' + d.relayDepth + ' 跳' : '')
      }
      if (ev.kind === 'room-duplicate') return '复制房间 · ' + (d.name || '')
      if (ev.kind === 'remove') return '房间已移除'
      if (ev.kind === 'task-create') return '新建任务 · ' + (d.subject || d.id || '')
      if (ev.kind === 'task-sync-error') return '任务板同步失败 · ' + (d.error || '')
      if (ev.kind === 'task-update') {
        const st = d.status === 'completed' ? '已完成' : d.status === 'in_progress' ? '进行中' : d.status === 'pending' ? '待认领' : (d.status || '')
        return '任务 ' + (d.id || '') + ' · ' + st
      }
      if (ev.kind === 'routine') return '定时触发第 ' + ((Number(d.index) || 0) + 1) + ' 条例程'
      if (ev.kind === 'routine-error') return '例程失败 · ' + (d.error || '')
      if (ev.kind === 'resume-failed') return '续聊失败，已重建子 agent · ' + (d.error || '')
      if (ev.kind === 'send-failed') return '投递失败 · ' + L(d.bot || '?') + ' · ' + (d.error || '')
      if (ev.kind === 'send-paused') {
        return '任务已暂停，可继续 · ' + L(d.bot || '?') + ' · ' + (d.error || '')
          + (d.resumable ? '' : ' · 没有可复用的子会话，将继续时会新开会话')
      }
      if (ev.kind === 'resume-started') return '继续暂停任务 · ' + L(d.bot || '?')
      if (ev.kind === 'work-run') {
        const n = Array.isArray(d.steps) ? d.steps.length : 0
        return '运行记录 · ' + L(d.bot === '__route__' ? '路由' : d.bot) + ' · ' + fmtElapsed(d.elapsedMs) + ' · ' + n + ' 步'
      }
      if (ev.kind === 'hook') return 'Webhook 投递' + (d.route && d.route.name ? ' · ' + L(d.route.name) : '')
      if (ev.kind === 'bot-update') return '成员配置 · ' + L(d.bot || '?') + (d.model ? ' · ' + d.model : '')
      if (ev.kind === 'member-config') return '运行参数 · ' + L(d.bot || '?')
        + (d.contextWindow ? ' · ' + Math.round(Number(d.contextWindow) / 1000) + 'k 上下文' : '')
        + (d.maxOutputTokens ? ' · ' + Math.round(Number(d.maxOutputTokens) / 1000) + 'k 输出' : '')
      if (ev.kind === 'context-reset') {
        if (d.compacted) return '上下文已压缩 · 折叠 ' + Number(d.folded || 0) + ' 轮、保留 ' + Number(d.kept || 0) + ' 轮 · 新建会话 · ' + L(d.bot || '?')
        return '上下文达预算，已新建会话 · ' + L(d.bot || '?')
      }
      if (ev.kind === 'pin') return '图钉消息 · ' + L(d.bot || d.who || '?')
      if (ev.kind === 'unpin') return '取消图钉 · ' + L(d.bot || d.who || '?')
      if (ev.kind === 'member-add') return '新增成员 · ' + (d.label || L(d.name || '?'))
      if (ev.kind === 'basic-info') return (d.op === 'delete' ? '删除基础信息' : '更新基础信息') + (d.title ? ' · ' + d.title : '')
      if (ev.kind === 'basic-info-set') return '基础信息注入 · ' + (Array.isArray(d.ids) ? d.ids.length : 0) + ' 条'
      if (ev.kind === 'archive-delete') return '用户信息库 · 删除问答 #' + (d.id || '')
      if (ev.kind === 'work-interrupted') return '工作单 ' + (d.workId || '') + ' · 结果未知 · ' + (d.error || '')
      if (ev.kind === 'work-append') return '工作单 ' + (d.workId || '') + ' · 追加要求 · 修订 ' + (d.revision || 0)
      if (ev.kind === 'work-question') return '工作单 ' + (d.workId || '') + ' · ' + L(d.bot || '?') + ' 提问 · ' + String(d.question || '')
      if (ev.kind === 'work-answer') return '工作单 ' + (d.workId || '') + ' · 总 Bot 已回答'
      if (ev.kind === 'work-cancel') return '工作单 ' + (d.workId || '') + ' · 已取消' + (d.reason ? ' · ' + d.reason : '')
      if (ev.kind === 'work-error') return '工作单 ' + (d.workId || '') + ' · ' + (d.error || '')
      if (ev.kind === 'supervisor-answer') return '总 Bot 回答工作单 · ' + (d.workId || '')
      if (ev.kind === 'supervisor-cancel') return '总 Bot 取消工作单 · ' + (d.workId || '')
      if (ev.kind === 'supervisor-note') return '总 Bot 留便签 · ' + (d.label || d.bot || '')
      if (ev.kind === 'supervisor-delivery') return '工作单 ' + (d.workId || '') + ' · 已交付\n' + String(d.text || '')
      if (ev.kind === 'supervisor-room-create') {
        return '总 Bot 建房间 · ' + (d.room || '') + ' · ' + (Array.isArray(d.bots) ? d.bots.length : 0) + ' 位成员'
      }
      if (ev.kind === 'supervisor-bot-create') {
        return '总 Bot 建独立 Bot · ' + (d.label || d.bot || '')
      }
      if (ev.kind === 'supervisor-member-add') {
        return '总 Bot 加成员 · ' + (d.room || '') + ' · ' + (Array.isArray(d.bots) ? d.bots.length : 0) + ' 位'
      }
      if (ev.kind === 'chain-start') {
        const n = Array.isArray(d.bots) ? d.bots.length : 0
        return '本轮协作 · ' + n + ' 位首发 · 接力上限 ' + (d.depth || 0) + ' 跳'
      }
      if (ev.kind === 'callback') return (d.merged||1)+' 位成员已返回，主 Bot 正在汇总'
      // A work order dispatch is the 总 Bot handing work to this room's lead,
      // not the operator broadcasting to several members.
      if (ev.kind === 'dispatch') return d.workId ? '总 Bot 派工 · ' + L(d.bot || '?') : '同时投递给 ' + L(d.bot || '?')
      if (ev.kind === 'relay-queued') return L(d.from || '?') + ' → ' + L(d.to || '?') + ' · 接力第 ' + (d.hop || 0) + '/' + (d.depth || 0) + ' 跳'
      if (ev.kind === 'relay') return L(d.relay && d.relay.from || '?') + ' 把话交给 ' + L(d.bot || '?') + ' · 第 ' + (d.relay && d.relay.hop || 0) + '/' + (d.relay && d.relay.depth || 0) + ' 跳'
      if (ev.kind === 'skip') return '没有回复 · 房间只响应 @'
      if (ev.kind === 'chain-error') return '接力失败 · ' + (d.error || '')
      if (ev.kind === 'send') return '投递给 ' + L(d.bot || '?') + (d.queued ? ' · 已投递' : ' · 已生成')
      if (ev.kind === 'reply') return L(d.bot || '?') + ' 回复 · ' + String(d.text || '').slice(0, 60)
      if (ev.kind === 'approval-auto') return '自动放行 · ' + L(d.bot || '?') + ' · ' + (d.kind || '') + ' · ' + (d.title || '')
      if (ev.kind === 'approval-error') return '审批回传失败 · ' + L(d.bot || '?') + ' · ' + (d.error || '')
      if (ev.kind === 'bot-stall') return L(d.bot || '?') + ' 长时间没有模型响应 · ' + Math.round((Number(d.idleMs) || 0) / 1000) + ' 秒'
      if (ev.kind === 'stall-cleared') return L(d.bot || '?') + ' 已恢复模型响应'
      if (ev.kind === 'stall-alert') return '已提醒总 Bot 检查 ' + (d.room || '') + ' · ' + L(d.bot || '?')
      if (ev.kind === 'stall-recover') return '正在暂停并重新触发 ' + L(d.bot || '?') + ' · ' + Math.round((Number(d.idleMs) || 0) / 1000) + ' 秒无响应'
      if (ev.kind === 'stall-paused') return L(d.bot || '?') + ' 已暂停 · ' + (d.error || '')
      if (ev.kind === 'stall-retry') return '重新触发继续 · ' + L(d.bot || '?') + ' · 第 ' + (d.attempt || 1) + ' 次'
      if (ev.kind === 'stall-resume') return '继续暂停任务 · ' + L(d.bot || '?')
      if (ev.kind === 'artifact-produced') return L(d.bot || '?') + ' 产出文件 · ' + (Array.isArray(d.files) ? d.files.join('、') : '')
      if (ev.kind === 'ask-requested') return '总 Bot 询问 · ' + (Array.isArray(d.questions) ? d.questions.length : 0) + ' 个问题'
      if (ev.kind === 'ask-answered') return '已回复总 Bot 询问'
      if (ev.kind === 'ask-expired') return '总 Bot 询问已超时'
      if (ev.kind === 'ask-cancelled') return '总 Bot 询问已取消'
      if (ev.kind === 'workspace-changed') return '默认工作区已切换 · ' + (d.current || '')
      // The tail kinds are rare but real; each still gets a Chinese sentence
      // instead of the internal event name the operator cannot read.
      const tail = {
        'approval-auto': '策略允许 · ' + L(d.bot || '?') + ' · ' + (d.title || ''),
        'approval-error': '审批异常 · ' + (d.error || ''),
        'approval-expired': '审批超时未处理',
        'attachment-failed': '附件未能加入模型输入 · ' + (d.name || ''),
        'member-prompt': '改写成员提示词 · ' + L(d.bot || '?') + ' · ' + (d.chars || 0) + ' 字',
        'chain-stagnant': L(d.bot || '?') + ' 连续重复同样结果，已停止本轮',
        'member-remove': '移除成员 · ' + L(d.name || d.bot || '?'),
        'execution-changed': '权限预设 · ' + L(d.bot || '?') + (d.execution ? ' · ' + d.execution : ''),
        'supervisor-approval': '总 Bot 审批请求',
      }
      if (tail[ev.kind]) return tail[ev.kind]
      return '系统事件' + (d.bot ? ' · ' + L(d.bot) : '')
    }

    /**
     * The transcript card of one approval request. The decision the request
     * received is folded into it, so one card shows the question and its
     * answer; the decision event has no row of its own.
     */
    function approvalEntry(ev, labelOf, decisions) {
      const d = ev.detail || {}
      const decided = decisions.get(String(d.id || '')) || null
      return {
        type: 'approval', key: String(ev.ts) + ':approval:' + String(d.id || ''), ts: ev.ts,
        id: String(d.id || ''), bot: d.bot, who: labelOf(d.bot),
        kind: String(d.kind || ''), title: String(d.title || ''), command: String(d.command || ''),
        path: String(d.path || ''), detail: String(d.detail || ''),
        status: decided ? (decided.status === 'denied' ? 'denied' : 'approved') : 'pending',
        decision: decided ? String(decided.decision || '') : '',
      }
    }

    /** Fold raw events into conversation entries. */
    function conversationOf(events, labelOf) {
      const L = labelOf || ((x) => String(x || ''))
      // Decisions by request id, read ahead: a decision follows its request.
      const reviews=reviewStates(events),jobs=new Map()
      const displayed=new Set(),seenRows=new Set(),reviewLeads=new Map()
      const decisions = new Map()
      for (const ev of events) {
        if (ev && ev.kind === 'approval-decided' && ev.detail && ev.detail.id) decisions.set(String(ev.detail.id), ev.detail)
      }
      const out = []
      for (const ev of events) {
        const d = ev.detail || {}
        if(ev.kind==='job-state'&&d.workId){
          let row=jobs.get(d.workId)
          if(!row){row={key:'job-'+d.workId,type:'job',ts:ev.ts,threadId:d.threadId,job:{},text:d.title||'派工'};jobs.set(d.workId,row);out.push(row)}
          Object.assign(row.job,d)
          continue
        }
        if(ev.kind==='execution-changed'||ev.kind==='capability-result'||(ev.kind==='dispatch'&&d.assignment))continue
        if(ev.kind?.startsWith('review-')){
          if(ev.kind==='review-start'){displayed.delete(d.threadId);reviewLeads.delete(d.threadId)}
          if(ev.kind==='review-summary')reviewLeads.set(d.threadId,d.lead)
          if(ev.kind==='review-end')reviewLeads.delete(d.threadId)
          const receipt=reviews.get(ev)
          if(receipt)out.push({type:'review',key:'review-'+eventKey(ev),ts:ev.ts,threadId:d.threadId,review:receipt,text:reviewText(receipt,receipt.stage)})
          continue
        }
        if(ev.kind==='dispatch'&&d.review)continue
        if(ev.kind==='send'&&d.review){
          if(d.review==='summary'||displayed.has(d.threadId))continue
          displayed.add(d.threadId)
        }
        if (ev.kind === 'route-debug' || ev.kind === 'chain-start') continue
        // The queued relay is diagnostics; the actual `relay` row below names
        // the same handoff without repeating it in the transcript.
        if (ev.kind === 'relay-queued') continue
        // Pre-0.3 events carry no message/reply text; do not render empty bubbles.
        if (ev.kind === 'spawn') continue
        if (ev.kind === 'work-run') continue
        if (ev.kind === 'archive'||ev.kind==='resume-unbound') continue
        if (ev.kind === 'send' && !d.message) continue
        const legacyKey = String(ev.ts) + ':' + ev.kind + ':' + (d.id || d.bot || d.childId || '')
        const key = seenRows.has(legacyKey)?legacyKey+':'+(ev.seq??out.length):legacyKey
        seenRows.add(legacyKey)
        if (ev.kind === 'route') {
          out.push({
            type: 'route', key,
            text: d.fallback ? '兜底到 ' + L(d.name || 'lead') + ' · ' + (d.reason || 'low-confidence')
              : '路由到 ' + L(d.name) + ' · ' + Math.round((Number(d.confidence) || 0) * 100) + '%',
            fallback: !!d.fallback,
          })
        } else if (ev.kind === 'send') {
          out.push({
            type: 'user', threadId:d.threadId, review:!!d.review, key, bot: d.bot, who: L(d.bot), text: d.message || '', queued: !!d.queued, ts: ev.ts,
            quote: d.quote && d.quote.text ? { bot: d.quote.bot || '', who: d.quote.bot ? L(d.quote.bot) : '我', text: d.quote.text } : null,
          })
          // The scheduler announces the review before the first member accepts it.
          // In reading order, keep the operator's question above its receipt.
          if(d.review && out.length>1){
            let idx=-1
            for(let i=out.length-1;i>=0;i--){if(out[i].type==='review'&&out[i].threadId===d.threadId){idx=i;break}}
            if(idx>=0){const request=out.pop();out.splice(idx,0,request)}
          }
        } else if (ev.kind === 'supervisor-delivery' && d.text) {
          out.push({ type:'bot',key,bot:'atlas',who:L('atlas'),text:d.text,ts:ev.ts })
        } else if (ev.kind === 'reply') {
          out.push({ type: 'bot', sourceId:d.sourceId,delegated:!!d.sourceRoom,reportMode:d.reportMode,original:d.original,reportFailed:d.reportFailed, summary:!!d.threadId&&reviewLeads.get(d.threadId)===d.bot, threadId:d.threadId, key, bot: d.bot, who: L(d.bot), text: d.text || '', ts: ev.ts, interim: !!d.interim, durationMs: Number(d.durationMs) || 0 })
        } else if (ev.kind === 'approval-requested') {
          out.push(approvalEntry(ev, L, decisions))
        } else if (ev.kind === 'approval-decided') {
          // Rendered through the card of the request it answers.
          continue
        } else {
          out.push({ type: 'system', key, ts: ev.ts, threadId:d.threadId, text: systemText(ev, L), error: ev.kind === 'routine-error' || ev.kind === 'resume-failed' || ev.kind === 'send-failed' })
        }
      }
      return out
    }

    /** Stable identity for de-duplicating rows across polls and history pages. */
    function eventKey(ev) {
      // `seq` is the record identity. A content key alone collapses two real
      // events written in the same millisecond with the same shape, and a
      // detail that changed after redaction looks like a new row. The content
      // key stays as the fallback for records written before `seq` existed.
      if (ev && ev.seq !== undefined && ev.seq !== null) return 's' + String(ev.seq)
      let detail = ''
      try { detail = JSON.stringify(ev && ev.detail ? ev.detail : {}) } catch { detail = '' }
      return String(ev && ev.ts) + '|' + String(ev && ev.kind) + '|' + detail
    }

    /**
     * Merge two event windows and keep chronological order. Polls return the
     * latest page again, so the same row must not appear twice after a reload;
     * older pages prepend without disturbing the rows already on screen.
     */
    function mergeEvents(a, b) {
      const seen = new Set()
      const out = []
      for (const ev of [...(a || []), ...(b || [])]) {
        const k = eventKey(ev)
        if (seen.has(k)) continue
        seen.add(k)
        out.push(ev)
      }
      return out.sort((x, y) => (Number(x.ts) || 0) - (Number(y.ts) || 0))
    }

    /** Save a Markdown export through a short-lived object URL. */
    function downloadBlob(filename, body, type) {
      const blob = new Blob([body], { type: type || 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    }

    function downloadMarkdown(filename, body) {
      downloadBlob(filename, body, 'text/markdown;charset=utf-8')
    }

    const WORK_STAGE = {
      thinking: '正在思考',
      tool: '正在调用工具',
      reply: '正在撰写回复',
      done: '已完成',
      error: '已中断',
    }

    /**
     * Land on the newest message synchronously. The conversation uses smooth
     * scrolling for deliberate jumps, but room switches and the first load must
     * not animate through old history (or lose the race against event loading).
     */
    function selectorEscape(value) {
      const text = String(value == null ? '' : value)
      // Some DSH webviews expose no CSS.escape at all. Attribute selectors are
      // quoted here, so only backslashes, quotes and newlines need escaping.
      if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(text)
      return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ')
    }

    function snapConvoToLatest(el) {
      if (!el) return
      // `instant` cancels any in-flight smooth scroll instead of queueing the
      // newest-message jump behind it. Do not restore the CSS behavior in the
      // same task: that was what let the old-history animation win the race.
      try { el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }) }
      catch { el.scrollTop = el.scrollHeight }
    }

    function fmtElapsed(ms) {
      const s = Math.max(0, Math.round((Number(ms) || 0) / 1000))
      if (s < 60) return s + ' 秒'
      return Math.floor(s / 60) + ' 分 ' + String(s % 60).padStart(2, '0') + ' 秒'
    }

    function fmtDuration(ms) {
      const v = Math.max(0, Number(ms) || 0)
      return v < 1000 ? '<1 秒' : fmtElapsed(v)
    }

    /** Compact token label for a budget/usage surface. */
    function fmtTokens(n) {
      const v = Math.max(0, Number(n) || 0)
      if (v >= 1_000_000) return (v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1) + 'M'
      if (v >= 1000) return Math.round(v / 1000) + 'k'
      return String(Math.round(v))
    }

    function usedPct(used, total) {
      const t = Math.max(1, Number(total) || 1)
      return Math.max(0, Math.min(100, Math.round((Math.max(0, Number(used) || 0) / t) * 100)))
    }

    function fmtCacheHit(value) {
      return value === null || value === undefined || !Number.isFinite(Number(value)) ? '—' : Number(value) + '%'
    }

    /** Raw or already-summarized usage → consistent display fields. */
    function usageDerived(raw) {
      const u = raw && typeof raw === 'object' ? raw : {}
      const input = Math.max(0, Number(u.inputTokens) || 0)
      const output = Math.max(0, Number(u.outputTokens) || 0)
      const cacheRead = Math.max(0, Number(u.cacheReadTokens) || 0)
      const cacheWrite = Math.max(0, Number(u.cacheWriteTokens) || 0)
      const prompt = input + cacheRead + cacheWrite
      const total = Math.max(prompt + output, Number(u.totalTokens) || 0)
      const hasHit = u.cacheHitRate !== undefined && u.cacheHitRate !== null && Number.isFinite(Number(u.cacheHitRate))
      const cacheReported = u.cacheReported === true || hasHit || cacheRead > 0 || cacheWrite > 0
      const cachePromptTokens = cacheReported
        ? Math.max(0, Number(u.cachePromptTokens) || prompt)
        : 0
      const cacheHitRate = hasHit ? Number(u.cacheHitRate)
        : (cacheReported && cachePromptTokens > 0 ? Math.round((cacheRead / cachePromptTokens) * 1000) / 10 : null)
      return {
        inputTokens: input, outputTokens: output, cacheReadTokens: cacheRead,
        cacheWriteTokens: cacheWrite, totalTokens: total, cacheHitRate,
        cacheReported, cachePromptTokens,
      }
    }

    function UsageRows({ rows, showRoom }) {
      if (!rows || !rows.length) return h('div', { className: 'tk2-emptyMini' }, '暂无用量记录')
      return h('div', { className: 'tk2-usageList' },
        h('div', { className: 'tk2-usageHead' },
          h('span', null, showRoom ? '成员 / 房间' : '成员'),
          h('span', null, '上下文'), h('span', null, '缓存'), h('span', null, 'Token')),
        rows.map((row) => {
          const pct = Math.round((Number(row.ratio) || 0) * 100)
          const sub = showRoom ? (row.roomTitle || row.room || '') : ''
          const idle = !row.used && !row.total
          return h('div', { key: row.key, className: 'tk2-usageRow' + (idle ? ' tk2-usageIdle' : '') },
            h('span', { className: 'tk2-usageName', title: (row.label || row.name) + (sub ? ' · ' + sub : '') },
              h('b', null, row.label || row.name),
              sub && sub !== (row.label || row.name) ? h('small', null, sub) : null),
            idle ? null : h('span', { className: 'tk2-usageCtx' },
              h('span', { className: 'tk2-usageBar' + (pct >= 85 ? ' warn' : ''), title: fmtTokens(row.used) + ' / ' + fmtTokens(row.window) },
                h('i', { style: { width: Math.min(100, pct) + '%' } })),
              h('span', { className: 'tk2-usageCtxText' }, fmtTokens(row.used) + ' / ' + fmtTokens(row.window))),
            idle ? h('span', { className: 'tk2-usageHit' }, '—') : h('span', { className: 'tk2-usageHit', title: row.cacheHit == null ? '缓存命中率 未报告' : '缓存命中率 ' + Number(row.cacheHit) + '%' }, fmtCacheHit(row.cacheHit)),
            idle ? h('span', { className: 'tk2-usageTok' }, '—') : h('span', { className: 'tk2-usageTok', title: '输入 ' + fmtTokens(row.input) + ' · 输出 ' + fmtTokens(row.output) + ' · 缓存读 ' + fmtTokens(row.cacheRead) + ' · 共 ' + String(row.total) }, fmtTokens(row.total)))
        }))
    }

    function ArtifactGroups({ groups, now, onOpen, toast }) {
      if (!groups || !groups.length) return h('div', { className: 'tk2-emptyMini' }, '暂无产物')
      const copyDir = async (dir) => {
        const ok = await copyText(dir)
        if (toast) toast(ok ? '已复制目录地址' : '复制失败', ok ? '' : 'err')
      }
      const groupNodes = groups.map((group) => {
        const head = h('div', { className: 'tk2-artHead' },
          h('span', { className: 'tk2-artBot', title: group.label }, group.label),
          group.roomTitle ? h('span', { className: 'tk2-artRoom' }, group.roomTitle) : null,
          h('span', { className: 'tk2-artCount' }, String(group.artifacts.length)),
          group.root ? h('button', {
            type: 'button', className: 'tk2-artDir', title: '复制目录地址：' + group.root,
            'aria-label': '复制目录地址 ' + group.root,
            onClick: () => void copyDir(group.root),
          }, h('code', null, group.root), icon('copy')) : null)
        const shown = group.artifacts.slice(0, 16)
        const rows = shown.map((a) => {
          const root = String(a.root || group.root || '').replace(/[\\/]$/, '')
          return h('button', {
            key: String(a.root || group.root || '') + ':' + a.path, type: 'button', className: 'tk2-artRow',
            title: (root ? root + '/' : '') + a.path,
            onClick: () => { if (onOpen) onOpen(group.room, group.botName, a.path, a.root || group.root || '') },
          },
            h('span', { className: 'tk2-artExt' }, String(a.ext || 'file').toUpperCase().slice(0, 5)),
            h('span', { className: 'tk2-artName' }, a.path),
            h('span', { className: 'tk2-artTime' }, relTime(Number(a.updatedAt || a.mtime) || 0, now || Date.now())))
        })
        // The count badge says how many exist; without this line the list
        // silently stopped at 16 and the rest looked missing.
        const more = group.artifacts.length > shown.length
          ? h('div', { className: 'tk-cardHint' }, '已显示前 ' + shown.length + ' 个，共 ' + group.artifacts.length + ' 个') : null
        return h('div', { key: group.key, className: 'tk2-artGroup' }, head, rows, more)
      })
      return h('div', { className: 'tk2-artList' }, groupNodes)
    }

    /** Short absolute label for a scheduled minute. */
    function nextRunText(ts) {
      if (!ts) return '无有效时间'
      const d = new Date(Number(ts))
      if (Number.isNaN(d.getTime())) return '无有效时间'
      const now = new Date()
      const sameDay = d.toDateString() === now.toDateString()
      const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
      return sameDay ? hm : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm
    }

    /** Estimate tokens from mixed Chinese/Latin text; display-only, never billing. */
    function estimateTokensText(text) {
      const s = String(text || '')
      if (!s) return 0
      let cjk = 0
      for (const ch of s) if (/[\u3400-\u9fff\uf900-\ufaff]/.test(ch)) cjk += 1
      const latin = s.length - cjk
      return Math.ceil(cjk * 1.05 + latin / 3.6)
    }

    /**
     * The 0.41.3 live presence replaces the old standalone card: the target
     * members show up as ordinary rows under the newest message, each with a
     * comic thought cloud (or a working toolbench during tool calls) beside the
     * name. Every number and every word comes from the real `/work` rows.
     */
    function buildFlightGeometry(start, end) {
      const dist = Math.hypot(end.x - start.x, end.y - start.y) || 1
      const rx = Math.max(26, Math.min(70, dist * 0.36))
      const ry = Math.max(22, Math.min(54, dist * 0.28))
      const cx = (start.x + end.x) / 2 - 18
      const cy = Math.max(46, (start.y + end.y) / 2 - Math.max(84, ry * 1.5))
      const first = { x: cx + rx, y: cy }
      const orbit = 'M ' + first.x.toFixed(1) + ' ' + first.y.toFixed(1) + ' '
        + Array.from({ length: 72 }, (_, i) => {
          const a = (i / 72) * Math.PI * 2
          return 'L ' + (cx + Math.cos(a) * rx).toFixed(1) + ' ' + (cy + Math.sin(a) * ry).toFixed(1)
        }).join(' ') + ' Z'
      const approach = 'M ' + start.x.toFixed(1) + ' ' + start.y.toFixed(1)
        + ' Q ' + ((start.x + first.x) / 2).toFixed(1) + ' ' + Math.min(start.y, cy - 78).toFixed(1)
        + ' ' + first.x.toFixed(1) + ' ' + first.y.toFixed(1)
      return { start, end, cx, cy, rx, ry, approach, orbit }
    }

    /* One streaming body shared by the thought cloud and the live answer.
       The host only sends a bounded tail every poll; this component rebuilds
       the stream by matching the old tail against the new head, then reveals
       characters at a reading pace. Without it the bubble changes once per
       poll and looks frozen between refreshes. */
    function LiveText({ text, className, as, label, active = true }) {
      const Tag = as || 'span'
      const [shown, setShown] = useState('')
      const shownRef = useRef('')
      const acceptedRef = useRef('')
      const queueRef = useRef('')
      const boxRef = useRef(null)
      const rafRef = useRef(0)
      const lastRef = useRef(0)
      const tickRef = useRef(null)
      if (!tickRef.current) {
        tickRef.current = (now) => {
          rafRef.current = 0
          if (!queueRef.current) return
          if (!lastRef.current) lastRef.current = now
          const dt = Math.min(120, Math.max(0, now - lastRef.current))
          if (dt < 28) { rafRef.current = requestAnimationFrame(tickRef.current); return }
          const backlog = queueRef.current.length
          const cps = backlog > 900 ? 900 : backlog > 260 ? 320 : 120
          const take = Math.max(1, Math.min(backlog, Math.round(cps * dt / 1000)))
          const add = queueRef.current.slice(0, take)
          queueRef.current = queueRef.current.slice(take)
          shownRef.current = (shownRef.current + add).slice(-6000)
          lastRef.current = now
          setShown(shownRef.current)
          if (queueRef.current) rafRef.current = requestAnimationFrame(tickRef.current)
        }
      }
      const kick = () => {
        if (!rafRef.current) {
          lastRef.current = 0
          rafRef.current = requestAnimationFrame(tickRef.current)
        }
      }
      useEffect(() => {
        const next = String(text || '')
        if (!next) return
        const prev = acceptedRef.current
        let add = ''
        if (!prev) add = next
        else if (next.startsWith(prev)) add = next.slice(prev.length)
        else {
          // The bounded window slid forward: match its old tail to the new head.
          let overlap = 0
          const cap = Math.min(prev.length, next.length, 1600)
          for (let i = cap; i >= 24; i--) {
            if (prev.slice(-i) === next.slice(0, i)) { overlap = i; break }
          }
          if (overlap) add = next.slice(overlap)
          else add = (shownRef.current && !shownRef.current.endsWith('\n') ? '\n' : '') + next
        }
        acceptedRef.current = (prev + add).slice(-8000)
        if (add) { queueRef.current += add; kick() }
      }, [text])
      useEffect(() => () => { if (rafRef.current) cancelAnimationFrame(rafRef.current) }, [])
      useEffect(() => {
        // A hidden cloud cannot keep its scroll position; when the tool bench
        // hands the row back, pin it to the newest line again.
        if (!active) return
        const box = boxRef.current
        if (box) box.scrollTop = box.scrollHeight
      }, [active, shown])
      return h(Tag, { ref: boxRef, className, role: label ? 'status' : undefined, 'aria-label': label },
        shown || null,
        shown ? h('i', { className: 'tk-streamCaret', 'aria-hidden': 'true' }) : null)
    }

    function ThoughtCloud({ text, active }) {
      return h('span', { className: 'tk-thinkCloud' + (text ? '' : ' is-idle'), role: 'status', 'aria-label': '正在思考' },
        h('i', { className: 'tk-thinkTail tail-a', 'aria-hidden': 'true' }),
        h('i', { className: 'tk-thinkTail tail-b', 'aria-hidden': 'true' }),
        h('span', { className: 'tk-thinkHead' }, icon('brain'), '思考'),
        h(LiveText, { text, className: 'tk-thinkScroll', active }),
        text ? null : h('span', { className: 'tk-thinkDots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')))
    }

    /* One compact 8-bit workbench: monitor, keys, hammer, saw and two coins.
       It only appears while a real tool call is the current step. */
    function ToolScene({ label }) {
      return h('span', { className: 'tk-toolScene', role: 'status', 'aria-label': label || '调用工具', title: label || '调用工具' },
        h('svg', { className: 'tk-toolSvg', viewBox: '0 0 150 54', 'aria-hidden': 'true' },
          h('rect', { className: 'tk-toolDesk', x: 2, y: 42, width: 146, height: 4, rx: 2 }),
          h('g', { className: 'tk-toolMonitor' },
            h('rect', { x: 8, y: 16, width: 26, height: 17, rx: 2 }),
            h('rect', { x: 11, y: 19, width: 20, height: 11, rx: 1 }),
            h('rect', { x: 17, y: 33, width: 8, height: 5 }),
            h('rect', { x: 13, y: 38, width: 16, height: 2, rx: 1 })),
          h('g', { className: 'tk-toolKeys' },
            h('rect', { x: 40, y: 34, width: 22, height: 7, rx: 1.5 }),
            Array.from({ length: 5 }, (_, i) => h('rect', { key: i, x: 42 + i * 4, y: 35.5, width: 2.4, height: 2.4, rx: .4 }))),
          h('g', { className: 'tk-toolHammer' },
            h('rect', { x: 69, y: 24, width: 3, height: 17, rx: 1 }),
            h('rect', { x: 64, y: 18, width: 13, height: 7, rx: 1.5 })),
          h('g', { className: 'tk-toolSaw' },
            h('path', { d: 'M84 30 L106 30 L102 36 L88 36 Z' }),
            h('path', { className: 'tk-toolTeeth', d: 'M88 36 l2.4 3 l2.4 -3 l2.4 3 l2.4 -3 l2.4 3 l2.4 -3' })),
          h('g', { className: 'tk-toolCoins' },
            h('rect', { className: 'tk-toolCoin', x: 116, y: 12, width: 10, height: 10, rx: 2 }),
            h('rect', { className: 'tk-toolCoin is-late', x: 130, y: 12, width: 10, height: 10, rx: 2 })),
          h('g', { className: 'tk-toolSprite' },
            h('rect', { x: 121, y: 28, width: 4, height: 4 }),
            h('rect', { x: 120, y: 32, width: 6, height: 3 }),
            h('rect', { x: 121, y: 35, width: 2, height: 2 }),
            h('rect', { x: 124, y: 35, width: 2, height: 2 }))))
    }

    function LiveBotPresence({ name, bot, row, stage, since }) {
      const [clock, setClock] = useState(() => Date.now())
      useEffect(() => {
        const id = setInterval(() => setClock(Date.now()), 1000)
        return () => clearInterval(id)
      }, [])
      const isTool = stage === 'tool'
      // A tool call can finish between two 2s polls. Keep its workbench on
      // screen briefly after the result so the operator actually sees it.
      const toolHold = !isTool && row && Number(row.lastToolDoneAt) > 0
        && (clock - Number(row.lastToolDoneAt) < 4000)
      const text = row && row.stage !== 'reply' ? (row.thought || row.preview || '') : ''
      const secs = Math.max(0, Math.round((clock - (Number(since) || clock)) / 1000))
      const lastStepLabel = row && Array.isArray(row.steps) && row.steps.length ? row.steps[row.steps.length - 1]?.label : ''
      return h('div', { className: 'tk-msg tk-msgBot tk-liveBot', 'data-live-bot': bot, role: 'status', 'aria-label': name + ' · 处理中' },
        h('span', { className: 'tk-msgAvatar', style: avatarStyle(bot), 'data-working': stage === 'error' ? 'false' : 'true' }, initial(bot)),
        h('div', { className: 'tk-msgBody' },
          h('div', { className: 'tk-msgMeta tk-liveMeta' },
            h('span', { className: 'tk-liveNameWrap' },
              h('span', { className: 'tk-msgWho' }, name),
              stage === 'error' ? null
                : h(React.Fragment, null,
                  // Keep the cloud mounted while the workbench is up so its
                  // typewriter does not restart the whole thought afterwards.
                  h('span',{className:'ws-liveStage'},isTool||toolHold
                    ? (row?.currentLabel || lastStepLabel || '正在处理工具结果')
                    : (WORK_STAGE[stage] || (stage==='queued'?'排队中':'处理中'))))),
            h('span', { title: '本轮已进行' }, '· ' + secs + 's')),
          (text||isTool||toolHold)?h('details',{className:'ws-liveDetail'},
            h('summary',null,isTool||toolHold?'工具进度':'查看过程'),
            isTool||toolHold?h(ToolScene,{label:row?.currentLabel||lastStepLabel}):h(ThoughtCloud,{text,active:true})):null,
          row && row.preview && !row.liveText
            ? h('div', { style: row.stage === 'reply' ? undefined : { display: 'none' } },
              h(LiveText, { as: 'div', className: 'tk-livePreview tk-bubbleBot', text: row.preview, active: row.stage === 'reply' })) : null))
    }

    /* One paper plane per real target. It leaves the user's own bubble (or the
       relaying bot's latest bubble), loops once in free space, and only glides
       into the target avatar when that member's first real thought/reply event
       arrives — so the flight is the progress, never a fake countdown. */
    function FlightPlane({ geometry, startedAt, arrived, width, height }) {
      const svgRef = useRef(null)
      const approachRef = useRef(null)
      const orbitRef = useRef(null)
      const planeRef = useRef(null)
      const impactRef = useRef(null)
      const arrivedRef = useRef(arrived)
      useEffect(() => { arrivedRef.current = arrived }, [arrived])
      useEffect(() => {
        if (!geometry || !svgRef.current || !planeRef.current) return undefined
        const svg = svgRef.current
        const group = planeRef.current
        const approachEl = approachRef.current
        const orbitEl = orbitRef.current
        const place = (x, y, angle) => {
          group.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + (angle * 180 / Math.PI).toFixed(1) + ')')
        }
        group.style.opacity = '1'
        svg.setAttribute('data-arrived', arrivedRef.current ? 'true' : 'false')
        if (arrivedRef.current) {
          place(geometry.end.x, geometry.end.y, -Math.PI / 5)
          group.style.opacity = '0'
          return undefined
        }
        const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (reduce) { place(geometry.end.x, geometry.end.y, -Math.PI / 5); return undefined }
        const pointAlong = (el, t) => {
          if (!el) return null
          const len = el.getTotalLength()
          const at = len * Math.max(0, Math.min(1, t))
          const p = el.getPointAtLength(at)
          const q = el.getPointAtLength(Math.min(len, at + 1.2))
          return { x: p.x, y: p.y, a: Math.atan2(q.y - p.y, q.x - p.x) }
        }
        let raf = 0
        let arriveAt = 0
        let anchor = null
        let lastX = geometry.start.x
        let lastY = geometry.start.y
        const approachMs = Math.max(720, Math.min(2100, Math.hypot(geometry.end.x - geometry.start.x, geometry.end.y - geometry.start.y) * 1.7))
        // A plane used to orbit forever until the server reported `arrived`, and
        // simply vanished with the row when the bot stayed queued or stuck in a
        // tool call. Cap the circling: after a couple of laps the plane dives
        // for the target on its own, so the flight always lands.
        const ORBIT_LAPS = 1
        const orbitMs = 1600 * ORBIT_LAPS
        const tick = () => {
          // RAF supplies performance.now(); pending/work rows carry Unix epoch
          // milliseconds. Mixing those clocks made the first frame freeze.
          const now = Date.now()
          let x = geometry.end.x
          let y = geometry.end.y
          let angle = -Math.PI / 5
          const spent = Math.max(0, now - startedAt)
          const timedOut = spent > approachMs + orbitMs
          if (!arrivedRef.current && !timedOut) {
            if (spent < approachMs && approachEl) {
              const pt = pointAlong(approachEl, spent / approachMs)
              if (pt) { x = pt.x; y = pt.y; angle = pt.a }
            } else if (orbitEl) {
              // Spiral toward the target instead of orbiting one fixed point:
              // the loop still reads as a search, but every lap gets closer.
              const p = Math.min(1, Math.max(0, (spent - approachMs) / orbitMs))
              const a = p * Math.PI * 2 * ORBIT_LAPS
              const cx = geometry.cx + (geometry.end.x - geometry.cx) * p * 0.72
              const cy = geometry.cy + (geometry.end.y - geometry.cy) * p * 0.72
              const shrink = 1 - p * 0.58
              x = cx + Math.cos(a) * geometry.rx * shrink
              y = cy + Math.sin(a) * geometry.ry * shrink
              angle = Math.atan2(Math.cos(a) * geometry.ry, -Math.sin(a) * geometry.rx)
            }
          } else {
            if (!arriveAt) {
              arriveAt = now
              anchor = { x: lastX, y: lastY }
            }
            const t = Math.min(1, (now - arriveAt) / 560)
            const eased = 1 - Math.pow(1 - t, 3)
            const ctrlX = (anchor.x + geometry.end.x) / 2
            const ctrlY = Math.min(anchor.y, geometry.end.y) - 44
            const prevT = Math.max(0, eased - .02)
            const at = (tt) => ({
              x: (1 - tt) * (1 - tt) * anchor.x + 2 * (1 - tt) * tt * ctrlX + tt * tt * geometry.end.x,
              y: (1 - tt) * (1 - tt) * anchor.y + 2 * (1 - tt) * tt * ctrlY + tt * tt * geometry.end.y,
            })
            const p = at(eased)
            const q = at(prevT)
            x = p.x; y = p.y
            angle = Math.atan2(p.y - q.y, p.x - q.x)
            if (t >= 1) {
              // Land on the avatar and leave an impact ring there, so the
              // arrival reads as a hit rather than the plane just stopping.
              place(geometry.end.x, geometry.end.y, -Math.PI / 5)
              // The plane is consumed by the hit; the ring is the contact
              // proof. Leaving the plane parked at the avatar looked stuck.
              group.style.opacity = '0'
              svg.setAttribute('data-arrived', 'true')
              return undefined
            }
          }
          lastX = x; lastY = y
          place(x, y, angle)
          raf = requestAnimationFrame(tick)
          return undefined
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
      }, [geometry, startedAt])
      return h('svg', {
        ref: svgRef, className: 'tk-flightSvg', 'data-arrived': arrived ? 'true' : 'false',
        width: width || 1, height: height || 1,
        'aria-hidden': 'true',
      },
        h('path', { ref: approachRef, d: geometry ? geometry.approach : '', className: 'tk-flightPath is-approach' }),
        h('path', { ref: orbitRef, d: geometry ? geometry.orbit : '', className: 'tk-flightPath is-orbit' }),
        h('circle', {
          ref: impactRef, className: 'tk-flightImpact',
          cx: geometry ? geometry.end.x : 0, cy: geometry ? geometry.end.y : 0, r: 4,
        }),
        h('g', { ref: planeRef, className: 'tk-flightPlane' },
          h('path', { d: 'M0 -2 L13 0 L0 2 L3 0 Z' })))
    }

    function FlightLayer({ flights, scrollRef }) {
      const [box, setBox] = useState(null)
      const [measured, setMeasured] = useState(null)
      const measuredRef = useRef(null)
      const [resizeTick, setResizeTick] = useState(0)
      const signature = flights.map((f) => f.id + '|' + f.from + '|' + f.target + '|' + f.anchorKey).join('§')
      useEffect(() => {
        const rootEl = scrollRef && scrollRef.current
        if (!rootEl || typeof ResizeObserver === 'undefined') return undefined
        const ro = new ResizeObserver(() => setResizeTick((v) => v + 1))
        ro.observe(rootEl)
        return () => ro.disconnect()
      }, [scrollRef])
      useLayoutEffect(() => {
        const rootEl = scrollRef && scrollRef.current
        if (!rootEl || !flights.length) { setMeasured(null); measuredRef.current = null; return }
        const rootRect = rootEl.getBoundingClientRect()
        const local = (rect, ox, oy) => ({
          x: rect.left - rootRect.left + rootEl.scrollLeft + ox,
          y: rect.top - rootRect.top + rootEl.scrollTop + oy,
        })
        const find = (sel) => { try { return rootEl.querySelector(sel) } catch { return null } }
        const last = (sel) => {
          try { const nodes = rootEl.querySelectorAll(sel); return nodes[nodes.length - 1] || null }
          catch { return null }
        }
        const items = []
        for (const f of flights) {
          const fromUser = f.from === 'me'
          const startEl = fromUser
            ? (f.anchorKey ? find('[data-key="' + selectorEscape(f.anchorKey) + '"] .tk-bubbleUser') : null) || last('.tk-msgUser .tk-bubbleUser')
            : last('[data-bot="' + selectorEscape(f.from) + '"]')
          const targetEl = find('[data-live-bot="' + selectorEscape(f.target) + '"] .tk-msgAvatar')
          if (!startEl || !targetEl) continue
          const sRect = startEl.getBoundingClientRect()
          const tRect = targetEl.getBoundingClientRect()
          // User messages sit on the right: launch from the bubble's right edge.
          // A relay source is a bot row on the left; leave from that row's avatar.
          const start = local(sRect, fromUser ? sRect.width - 10 : 16, sRect.height / 2)
          const end = local(tRect, tRect.width / 2, tRect.height / 2)
          items.push({ ...f, geometry: buildFlightGeometry(start, end) })
        }
        const next = {
          width: Math.max(rootEl.scrollWidth, 1),
          height: Math.max(rootEl.scrollHeight, 1),
          items,
        }
        if (JSON.stringify(next) !== JSON.stringify(measuredRef.current)) {
          measuredRef.current = next
          setMeasured(next)
          setBox({ width: next.width, height: next.height })
        }
      }, [signature, flights, scrollRef, resizeTick])
      if (!measured || !measured.items.length || !box) return null
      return h(React.Fragment, null,
        measured.items.map((f) => h(FlightPlane, {
          key: f.id, geometry: f.geometry, startedAt: f.startedAt, arrived: f.arrived,
          width: box.width, height: box.height,
        })))
    }

    /**
     * Rows for every member that this turn is heading to, in the order the user
     * still cares about: global targets first, then live rows from `/work`.
     * Answered members drop out as their replies land.
     */
    function LivePresence({ pending, work, events, entries, lastUserKey, labelOf, scrollRef }) {
      const since = pending ? Number(pending.since) || 0 : 0
      const answered = new Set()
      for (const ev of events || []) {
        const d = ev.detail || {}
        if(pending?.threadId && d.threadId && pending.threadId!==d.threadId)continue
          if (((ev.kind === 'reply' && d.interim !== true) || ev.kind === 'send-failed' || ev.kind === 'turn-stopped' || ev.kind === 'send-paused')
          && (!since || (Number(ev.ts) || 0) >= since - 1500) && d.bot) answered.add(String(d.bot))
      }
      const activeRows = (work || []).filter((w) => w && w.bot && !w.endedAt)
      const waiting = pending && Array.isArray(pending.targets)
        ? pending.targets.filter((name) => name && !answered.has(String(name)))
        : []
      const byName = new Map()
      for (const w of (work || [])) if (w && w.bot) byName.set(String(w.bot), w)
      const names = []
      for (const w of activeRows) { const n = String(w.bot); if (!names.includes(n)) names.push(n) }
      for (const n of waiting) { const name = String(n); if (!names.includes(name)) names.push(name) }
      const live = names.filter((name) => {
        const w = byName.get(name)
        if (answered.has(name) && (!w || w.endedAt)) return false
        if (!pending && (!w || w.endedAt)) return false
        return true
      })
      if (!live.length) return null
      const lastBotKeys = new Map()
      for (const m of entries || []) if (m.type === 'bot' && m.bot) lastBotKeys.set(String(m.bot), m.key)
      const flights = live.map((name) => {
        const w = byName.get(name)
        const from = (w && w.flightFrom) || 'me'
        const arrived = Boolean(w && (w.thought || w.preview || w.stage === 'reply'))
        return {
          id: ((pending && pending.id) || 'live') + '|' + name,
          target: name, from,
          anchorKey: from === 'me' ? (lastUserKey || '') : (lastBotKeys.get(from) || ''),
          startedAt: w ? Number(w.startedAt) || since : since,
          arrived,
        }
      })
      return h(React.Fragment, null,
        live.map((name) => {
          const w = byName.get(name)
          if(w&&!w.endedAt&&w.stage==='reply'&&w.liveText)return null
          const stage = w && !w.endedAt ? w.stage : 'queued'
          const label = name === '__route__' ? '路由' : (labelOf(name) || name)
          return h(LiveBotPresence, {
            key: (pending && pending.id || 'live') + '|' + name,
            name: label, bot: name, row: stage === 'queued' ? null : w, stage, since: w ? w.startedAt : since,
          })
        }),
        h(FlightLayer, { flights, scrollRef }))
    }

    // A bot waits this long for the operator before its request lapses; the
    // host's own wait in the tool is the same length.
    const APPROVAL_WAIT_MS = 10 * 60 * 1000
    const APPROVAL_KIND = {
      command: '命令', write: '写入', publish: '发布', delete: '删除', read: '读取',
      'bot-request': '操作', 'acp-permission': '外部 Agent',
    }
    /**
     * One approval in the transcript: what a bot is about to do, what it
     * touches and how to undo it, and the three answers. The buttons leave
     * once the request is decided, has lapsed, or is no longer on the host.
     */
    function ApprovalCard({ m, now, timeText, fresh, onDecide }) {
      const [busy, setBusy] = useState('')
      const [gone, setGone] = useState(false)
      const [local, setLocal] = useState(null)
      const [err, setErr] = useState('')
      const lapsed = m.status === 'pending' && Number(now) - Number(m.ts) > APPROVAL_WAIT_MS
      // A successful decision updates the card at once instead of waiting for
      // the stream; a transient failure keeps the buttons for a retry.
      const shown = local || (m.status === 'denied' ? { status: 'denied', decision: 'deny' }
        : (m.status === 'approved' ? { status: 'approved', decision: m.decision || '' } : null))
      const state = gone ? 'gone' : ((lapsed && !shown) ? 'expired' : (shown ? shown.status : m.status))
      const decide = (decision) => {
        if (busy || !onDecide) return
        setBusy(decision)
        setErr('')
        Promise.resolve()
          .then(() => onDecide(m.id, decision))
          .then((res) => {
            if (res && typeof res === 'object') {
              if (res.ok) setLocal({ status: decision === 'deny' ? 'denied' : 'approved', decision })
              else if (res.definitive) setGone(true)
              else setErr(String(res.error || '提交失败'))
              return
            }
            if (res === true) setLocal({ status: decision === 'deny' ? 'denied' : 'approved', decision })
            else if (res === false) setGone(true)
          })
          .catch((e) => {
            const message = String((e && e.message) || '提交失败')
            if (/no such approval|already decided|unknown decision|专项操作/.test(message)) setGone(true)
            else setErr(message)
          })
          .then(() => setBusy(''))
      }
      const decision = shown ? shown.decision : ''
      const label = busy ? '提交中'
        : state === 'pending' ? '待审批'
          : state === 'approved' ? (decision === 'allow-session' ? '本会话允许' : '已批准')
            : state === 'denied' ? '已拒绝'
              : state === 'expired' ? '已过期' : '已失效'
      return h('div', {
        className: 'tk-approval is-' + state, 'data-key': m.key, 'data-approval': m.id,
        'data-state': state, 'data-fresh': fresh ? 'true' : undefined,
        role: 'group', 'aria-label': (m.who || m.bot || '') + ' · ' + label,
      },
        h('div', { className: 'tk-approvalHead' },
          h('span', { className: 'tk-msgAvatar', style: avatarStyle(m.bot) }, initial(m.bot || m.who)),
          h('span', { className: 'tk-approvalWho' }, m.who || m.bot),
          m.kind ? h('span', { className: 'tk-approvalKind' }, APPROVAL_KIND[m.kind] || m.kind) : null,
          h('span', { className: 'tk-approvalState' }, label),
          h('span', { className: 'tk-approvalTime', title: absTime(m.ts) }, timeText(m.ts))),
        h('div', { className: 'tk-approvalTitle' }, m.title || '（无标题）'),
        m.command ? h('pre', { className: 'tk-approvalCode' }, h('code', null, m.command)) : null,
        m.path ? h('div', { className: 'tk-approvalPath' }, m.path) : null,
        m.detail ? h('div', { className: 'tk-approvalDetail' }, m.detail) : null,
        state === 'pending' && onDecide ? h(React.Fragment, null,
          h('div', { className: 'tk-approvalActions' },
            h('button', { type: 'button', className: 'tk-approvalBtn is-ok', disabled: !!busy, onClick: () => decide('approve') }, '批准'),
            m.kind!=='project-once'?h('button', { type: 'button', className: 'tk-approvalBtn', disabled: !!busy, onClick: () => decide('allow-session') }, '本会话允许'):null,
            h('button', { type: 'button', className: 'tk-approvalBtn is-no', disabled: !!busy, onClick: () => decide('deny') }, '拒绝')),
          err ? h('div', { className: 'tk-approvalError', role: 'alert' }, err) : null) : null)
    }

    function Conversation({ entries, total, q, scrollRef, onScroll, onResend, onReply, onPin, onTask, onHandoff, onLink, onEdit, onFindText, pins, reactions, onReact, focusKey, jumpText, onJumpUsed, failedKeys, now, pending, work, events, scrollPct, timeMode, loading, jump, unread, onJump, hasMore, loadingOlder, onLoadEarlier, labelOf, onStart, roomKey, room, teamCount, onApproval,onTopic,onOpenJob,onStopJob,onAmendJob,onResumeJob }) {
      const openedRef = useRef('')
      const needsLatestRef = useRef(true)
      useLayoutEffect(() => {
        // Room changes and the first event page are one visual transaction. Do
        // it before paint; a passive effect let the browser restore old history
        // after us, which is why every room used to open at the top.
        if (openedRef.current !== roomKey) {
          openedRef.current = roomKey
          needsLatestRef.current = true
        }
        if (needsLatestRef.current) {
          snapConvoToLatest(scrollRef && scrollRef.current)
          if (entries.length) needsLatestRef.current = false
        }
      }, [roomKey, entries.length, scrollRef])
      const hl = makeHighlighter(q)
      const [expanded, setExpanded] = useState(() => new Set())
      const [reactFor, setReactFor] = useState('')
      const timeText = (ts) => (timeMode === 'abs' ? hhmm(ts) : relTime(ts, now))
      const pinnedSet = new Set((Array.isArray(pins) ? pins : []).map((p) => p.key))
      const failSet = failedKeys instanceof Set ? failedKeys : new Set()
      // Only rows that appear after the first paint get the arrival sweep. The
      // first render of a room is history, not news.
      const seenKeysRef = useRef(new Set())
      const seenReadyRef = useRef(false)
      const freshKeys = new Set()
      if (seenReadyRef.current) {
        for (const m of entries) if (m && m.key && !seenKeysRef.current.has(m.key)) freshKeys.add(m.key)
      }
      useEffect(() => {
        for (const m of entries) if (m && m.key) seenKeysRef.current.add(m.key)
        seenReadyRef.current = true
      }, [entries])
      const lastUserKey = (() => {
        for (let i = entries.length - 1; i >= 0; i--) if (entries[i].type === 'user') return entries[i].key
        return ''
      })()
      const scrollToKey = useCallback((key) => {
        const el = scrollRef && scrollRef.current
        if (!el || !key) return false
        const nodes = el.querySelectorAll('[data-key]')
        for (const node of nodes) {
          if (node.getAttribute('data-key') === key) {
            node.scrollIntoView({ block: 'center', behavior: 'smooth' })
            node.classList.remove('tk2-flash')
            void node.offsetWidth
            node.classList.add('tk2-flash')
            node.dataset.focus = 'true'
            setTimeout(() => { node.classList.remove('tk2-flash'); delete node.dataset.focus }, 2500)
            return true
          }
        }
        return false
      }, [scrollRef])
      useEffect(() => {
        if (focusKey) scrollToKey(focusKey)
      }, [focusKey, scrollToKey])
      useEffect(() => {
        const needle = String(jumpText || '').trim()
        if (!needle) return
        const hit = entries.find((m) => String(m.text || '').includes(needle))
        if (!hit) return
        // One jump, then clear: leaving the needle set re-fired this effect on
        // every new entry and kept yanking the view back to the quoted message.
        scrollToKey(hit.key)
        if (typeof onJumpUsed === 'function') onJumpUsed()
      }, [jumpText, entries, scrollToKey, onJumpUsed])
      const toggleExpand = (key) => setExpanded((cur) => {
        const next = new Set(cur)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      const body = []
      if (loading && !entries.length) {
        body.push(h('div', { className: 'tk4-msgSkel', key: 'skel', role: 'status', 'aria-label': '正在加载对话' },
          Array.from({ length: 5 }, (_, i) => h('div', {
            className: 'tk4-msgSkelRow' + (i % 2 ? ' is-user' : ''), key: i,
          },
            h('span', { className: 'tk4-msgSkelAvatar' }),
            h('div', { className: 'tk4-msgSkelBody' },
              h('span', { className: 'tk4-msgSkelLine w60' }),
              h('span', { className: 'tk4-msgSkelLine w90' }))))))
      }
      if (hasMore || loadingOlder) {
        body.push(h('div', { className: 'tk-earlierRow', key: 'earlier' },
          h('button', {
            type: 'button', className: 'tk-earlierBtn', disabled: !!loadingOlder,
            onClick: onLoadEarlier,
          },
            loadingOlder ? h('span', { className: 'tk-spin' }) : icon('up'),
            loadingOlder ? '加载中…' : '加载更早的消息')))
      }
      if (!entries.length && !loading) {
        body.push(total === 0
          ? h(Welcome,{key:'intro',room,teamCount,onStart})
          : h('div', { className: 'tk-empty', key: 'nomatch' },
            h('span', { className: 'tk-emptyOrb' }, icon('search')),
            h('span', { className: 'tk-emptyTitle' }, '没有匹配的消息'),
            h('span', { className: 'tk-emptyHint' }, '换个关键词，或清空搜索看完整对话。')))
      } else {
        let lastDay = ''
        let prev = null
        for (let idx = 0; idx < entries.length; idx++) {
          const m = entries[idx]
          if (!q && unread > 0 && idx === entries.length - unread) {
            body.push(h('div', { className: 'tk2-newDivider', key: 'new-divider' }, '新消息'))
          }
          if (m.ts) {
            const day = dayLabel(m.ts, now)
            if (day !== lastDay) {
              body.push(h('div', { className: 'tk-dateSep', key: 'day-' + m.key },
                h('span', null, day)))
              lastDay = day
              prev = null
            }
          }
          if(m.type==='job'){
            body.push(h(AssignmentCard,{key:m.key,job:m.job,onOpen:onOpenJob,onStop:onStopJob,onAmend:onAmendJob,onResume:onResumeJob}))
            prev=null
            continue
          }
          if(m.type==='review'){
            body.push(h(ReviewReceipt,{key:m.key,review:m.review,labelOf,onTopic}))
            prev=null
            continue
          }
          if (m.type === 'route') {
            body.push(h('div', { className: 'tk-routeChip', key: m.key, 'data-key': m.key },
              h('span', { className: 'tk-dot ' + (m.fallback ? 'queue' : 'ok') }),
              hl ? hl(m.text, m.key) : m.text))
            prev = null
            continue
          }
          if (m.type === 'approval') {
            body.push(h(ApprovalCard, { key: m.key, m, now, timeText, fresh: freshKeys.has(m.key), onDecide: onApproval }))
            prev = null
            continue
          }
          const grouped = !!(prev && prev.type === 'bot' && m.type === 'bot' && prev.bot === m.bot && m.ts && prev.ts && m.ts - prev.ts < 5 * 60 * 1000)
          const mineReactions = reactions && reactions[m.key] ? reactions[m.key] : {}
          const reactionRow = h('div', { className: 'tk2-reactions' + (Object.keys(mineReactions).length ? ' has' : '') },
              Object.keys(mineReactions).map((emoji) => h('button', {
                key: emoji, type: 'button', className: 'tk2-reaction', 'data-mine': 'true',
                title: '取消 ' + emoji, onClick: () => onReact && onReact(m.key, emoji),
              }, emoji)),
              h('button', {
                type: 'button', className: 'tk2-reaction', title: '添加回应',
                onClick: () => setReactFor(reactFor === m.key ? '' : m.key),
              }, '＋'),
              reactFor === m.key ? h('span', { className: 'tk2-reactPop' },
                ['👍', '✅', '🔥', '👀'].map((emoji) => h('button', {
                  key: emoji, type: 'button', title: '回应 ' + emoji,
                  onClick: () => { if (onReact) onReact(m.key, emoji); setReactFor('') },
                }, emoji))) : null)
          const pinBtn = onPin ? () => onPin(m) : null
          const taskBtn = onTask ? () => onTask(m) : null
          const handoffBtn = onHandoff ? () => onHandoff(m) : null
          if (m.type === 'user') {
            const failed = failSet.has(m.key)
            const sending = !failed && m.key === lastUserKey && !!pending && (!pending.threadId || !m.threadId || pending.threadId===m.threadId)
            body.push(h('div', { className: 'tk-msg tk-msgUser', key: m.key, 'data-key': m.key, 'data-fresh': freshKeys.has(m.key) ? 'true' : undefined },
              h('div', { className: 'tk-msgMeta' },
                h('span', { className: 'tk-msgWho tk-srOnly' }, '你'),
                failed
                  ? h('button', { type: 'button', className: 'tk2-delivery failed', title: '上次投递失败，点击重试', onClick: onResend ? () => onResend(m) : undefined },
                    icon('alert'), '失败 · 重试')
                  : sending
                    ? h('span', { className: 'tk2-delivery' }, h('span', { className: 'tk-spin' }), pending.threadId?'已接收 · 处理中':'发送中')
                    : h('span', { className: 'tk2-delivery sent',title:'发给 '+labelOf(m.bot) }, icon('checkCircle'), h('span',null,m.review?'并行会审':labelOf(m.bot))),
                h('span', { title: absTime(m.ts) }, timeText(m.ts)),
                m.threadId?h('button',{type:'button',className:'bt-inline',onClick:()=>onTopic(m.threadId)},'话题'):null,
                h(MessageActions, {
                  text: m.text, onResend: onResend ? () => onResend(m) : null,
                  onEdit: onEdit ? () => onEdit(m) : null,
                  onReply: onReply ? () => onReply(m) : null,
                  onPin: pinBtn, pinned: pinnedSet.has(m.key), onTask: taskBtn, onHandoff: handoffBtn,
                  onLink: onLink ? () => onLink(m) : null,
                }),
              ),
              h('div', { className: 'tk-bubbleUser' },
                m.quote ? h('div', {
                  className: 'tk-quote', title: '定位原消息', role: 'button', tabIndex: 0,
                  onClick: () => onFindText && onFindText(m.quote.text),
                  onKeyDown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && onFindText) { e.preventDefault(); onFindText(m.quote.text) } },
                },
                  h('span', { className: 'tk-msgAvatar', style: avatarStyle(m.quote.bot || 'me') }, initial(m.quote.bot || 'me')),
                  h('span', { className: 'tk-quoteWho' }, '回复 ' + (m.quote.who || '消息')),
                  h('span', { className: 'tk-quoteText' }, quoteSnippet(m.quote.text, 120))) : null,
                hl ? hl(m.text || '', m.key) : (m.text || '（空消息）')),
              reactionRow,
            ))
            prev = m
            continue
          }
          if (m.type === 'bot') {
            const long = String(m.text || '').length > 1400
            const open = expanded.has(m.key)
            const content = h(React.Fragment, null,
              h('div', { className: 'tk-bubbleBot' + (long && !open ? ' is-collapsed' : '') }, mdBlocks(m.text, m.key, hl)),
              long ? h('button', {
                type: 'button', className: 'tk2-expandBtn',
                onClick: () => toggleExpand(m.key),
              }, icon(open ? 'up' : 'down'), open ? '收起长消息' : '展开全文（约 ' + String(m.text.length) + ' 字）') : null)
            body.push(h('div', { className: 'tk-msg tk-msgBot' + (grouped ? ' tk2-msgGrouped' : ''), key: m.key, 'data-key': m.key, 'data-source-id':m.sourceId, 'data-bot': m.bot, 'data-fresh': freshKeys.has(m.key) ? 'true' : undefined },
              h('span', { className: 'tk-msgAvatar', style: avatarStyle(m.bot) }, initial(m.bot || m.who)),
              h('div', { className: 'tk-msgBody' },
                h('div', { className: 'tk-msgMeta' },
                  h('span', { className: 'tk-msgWho' }, m.who || m.bot),
                  m.summary||m.delegated?h('span',{className:'ws-summary-tag'},m.delegated?(m.reportMode==='plain'?'简明汇报':m.reportMode==='fallback'?'汇报提示':'成员回报'):'会审汇总'):null,
                  h('span', { title: absTime(m.ts) }, timeText(m.ts)),
                  m.durationMs ? h('span', { className: 'tk-msgDur' }, '用时 ' + fmtDuration(m.durationMs)) : null,
                m.threadId?h('button',{type:'button',className:'bt-inline',onClick:()=>onTopic(m.threadId)},'话题'):null,
                  h(MessageActions, {
                    text: m.text, onReply: onReply ? () => onReply(m) : null,
                    onPin: pinBtn, pinned: pinnedSet.has(m.key), onTask: taskBtn, onHandoff: handoffBtn,
                    onLink: onLink ? () => onLink(m) : null,
                  }),
                ),
                long ? h('div', { className: 'tk2-longWrap' }, content) : content,
                m.original ? h('details',{className:'ws-original'},
                  h('summary',null,m.reportFailed?'查看失败详情':'查看成员原文与交付物'),
                  h('div',{className:'tk-bubbleBot ws-original-body'},mdBlocks(m.original,m.key+'-original',null))) : null,
                reactionRow,
              ),
            ))
            prev = m
            continue
          }
          body.push(h('div', { className: 'tk-sysRow' + (m.error ? ' tk-sysErr' : ''), key: m.key, 'data-key': m.key, 'data-fresh': freshKeys.has(m.key) ? 'true' : undefined },
            h('span', { className: 'tk-dot ' + (m.error ? 'err' : '') }),
            h('span', { className: 'tk-sysText' }, hl ? hl(m.text, m.key) : m.text),
            h('span', { className: 'tk-sysTime', title: absTime(m.ts) }, timeText(m.ts))))
          prev = null
        }
      }
      // Muse-style live reply: a bot's current step streams into a chat bubble while
      // the model is still writing. The settled reply event takes over when the
      // step ends; the bubble is plain text so half-written Markdown cannot
      // flicker into a different layout.
      const latestReplyText = new Map()
      for (const ev of events || []) {
        if (ev.kind !== 'reply') continue
        const d = ev.detail || {}
        if (d.bot) latestReplyText.set(String(d.bot), String(d.text || ''))
      }
      for (const w of (work || [])) {
        if (!w || w.endedAt || w.stage !== 'reply' || !w.liveText) continue
        const text = String(w.liveText)
        const settled = latestReplyText.get(String(w.bot)) || ''
        // The step's settled text (an interim line) may still be longer than
        // the deltas rendered so far; do not show the same words twice.
        if (settled && (settled === text || settled.startsWith(text))) continue
        const who = labelOf ? labelOf(w.bot) : (w.bot || '')
        body.push(h('div', {
          className: 'tk-msg tk-msgBot tk2-liveReply', key: 'live:' + String(w.bot), 'data-bot': w.bot,
        },
          h('span', { className: 'tk-msgAvatar', style: avatarStyle(w.bot) }, initial(w.bot)),
          h('div', { className: 'tk-msgBody' },
            h('div', { className: 'tk-msgMeta' }, h('span', { className: 'tk-msgWho' }, who)),
            h('div', { className: 'tk-bubbleBot' }, text))))
      }
      // Work is rendered below the transcript by TeamPage, not inside its
      // scrollable body; auto-follow must never scroll the live header away.
      const live = LivePresence({
        pending, work, events: events || [], entries,
        lastUserKey, labelOf, scrollRef,
      })
      if (live) body.push(live)
      if (jump) {
        body.push(h('button', {
          type: 'button', className: 'tk-jumpBtn tk4-jump', key: 'jump-' + unread, onClick: onJump,
          style: { '--p': String(Math.max(0, Math.min(1, Number(scrollPct) || 0))) },
          title: '回到最新消息',
        },
          icon('down'), unread > 0 ? '有 ' + unread + ' 条新消息' : '回到最新',
          h('span', { className: 'tk4-jumpBar', 'aria-hidden': 'true' })))
      }
      return h('div', { className: 'tk-convo', ref: scrollRef, onScroll },
        h('div', { className: 'tk-anchor', key: 'anchor' }), body)
    }

    function TaskCard({ t, burst, onOpen, onAction, labelOf, onDragStartTask, onDragEndTask }) {
      const stop = (e) => { e.stopPropagation() }
      const act = (e, op) => { e.stopPropagation(); onAction(t, op) }
      const blocked = t.status === 'pending' && t.ready === false
      return h('div', {
        className: 'tk-task' + (burst ? ' tk4-successGlow' : ''), 'data-status': t.status, 'data-burst': burst ? 'true' : undefined,
        draggable: true,
        onDragStart: (e) => {
          try { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move' } catch { /* drag data is best-effort */ }
          e.currentTarget.dataset.dragging = 'true'
          if (onDragStartTask) onDragStartTask(t)
        },
        onDragEnd: (e) => {
          delete e.currentTarget.dataset.dragging
          if (onDragEndTask) onDragEndTask(t)
        },
        onClick: () => onOpen(t),
      },
        burst ? h('span', { className: 'tkx-taskBurst', 'aria-hidden': 'true' },
          Array.from({ length: 8 }, (_, i) => h('i', { key: i, style: { '--a': (i * 45) + 'deg' } }))) : null,
        h('div', { className: 'tk-taskMain' },
          h('button', {
            type: 'button', className: 'tk-taskSubject tk-taskOpen',
            title: '查看任务详情', onClick: (e) => { e.stopPropagation(); onOpen(t) },
          }, t.subject || t.id),
          h('div', { className: 'tk-taskMeta' },
            h('span', { className: 'tk-taskId' }, t.id),
            t.ownerName ? h('span', null, '负责人 ' + (labelOf ? labelOf(t.ownerName) : t.ownerName)) : null,
            blocked ? h('span', null, '等待依赖') : null,
            Array.isArray(t.blockedBy) && t.blockedBy.length ? h('span', null, '依赖 ' + t.blockedBy.length) : null,
            h('span', { className: 'tk-taskId' }, 'rev ' + t.revision),
          ),
          t.lastError ? h('div', { className: 'tk-taskError' }, t.lastError) : null,
        ),
        h('div', { className: 'tk-taskActions', onClick: stop, onKeyDown: stop },
          t.status === 'pending'
            ? h('button', {
              type: 'button', className: 'tk-taskAction primary', disabled: blocked,
              title: blocked ? '依赖未完成，暂时不能认领' : '认领任务',
              onClick: (e) => act(e, 'claim'),
            }, '认领')
            : null,
          t.status === 'in_progress'
            ? h('button', { type: 'button', className: 'tk-taskAction', onClick: (e) => act(e, 'complete') }, '完成')
            : null,
          t.status === 'in_progress' ? h('button', { type: 'button', className: 'tk-taskAction', onClick: (e) => act(e, 'release') }, '释放') : null,
          t.status === 'completed' ? h('button', { type: 'button', className: 'tk-taskAction', onClick: (e) => act(e, 'reopen') }, '重开') : null,
        ),
      )
    }

    function TaskSheet({ t, onClose, onAction, labelOf }) {
      if (!t) return null
      const deps = Array.isArray(t.blockedBy) ? t.blockedBy : []
      const kv = (k, v) => h('div', { className: 'tk-kv' },
        h('span', { className: 'tk-kvKey' }, k), h('span', { className: 'tk-kvVal' }, v))
      const action = (op, label, primary, disabled, hint) => h('button', {
        type: 'button', className: 'tk-taskAction' + (primary ? ' primary' : ''),
        disabled: !!disabled, title: hint || undefined,
        onClick: () => onAction(t, op),
      }, label)
      const blocked = t.status === 'pending' && t.ready === false
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '任务详情' },
          h('div', { className: 'tk-sheetHead' },
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, t.subject || t.id),
          ),
          h('div', { className: 'tk-sheetBody' },
            h('span', { className: 'tk-sheetLabel' }, '说明'),
            h('div', { className: 'tk-sheetDesc' }, t.description || '（无补充说明）'),
            kv('状态', statusLabel(t.status)),
            kv('编号', t.id),
            kv('修订', 'rev ' + t.revision),
            t.ownerName ? kv('负责人', labelOf ? labelOf(t.ownerName) : t.ownerName) : null,
            kv('依赖', deps.length ? deps.join('、') : '无'),
            t.lastError ? kv('上次失败', t.lastError) : null,
            blocked ? h('div', { className: 'tk-cardHint' }, '还有依赖未完成，暂时不能认领。') : null,
          ),
          h('div', { className: 'tk-sheetFoot' },
            t.status === 'pending' ? action('claim', '认领', true, blocked, blocked ? '依赖未完成，暂时不能认领' : '认领任务') : null,
            t.status === 'in_progress' ? action('complete', '完成', true) : null,
            t.status === 'in_progress' ? action('release', '释放') : null,
            t.status === 'completed' ? action('reopen', '重新打开', true) : null,
          ),
        ),
      )
    }

    function SearchSheet({ room, onClose, onLocate, toast }) {
      const [q, setQ] = useState('')
      const [hits, setHits] = useState([])
      const [total, setTotal] = useState(0)
      const [loading, setLoading] = useState(false)
      const [err, setErr] = useState('')
      const [copied, setCopied] = useState('')
      const [history, setHistory] = useState(() => {
        try {
          const v = JSON.parse(localStorage.getItem('teamkit:searchHistory') || '[]')
          return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, 5) : []
        } catch { return [] }
      })
      const remember = (value) => {
        const t = String(value || '').trim()
        if (!t) return
        // Persist synchronously: Enter may close/unmount this sheet in the same
        // batch, and a state updater would then never run its storage write.
        let current = []
        try {
          const raw = JSON.parse(localStorage.getItem('teamkit:searchHistory') || '[]')
          current = Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x.trim()) : []
        } catch { current = [] }
        const next = [t, ...current.filter((x) => x !== t)].slice(0, 5)
        try { localStorage.setItem('teamkit:searchHistory', JSON.stringify(next)) } catch { /* private mode */ }
        setHistory(next)
      }
      useEffect(() => {
        const needle = q.trim()
        if (!room || needle.length < 1) { setHits([]); setTotal(0); return undefined }
        let alive = true
        setLoading(true)
        setErr('')
        // The previous query's rows must not sit under the new one: a slow
        // response used to keep showing hits that matched the old word.
        setHits([])
        setTotal(0)
        const t = setTimeout(async () => {
          try {
            const r = await getJSON(API + '/search?room=' + encodeURIComponent(room.name) + '&q=' + encodeURIComponent(needle) + '&limit=50')
            if (!alive) return
            if (!r.ok) throw new Error(r.error || '搜索失败')
            setHits(Array.isArray(r.hits) ? r.hits : [])
            setTotal(Number(r.total) || 0)
          } catch (e) { if (alive) setErr(e.message) } finally { if (alive) setLoading(false) }
        }, 220)
        return () => { alive = false; clearTimeout(t) }
      }, [q, room && room.name])
      const copy = async (hit) => {
        const ok = await copyText(hit.text)
        setCopied(ok ? hit.key : '')
        if (toast) toast(ok ? '已复制这条历史原文' : '复制失败', ok ? undefined : 'err')
        setTimeout(() => setCopied(''), 1400)
      }
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '全库搜索' },
          h('div', { className: 'tk-sheetHead' },
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, '全库搜索')),
          h('div', { className: 'tk-sheetBody' },
            h('div', { className: 'tk2-field' }, icon('search'),
              h('input', {
                autoFocus: true, value: q, placeholder: '搜索本房间全部历史（含未加载页）', 'aria-label': '全库搜索关键词',
                onChange: (e) => setQ(e.target.value),
                onKeyDown: (e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  remember(q)
                  if (hits[0] && onLocate) { onLocate(hits[0]); onClose() }
                },
              }),
              loading ? h('span', { className: 'tk-spin' }) : null),
            !q && history.length ? h('div', { className: 'tk4-searchHistory' },
              h('span', { className: 'tk4-searchHistoryLabel' }, '最近搜索'),
              history.map((v) => h('button', {
                key: v, type: 'button', className: 'tk4-searchChip', title: v,
                onClick: () => { remember(v); setQ(v) },
              }, v))) : null,
            h('div', { className: 'tk2-hint', style: { margin: '7px 0' } },
              q ? (loading ? '搜索中…' : '共 ' + total + ' 条命中' + (hits.length < total ? '，显示前 ' + hits.length + ' 条' : '')) : '输入关键词'),
            err ? h('div', { className: 'tk-alert', role: 'alert', style: { width: '100%', margin: 0 } }, err) : null,
            hits.length ? h('div', { className: 'tk2-searchHits', role: 'list', style: { position: 'static', maxHeight: '58vh' } },
              hits.map((hit) => h('div', { key: hit.key, className: 'tk2-hit', role: 'listitem' },
                h('div', { className: 'tk2-hitTop' },
                  h('span', null, hit.kindLabel || (hit.kind === 'send' ? '你发出的消息' : '回复')),
                  hit.kind === 'send' ? null : h('span', null, hit.botLabel || hit.bot || ''),
                  h('span', null, new Date(hit.ts).toLocaleString()),
                  h('span', { style: { marginLeft: 'auto', display: 'flex', gap: 4 } },
                    h('button', { type: 'button', className: 'tk2-cardAction', onClick: () => copy(hit) }, copied === hit.key ? '已复制' : '复制'),
                    onLocate ? h('button', {
                      type: 'button', className: 'tk2-cardAction',
                      onClick: () => { onLocate(hit); onClose() },
                    }, '定位') : null)),
                h('div', { className: 'tk2-hitText', title: hit.text },
                  hit.matchStart != null && hit.matchEnd != null
                    ? h(React.Fragment, null,
                      hit.text.slice(0, hit.matchStart),
                      h('mark', null, hit.text.slice(hit.matchStart, hit.matchEnd)),
                      hit.text.slice(hit.matchEnd))
                    : hit.text))))
              : (q && !loading ? h('div', { className: 'tk2-emptyMini' }, icon('search'), '没有命中，换个词试试。') : null),
          )),
      )
    }

    function ShortcutsSheet({ isMac, onClose, sendKey }) {
      const mod = isMac ? '⌘' : 'Ctrl'
      const [q, setQ] = useState('')
      const rows = [
        ['命令面板', [mod, 'K']],
        ['房间内搜索', [mod, 'F']],
        ['专注模式', [mod, 'Shift', 'J']],
        ['切换房间', ['Alt', '1…9']],
        ['上一个 / 下一个房间', ['[', ']']],
        ['聚焦输入框', ['/']],
        sendKey === 'mod' ? ['发送消息', [mod, 'Enter'], 'Enter 换行'] : ['发送消息', ['Enter'], 'Shift+Enter 换行'],
        ['粘贴截图 / 拖入文件', [mod, 'V']],
        ['点名成员', ['@']],
        ['斜杠命令', ['/task', '/summary', '/handoff']],
        ['关闭弹层 / 取消回复', ['Esc']],
        ['打开本帮助', ['?']],
      ]
      const needle = q.trim().toLowerCase()
      const shown = needle ? rows.filter(([label, keys]) => (label + ' ' + keys.join(' ')).toLowerCase().includes(needle)) : rows
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet tk-shortcuts', role: 'dialog', 'aria-modal': 'true', 'aria-label': '键盘快捷键' },
          h('div', { className: 'tk-sheetHead' },
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, '键盘快捷键'),
          ),
          h('div', { className: 'tk-sheetBody' },
            h('div', { className: 'tk2-shortcutSearch' },
              icon('search'),
              h('input', {
                autoFocus: true, value: q, placeholder: '搜索快捷键或命令', 'aria-label': '搜索快捷键',
                onChange: (e) => setQ(e.target.value),
              })),
            h('div', { className: 'tk-shortcutList' },
              shown.map(([label, keys], i) => h('div', { className: 'tk2-shortcutRow', key: label + i },
                h('span', null, label),
                h('span', { className: 'tk-keys' }, keys.map((k) => h('kbd', { key: k, className: 'tk-kbd' }, k)))))),
            !shown.length ? h('div', { className: 'tk2-emptyMini' }, icon('search'), '没有匹配的快捷键') : null,
            h('div', { className: 'tk-cardHint' }, '在输入框内输入 ? 不会触发帮助；先按 Esc 退出输入。'),
          ),
        ),
      )
    }

    function PlaybookSheet({ playbooks, lead, labelOf, onRun, onClose }) {
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '流程' },
          h('div', { className: 'tk-sheetHead' },
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, '流程'),
            h('span', { className: 'tk-countPill' }, String(playbooks.length)),
          ),
          h('div', { className: 'tk-sheetBody' },
            h('div', { className: 'tk-cardHint' }, '流程交给 ' + (labelOf(lead) || lead) + ' 执行；人工确认项会先停下询问。'),
            playbooks.map((p, i) => h('section', { className: 'tk-play', key: (p.name || '') + ':' + i },
              h('div', { className: 'tk-playHead' },
                h('span', { className: 'tk-playName' }, p.name || '未命名流程'),
                h('span', { className: 'tk-playCount' }, (p.steps || []).length + ' 步')),
              h('ol', { className: 'tk-playSteps' },
                (p.steps || []).map((s, j) => h('li', { key: j }, s))),
              h('button', {
                type: 'button', className: 'tk-btn primary tk-playRun',
                onClick: () => onRun(p),
              }, icon('send'), '交给 ' + (labelOf(lead) || lead)),
            )),
          ),
        ),
      )
    }

    function RunsSheet({ runs, loading, onClose, labelOf }) {
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '工作记录' },
          h('div', { className: 'tk-sheetHead' },
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, '工作记录'),
            h('span', { className: 'tk-countPill' }, String(runs.length)),
          ),
          h('div', { className: 'tk-sheetBody' },
            loading
              ? h('div', { className: 'tk-runSkel' }, h('span', { className: 'tk-skelBar', style: { height: 46 } }),
                h('span', { className: 'tk-skelBar', style: { height: 46 } }), h('span', { className: 'tk-skelBar', style: { height: 46 } }))
              : !runs.length
                ? h('div', { className: 'tk-runEmpty' }, icon('history'), h('span', null, '还没有工作记录'), h('span', { className: 'tk-cardHint' }, '下一次投递后，这里会保留成员、耗时和工具步骤摘要。'))
                : runs.map((ev) => {
                  const d = ev.detail || {}
                  const steps = Array.isArray(d.steps) ? d.steps : []
                  const who = d.bot === '__route__' ? '路由' : (labelOf ? labelOf(d.bot) : d.bot)
                  return h('details', { className: 'tk-run', key: String(ev.ts) + ':' + (d.bot || '') },
                    h('summary', { className: 'tk-runHead' },
                      h('span', { className: 'tk-runDot', 'data-state': d.status === 'error' ? 'error' : 'done' }),
                      h('span', { className: 'tk-runBot' }, who || '成员'),
                      h('span', { className: 'tk-runMeta' }, d.status === 'error' ? '中断' : '完成'),
                      h('span', { className: 'tk-runMeta' }, fmtElapsed(d.elapsedMs)),
                      h('span', { className: 'tk-runMeta' }, steps.length + ' 步'),
                      h('span', { className: 'tk-runTime', title: absTime(ev.ts) }, relTime(ev.ts, Date.now()))),
                    h('div', { className: 'tk-runSteps' },
                      steps.length
                        ? steps.map((s, i) => h('div', { key: i, className: 'tk-runStep', 'data-state': s.state || 'done' },
                          h('span', { className: 'tk-runStepMark', 'aria-hidden': 'true' }, s.state === 'failed' ? '✕' : (s.state === 'now' ? '●' : '✓')),
                          s.label))
                        : h('div', { className: 'tk-runStep' }, '没有工具步骤')))
                })
          ),
        ),
      )
    }

    /** Provider select + free-form model id with catalog suggestions. */
    function ModelFields({ models, provider, model, onChange, listKey, compact }) {
      const rows = models && Array.isArray(models.providers) ? models.providers : []
      const selected = provider ? rows.find((p) => p.id === provider) : null
      // A failed catalog or a failed single provider used to fail silently:
      // the select just came back empty with no reason. Surface the backend's
      // own error line so the operator knows whether to retry or hand-type.
      const problem = models && models.ok === false && models.error
        ? String(models.error)
        : (selected && selected.error ? String(selected.error) : '')
      const options = modelOptions(models, provider)
      const id = modelListId(listKey)
      const unknown = provider && !rows.some((p) => p.id === provider)
      return h('div', { className: 'tk-modelFields' + (compact ? ' compact' : '') },
        h('label', { className: 'tk-modelField' },
          h('span', { className: 'tk-modelLabel' }, '提供方'),
          h('select', {
            className: 'tk-modelSelect', value: provider,
            'aria-label': '模型提供方',
            onChange: (e) => {
              const next = e.target.value
              onChange({ provider: next, model: next === provider ? model : '' })
            },
          },
            h('option', { value: '' }, '默认'),
            unknown ? h('option', { value: provider }, provider) : null,
            rows.map((p) => h('option', { key: p.id, value: p.id }, p.name || p.id)))),
        h('label', { className: 'tk-modelField' },
          h('span', { className: 'tk-modelLabel' }, '模型'),
          h('input', {
            className: 'tk-modelInput', value: model, list: id, autoComplete: 'off', spellCheck: false,
            placeholder: '留空=全局默认，也可直接填模型 ID',
            'aria-label': '模型 ID',
            onChange: (e) => onChange({ provider, model: e.target.value }),
          }),
          h('datalist', { id }, options.map((m) => h('option', {
            key: (m.provider || provider) + ':' + m.id,
            value: m.id,
          }, (m.name || m.id) + (m.provider && !provider ? ' · ' + m.provider : ''))))),
        problem ? h('div', { className: 'tk-formErr' }, problem) : null,
      )
    }

    /** Per-bot settings: avatar click opens this, including model/external mode. */
    function BotSheet({ room, bot, models, defaultModel, presets, discovered, scanning, onScan, catalog, saving, onClose, onSave, onAddMember, onMemberOp, onInspect, onResume }) {
      const initialAcp = bot.acp && typeof bot.acp === 'object' ? bot.acp : {}
      const initialCli = bot.cli && typeof bot.cli === 'object' ? bot.cli : {}
      const superBot = room.super === true
      const [label, setLabel] = useState(bot.label || '')
      const [persona, setPersona] = useState(bot.persona || '')
      const [provider, setProvider] = useState(bot.provider || '')
      const [model, setModel] = useState(bot.model || '')
      const [contextWindow, setContextWindow] = useState(String(bot.contextWindow || RUN_DEFAULTS.contextWindow))
      const [maxOutputTokens, setMaxOutputTokens] = useState(String(bot.maxOutputTokens || RUN_DEFAULTS.maxOutputTokens))
      const [reasoningEffort, setReasoningEffort] = useState(bot.reasoningEffort || RUN_DEFAULTS.reasoningEffort)
      const [agent, setAgent] = useState(bot.agent === 'acp' ? 'acp' : (bot.agent === 'cli' ? 'cli' : 'native'))
      const [execution, setExecution] = useState(bot.execution || 'auto')
      const [preset, setPreset] = useState(initialAcp.preset || '')
      const [command, setCommand] = useState(initialAcp.command || '')
      const [argsText, setArgsText] = useState((Array.isArray(initialAcp.args) ? initialAcp.args : []).join('\n'))
      const [cwd, setCwd] = useState(initialAcp.cwd || '')
      const [envText, setEnvText] = useState((Array.isArray(initialAcp.env) ? initialAcp.env : []).join('\n'))
      const [permission, setPermission] = useState(initialAcp.permission === 'allow' ? 'allow' : 'reject')
      const [cliPreset, setCliPreset] = useState(initialCli.preset || '')
      const [cliCommand, setCliCommand] = useState(initialCli.command || '')
      const [cliArgsText, setCliArgsText] = useState((Array.isArray(initialCli.args) ? initialCli.args : []).join('\n'))
      const [cliCwd, setCliCwd] = useState(initialCli.cwd || '')
      const [cliEnvText, setCliEnvText] = useState((Array.isArray(initialCli.env) ? initialCli.env : []).join('\n'))
      const [testing, setTesting] = useState(false)
      const [testState, setTestState] = useState(null)
      const [bindingId, setBindingId] = useState('')
      const [bindState, setBindState] = useState(null)
      const [err, setErr] = useState('')
      useEffect(() => {
        const acp = bot.acp && typeof bot.acp === 'object' ? bot.acp : {}
        const cli = bot.cli && typeof bot.cli === 'object' ? bot.cli : {}
        setLabel(bot.label || '')
        setPersona(bot.persona || '')
        setProvider(bot.provider || '')
        setModel(bot.model || '')
        setContextWindow(String(bot.contextWindow || RUN_DEFAULTS.contextWindow))
        setMaxOutputTokens(String(bot.maxOutputTokens || RUN_DEFAULTS.maxOutputTokens))
        setReasoningEffort(bot.reasoningEffort || RUN_DEFAULTS.reasoningEffort)
        setAgent(bot.agent === 'acp' ? 'acp' : (bot.agent === 'cli' ? 'cli' : 'native'))
        setExecution(bot.execution || 'auto')
        setPreset(acp.preset || '')
        setCommand(acp.command || '')
        setArgsText((Array.isArray(acp.args) ? acp.args : []).join('\n'))
        setCwd(acp.cwd || '')
        setEnvText((Array.isArray(acp.env) ? acp.env : []).join('\n'))
        setPermission(acp.permission === 'allow' ? 'allow' : 'reject')
        setCliPreset(cli.preset || '')
        setCliCommand(cli.command || '')
        setCliArgsText((Array.isArray(cli.args) ? cli.args : []).join('\n'))
        setCliCwd(cli.cwd || '')
        setCliEnvText((Array.isArray(cli.env) ? cli.env : []).join('\n'))
        setTestState(null)
        setBindingId('')
        setBindState(null)
        setErr('')
      }, [bot.name, bot.label, bot.persona, bot.provider, bot.model, bot.agent, room.name])
      const lead = room.standalone !== true && bot.name === room.lead
      const catalogHit = catalog && Array.isArray(catalog.bots)
        ? catalog.bots.find((b) => b.name === bot.name) || null
        : null
      const discoveredRows = Array.isArray(discovered) ? discovered : []
      const activePreset = agent === 'cli' ? cliPreset : preset
      const selectedPreset = discoveredRows.find((p) => p.id === activePreset
        && (p.protocol || 'acp') === (agent === 'cli' ? 'cli' : 'acp')) || null
      const bindingFromDiscovered = (p) => {
        const cli = p.protocol === 'cli'
        return {
          preset: String(p.id || ''),
          command: String(p.command || p.path || '').trim(),
          args: (Array.isArray(p.args) ? p.args : []).map((s) => String(s).trim()).filter(Boolean),
          cwd: '',
          env: (Array.isArray(p.env) ? p.env : []).map((s) => String(s).trim()).filter(Boolean),
          ...(cli ? {} : { permission: 'reject' }),
        }
      }
      /**
       * One-click bind: pick a discovered agent, run the ACP handshake when the
       * row is ACP, then persist the binding. CLI rows bind directly because a
       * test would be a billed model turn; the first real message is the test.
       */
      const bindDiscovered = async (p) => {
        if (bindingId || saving) return
        if (!persona.trim()) { setErr('先填写人设，再绑定外部 agent'); return }
        if (p.shellWrapper) {
          setBindState({ id: p.key || p.id, kind: 'err', text: '这是 .cmd/.bat/.ps1 包装脚本，不能按 argv 直接启动；请选择真实可执行文件。' })
          return
        }
        const binding = bindingFromDiscovered(p)
        if (!binding.command) {
          setBindState({ id: p.key || p.id, kind: 'err', text: '这个结果没有可执行路径，换一个或手动填写命令。' })
          return
        }
        const cli = p.protocol === 'cli'
        setErr('')
        setAgent(cli ? 'cli' : 'acp')
        if (cli) {
          setCliPreset(binding.preset)
          setCliCommand(binding.command)
          setCliArgsText(binding.args.join('\n'))
          setCliCwd('')
          setCliEnvText(binding.env.join('\n'))
        } else {
          setPreset(binding.preset)
          setCommand(binding.command)
          setArgsText(binding.args.join('\n'))
          setCwd('')
          setEnvText(binding.env.join('\n'))
          setPermission('reject')
        }
        setTestState(null)
        setBindingId(p.key || p.id)
        setBindState({ id: p.key || p.id, kind: 'pending', text: cli ? '正在保存绑定…' : '正在握手并保存绑定…' })
        try {
          let probe = null
          if (!cli) {
            probe = await postJSON(API + '/acp/test', { acp: binding })
            if (!probe.ok) throw new Error(probe.error || 'ACP 握手失败')
          }
          const res = await onSave({
            label, persona, provider, model, agent: cli ? 'cli' : 'acp',
            contextWindow: Number(contextWindow),
            maxOutputTokens: Number(maxOutputTokens),
            reasoningEffort,
            ...(cli ? { cli: binding } : { acp: binding }),
          })
          if (res === false) throw new Error('绑定保存失败')
          if (typeof res === 'string') throw new Error(res)
          setBindState({
            id: p.key || p.id, kind: 'ok',
            text: cli ? '已绑定 · CLI' : '已绑定 · ' + (probe.sessionId || 'session'),
          })
        } catch (e) {
          setBindState({ id: p.key || p.id, kind: 'err', text: e.message })
          setTestState({ kind: 'err', text: e.message })
        } finally {
          setBindingId('')
        }
      }
      const buildAcp = () => ({
        preset,
        command: command.trim(),
        args: argsText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
        cwd: cwd.trim(),
        env: envText.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean),
        permission,
      })
      const buildCli = () => ({
        preset: cliPreset,
        command: cliCommand.trim(),
        args: cliArgsText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
        cwd: cliCwd.trim(),
        env: cliEnvText.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean),
      })
      const payload = (reset) => superBot
        ? {
          provider, model,
          contextWindow: Number(contextWindow),
          maxOutputTokens: Number(maxOutputTokens),
          reasoningEffort,
          ...(reset ? { reset: true } : {}),
        }
        : {
          label, persona, provider, model, agent,
          contextWindow: Number(contextWindow),
          maxOutputTokens: Number(maxOutputTokens),
          reasoningEffort,
          ...(agent === 'native' ? { execution } : {}),
          ...(agent === 'acp' ? { acp: buildAcp() } : {}),
          ...(agent === 'cli' ? { cli: buildCli() } : {}),
          ...(reset ? { reset: true } : {}),
        }
      const submit = async () => {
        if (!superBot && !persona.trim()) { setErr('人设不能为空'); return }
        if ((superBot || agent === 'native') && provider && !model.trim()) { setErr('选择提供方时也要填写模型'); return }
        if (!superBot && agent === 'acp' && !command.trim()) { setErr('绑定 ACP 时必须填写命令'); return }
        if (!superBot && agent === 'cli' && !cliCommand.trim()) { setErr('绑定 CLI 时必须填写命令'); return }
        if (!Number.isInteger(Number(contextWindow)) || Number(contextWindow) < 1000 || Number(contextWindow) > 10000000) {
          setErr('上下文窗口必须是 1000–10000000 的整数'); return
        }
        if (!Number.isInteger(Number(maxOutputTokens)) || Number(maxOutputTokens) < 256 || Number(maxOutputTokens) > 1000000) {
          setErr('最大输出必须是 256–1000000 的整数'); return
        }
        setErr('')
        try {
          const res = await onSave(payload(false))
          if (res === false) setErr('保存失败')
          else if (typeof res === 'string') setErr(res)
        } catch (e) { setErr(e.message) }
      }
      const resetSession = async () => {
        if (!window.confirm('重置会话？下一轮会重新开始，历史仍保留在记录里。')) return
        setErr('')
        try {
          const res = await onSave(payload(true))
          if (res === false) setErr('重置失败')
          else if (typeof res === 'string') setErr(res)
        } catch (e) { setErr(e.message) }
      }
      const testConnection = async () => {
        if (!command.trim()) { setTestState({ kind: 'err', text: '先填写命令' }); return }
        setTesting(true)
        setTestState(null)
        try {
          const r = await postJSON(API + '/acp/test', { acp: buildAcp() })
          if (!r.ok) throw new Error(r.error || '连接失败')
          setTestState({
            kind: 'ok',
            text: '连接成功 · ' + (r.sessionId || 'session') + ' · ' + Math.max(0, Math.round(Number(r.elapsedMs) || 0)) + 'ms',
          })
        } catch (e) {
          setTestState({ kind: 'err', text: e.message })
        } finally { setTesting(false) }
      }
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet tk-botSheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '成员设置' },
          h('div', { className: 'tk-sheetHead' },
            h('span', { className: 'tk-memberAvatar', style: avatarStyle(bot.name) }, initial(bot.name)),
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, label || bot.name),
            agent === 'acp' ? h('span', { className: 'tk-memberAcp' }, 'ACP')
              : (agent === 'cli' ? h('span', { className: 'tk-memberAcp' }, 'CLI') : null),
            lead && label !== '主 Bot' ? h('span', { className: 'tk-memberLead' }, '主 Bot') : null,
          ),
          h('div', { className: 'tk-sheetBody' },
            h('div', { className: 'tk-botSlug' }, '成员标识 ' + bot.name + (lead ? ' · 负责分派与协调' : '')),
            superBot ? null : h(React.Fragment, null,
              h('label', { className: 'tk-sheetLabel', htmlFor: 'tk-bot-label' }, '显示名'),
              h('input', {
                id: 'tk-bot-label', className: 'tk-lineInput', value: label, maxLength: 24,
                placeholder: '例如：值班协调', onChange: (e) => setLabel(e.target.value),
              }),
              h('div', { className: 'tk-agentHead' },
                h('label', { className: 'tk-sheetLabel', htmlFor: 'tk-bot-persona' }, '人设与边界'),
                catalogHit ? h('button', {
                  type: 'button', className: 'tk-textBtn',
                  title: '用当前角色库的结构化提示词替换编辑框内容',
                  onClick: () => setPersona(catalogHit.persona),
                }, '载入角色库提示词') : null),
              h('textarea', {
                id: 'tk-bot-persona', className: 'tk-code tk-botPersona', value: persona, maxLength: 8000,
                placeholder: '职责、工作方法、禁止事项', 'aria-invalid': err ? 'true' : undefined,
                onChange: (e) => { setPersona(e.target.value); if (err) setErr('') },
              }),
              h('div', { className: 'tk-agentHead' },
                h('span', { className: 'tk-sheetLabel' }, '运行方式'),
                h('span', { className: 'tk-cardHint' }, agent === 'acp' ? '第三方 ACP agent' : (agent === 'cli' ? '本地 CLI agent' : '进程内 DSH 子 agent'))),
              h('div', { className: 'tk-agentSeg', role: 'group', 'aria-label': '运行方式' },
                h('button', {
                  type: 'button', className: 'tk-agentOpt',
                  'aria-pressed': agent === 'native' ? 'true' : 'false',
                  onClick: () => { setAgent('native'); setTestState(null) },
                }, '原生子 agent'),
                h('button', {
                  type: 'button', className: 'tk-agentOpt',
                  'aria-pressed': agent === 'acp' ? 'true' : 'false',
                  onClick: () => { setAgent('acp'); setTestState(null) },
                }, '第三方 ACP'),
                h('button', {
                  type: 'button', className: 'tk-agentOpt',
                  'aria-pressed': agent === 'cli' ? 'true' : 'false',
                  onClick: () => { setAgent('cli'); setTestState(null) },
                }, '本地 CLI'))),
            superBot || agent === 'native'
              ? h(React.Fragment, null,
                h('div', { className: 'tk-modelHead' },
                  h('span', { className: 'tk-sheetLabel' }, '大模型'),
                  h('span', { className: 'tk-cardHint' }, models && models.ok ? '目录来自本机 DSH' : '目录未加载，可手填')),
                h(ModelFields, {
                  models, provider, model, listKey: bot.name,
                  onChange: (next) => { setProvider(next.provider); setModel(next.model) },
                }),
                h('div', { className: 'tk-runFields' },
                  h('label', { className: 'tk-runField' },
                    h('span', { className: 'tk-modelLabel' }, '上下文窗口'),
                    h('input', {
                      className: 'tk-runInput', type: 'number', inputMode: 'numeric',
                      min: 1000, max: 10000000, step: 1000, value: contextWindow,
                      'aria-label': '上下文窗口 tokens',
                      onChange: (e) => setContextWindow(e.target.value),
                    })),
                  h('label', { className: 'tk-runField' },
                    h('span', { className: 'tk-modelLabel' }, '最大输出'),
                    h('input', {
                      className: 'tk-runInput', type: 'number', inputMode: 'numeric',
                      min: 256, max: 1000000, step: 1000, value: maxOutputTokens,
                      'aria-label': '最大输出 tokens',
                      onChange: (e) => setMaxOutputTokens(e.target.value),
                    })),
                  h('label', { className: 'tk-runField' },
                    h('span', { className: 'tk-modelLabel' }, '思考深度'),
                    h('select', {
                      className: 'tk-modelSelect', value: reasoningEffort,
                      'aria-label': '思考深度',
                      onChange: (e) => setReasoningEffort(e.target.value),
                    }, RUN_EFFORTS.map((id) => h('option', { key: id, value: id }, RUN_EFFORT_LABELS[id] || id)))),
                  !superBot ? h('label', { className: 'tk-runField' },
                    h('span', { className: 'tk-modelLabel' }, '执行权限'),
                    h('select', {
                      className: 'tk-modelSelect', value: execution,
                      'aria-label': '执行权限',
                      onChange: (e) => setExecution(e.target.value),
                    },
                      h('option', { value: 'auto' }, (room.execution === 'sandbox' || bot.botDefault === 'sandbox') ? '自动 · 沙箱' : '自动 · 完全'),
                      h('option', { value: 'sandbox' }, '沙箱'),
                      h('option', { value: 'full' }, '完全权限'))) : null,
                ),
                h('div', { className: 'tk-runNote' },
                  '默认 1,000,000 上下文 / 110,000 输出 / 中度思考；输出与思考深度直接传给 DSH，模型不支持时按最接近档回落。'
                  + (bot.contextUsed ? ' 本会话已用约 ' + fmtTokens(bot.contextUsed) + ' tokens。' : '')),
                h('div', { className: 'tk-cardHint' },
                  defaultModel && defaultModel.provider
                    ? '全局默认：' + defaultModel.provider + ' / ' + defaultModel.model
                    : '未设置全局模型',
                  '。改模型、人设、输出或思考深度后，该成员的下一条消息会重建子会话；只改显示名或上下文预算不会。'))
              : h(React.Fragment, null,
                h('div', { className: 'tk-agentScanRow' },
                  h('button', {
                    type: 'button', className: 'tk-btn', disabled: scanning || !onScan,
                    onClick: () => { if (onScan) onScan() },
                  }, scanning ? h('span', { className: 'tkx-radar', 'aria-hidden': 'true' }) : icon('search'), scanning ? '扫描中' : '扫描本机候选'),
                  h('span', { className: 'tk-cardHint' },
                    discoveredRows.length ? discoveredRows.length + ' 个已知启动配方' : '仅查当前 DSH 服务账号可见目录，不递归扫盘')),
                discoveredRows.length ? h('div', { className: 'tk-agentFound', role: 'list' },
                  discoveredRows.map((p, i) => {
                    const rowId = p.key || p.id
                    const pending = bindingId === rowId
                    const result = bindState && bindState.id === rowId ? bindState : null
                    return h('button', {
                      key: rowId,
                      type: 'button', role: 'listitem', className: 'tk-agentFoundRow',
                      style: { '--tk-i': i },
                      'data-binding': pending ? 'pending' : (result ? result.kind : ''),
                      'aria-busy': pending ? 'true' : undefined,
                      disabled: Boolean(bindingId) || saving || p.launchable === false,
                      title: p.launchable === false ? '包装脚本不能按 argv 直接启动'
                        : (p.protocol === 'cli' ? '绑定 ' : '握手验证并绑定 ') + (p.path || p.command || p.id),
                      onClick: () => bindDiscovered(p),
                    },
                      h('span', { className: 'tk-agentFoundMain' },
                        h('span', { className: 'tk-agentFoundName' }, p.label || p.id),
                        h('span', { className: 'tk-agentFoundPath' }, p.path || p.command || '')),
                      p.shellWrapper ? h('span', { className: 'tk-agentFoundTag' }, '不可直接启动')
                        : h('span', { className: 'tk-agentFoundTag' },
                          p.protocol === 'cli'
                            ? (result && result.kind === 'ok' ? 'CLI 已绑定' : 'CLI')
                            : (result && result.kind === 'ok' ? 'ACP 已验证' : 'ACP')),
                      pending
                        ? h('span', { className: 'tk-agentBind is-pending' }, h('span', { className: 'tk-spin' }), p.protocol === 'cli' ? '保存中' : '验证中')
                        : h('span', { className: 'tk-agentBind' }, p.launchable === false ? '不可绑定'
                          : h(React.Fragment, null, icon('bolt'), p.protocol === 'cli' ? '绑定 CLI' : '验证并绑定')),
                    )
                  })) : null,
                bindState ? h('div', {
                  className: 'tk-agentBindState', 'data-kind': bindState.kind === 'ok' ? 'ok' : (bindState.kind === 'pending' ? 'pending' : 'err'),
                  role: 'status', 'aria-live': 'polite',
                }, bindState.text) : null,
                selectedPreset && selectedPreset.note ? h('div', { className: 'tk-acpNote' }, selectedPreset.note) : null,
                h('details', { className: 'tk-acpAdvanced' },
                  h('summary', null, '高级：手动绑定'),
                  h('div', { className: 'tk-acpFields' },
                    agent === 'acp' ? h('label', { className: 'tk-modelField' },
                      h('span', { className: 'tk-modelLabel' }, '工具审批'),
                      h('select', {
                        className: 'tk-modelSelect', value: permission,
                        'aria-label': 'ACP 工具审批',
                        onChange: (e) => setPermission(e.target.value === 'allow' ? 'allow' : 'reject'),
                      },
                        h('option', { value: 'reject' }, '默认拒绝（推荐）'),
                        h('option', { value: 'allow' }, '自动允许'))) : null,
                    h('label', { className: 'tk-modelField tk-acpWide' },
                      h('span', { className: 'tk-modelLabel' }, '命令（argv[0]，不经过 shell）'),
                      h('input', {
                        className: 'tk-modelInput',
                        value: agent === 'cli' ? cliCommand : command,
                        spellCheck: false, autoComplete: 'off',
                        placeholder: agent === 'cli' ? '扫描不到的 CLI 可执行文件' : '扫描不到的 ACP 可执行文件',
                        onChange: (e) => {
                          if (agent === 'cli') setCliCommand(e.target.value)
                          else setCommand(e.target.value)
                          setTestState(null)
                        },
                      })),
                    h('label', { className: 'tk-modelField tk-acpWide' },
                      h('span', { className: 'tk-modelLabel' }, '参数（每行一个）'),
                      h('textarea', {
                        className: 'tk-acpText',
                        value: agent === 'cli' ? cliArgsText : argsText,
                        spellCheck: false,
                        placeholder: agent === 'cli' ? '-p' : 'acp',
                        onChange: (e) => {
                          if (agent === 'cli') setCliArgsText(e.target.value)
                          else setArgsText(e.target.value)
                          setTestState(null)
                        },
                      })),
                    h('label', { className: 'tk-modelField tk-acpWide' },
                      h('span', { className: 'tk-modelLabel' }, '工作目录（可选，必须绝对路径）'),
                      h('input', {
                        className: 'tk-modelInput',
                        value: agent === 'cli' ? cliCwd : cwd,
                        spellCheck: false, autoComplete: 'off',
                        placeholder: '留空使用 DSH 进程当前目录',
                        onChange: (e) => {
                          if (agent === 'cli') setCliCwd(e.target.value)
                          else setCwd(e.target.value)
                          setTestState(null)
                        },
                      })),
                    h('label', { className: 'tk-modelField tk-acpWide' },
                      h('span', { className: 'tk-modelLabel' }, '继承环境变量名（每行一个，只传名称）'),
                      h('textarea', {
                        className: 'tk-acpText',
                        value: agent === 'cli' ? cliEnvText : envText,
                        spellCheck: false,
                        placeholder: '例如 ANTHROPIC_API_KEY；密钥请用变量名，不要粘贴值',
                        onChange: (e) => {
                          if (agent === 'cli') setCliEnvText(e.target.value)
                          else setEnvText(e.target.value)
                          setTestState(null)
                        },
                      })),
                  ),
                  agent === 'acp' ? h('div', { className: 'tk-acpTest' },
                    h('button', {
                      type: 'button', className: 'tk-btn', disabled: testing || !command.trim(),
                      onClick: testConnection,
                    }, testing ? h('span', { className: 'tk-spin' }) : icon('refresh'), '测试连接'),
                    testState ? h('span', {
                      className: 'tk-acpStatus', 'data-kind': testState.kind === 'ok' ? 'ok' : 'err',
                      role: 'status',
                    }, testState.text) : h('span', { className: 'tk-cardHint' }, '启动并关闭一个会话，验证 ACP 握手。')) : null)),
            h('div', { className: 'tk-memberTools', role: 'group', 'aria-label': '成员操作' },
              bot.pendingTurn ? h('button', {
                type: 'button', className: 'tk-btn primary tk-memberTool', onClick: () => onResume && onResume(bot),
              }, icon('play'), '继续任务') : null,
              lead ? h('button', { type: 'button', className: 'tk-btn tk-memberTool', onClick: onAddMember }, icon('plus'), '添加成员') : null,
              h('button', {
                type: 'button', className: 'tk-btn tk-memberTool',
                onClick: () => onInspect && onInspect('prompt', bot),
              }, icon('terminal'), '提示词'),
              h('button', {
                type: 'button', className: 'tk-btn tk-memberTool',
                onClick: () => onInspect && onInspect('memory', bot),
              }, icon('brain'), '记忆'),
              !lead && room.standalone !== true && onMemberOp ? h('button', {
                type: 'button', className: 'tk-btn tk-memberTool',
                onClick: () => onMemberOp(bot, 'lead'),
              }, icon('star'), '设为主 Bot') : null,
              room.standalone !== true && onMemberOp ? h('button', {
                type: 'button', className: 'tk-btn tk-memberTool',
                onClick: () => onMemberOp(bot, 'duplicate'),
              }, icon('copy'), '复制成员') : null,
              (bot.childId || (bot.agent === 'acp' && agent === 'acp')) ? h('button', {
                type: 'button', className: 'tk-btn tk-memberTool', onClick: resetSession,
              }, '重置会话') : null,
              onMemberOp && (room.bots || []).length > 1 && room.standalone !== true ? h('button', {
                type: 'button', className: 'tk-btn tk-memberTool is-danger',
                onClick: () => onMemberOp(bot, 'remove'),
              }, icon('trash'), '移出') : null,
              room.standalone === true && onMemberOp ? h('button', {
                type: 'button', className: 'tk-btn tk-memberTool is-danger',
                onClick: () => onMemberOp(bot, 'delete-standalone'),
              }, icon('trash'), '删除独立 Bot') : null),
            err ? h('div', { className: 'tk-formErr' }, err) : null,
          ),
          h('div', { className: 'tk-sheetFoot tk-sheetFootSplit' },
            h('div', { className: 'tk-sheetFootCommit' },
              h('button', { type: 'button', className: 'tk-btn', onClick: onClose }, '取消'),
              h('button', { type: 'button', className: 'tk-btn primary tkx-save', disabled: saving, onClick: submit },
                saving ? h('span', { className: 'tkx-saveFill', 'aria-hidden': 'true' }) : null,
                saving ? h('span', { className: 'tk-spin' }) : icon('check'), '保存'))),
        ),
      )
    }

    /** Catalog picker used by the lead's "add member" action. */
    function AddMemberSheet({ room, catalog, adding, onClose, onAdd }) {
      const [query, setQuery] = useState('')
      const [cat, setCat] = useState('')
      const [picked, setPicked] = useState([])
      const existing = new Set((room.bots || []).map((b) => b.name))
      const needle = query.trim().toLowerCase()
      const visible = useMemo(() => {
        const list = catalog && Array.isArray(catalog.bots) ? catalog.bots : []
        return {
          shown: list.filter((b) => {
            if (existing.has(b.name)) return false
            if (cat && b.category !== cat) return false
            if (!needle) return true
            return (b.label + ' ' + b.name + ' ' + b.persona).toLowerCase().includes(needle)
          }).slice(0, 60),
          total: list.filter((b) => {
            if (existing.has(b.name)) return false
            if (cat && b.category !== cat) return false
            if (!needle) return true
            return (b.label + ' ' + b.name + ' ' + b.persona).toLowerCase().includes(needle)
          }).length,
        }
      }, [catalog, cat, needle, room.bots])
      const toggle = (b) => {
        setPicked((cur) => {
          if (cur.some((x) => x.name === b.name)) return cur.filter((x) => x.name !== b.name)
          if ((room.bots || []).length + cur.length >= MAX_ROOM_BOTS) return cur
          return [...cur, b]
        })
      }
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet tk-sheetWide', role: 'dialog', 'aria-modal': 'true', 'aria-label': '添加成员' },
          h('div', { className: 'tk-sheetHead' },
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, '添加成员'),
            h('span', { className: 'tk-countPill' }, String((room.bots || []).length) + '/' + MAX_ROOM_BOTS),
          ),
          h('div', { className: 'tk-sheetBody' },
            h('input', {
              className: 'tk-lineInput', type: 'search', value: query,
              placeholder: '搜索角色或职责，例如 检索 / 发布 / 财务',
              'aria-label': '搜索要添加的成员',
              onChange: (e) => setQuery(e.target.value),
            }),
            h('div', { className: 'tk-catChips' },
              h('button', { type: 'button', className: 'tk-catChip', 'aria-pressed': cat === '' ? 'true' : 'false', onClick: () => setCat('') }, '全部'),
              ((catalog && catalog.categories) || []).map((c) => h('button', {
                key: c.id, type: 'button', className: 'tk-catChip',
                'aria-pressed': cat === c.id ? 'true' : 'false',
                onClick: () => setCat(cat === c.id ? '' : c.id),
              }, c.label))),
            !catalog
              ? h('div', { className: 'tk-cardHint' }, '正在载入 Bot 库…')
              : h('div', { className: 'tk-botList' },
                visible.shown.map((b) => {
                  const on = picked.some((x) => x.name === b.name)
                  return h('button', {
                    key: b.name, type: 'button', className: 'tk-botCard',
                    'aria-pressed': on ? 'true' : 'false', onClick: () => toggle(b),
                  },
                    h('span', { className: 'tk-botCheck', 'aria-hidden': 'true' }, on ? '✓' : '+'),
                    h('span', { className: 'tk-botMain' },
                      h('span', { className: 'tk-botName' }, b.label),
                      h('span', { className: 'tk-botPersona' }, b.brief || b.persona)),
                    h('span', { className: 'tk-botCat' }, b.categoryLabel))
                }),
                visible.shown.length === 0 ? h('div', { className: 'tk-cardHint', style: { gridColumn: '1 / -1' } }, '没有可添加的角色（可能都已在房间里）。') : null,
                visible.total > visible.shown.length ? h('div', { className: 'tk-cardHint', style: { gridColumn: '1 / -1' } }, '已显示前 ' + visible.shown.length + ' 个，共 ' + visible.total + ' 个，请用搜索缩小范围') : null),
          ),
          h('div', { className: 'tk-sheetFoot' },
            h('span', { className: 'tk-botCount' }, picked.length ? '已选 ' + picked.length + ' 位' : '还没选成员'),
            h('span', { className: 'tk-footSpacer' }),
            h('button', { type: 'button', className: 'tk-btn', onClick: onClose }, '取消'),
            h('button', {
              type: 'button', className: 'tk-btn primary', disabled: adding || !picked.length,
              onClick: () => onAdd(picked),
            }, adding ? h('span', { className: 'tk-spin' }) : icon('plus'), '添加'),
          ),
        ),
      )
    }

    /**
     * Shared knowledge drawer: basic facts (selected per room) and the
     * historical user Q&A archive. The archive is grouped by room and paged;
     * answers are explicitly labelled as historical reference.
     */
    function LibrarySheet({ room, onClose, toast }) {
      const [tab, setTab] = useState('basic')
      const [basic, setBasic] = useState({ items: [], selected: [], stats: null })
      const [loading, setLoading] = useState(true)
      const [err, setErr] = useState('')
      const [editing, setEditing] = useState(null)
      const [saving, setSaving] = useState(false)
      const [confirmId, setConfirmId] = useState(0)
      const [qaConfirm, setQaConfirm] = useState(0)
      const [archive, setArchive] = useState({ pairs: [], rooms: [], total: 0, hasMore: false, offset: 0 })
      const [archQ, setArchQ] = useState('')
      const [archRoom, setArchRoom] = useState('')
      const [archLoading, setArchLoading] = useState(false)
      const [archErr, setArchErr] = useState('')

      const loadBasic = useCallback(async () => {
        setLoading(true)
        setErr('')
        try {
          const r = await getJSON(API + '/basic-info?room=' + encodeURIComponent(room.name))
          if (!r.ok) throw new Error(r.error || '加载基础信息失败')
          setBasic({ items: Array.isArray(r.items) ? r.items : [], selected: Array.isArray(r.selected) ? r.selected : [], stats: r.stats || null })
        } catch (e) { setErr(e.message) } finally { setLoading(false) }
      }, [room.name])
      useEffect(() => { loadBasic() }, [loadBasic])

      const loadArchive = useCallback(async (offset) => {
        setArchLoading(true)
        setArchErr('')
        try {
          const url = API + '/archive?q=' + encodeURIComponent(archQ) + '&room=' + encodeURIComponent(archRoom)
            + '&offset=' + encodeURIComponent(offset || 0) + '&limit=' + ARCHIVE_PAGE
          const r = await getJSON(url)
          if (!r.ok) throw new Error(r.error || '加载用户信息库失败')
          setArchive((cur) => (offset > 0
            ? { ...r, pairs: [...cur.pairs, ...(Array.isArray(r.pairs) ? r.pairs : [])] }
            : { ...r, pairs: Array.isArray(r.pairs) ? r.pairs : [] }))
        } catch (e) { setArchErr(e.message) } finally { setArchLoading(false) }
      }, [archQ, archRoom])
      useEffect(() => {
        if (tab !== 'archive') return undefined
        const t = setTimeout(() => { loadArchive(0) }, 250)
        return () => clearTimeout(t)
      }, [tab, loadArchive])

      const groups = useMemo(() => {
        const map = new Map()
        for (const p of archive.pairs || []) {
          const key = p.room || '?'
          let g = map.get(key)
          if (!g) {
            g = { room: key, title: p.roomTitle || key, goal: p.roomGoal || '', items: [] }
            map.set(key, g)
          }
          g.items.push(p)
        }
        return Array.from(map.values())
      }, [archive.pairs])
      const roomStats = useMemo(() => {
        const map = new Map()
        for (const r of archive.rooms || []) map.set(r.room, r)
        return map
      }, [archive.rooms])

      const toggleBasic = async (item) => {
        const on = !item.selected
        const next = on ? [...basic.selected, item.id] : basic.selected.filter((id) => id !== item.id)
        const before = basic
        setBasic({
          ...basic,
          selected: next,
          items: basic.items.map((x) => (x.id === item.id ? { ...x, selected: on } : x)),
        })
        setErr('')
        try {
          const r = await postJSON(API + '/basic-info', { room: room.name, op: 'select', ids: next })
          if (!r.ok) throw new Error(r.error || '保存注入失败')
          setBasic({ items: r.items || [], selected: r.selected || [], stats: r.stats || null })
        } catch (e) { setBasic(before); setErr(e.message) }
      }

      const startEdit = (item) => {
        setEditing(item
          ? { id: item.id, title: item.title || '', category: item.category || '', content: item.content || '' }
          : { id: 0, title: '', category: '', content: '' })
        setErr('')
      }

      const saveBasic = async () => {
        if (!editing || !editing.content.trim()) { setErr('内容不能为空'); return }
        setSaving(true)
        setErr('')
        try {
          const body = {
            room: room.name,
            op: editing.id ? 'update' : 'add',
            title: editing.title,
            category: editing.category,
            content: editing.content,
          }
          if (editing.id) body.id = editing.id
          const r = await postJSON(API + '/basic-info', body)
          if (!r.ok) throw new Error(r.error || '保存失败')
          setBasic({ items: r.items || [], selected: r.selected || [], stats: r.stats || null })
          setEditing(null)
          toast(editing.id ? '基础信息已保存' : '基础信息已添加')
        } catch (e) { setErr(e.message) } finally { setSaving(false) }
      }

      const deleteBasic = async (item) => {
        if (confirmId !== item.id) { setConfirmId(item.id); return }
        setErr('')
        try {
          const r = await postJSON(API + '/basic-info', { room: room.name, op: 'delete', id: item.id, confirm: true })
          if (!r.ok) throw new Error(r.error || '删除失败')
          setBasic({ items: r.items || [], selected: r.selected || [], stats: r.stats || null })
          setConfirmId(0)
          toast('基础信息已删除')
        } catch (e) { setErr(e.message) }
      }

      const deleteQa = async (p) => {
        if (qaConfirm !== p.id) { setQaConfirm(p.id); return }
        setArchErr('')
        try {
          const r = await postJSON(API + '/archive', { op: 'delete', id: p.id, confirm: true })
          if (!r.ok) throw new Error(r.error || '删除失败')
          setQaConfirm(0)
          toast('这组问答已从信息库删除')
          loadArchive(0)
        } catch (e) { setArchErr(e.message) }
      }

      const archiveAnswered = (archive.rooms || []).reduce((n, r) => n + (Number(r.answered) || 0), 0)
      const tabBtn = (id, label, count) => h('button', {
        type: 'button', role: 'tab', className: 'tk-segBtn',
        'aria-selected': tab === id ? 'true' : 'false', onClick: () => setTab(id),
      }, label, count ? h('span', { className: 'tk-tabBadge' }, String(count)) : null)

      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet tk-sheetWide', role: 'dialog', 'aria-modal': 'true', 'aria-label': '基础信息与用户信息库' },
          h('div', { className: 'tk-sheetHead' },
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, '信息库'),
          ),
          h('div', { className: 'tk-sheetBody' },
            h('div', { className: 'tk-seg', role: 'tablist', 'aria-label': '信息库视图' },
              tabBtn('basic', '基础信息', basic.items.length),
              tabBtn('archive', '用户信息库', basic.stats && basic.stats.qa ? basic.stats.qa : 0)),
            tab === 'basic'
              ? h(React.Fragment, null,
                h('div', { className: 'tk-libSummary' },
                  h('span', null, '共 ' + basic.items.length + ' 条 · 本房间注入 ' + basic.selected.length + ' 条'),
                  h('button', { type: 'button', className: 'tk-btn primary tk-libAdd', onClick: () => startEdit(null) }, icon('plus'), '添加')),
                h('div', { className: 'tk-cardHint' }, '这些是每个成员每轮都会看到的事实依据；只注入需要的条目，避免把无关信息塞进上下文。'),
                err ? h('div', { className: 'tk-formErr' }, err) : null,
                loading ? h('div', { className: 'tk-cardHint' }, '正在加载…') : null,
                editing ? h('div', { className: 'tk-basicEditor' },
                  h('label', { className: 'tk-sheetLabel' }, '标题（可选）'),
                  h('input', {
                    className: 'tk-lineInput', value: editing.title, maxLength: 80,
                    placeholder: '不填则从内容自动截取',
                    onChange: (e) => setEditing({ ...editing, title: e.target.value }),
                  }),
                  h('label', { className: 'tk-sheetLabel' }, '分类（可选）'),
                  h('input', {
                    className: 'tk-lineInput', value: editing.category, maxLength: 32,
                    placeholder: '例如：业务 / 资产 / 偏好',
                    onChange: (e) => setEditing({ ...editing, category: e.target.value }),
                  }),
                  h('label', { className: 'tk-sheetLabel' }, '内容'),
                  h('textarea', {
                    className: 'tk-code tk-basicContentInput', value: editing.content, maxLength: 4000,
                    placeholder: '例如：我有域名也备案了，营业执照也有，服务器也有；主要想卖实物和虚拟两种商品…',
                    onChange: (e) => setEditing({ ...editing, content: e.target.value }),
                  }),
                  h('div', { className: 'tk-row' },
                    h('button', { type: 'button', className: 'tk-btn primary tkx-save', disabled: saving, onClick: saveBasic },
                      saving ? h('span', { className: 'tkx-saveFill', 'aria-hidden': 'true' }) : null,
                      saving ? h('span', { className: 'tk-spin' }) : icon('check'), '保存'),
                    h('button', { type: 'button', className: 'tk-btn', onClick: () => setEditing(null) }, '取消')),
                ) : null,
                !loading && !basic.items.length && !editing
                  ? h('div', { className: 'tk-libEmpty' }, icon('info'), h('span', null, '还没有基础信息'), h('span', { className: 'tk-cardHint' }, '把长期有效的事实放在这里，勾选后注入本房间。'))
                  : basic.items.map((item) => h('section', { key: item.id, className: 'tk-basicCard', 'data-on': item.selected ? 'true' : 'false' },
                    h('button', {
                      type: 'button', className: 'tk-basicCheck', 'aria-pressed': item.selected ? 'true' : 'false',
                      title: item.selected ? '取消注入本房间' : '注入本房间',
                      onClick: () => toggleBasic(item),
                    }, item.selected ? '✓' : ''),
                    h('div', { className: 'tk-basicBody' },
                      h('div', { className: 'tk-basicTop' },
                        h('span', { className: 'tk-basicTitle' }, item.title || '未命名'),
                        item.category ? h('span', { className: 'tk-basicCat' }, item.category) : null),
                      h('div', { className: 'tk-basicText' }, item.content),
                      h('div', { className: 'tk-basicActions' },
                        h('button', { type: 'button', className: 'tk-textBtn', onClick: () => startEdit(item) }, '编辑'),
                        h('button', {
                          type: 'button', className: 'tk-textBtn danger', onClick: () => deleteBasic(item),
                        }, confirmId === item.id ? '确认删除' : '删除'))),
                  )),
              )
              : h(React.Fragment, null,
                h('div', { className: 'tk-archTools' },
                  h('input', {
                    className: 'tk-lineInput', type: 'search', value: archQ,
                    placeholder: '搜索问题、回答或房间',
                    'aria-label': '搜索用户信息库',
                    onChange: (e) => setArchQ(e.target.value),
                  }),
                  h('select', {
                    className: 'tk-modelSelect', value: archRoom, 'aria-label': '信息库房间筛选',
                    onChange: (e) => setArchRoom(e.target.value),
                  },
                    h('option', { value: '' }, '全部房间'),
                    h('option', { value: room.name }, room.title || room.name),
                  )),
                h('div', { className: 'tk-libSummary' },
                  h('span', null, '共 ' + (archive.rooms || []).length + ' 个房间 · ' + (archive.total || 0) + ' 组问答 · 已答 ' + archiveAnswered),
                  archLoading ? h('span', { className: 'tk-cardHint' }, '加载中…') : null),
                h('div', { className: 'tk-cardHint' }, '这些是过去的用户回答，只能作为参考，不是当前事实；情况会变。'),
                archErr ? h('div', { className: 'tk-formErr' }, archErr) : null,
                !archLoading && !archive.pairs.length
                  ? h('div', { className: 'tk-libEmpty' }, icon('user'), h('span', null, '还没有归档问答'), h('span', { className: 'tk-cardHint' }, '聊天里每得到一次回答，就会自动归档到用户信息库。'))
                  : groups.map((g) => h('section', { className: 'tk-archRoom', key: g.room },
                    h('div', { className: 'tk-archRoomHead' },
                      h('span', { className: 'tk-archRoomName' }, g.title || g.room),
                      h('span', { className: 'tk-archRoomCount' }, String((roomStats.get(g.room) || {}).count || g.items.length) + ' 组')),
                    g.goal ? h('div', { className: 'tk-archGoal' }, g.goal) : null,
                    g.items.map((p) => h('article', { className: 'tk-qa', key: p.id },
                      h('div', { className: 'tk-qaQ' }, h('span', { className: 'tk-qaWho' }, (p.asker || '用户') + ' 问'), p.question),
                      h('div', { className: 'tk-qaA' }, h('span', { className: 'tk-qaWho' }, (p.botLabel || p.bot || '成员') + ' 答'), p.answer),
                      h('div', { className: 'tk-qaActions' },
                        h('button', {
                          type: 'button', className: 'tk-textBtn danger',
                          onClick: () => deleteQa(p),
                        }, qaConfirm === p.id ? '确认删除' : '删除')))))),
                archive.hasMore
                  ? h('button', { type: 'button', className: 'tk-btn tk-archMore', disabled: archLoading, onClick: () => loadArchive((archive.pairs || []).length) },
                    archLoading ? h('span', { className: 'tk-spin' }) : icon('down'), '加载更多')
                  : null,
              ),
          ),
          h('div', { className: 'tk-sheetFoot' },
            h('span', { className: 'tk-cardHint' }, '基础信息按房间选择；用户信息库自动归档，不需要手动录入。'),
          ),
        ),
      )
    }

    /** Keep one broken render from blanking the whole DSH panel. */
    class PanelBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { hasError: false, error: null }
      }
      static getDerivedStateFromError(error) {
        return { hasError: true, error }
      }
      componentDidCatch(error, info) {
        try { console.error('[dsh-teamkit] render failed', error, info && info.componentStack) } catch { /* console may be absent */ }
      }
      render() {
        if (!this.state.hasError) return this.props.children
        const detail = String(this.state.error && (this.state.error.stack || this.state.error.message) || this.state.error || '')
        return h('div', { className: 'tk-boundary' },
          h('div', { className: 'tk-boundaryCard', role: 'alert' },
            h('div', { className: 'tk-boundaryTitle' }, '面板遇到错误'),
            h('div', { className: 'tk-bootErrorHint' }, '房间数据仍保存在本地；可以先重试，重试无效再重新加载页面。'),
            detail ? h('div', { className: 'tk-boundaryDetail' }, detail.slice(0, 1600)) : null,
            h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
              h('button', {
                type: 'button', className: 'tk-btn', onClick: () => { try { window.location.reload() } catch { /* ignore */ } },
              }, '重新加载'),
              h('button', {
                type: 'button', className: 'tk-btn primary',
                onClick: () => this.setState({ hasError: false, error: null }),
              }, icon('refresh'), '重试'))))
      }
    }

    /** Read-only prompt or memory inspection; the operator sees what the bot sees. */
    /**
     * One room's deliverables, previewed in place. The server already refuses a
     * path outside the workspace; this only renders what it returns.
     */
    function ArtifactSheet({ room, initialPath, bot, initialRoot, onClose }) {
      const [list, setList] = useState({ loading: true, error: '', files: [] })
      const [open, setOpen] = useState(initialPath ? {
        loading: true, error: '', data: null, root: String(initialRoot || ''), bot: String(bot || ''),
      } : null)
      const [dirNote, setDirNote] = useState('')
      const fileUrl = (rel, root, botName) => API + '/workspace/file?room=' + encodeURIComponent(room.name) + '&roomId='+room.id+'&path=' + encodeURIComponent(rel)
        + (botName ? '&bot=' + encodeURIComponent(botName) : '')
        + (root ? '&root=' + encodeURIComponent(root) : '')
      const copyDir = async (dir) => {
        const ok = await copyText(dir)
        setDirNote(ok ? '已复制' : '复制失败')
        setTimeout(() => setDirNote(''), 1600)
      }
      const loadFile = async (relative, rootOverride = initialRoot || '', botOverride = bot || '') => {
        const source = { root: String(rootOverride || ''), bot: String(botOverride || '') }
        setOpen({ loading: true, error: '', data: null, ...source })
        try {
          const data = await getJSON(fileUrl(relative, source.root, source.bot))
          if (!data.ok) throw new Error(data.error || '读取失败')
          setOpen({ loading: false, error: '', data, ...source })
        } catch (e) { setOpen({ loading: false, error: e.message, data: null, ...source }) }
      }
      useEffect(() => {
        let alive = true
        void (async () => {
          try {
            const data = await getJSON(API + '/workspace/files?room=' + encodeURIComponent(room.name)+'&roomId='+room.id)
            if (!alive) return
            if (!data.ok) throw new Error(data.error || '读取失败')
            setList({ loading: false, error: '', files: Array.isArray(data.files) ? data.files : [] })
          } catch (e) { if (alive) setList({ loading: false, error: e.message, files: [] }) }
        })()
        return () => { alive = false }
      }, [room.name])
      useEffect(() => { if (initialPath) void loadFile(initialPath, initialRoot || '', bot || '') }, [initialPath, initialRoot, bot, room.name])
      const data = open && open.data
      const niceSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB'
        : (n >= 1024 ? Math.round(n / 1024) + ' KB' : String(n) + ' B'))
      const preview = () => {
        if (!data) return null
        if (data.kind === 'binary') return h('div', { className: 'tk-cardHint' }, '二进制文件，无法预览')
        if (data.kind === 'html') {
          return h('iframe', { className: 'tk2-artifactFrame', sandbox: 'allow-scripts', title: data.path, srcDoc: String(data.text || '') })
        }
        if (data.kind === 'svg') {
          return h('div', { className: 'tk2-artifactSvgWrap' },
            h('img', {
              className: 'tk2-artifactSvg', alt: data.path,
              src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(String(data.text || '')),
            }))
        }
        if (data.kind === 'markdown') return h('div', { className: 'tk2-artifactMd' }, mdBlocks(String(data.text || ''), 'artifact'))
        if (data.kind === 'json') {
          let pretty = String(data.text || '')
          try { pretty = JSON.stringify(JSON.parse(pretty), null, 2) } catch { /* as-is */ }
          return h('pre', { className: 'tk2-artifactPre' }, pretty)
        }
        return h('pre', { className: 'tk2-artifactPre' }, String(data.text || ''))
      }
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', { className: 'tk-sheet tk-botSheet tk2-artifactSheet', 'data-source-id':room.id, role: 'dialog', 'aria-modal': 'true', 'aria-label': '产物' },
          h('div', { className: 'tk-sheetHead' },
            h('button', {
              type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层',
              onClick: () => { if (open) setOpen(null); else onClose() },
            }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, open ? String((data && data.path) || '读取中…') : '产物'),
            open && data ? h('a', { className: 'tk2-artifactDl', href: fileUrl(data.path, open.root || '', open.bot || ''), download: true, onClick: (e) => e.stopPropagation() }, '下载') : null),
          h('div', { className: 'tk-sheetBody' },
            open ? h(React.Fragment, null,
              open.loading ? h('div', { className: 'tk-cardHint' }, '读取中…') : null,
              open.error ? h('div', { className: 'tk-formErr' }, open.error) : null,
              data ? h('div', { className: 'tk2-artifactMeta' },
                h('span', null, niceSize(Number(data.size) || 0)),
                h('span', null, data.truncated ? '仅显示前 512 KB' : '完整'),
                h('span', null, relTime(data.mtime, Date.now()))) : null,
              data && (data.dir || data.root) ? h('div', { className: 'tk2-artifactDir' },
                h('span', null, '目录'),
                h('code', { title: String(data.dir || data.root) }, String(data.dir || data.root)),
                h('button', {
                  type: 'button', className: 'tk2-artifactCopy', 'aria-label': '复制目录地址', title: '复制目录地址',
                  onClick: () => void copyDir(String(data.dir || data.root)),
                }, dirNote || '复制')) : null,
              preview()) : h(React.Fragment, null,
              list.loading ? h('div', { className: 'tk-cardHint' }, '读取中…') : null,
              list.error ? h('div', { className: 'tk-formErr' }, list.error) : null,
              !list.loading && !list.error && !list.files.length ? h('div', { className: 'tk-cardHint' }, '这个房间还没有产物') : null,
              list.files.map((f) => h('button', { key: f.path, type: 'button', className: 'tk2-artifactRow', onClick: () => void loadFile(f.path, '', '') },
                h('span', { className: 'tk2-artifactIcon', 'aria-hidden': 'true' }, icon('file')),
                h('span', { className: 'tk2-artifactName' }, f.path),
                h('span', { className: 'tk2-artifactSize' }, niceSize(Number(f.size) || 0))))))))
    }

    function InspectSheet({ kind, room, bot, onClose }) {
      const [state, setState] = useState({ loading: true, error: '', data: null })
      useEffect(() => {
        let live = true
        setState({ loading: true, error: '', data: null })
        const run = async () => {
          try {
            const data = kind === 'memory'
              ? await getJSON(API + '/memory?room=' + encodeURIComponent(room.name) + '&bot=' + encodeURIComponent(bot.name))
              : await postJSON(API + '/prompt', { room: room.name, bot: bot.name, message: '' })
            if (!live) return
            if (!data.ok) throw new Error(data.error || '读取失败')
            setState({ loading: false, error: '', data })
          } catch (e) {
            if (live) setState({ loading: false, error: e.message, data: null })
          }
        }
        run()
        return () => { live = false }
      }, [kind, room.name, bot.name])
      const data = state.data
      const title = kind === 'memory' ? '长期记忆' : '提示词预览'
      const body = kind === 'memory'
        ? (data ? [data.summary || '（暂无压缩摘要）',
          (data.recent || []).length ? '\n\n【最近保留对话】\n' + data.recent.map((x) => '用户：' + String(x.question || '').slice(0, 500) + '\n助手：' + String(x.answer || '').slice(0, 700)).join('\n\n') : ''].join('') : '')
        : (data ? data.prompt : '')
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', {
          className: 'tk-sheet tk-botSheet', role: 'dialog', 'aria-modal': 'true',
          'aria-label': title + ' · ' + (bot.label || bot.name),
        },
          h('div', { className: 'tk-sheetHead' },
            h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: onClose }, icon('chevronLeft')),
            h('span', { className: 'tk2-cardIcon' }, icon(kind === 'memory' ? 'brain' : 'terminal')),
            h('span', { className: 'tk-sheetTitle' }, title + ' · ' + (bot.label || bot.name)),
          ),
          h('div', { className: 'tk-sheetBody' },
            state.loading ? h('div', { className: 'tk-cardHint' }, '读取中…') : null,
            state.error ? h('div', { className: 'tk-formErr' }, state.error) : null,
            data ? h('div', { className: 'tk-inspectBody' },
              h('div', { className: 'tk-inspectMeta' },
                kind === 'memory'
                  ? h(React.Fragment, null,
                    h('span', null, '折叠 ' + Number(data.folded || 0) + ' 轮'),
                    h('span', null, '压缩 ' + Number(data.compactions || 0) + ' 次'),
                    h('span', null, data.updatedAt ? '更新于 ' + relTime(data.updatedAt, Date.now()) : '尚未写入'))
                  : h(React.Fragment, null,
                    h('span', null, '约 ' + fmtTokens(data.chars) + ' 字符'),
                    h('span', null, '基础信息 ' + Number(data.basicCount || 0) + ' 条'),
                    h('span', null, '人设 ' + fmtTokens(data.personaChars) + ' 字符'))),
              h('div', { className: 'tk-inspectBlock' }, body || '（空）')) : null),
          h('div', { className: 'tk-sheetFoot' },
            h('button', {
              type: 'button', className: 'tk-btn', disabled: !body,
              onClick: async () => {
                const ok = await copyText(body)
                if (!ok) return
              },
            }, icon('copy'), '复制'))))
    }

    /** Count changes tween in place; reduced motion jumps straight to the value. */
    function AnimatedNumber({ value, format }) {
      const target = Number(value) || 0
      const [shown, setShown] = useState(target)
      const previous = useRef(target)
      useEffect(() => {
        const from = previous.current
        if (from === target || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
          previous.current = target
          setShown(target)
          return undefined
        }
        const started = performance.now()
        const duration = 420
        let raf = 0
        const tick = (at) => {
          const p = Math.min(1, (at - started) / duration)
          const eased = 1 - Math.pow(1 - p, 3)
          setShown(from + (target - from) * eased)
          if (p < 1) raf = requestAnimationFrame(tick)
          else { previous.current = target; setShown(target) }
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
      }, [target])
      return h('span', { className: 'tkx-num' }, format ? format(shown) : Math.round(shown))
    }

    /**
     * The supervisor used to open as a separate overlay workbench, which forced
     * a back-navigation layer before any other room. It is now an ordinary room
     * row (`superRoom`) rendered by the normal room surface; this component only
     * contributes the cross-room snapshot shown on its overview column.
     */
    function SuperOverview({ room, labelOf, now, onSelect, onOpenArtifact, toast }) {
      const [rooms, setRooms] = useState([])
      const [allRooms, setAllRooms] = useState([])
      const [healthData, setHealthData] = useState(null)
      const [info, setInfo] = useState(null)
      const [error, setError] = useState('')
      const seq = useRef(0)
      const alive = useRef(true)
      useEffect(() => () => { alive.current = false }, [])
      useEffect(() => {
        let timer = 0
        const load = async () => {
          const ticket = ++seq.current
          try {
            const [s, rs, hh, ss] = await Promise.all([
              getJSON(API + '/superbot'),
              getJSON(API + '/rooms?includeSuper=1'),
              getJSON(API + '/health'),
              getJSON(API + '/standalone'),
            ])
            if (!alive.current || ticket !== seq.current) return
            for (const r of [s, rs, ss]) if (!r.ok) throw new Error(r.error || '读取房间快照失败')
            const soloRows = Array.isArray(ss.bots) ? ss.bots : []
            const all = [...(Array.isArray(rs.rooms) ? rs.rooms : []), ...soloRows]
            const rows = all.filter((r) => r && r.super !== true && r.standalone !== true)
            const withTasks = await Promise.all(rows.map(async (row) => {
              try {
                const t = await getJSON(API + '/tasks?room=' + encodeURIComponent(row.name))
                return { ...row, tasks: t.ok && Array.isArray(t.tasks) ? t.tasks : null }
              } catch { return { ...row, tasks: null } }
            }))
            if (!alive.current || ticket !== seq.current) return
            setInfo(s)
            setAllRooms(all)
            setHealthData(hh && hh.ok ? hh : null)
            setRooms(withTasks)
            setError('')
          } catch (e) {
            if (alive.current && ticket === seq.current) setError(e.message || '加载失败')
          }
        }
        void load()
        timer = setInterval(() => { if (!document.hidden) void load() }, 5000)
        return () => clearInterval(timer)
      }, [])
      const totalBots = rooms.reduce((n, r) => n + ((r.bots || []).length), 0)
      const taskStats = rooms.reduce((acc, r) => {
        for (const t of (Array.isArray(r.tasks) ? r.tasks : [])) {
          if (t && t.status === 'in_progress') acc.running += 1
          else if (t && t.status === 'pending') acc.pending += 1
        }
        return acc
      }, { running: 0, pending: 0 })
      const notes = info && Array.isArray(info.notes) ? info.notes : []
      const workOrders = info && info.workOrders ? info.workOrders : null
      const openWorkCount = Number(workOrders && workOrders.openCount) || 0
      const workStatusLabel = (status) => ({ queued: '排队', running: '执行中', reported: '待核验', verified: '已核验', delivered: '已交付', failed: '失败', interrupted: '结果未知' }[status] || status)
      const globalUsageRows = (healthData && Array.isArray(healthData.bots) ? healthData.bots : [])
        .map((b) => {
          const u = usageDerived(b.usage)
          return {
            key: String(b.room || '') + ':' + String(b.name || ''),
            name: b.name, label: b.label || b.name,
            room: b.room, roomTitle: b.room === 'supervisor' ? '总 Bot' : (b.standalone ? '独立 Bot' : (b.roomTitle || b.room)),
            used: Number(b.contextUsed) || 0, window: Number(b.contextWindow) || 1,
            ratio: Number(b.contextRatio) || 0,
            cacheHit: u.cacheHitRate, total: u.totalTokens,
            input: u.inputTokens, output: u.outputTokens, cacheRead: u.cacheReadTokens,
            cacheReported: u.cacheReported, cachePromptTokens: u.cachePromptTokens,
          }
        })
        .sort((a, b) => b.total - a.total || String(a.label).localeCompare(String(b.label)))
      const globalTotals = healthData && healthData.tokenTotals ? healthData.tokenTotals : null
      const globalArtifactGroups = []
      for (const r of allRooms) {
        for (const b of (r.bots || [])) {
          const arts = Array.isArray(b.artifacts) ? b.artifacts : []
          if (!arts.length) continue
          const byRoot = new Map()
          for (const a of arts) {
            const root = String(a.root || '')
            if (!byRoot.has(root)) byRoot.set(root, [])
            byRoot.get(root).push(a)
          }
          for (const [root, list] of byRoot) globalArtifactGroups.push({
            key: String(r.id) + ':' + String(b.name) + ':' + root, label: b.label || b.name,
            roomTitle: r.title || r.name, room: r, botName: b.name,
            root, artifacts: list,
          })
        }
        const loose = Array.isArray(r.unattributedArtifacts) ? r.unattributedArtifacts : []
        if (loose.length) {
          const byRoot = new Map()
          for (const a of loose) {
            const root = String(a.root || '')
            if (!byRoot.has(root)) byRoot.set(root, [])
            byRoot.get(root).push(a)
          }
          for (const [root, list] of byRoot) globalArtifactGroups.push({
            key: String(r.id) + ':unattributed:' + root, label: '未归属',
            roomTitle: r.title || r.name, room: r, botName: '',
            root, artifacts: list,
          })
        }
      }
      globalArtifactGroups.sort((a, b) => {
        const at = Math.max(...a.artifacts.map((x) => Number(x.updatedAt || x.mtime) || 0))
        const bt = Math.max(...b.artifacts.map((x) => Number(x.updatedAt || x.mtime) || 0))
        return bt - at
      })
      return h(React.Fragment, null,
        error ? h('div', { className: 'tk-alert', role: 'alert' }, error) : null,
        h('section', { className: 'tk-card' },
          h('div', { className: 'tk2-cardHead' },
            h('span', { className: 'tk2-cardIcon' }, icon('shield')),
            h('div', { className: 'tk-cardTitle' }, '全局概览')),
          h('div', { className: 'tk-superOverview is-room' },
            h('div', null, h('strong', null, String(rooms.length)), h('span', null, '房间')),
            h('div', null, h('strong', null, String(totalBots)), h('span', null, '成员')),
            h('div', null, h('strong', null, String(taskStats.running)), h('span', null, '进行中')),
            h('div', null, h('strong', null, String(taskStats.pending)), h('span', null, '待认领')))),
        h('section', { className: 'tk-card' },
          h('div', { className: 'tk2-cardHead' },
            h('span', { className: 'tk2-cardIcon' }, icon('gauge')),
            h('div', { className: 'tk-cardTitle' }, '成员用量'),
            globalTotals ? h('span', { className: 'tk2-badge', title: '总 token · 缓存命中率' },
              fmtTokens(globalTotals.totalTokens) + ' · 缓存 ' + fmtCacheHit(globalTotals.cacheHitRate)) : null),
          h(UsageRows, { rows: globalUsageRows, showRoom: true })),
        h('section', { className: 'tk-card' },
          h('div', { className: 'tk2-cardHead' },
            h('span', { className: 'tk2-cardIcon' }, icon('folder')),
            h('div', { className: 'tk-cardTitle' }, '产物文件'),
            h('span', { className: 'tk2-badge' }, String(globalArtifactGroups.reduce((n, g) => n + g.artifacts.length, 0)))),
          h(ArtifactGroups, {
            groups: globalArtifactGroups, now,
            onOpen: (artRoom, botName, path, root) => { if (onOpenArtifact) onOpenArtifact(artRoom, botName, path, root) },
            toast: toast || (() => {}),
          })),
        h('section', { className: 'tk-card' },
          h('div', { className: 'tk2-cardHead' },
            h('span', { className: 'tk2-cardIcon' }, icon('layers')),
            h('div', { className: 'tk-cardTitle' }, '房间动态'),
            h('span', { className: 'tk2-badge' }, String(rooms.length))),
          rooms.map((r) => h('button', {
            type: 'button', key: r.name, className: 'tk-superRoom tk-superRoomInline',
            title: '打开房间 ' + (r.title || r.name),
            onClick: () => { if (onSelect) onSelect(r.name) },
          }, h('span', { className: 'tk-superRoomText' },
            h('span', { className: 'tk-superRoomName' }, r.title || r.name),
            h('span', { className: 'tk-superRoomMeta' },
              ((r.bots || []).length) + ' 位成员 · '
              + (Array.isArray(r.tasks)
                ? r.tasks.filter((t) => t && t.status === 'in_progress').length + ' 项进行中'
                : '任务未读取'))))),
          rooms.length === 0 ? h('div', { className: 'tk-cardHint' }, '还没有房间') : null),
        h('section', { className: 'tk-card' },
          h('div', { className: 'tk2-cardHead' },
            h('span', { className: 'tk2-cardIcon' }, icon('task')),
            h('div', { className: 'tk-cardTitle' }, '工作单'),
            h('span', { className: 'tk2-badge' }, String(openWorkCount))),
          h('div', { className: 'tk2-liveMeta' },
            h('span', null, '待核验 ', h('b', null, String((workOrders && workOrders.awaitingVerification) || 0))),
            h('span', null, '结果未知 ', h('b', null, String((workOrders && workOrders.interrupted) || 0)))),
          workOrders && Array.isArray(workOrders.open) && workOrders.open.length
            ? workOrders.open.map((work) => h('button', {
              type: 'button', key: work.id, className: 'tk-superRoom tk-superRoomInline',
              onClick: () => { if (onSelect) onSelect(work.room) },
            }, h('span', { className: 'tk-superRoomText' },
              h('span', { className: 'tk-superRoomName' }, work.objective || work.id),
              h('span', { className: 'tk-superRoomMeta' }, work.room + ' · ' + workStatusLabel(work.status) + (work.revision ? ' · 修订 ' + work.revision : '')))))
            : h('div', { className: 'tk-cardHint' }, '暂无开放工作单')),
        h('section', { className: 'tk-card' },
          h('div', { className: 'tk2-cardHead' },
            h('span', { className: 'tk2-cardIcon' }, icon('brain')),
            h('div', { className: 'tk-cardTitle' }, '独立记忆'),
            h('span', { className: 'tk2-badge' }, String(notes.length))),
          h('div', { className: 'tk-kv' },
            h('span', { className: 'tk-kvKey' }, '上下文'),
            h('span', { className: 'tk-kvVal' }, info && info.bot ? fmtTokens(info.bot.contextUsed) : '0')),
          notes.length
            ? notes.slice(-6).reverse().map((n) => h('article', { key: n.id, className: 'tk-superNote' },
              h('div', { className: 'tk-superNoteText' }, n.text),
              n.ts ? h('time', null, relTime(n.ts, now)) : null))
            : h('div', { className: 'tk-cardHint' }, '暂无长期记忆')))
    }
    function StudioPanel({mode,room,close,toast,insert,notes,commit,routines,updateRoutines,events,labelOf}) {
      const [edit,setEdit]=useState(null)
      const [busy,setBusy]=useState(false)
      const [error,setError]=useState('')
      const lock=useRef(false)
      const root=useRef(null)
      const schedule=mode==='schedule'
      const memo=mode==='memo'
      const title=schedule?'自动化':memo?'记忆与快捷指令':'协作记录'
      const patch=kv=>setEdit(prev=>({...prev,...kv}))
      const btn=(text,click,cls='',props={})=>h('button',{type:'button',className:'bt-action '+cls,disabled:busy,onClick:click,...props},text)
      const field=(text,child)=>h('label',{className:'bt-field'},text,child)
      const select=(key,rows)=>h('select',{value:edit[key]??'',onChange:e=>patch({[key]:e.target.value})},rows.map(([id,t])=>h('option',{value:id,key:id},t)))
      const text=(key,placeholder,max=60)=>h('input',{placeholder,maxLength:max,value:edit[key]||'',onChange:e=>patch({[key]:e.target.value})})
      const area=(key,ph,max)=>h('textarea',{placeholder:ph,rows:5,maxLength:max,value:edit[key]||'',onChange:e=>patch({[key]:e.target.value})})
      const scopes={member:'当前成员',room:'当前房间',global:'全部房间',snippet:'快捷指令'}
      const bots=room.bots.map(b=>[b.name,b.label||b.name])
      const date=ts=>ts?new Date(ts).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'—'
      const operation=async(action,value)=>{
        if(lock.current)return
        if(action==='run-now'&&!window.confirm('立即执行会真实调用成员及其工具，确认运行一次？'))return
        if(['delete','remove'].includes(action)&&!window.confirm('确认删除这一条记录？'))return
        if(action==='save'&&value.scope==='global'&&!window.confirm('所有房间的成员都将收到这条参考资料，确认共享？'))return
        lock.current=true;setBusy(true);setError('')
        try{
          if(schedule){
            const body={...value,room:room.name,action,offset:value.offset===''||value.offset==null?null:Number(value.offset)}
            const r=await postJSON(API+'/routines',body)
            if(!r.ok)throw Error(r.error)
            updateRoutines(r.routines||[])
          }else await commit({...value,action})
          setEdit(null);toast(action==='run-now'?'已提交，结果请看运行记录':'已更新')
        }catch(e){setError(e.message||'保存失败，请重试')}
        finally{lock.current=false;setBusy(false)}
      }
      useEffect(()=>{
        const el=root.current,prev=document.activeElement
        const handler=e=>{
          if(e.key==='Escape'){e.stopPropagation();close()}
          if(e.key==='Tab'){
            const all=el.querySelectorAll('button:not(:disabled),input,select,textarea')
            if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all[all.length-1]?.focus()}
            else if(!e.shiftKey&&document.activeElement===all[all.length-1]){e.preventDefault();all[0]?.focus()}
          }
        }
        el.querySelector('button')?.focus()
        document.addEventListener('keydown',handler,true)
        return ()=>{document.removeEventListener('keydown',handler,true);prev?.focus()}
      },[])
      const begin=()=>setEdit(schedule?{name:'',bot:room.lead,offset:480,cron:'0 9 * * 1-5',prompt:'',enabled:false,maxTurns:8}:{scope:'member',bot:room.lead,text:''})
      const msg=schedule?'选择一位成员，设置执行时间和工作内容。新建时默认暂停。':'成员记忆只在本房间生效。快捷指令仅在插入并发送后执行。'
      const [week,setWeek]=useState('')
      const [weekData,setWeekData]=useState(null)
      const [weekLoading,setWeekLoading]=useState(false)
      const [weekError,setWeekError]=useState('')
      useEffect(()=>{
        if(schedule||memo)return undefined
        let alive=true
        setWeekLoading(true);setWeekError('')
        getJSON(API+'/timeline?room='+encodeURIComponent(room.name)+(week?'&week='+encodeURIComponent(week):''))
          .then(r=>{
            if(!alive)return
            if(!r.ok)throw Error(r.error||'读取协作记录失败')
            setWeekData(r)
          })
          .catch(e=>{if(alive)setWeekError(e.message||'读取协作记录失败')})
          .finally(()=>{if(alive)setWeekLoading(false)})
        return ()=>{alive=false}
      },[week,room.name,schedule,memo])
      const shiftWeek=direction=>{
        const at=weekData?(direction<0?weekData.previousWeek:weekData.nextWeek):Date.now()
        // A week label is a local date, not a UTC instant. `toISOString()` on an
        // evening in UTC+8 already lands on tomorrow, so every step jumped a
        // week and a day, and "本周" showed last week's range.
        const d=new Date(at)
        const pad=n=>String(n).padStart(2,'0')
        setWeek(d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()))
      }
      const fmtDay=ts=>new Date(Number(ts)||0).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})
      const fmtTime=ts=>new Date(Number(ts)||0).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
      const items=schedule?routines:notes
      return h('div',{className:'bt-veil',onMouseDown:e=>{if(e.target===e.currentTarget&&!busy)close()}},
        h('aside',{ref:root,className:'bt-drawer',role:'dialog','aria-modal':'true','aria-label':title},
          h('header',null,h('div',null,h('small',null,room.title||room.name),h('h2',null,title)),btn('关闭',close)),
          h('div',{className:'bt-scroll'},
            error?h('p',{role:'alert',className:'bt-error'},error):null,
            !schedule&&!memo?h(React.Fragment,null,
              h('div',{className:'bt-weekbar'},
                btn('‹ 上一周',()=>shiftWeek(-1)),
                h('strong',null,weekData?fmtDay(weekData.weekStart)+' – '+fmtDay(weekData.weekEnd-86400000):'本周'),
                btn('本周',()=>setWeek('')),
                btn('下一周 ›',()=>shiftWeek(1),'',{disabled:weekLoading||!weekData||weekData.nextWeek>weekData.currentWeek})),
              weekData?h('div',{className:'bt-weeksummary'},
                h('span',null,weekData.summary.replies+' 回复'),
                h('span',null,weekData.summary.dispatches+' 派工'),
                h('span',null,weekData.summary.callbacks+' 回调'),
                h('span',null,weekData.summary.tasksCreated+' 新任务'),
                h('span',null,weekData.summary.tasksCompleted+' 完成'),
                weekData.summary.failed?h('span',null,weekData.summary.failed+' 失败'):null):null,
              weekLoading?h('p',null,'加载中…'):null,
              weekError?h('p',{className:'bt-error'},weekError):null,
              weekData&&!weekLoading?(weekData.days.length?weekData.days.slice().reverse().map(day=>h('section',{key:day.date,className:'bt-day'},
                h('h3',null,day.date),
                day.events.map((e,i)=>{
                  const d=e.detail||{},name=d.bot?labelOf(d.bot):'团队'
                  const info=e.kind==='send'?'发给 '+name+' · '+d.message:e.kind==='reply'?name+' · '+d.text:systemText(e,labelOf)
                  return h('article',{key:e.seq??(day.date+'-'+i),className:'bt-event'},h('small',null,fmtTime(e.ts)),h('div',null,String(info||'').slice(0,600)))
                }))):h('p',null,'本周还没有协作记录')):null,
              weekData&&weekData.omitted?h('p',null,'本周还有 '+weekData.omitted+' 条未显示'):null
            ):edit?h(React.Fragment,null,
              schedule?h(React.Fragment,null,
                field('名称',text('name','例如 每周进度汇总')),
                field('执行成员',select('bot',bots)),
                h('div',{className:'bt-actions'},...[['工作日 9 点','0 9 * * 1-5'],['每天 18 点','0 18 * * *'],['每周一','0 9 * * 1'],['每小时','0 * * * *']].map(([t,v])=>btn(t,()=>patch({cron:v}),edit.cron===v?'selected':''))),
                field('计划时间 · 分 时 日 月 星期',text('cron','0 9 * * 1-5',120)),
                field('时区 · 固定偏移',select('offset',[['','服务器时间'],...Array.from({length:105},(_,i)=>{const v=i*15-720;return [v,v===480?'北京时间 UTC+08:00':'UTC'+(v>=0?'+':'−')+String(Math.floor(Math.abs(v)/60)).padStart(2,'0')+':'+String(Math.abs(v)%60).padStart(2,'0') ]})])),
                field('任务内容',area('prompt','说明输入、预期结果与交付位置',4000)),
                h('label',null,h('input',{type:'checkbox',checked:!!edit.enabled,onChange:e=>patch({enabled:e.target.checked})}),' 启用自动执行')
              ):h(React.Fragment,null,
                field('使用范围',select('scope',Object.entries(scopes))),
                edit.scope==='member'?field('成员',select('bot',bots)):null,
                field('内容',area('text','输入可重复使用的信息，不要填写账号或密钥',1000)),
                h('p',null,'手动记忆会在后续任务中作为参考提供，最多带入最近的 4,000 字。删除不会清除既有聊天记录。')),
              h('div',{className:'bt-actions'},btn('返回',()=>{setEdit(null);setError('')}),btn(busy?'保存中…':'保存',()=>operation(schedule?(edit.id?'update':'add'):'save',edit),'primary'))
            ):h(React.Fragment,null,
              // The backend keeps the 总 Bot room free of routines; offer nothing
              // there instead of a form that can only fail with a 400.
              schedule && room.super ? h('div', { className: 'bt-nothing' }, '总 Bot 房间不支持定时例程')
                : h(React.Fragment, null,
              h('p',null,msg),btn(schedule?'＋ 新建例程':'＋ 添加记录',begin,'primary'),
              !items.length?h('div',{className:'bt-nothing'},schedule?'还没有定时工作':'还没有手动记录'):null),
              items.map(n=>h('article',{key:n.id},
                h('strong',null,schedule?(n.name||'定时工作'):(scopes[n.scope]||'记忆')),
                h('small',null,(n.bot?labelOf(n.bot)+'  ·  ':'')+(schedule?(n.running?'运行中':n.enabled?'已启用':'已暂停'):date(n.at))),
                h('div',null,schedule?n.prompt:n.text),
                schedule?h('p',null,n.cron+' · '+(n.offset==null?'服务器':('UTC'+(n.offset>=0?'+':'')+n.offset/60)),h('br'),n.enabled?'下次（本地）'+date(n.nextRun):'已暂停',n.lastRunAt?h('span',null,h('br'),'上次 '+date(n.lastRunAt)+' · '+(n.lastStatus==='ok'?'成功':n.lastError||'失败')):null):null,
                h('div',{className:'bt-actions'},
                  btn('编辑',()=>setEdit({...n})),
                  schedule?btn(n.enabled?'暂停':'启用',()=>operation('toggle',{id:n.id,enabled:!n.enabled})):null,
                  schedule?btn('立即运行',()=>operation('run-now',{id:n.id}),'',{disabled:busy||n.running}):btn('插入草稿',()=>{insert(n.text);close()}),
                  btn('删除',()=>operation(schedule?'delete':'remove',n),'danger'))
              ))
            )
          )
        ))
    }


    function TeamPage() {
      /* 0.37.8: preferences also live on the server, so switching between the
         LAN URL and the public hostname no longer resets them. Declared before
         every hook that lists it as a dependency. */
      const savePrefs = useCallback((patch) => {
        postJSON(API + '/prefs', patch).catch(() => {})
      }, [])
      useEffect(() => {
        let dead = false
        getJSON(API + '/prefs').then((r) => {
          if (dead || !r.ok) return
          const p = r.prefs || {}
          if (typeof p.reduceMotion === 'boolean') setForceReduce(p.reduceMotion)
          if (typeof p.notifyOn === 'boolean') {
            let granted = false
            try { granted = typeof Notification !== 'undefined' && Notification.permission === 'granted' } catch { granted = false }
            setNotifyOn(p.notifyOn && granted)
          }
          if (p.density) setDensity(p.density)
          if (p.timeMode) setTimeMode(p.timeMode)
          if (p.sendKey === 'mod' || p.sendKey === 'enter') setSendKey(p.sendKey)
          if (Array.isArray(p.favRooms)) setFavRooms(p.favRooms)
          const route = {
            provider: typeof p.defaultProvider === 'string' ? p.defaultProvider : '',
            model: typeof p.defaultModel === 'string' ? p.defaultModel : '',
          }
          setGlobalModel(route)
          setGlobalModelDraft(route)
        }).catch(() => {})
        return () => { dead = true }
      }, [])

      const [rooms, setRooms] = useState([])
      const [globalModel, setGlobalModel] = useState({ provider: '', model: '' })
      const [globalModelDraft, setGlobalModelDraft] = useState({ provider: '', model: '' })
      const [status, setStatus] = useState(null)
      const turnTimeoutMs = Number(status && status.runDefaults && status.runDefaults.sendTimeoutMs) > 0
        ? Number(status.runDefaults.sendTimeoutMs) : TYPING_MS
      const [sel, setSel] = useState('')
      const [showRail,setShowRail]=useState(()=>{try{return localStorage.getItem('teamkit:showRail')!=='0'}catch{return true}})
      const changeRail=value=>{setShowRail(value);try{localStorage.setItem('teamkit:showRail',value?'1':'0')}catch{}}
      const refreshToken=useRef(0)
      const viewSequence=useRef(0)
      const currentText=useRef('')
      const draftsByRoom=useRef(new Map())
      const saveDraft=(name,text)=>{
        if(!name)return
        try{if(text)localStorage.setItem('teamkit:draft:'+name,text);else localStorage.removeItem('teamkit:draft:'+name)}catch{}
      }
      const [studioPanel,openStudio]=useState('')
      const [toolsOpen,setToolsOpen]=useState(false)
      const [showSearch,setShowSearch]=useState(false)
      const [people,setPeople]=useState(false)
      useEffect(()=>{
        const hide=e=>{if(e.key==='Escape'){setToolsOpen(false);setPeople(false)}}
        document.addEventListener('keydown',hide)
        return ()=>document.removeEventListener('keydown',hide)
      },[])
      useEffect(()=>{setPeople(false);setToolsOpen(false);setShowSearch(false)},[sel])

      const toolEntry=(label,symbol,fn)=>h('button',{type:'button',className:'air-command',title:label,'aria-label':label,onClick:fn},lineIcon(symbol),h('span',null,label))
      const themeToggle=()=>toolEntry(night?'浅色模式':'深色模式',night?'sun':'moon',()=>{setNight(!night);try{localStorage.setItem('teamkit:night',night?'0':'1')}catch{}})

      const [notes,setNotes]=useState([])
      const [topic,setTopic]=useState('')
      const [redirect,setRedirect]=useState(null)
      const [night,setNight]=useState(()=>{try{return localStorage.getItem('teamkit:night')==='1'}catch{return false}})
      const [syncIssue,setSyncIssue]=useState('')
      const [historyIssue,setHistoryIssue]=useState('')
      const loadSeq=useRef(0)
      const sendStamp=useRef(null)
      const studioSync=useCallback(async (name,body)=>{
        if(!name)return
        const seq=++loadSeq.current
        const data=body ? await postJSON(API+'/studio',{...body,room:name}) : await getJSON(API+'/studio?room='+encodeURIComponent(name))
        if(!data.ok)throw Error(data.error||'同步失败')
        if(name!==selRef.current||seq!==loadSeq.current)return
        setNotes(data.notes||[]);setReactions(data.reactions||{});setSyncIssue('')
      },[])
      useEffect(()=>{
        setNotes([]);setReactions({});setRoutines([]);openStudio('');setTopic('');setRedirect(null);sendStamp.current=null
        if(!sel)return
        const update=()=>studioSync(sel).catch(()=>{if(selRef.current===sel)setSyncIssue('记忆和回应暂未同步')})
        update()
        window.addEventListener('focus',update)
        const t=setInterval(()=>{if(!document.hidden)update()},20000)
        return ()=>{clearInterval(t);window.removeEventListener('focus',update)}
      },[sel])
      const stopTurn=async (bot='')=>{
        const name=sel
        if(!bot&&!window.confirm('停止本房间所有正在进行和排队的工作？已完成的操作会保留。'))return
        try{
          const r=await postJSON(API+'/stop',{room:name,bot})
          if(!r.ok)throw Error(r.error)
          if(selRef.current===name)setPending(cur=>{
            if(!cur||!bot)return null
            const targets=cur.targets.filter(n=>n!==bot)
            return targets.length?{...cur,targets}:null
          })
          toast('已请求停止'+(bot?labelOf(bot):'本房间')+(r.dropped?'，已取消 '+r.dropped+' 项排队任务':''))
        }catch(e){toast(e.message||'停止失败','err')}
      }
      useEffect(()=>{
        if(!sel || studioPanel!=='schedule')return
        let cancelled=false
        const sync=async()=>{
          try{
            const data=await getJSON(API+'/routines?room='+encodeURIComponent(sel))
            if(!cancelled && data.ok)setRoutines(data.routines||[])
          }catch(e){if(!cancelled)toast(e.message,'err')}
        }
        sync();const timer=setInterval(sync,5000)
        return ()=>{cancelled=true;clearInterval(timer)}
      },[sel,studioPanel])
      const studioButton=(key,label,symbol)=>h('button',{className:'bt-tool',type:'button',title:label,'aria-label':label,onClick:()=>openStudio(key)},lineIcon(symbol),h('span',null,label))

      const [tab, setTab] = useState('feed')
      useEffect(()=>{setPeople(false)},[tab])
      const [events, setEvents] = useState([])
      const [cursor, setCursor] = useState(0)
      const [loadingOlder, setLoadingOlder] = useState(false)
      const [booting, setBooting] = useState(true)
      const [density, setDensity] = useState(() => {
        try { return localStorage.getItem('teamkit:density') === 'compact' ? 'compact' : 'cozy' } catch { return 'cozy' }
      })
      // Wide tablets report a desktop-sized viewport, so container width alone
      // never reaches the phone rules. Touch capability is the durable signal;
      // the 1600px guard keeps a touch-enabled desktop monitor on the roomy
      // layout while a tablet at 1366–1600 gets the compact density.
      const [touchInput, setTouchInput] = useState(() => {
        try {
          return window.matchMedia('(any-pointer: coarse)').matches
            || (navigator.maxTouchPoints > 0 && window.innerWidth <= 1600)
        } catch { return false }
      })
      const [tasks, setTasks] = useState([])
      const [taskBurst, setTaskBurst] = useState('')
      const [msg, setMsg] = useState('')
      currentText.current=msg
      const [target, setTarget] = useState('')
      const [dispatchMode,setDispatchMode]=useState('auto')
      const [amend,setAmend]=useState(null)
      const [savingAccess,setSavingAccess]=useState(false)
      const [busyRooms,setBusyRooms]=useState({})
      const busyActiveRef=useRef(false)
      const [,setBusyTick]=useState(0)
      useEffect(()=>{setDispatchMode('auto');setAmend(null)},[sel])
      useEffect(()=>{
        let alive=true
        const pull=async()=>{
          if(document.hidden)return
          try{
            const r=await getJSON(API+'/live')
            if(!alive||!r||!r.ok)return
            const at=Date.now()
            const next={}
            for(const row of Array.isArray(r.rooms)?r.rooms:[]){
              if(!row||!row.name)continue
              next[row.name]={startedAt:Number(row.startedAt)||at,elapsedMs:Math.max(0,Number(row.elapsedMs)||0),syncAt:at}
            }
            busyActiveRef.current=Object.keys(next).length>0
            setBusyRooms(next)
          }catch{/* the rail keeps its last known state */}
        }
        void pull()
        const id=setInterval(pull,1500)
        const vis=()=>{if(!document.hidden)void pull()}
        document.addEventListener('visibilitychange',vis)
        const tick=setInterval(()=>{if(busyActiveRef.current&&!document.hidden)setBusyTick(v=>v+1)},1000)
        return ()=>{alive=false;clearInterval(id);clearInterval(tick);document.removeEventListener('visibilitychange',vis)}
      },[])
      const pickReview=()=>{
        if(replyTo||redirect){toast('请先取消引用或改派，再选择并行会审','err');return}
        setTarget('__review__')
        setTab('feed')
        requestAnimationFrame(()=>taRef.current?.focus())
      }
      const [mention, setMention] = useState(null)
      const [mentionIndex, setMentionIndex] = useState(0)
      const [replyTo, setReplyTo] = useState(null)
      const [sendingRooms, setSendingRooms] = useState({})
      const sending = !!sendingRooms[sel]
      const [showImport, setShowImport] = useState(false)
      const [soloOpen, setSoloOpen] = useState(false)
      const [soloDraft, setSoloDraft] = useState({ label: '', name: '', persona: '' })
      const [soloSaving, setSoloSaving] = useState(false)
      const [soloErr, setSoloErr] = useState('')
      const [roomSettings, setRoomSettings] = useState(false)
      /* 0.37.7 layered sheets: a sheet opened from 房间设置 returns to it
         instead of dropping the operator back into the conversation. Every
         sheet carries one back control, top-left, and nothing else. */
      const [sheetBack, setSheetBack] = useState(false)
      const openFromSettings = (fn) => { setSheetBack(true); setRoomSettings(false); fn() }
      const closeSheet = (fn) => {
        // Always close the current sheet; when it was opened from 房间设置,
        // that layer comes back. Closing without the fallback left both open.
        fn()
        if (sheetBack) { setSheetBack(false); setRoomSettings(true) }
      }
      /* The global Escape handler is bound once, so it reads a ref. */
      const sheetBackRef = useRef(false)
      sheetBackRef.current = sheetBack
      const [responderDraft, setResponderDraft] = useState('auto')
      const [relayDraft, setRelayDraft] = useState(4)
      const [createKind, setCreateKind] = useState('single')
      const [withMain, setWithMain] = useState(false)
      const [customBot, setCustomBot] = useState({ label: '', name: '', persona: '' })
      const [creatingRoom, setCreatingRoom] = useState(false)
      const [tpl, setTpl] = useState('')
      const [busyImport, setBusyImport] = useState(false)
      const [importTab, setImportTab] = useState('templates')
      const [catalog, setCatalog] = useState(null)
      const [botQuery, setBotQuery] = useState('')
      const [botCat, setBotCat] = useState('')
      const [pickedBots, setPickedBots] = useState([])
      const [roomName, setRoomName] = useState('')
      const [err, setErr] = useState('')
      const [taskDraft, setTaskDraft] = useState('')
      const [busyTask, setBusyTask] = useState(false)
      const [confirmRemove, setConfirmRemove] = useState(false)
      const [q, setQ] = useState('')
      const [roomQ, setRoomQ] = useState('')
      const [roomQFocused, setRoomQFocused] = useState(false)
      const [roomQHistory, setRoomQHistory] = useState(() => {
        try {
          const v = JSON.parse(localStorage.getItem('teamkit:roomQHistory') || '[]')
          return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, 5) : []
        } catch { return [] }
      })
      const contextOpen=tab==='overview'
      const [zenMode, setZenMode] = useState(() => {
        try { return localStorage.getItem('teamkit:zenMode') === '1' } catch { return false }
      })
      const [roomsCollapsed, setRoomsCollapsed] = useState(()=>{try{return localStorage.getItem('teamkit:railCollapsed')==='1'}catch{return false}})
      useEffect(()=>{try{localStorage.setItem('teamkit:railCollapsed',roomsCollapsed?'1':'0')}catch{}},[roomsCollapsed])
      // Phones move the room tabs into a left drawer; it starts collapsed so
      // the chat gets the vertical space the old top strip consumed.
      const [roomDrawer, setRoomDrawer] = useState(false)
      const [shortcuts, setShortcuts] = useState(false)
      const [pending, setPending] = useState(null)
      const [work, setWork] = useState([])
      // Approvals waiting for the operator, in every room: a room with one is
      // marked in the rail, and the card of each is in its transcript.
      const [approvals, setApprovals] = useState([])
      const [asks, setAsks] = useState([])
      const [workspaceRev, setWorkspaceRev] = useState(0)
      const loadAsks = useCallback(async () => {
        try {
          const r = await getJSON(API + '/asks')
          if (r && r.ok) setAsks(Array.isArray(r.asks) ? r.asks : [])
        } catch { /* the next poll asks again */ }
      }, [])
      const waitingApprovals = (name) => approvals.reduce((n, a) => n + (a && a.room === name ? 1 : 0), 0)
      const decideApproval = useCallback(async (id, decision) => {
        try {
          const r = await postJSON(API + '/approval', { id, decision })
          if (r.ok) {
            setApprovals((list) => list.filter((a) => !(a && a.id === id)))
            return { ok: true, approval: r.approval || null }
          }
          const error = String(r.error || '提交失败')
          // Only a host answer that the request can never be decided again
          // retires the card; network/login/server failures stay retryable.
          const definitive = /no such approval|already decided|unknown decision|专项操作/.test(error)
          if (definitive) setApprovals((list) => list.filter((a) => !(a && a.id === id)))
          return { ok: false, error, definitive }
        } catch (e) {
          return { ok: false, error: String((e && e.message) || '提交失败'), definitive: false }
        }
      }, [])
      const [workMeta, setWorkMeta] = useState(null)
      const [scrollPct, setScrollPct] = useState(1)
      const [retryIn, setRetryIn] = useState(0)
      const [eventsLoading, setEventsLoading] = useState(false)
      const [editing, setEditing] = useState(null)
      // Pre-edit composer draft: editing an old message must not overwrite the
      // room's stored draft, and Cancel must bring that draft back.
      const editDraftRef = useRef(null)
      const editReplyRef = useRef(null)
      const editingRef = useRef(false)
      const editRoomRef = useRef('')
      const [voiceOn, setVoiceOn] = useState(false)
      const [notifyOn, setNotifyOn] = useState(() => {
        try { return localStorage.getItem('teamkit:notify') === '1' } catch { return false }
      })
      const [favRooms, setFavRooms] = useState(() => {
        try {
          const v = JSON.parse(localStorage.getItem('teamkit:favRooms') || '[]')
          return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
        } catch { return [] }
      })
      const [timeMode, setTimeMode] = useState(() => {
        try { return localStorage.getItem('teamkit:timeMode') === 'rel' ? 'rel' : 'abs' } catch { return 'rel' }
      })
      const [forceReduce, setForceReduce] = useState(() => {
        try { return localStorage.getItem('teamkit:reduceMotion') === '1' } catch { return false }
      })
      // Enter sends by default (the historical behaviour); `mod` makes
      // Ctrl/Cmd+Enter the send key and Enter a newline. Persisted server-side
      // so the same preference follows the operator across hosts.
      const [sendKey, setSendKey] = useState(() => {
        try { return localStorage.getItem('teamkit:sendKey') === 'mod' ? 'mod' : 'enter' } catch { return 'enter' }
      })
      // Attachments staged for the next send: { id, name, mediaType, data, bytes, preview }.
      const [attachments, setAttachments] = useState([])
      // Workspace file list for the `@` file picker; refreshed when the picker
      // opens, never polled.
      const [wsFiles, setWsFiles] = useState([])
      const [dropCol, setDropCol] = useState('')
      const [atBottom, setAtBottom] = useState(true)
      const [unread, setUnread] = useState(0)
      const [nowTs, setNowTs] = useState(Date.now())
      const [taskDesc, setTaskDesc] = useState('')
      const [taskDeps, setTaskDeps] = useState([])
      const [showTaskForm, setShowTaskForm] = useState(false)
      const [taskQ, setTaskQ] = useState('')
      const [taskFilter, setTaskFilter] = useState('all')
      const [detail, setDetail] = useState(null)
      const [toasts, setToasts] = useState([])
      const [runsOpen, setRunsOpen] = useState(false)
      const [runs, setRuns] = useState([])
      const [runsLoading, setRunsLoading] = useState(false)
      const [playOpen, setPlayOpen] = useState(false)
      const [palette, setPalette] = useState(false)
      const [palQuery, setPalQuery] = useState('')
      const [palIndex, setPalIndex] = useState(0)
      const [preview, setPreview] = useState(null)
      const [editingRoom, setEditingRoom] = useState(false)
      const [roomDraft, setRoomDraft] = useState('')
      const [roomTitleDraft, setRoomTitleDraft] = useState('')
      const [roomGoalDraft, setRoomGoalDraft] = useState('')
      const [models, setModels] = useState({ ok: false, providers: [] })
      const [modelsLoading, setModelsLoading] = useState(false)
      const [agents, setAgents] = useState({ ok: false, presets: [], discovered: [], sessions: null })
      const [agentScanning, setAgentScanning] = useState(false)
      const [botSheet, setBotSheet] = useState('')
      const [inspect, setInspect] = useState(null)
      // Artifact browser: null = closed, { path: '' } = list, { path } = one file.
      const [artifact, setArtifact] = useState(null)
      artifactOpener = (p,sourceId,botName) => {
        const owner=sourceId?rooms.find(r=>String(r.id)===sourceId):artifact?.owner
        if(sourceId&&!owner){toast('该文件所属任务已移除或尚未加载，请刷新任务列表','err');return}
        setArtifact({path:String(p||''),owner,bot:String(botName||'')})
      }
      const [deepLink, setDeepLink] = useState(null)
      const [bootError, setBootError] = useState('')
      const [connError, setConnError] = useState('')
      const [online, setOnline] = useState(() => {
        try { return navigator.onLine !== false } catch { return true }
      })
      const [botSaving, setBotSaving] = useState(false)
      const [memberOpen, setMemberOpen] = useState(false)
      const [memberAdding, setMemberAdding] = useState(false)
      const [libOpen, setLibOpen] = useState(false)
      const [botModels, setBotModels] = useState({})
      const [roomPreview, setRoomPreview] = useState('')
      const [quickMenu, setQuickMenu] = useState(false)
      const [memberQ, setMemberQ] = useState('')
      const [membersOpen, setMembersOpen] = useState(true)
      const [reactions, setReactions] = useState(() => {
        try {
          const raw = JSON.parse(localStorage.getItem('teamkit:reactions') || '{}')
          return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
        } catch { return {} }
      })
      const [focusKey, setFocusKey] = useState('')
      const [jumpText, setJumpText] = useState('')
      const [searchIndex, setSearchIndex] = useState(0)
      const [searchAllOpen, setSearchAllOpen] = useState(false)
      const [exportMenu, setExportMenu] = useState(false)
      const [metrics, setMetrics] = useState(null)
      const [health, setHealth] = useState(null)
      const [routines, setRoutines] = useState([])
      const [apiLatency, setApiLatency] = useState(0)
      const [slash, setSlash] = useState(null)
      const [slashIndex, setSlashIndex] = useState(0)
      const [sendDone, setSendDone] = useState(false)
      const [tickerFilter, setTickerFilter] = useState('all')
      const [composerMin, setComposerMin] = useState(52)
      const taRef = useRef(null)
      const fileRef = useRef(null)
      const convoRef = useRef(null)
      const taskRef = useRef(null)
      const searchRef = useRef(null)
      const ctxSearchRef = useRef(null)
      const ctxScrollRef = useRef(null)
      const voiceRef = useRef(null)
      const notifyLastRef = useRef(0)
      const dragTaskRef = useRef('')
      const ctxSaveTimer = useRef(0)
      const toastSeq = useRef(0)
      const stickRef = useRef(true)
      // Set on every room open, and held until that room's first event page has
      // actually rendered. This is separate from the user's reading position.
      const openingRoomRef = useRef(true)
      const sendSeqRef = useRef(0)
      const sendingRoomsRef = useRef(new Set())
      const prevNewestRef = useRef(0)
      const prependRef = useRef(null)
      const olderBusyRef = useRef(false)
      const superAuditRef = useRef('')
      const selRef = useRef('')
      const draftForRef = useRef('')
      const deepLinkSeenRef = useRef(false)
      const catalogRef = useRef(null)
      const modelsRef = useRef(null)
      const agentsRef = useRef(null)
      const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || '')
      const voiceSupported = useMemo(() => {
        try { return !!(window.SpeechRecognition || window.webkitSpeechRecognition) } catch { return false }
      }, [])

      const room = rooms.find((r) => r.name === sel) || null
      const identities=useMemo(()=>portraitMap(rooms,room?.id),[rooms,room?.id])
      const superRoom = room && room.super === true
      /** The supervisor row is an ordinary room; only its overview column is special. */
      const roomTitle = room ? (room.super === true ? '总 Bot' : (room.title || room.name)) : 'DSH-Bot'
      const sheetBot = room && botSheet ? (room.bots || []).find((b) => b.name === botSheet) || null : null
      const shownRooms = useMemo(() => {
        const needle = roomQ.trim().toLowerCase()
        const list = needle ? rooms.filter(r=>[r.name,r.title,r.goal,...(r.bots||[]).flatMap(b=>[b.name,b.label])].some(s=>String(s||'').toLowerCase().includes(needle))) : rooms
        // The supervisor is always the first row, never buried by favourites.
        const pinned = list.filter((r) => r.super === true)
        const solo = list.filter((r) => r.standalone === true)
        const rest = list.filter((r) => r.super !== true && r.standalone !== true)
        if (!favRooms.length) return pinned.concat(solo, rest)
        // Stable partition: favorited rooms first, original order inside each group.
        return pinned.concat(solo, rest.slice().sort((a, b) => (favRooms.includes(b.name) ? 1 : 0) - (favRooms.includes(a.name) ? 1 : 0)))
      }, [rooms, roomQ, favRooms])
      // Mention picker: every member is addressable by label or slug; a label
      // may contain spaces, so the query is the raw text after `@`, not a word.
      // The same popup offers workspace files: `@artifacts/x.md` references a
      // file the bot already produced, without a second picker.
      const mentionCandidates = useMemo(() => {
        if (!mention || !room) return []
        const q = String(mention.query || '').trim().toLowerCase()
        const bots = (room.bots || []).filter((b) => {
          const label = String(b.label || '').toLowerCase()
          const name = String(b.name || '').toLowerCase()
          return !q || label.includes(q) || name.includes(q)
        }).slice(0, 8)
        const files = (wsFiles || []).filter((f) => {
          const rel = String(f.path || '').toLowerCase()
          return q ? rel.includes(q) : true
        }).slice(0, 4)
        return bots.concat(files.map((f) => ({ file: true, name: f.path, path: f.path }))).slice(0, 8)
      }, [mention, room, wsFiles])
      // Internal names stay slugs for the native catalog; every human-facing
      // surface resolves to the Chinese label.
      const labelOf = useCallback((slug) => labelIn(room, slug), [room])
      // Results from a previous room must not merge into the new transcript.
      selRef.current = sel
      const memberTotal = rooms.reduce((n, r) => n + (r.bots || []).length, 0)
      const roomCount = rooms.filter((r) => r.standalone !== true).length
      const acpTotal = rooms.reduce((n, r) => n + (r.bots || []).filter((b) => b.agent === 'acp').length, 0)
      const cliTotal = rooms.reduce((n, r) => n + (r.bots || []).filter((b) => b.agent === 'cli').length, 0)
      const entries = useMemo(() => conversationOf(events, labelOf), [events, labelOf])
      const ql = q.trim().toLowerCase()
      const shown = useMemo(() => {
        const filtered=topic?entries.filter(m=>m.threadId===topic||m.type==='approval'):entries
        if (!ql) return filtered
        return filtered.filter(e=>[e.text,e.bot,e.who].some(text=>String(text||'').toLowerCase().includes(ql)))
      }, [entries, ql, topic])
      const lastBot = useMemo(() => {
        for (let i = entries.length - 1; i >= 0; i--) if (entries[i].type === 'bot') return entries[i]
        return null
      }, [entries])
      const searchHit = shown.length ? shown[Math.max(0, Math.min(shown.length - 1, searchIndex))] : null
      const focusChatSearch=useCallback(()=>{
        setTab('feed')
        setShowSearch(true)
        requestAnimationFrame(()=>{searchRef.current?.focus();searchRef.current?.select()})
      },[])
      const renderSearchTools = (inputRef, variant) => h('div', { className: 'tk2-chatTools ' + (variant || '') },
        h('div', { className: 'tk2-searchWrap' },
          h('div', { className: 'tk-searchBox' },
            icon('search'),
            h('input', {
              ref: inputRef, className: 'tk-searchInput', value: q, type: 'search',
              placeholder: '搜索对话（Ctrl+F）', 'aria-label': '搜索对话',
              onChange: (e) => setQ(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Escape') { setQ('');setShowSearch(false); e.currentTarget.blur() }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (!shown.length) return
                  setSearchIndex((i) => (e.shiftKey ? (i - 1 + shown.length) % shown.length : (i + 1) % shown.length))
                }
              },
            }),
            q ? h(React.Fragment, null,
              h('button', {
                type: 'button', className: 'tk-clearBtn', title: '上一个命中', 'aria-label': '上一个命中',
                onClick: () => { if (shown.length) setSearchIndex((i) => (i - 1 + shown.length) % shown.length) },
              }, icon('up')),
              h('button', {
                type: 'button', className: 'tk-clearBtn', title: '下一个命中', 'aria-label': '下一个命中',
                onClick: () => { if (shown.length) setSearchIndex((i) => (i + 1) % shown.length) },
              }, icon('down')),
              h('button', { type: 'button', className: 'tk-clearBtn', 'aria-label': '清空搜索', onClick: () => setQ('') }, icon('close'))) : null,
          ),
        ),
        q ? h('span', { className: 'tk-searchCount' }, (shown.length ? Math.min(shown.length, searchIndex + 1) : 0) + ' / ' + shown.length) : null,
        h('button', {
          type: 'button', className: 'tk2-toolBtn', title: '在全库历史里搜索', 'aria-label': '全库搜索',
          onClick: () => setSearchAllOpen(true),
        }, icon('layers'), h('span', { className: 'tk2-toolLabel' }, '全库')),
      )
      const memberList = useMemo(() => {
        const needle = memberQ.trim().toLowerCase()
        const list = room ? (room.bots || []) : []
        if (!needle) return list
        return list.filter((b) => String(b.label || b.name || '').toLowerCase().includes(needle)
          || String(b.name || '').toLowerCase().includes(needle)
          || String(b.brief || '').toLowerCase().includes(needle))
      }, [room, memberQ])
      // A send immediately followed by send-failed for the same bot marks that
      // delivery as failed; the row keeps the retry affordance instead of a
      // fake "已投递" check.
      const failedKeys = useMemo(() => {
        const out = new Set()
        const awaiting=new Map()
        for (const ev of events) {
          const d = ev.detail || {}
          const id=JSON.stringify([d.threadId||'',d.bot||''])
          if(ev.kind==='send'&&!d.review)awaiting.set(id,String(ev.ts)+':send:'+(d.id||d.bot||''))
          else if(ev.kind==='send-failed'&&awaiting.has(id)){out.add(awaiting.get(id));awaiting.delete(id)}
          else if(ev.kind==='reply'&&!d.interim)awaiting.delete(id)
        }
        return out
      }, [events])
      const lastActive = useMemo(() => {
        const map = new Map()
        for (const ev of events) {
          const d = ev.detail || {}
          if ((ev.kind === 'send' || ev.kind === 'reply') && d.bot) {
            const ts = Number(ev.ts) || 0
            if (ts > (map.get(d.bot) || 0)) map.set(d.bot, ts)
          }
        }
        return map
      }, [events])
      const pins = room && Array.isArray(room.pins) ? room.pins : []
      const activeBots = useMemo(() => new Set((work || []).filter((w) => w.bot !== '__route__' && !w.endedAt).map((w) => w.bot)), [work])
      /** True while at least one bot row is still running (drives poll cadence). */
      const liveWork = useMemo(() => (work || []).some((w) => w && !w.endedAt), [work])
      useEffect(() => {
        // The open room learns of its approvals over the stream; this covers
        // the other rooms for the rail mark.
        let alive = true
        let timer = 0
        const pull = async () => {
          try {
            const r = await getJSON(API + '/approvals')
            if (alive) setApprovals(Array.isArray(r.pending) ? r.pending : [])
          } catch { /* the next pull asks again */ }
          if (alive) timer = setTimeout(pull, POLL_MS)
        }
        void pull()
        return () => { alive = false; clearTimeout(timer) }
      }, [])
      useEffect(() => {
        let alive = true
        const pull = async () => {
          if (alive) await loadAsks()
        }
        void pull()
        const timer = setInterval(pull, 1200)
        return () => { alive = false; clearInterval(timer) }
      }, [loadAsks])
      const liveBotRows = useMemo(() => (work || []).filter((w) => w && w.bot !== '__route__' && !w.endedAt), [work])
      const roomHealth = useMemo(() => {
        if (!health || !Array.isArray(health.bots)) return []
        return health.bots.filter((b) => b.room === (room && room.name))
      }, [health, room])
      const metricBots = useMemo(() => {
        const map = new Map()
        if (metrics && Array.isArray(metrics.bots)) for (const b of metrics.bots) map.set(b.bot, b)
        return map
      }, [metrics])
      const mTotals = metrics && metrics.totals ? metrics.totals : null
      const roomUsageRows = (room && Array.isArray(room.bots) ? room.bots : []).map((b) => {
        const hrow = roomHealth.find((x) => x && x.name === b.name)
        const u = usageDerived(hrow && hrow.usage ? hrow.usage : b.usage)
        const used = hrow ? Number(hrow.contextUsed) || 0 : Number(b.contextUsed) || 0
        const win = Math.max(1, hrow ? Number(hrow.contextWindow) || 1 : Number(b.contextWindow) || 1)
        return {
          key: b.name, name: b.name, label: b.label || b.name, room: room.name, roomTitle: '',
          used, window: win, ratio: Math.min(1, used / win),
          cacheHit: u.cacheHitRate, total: u.totalTokens,
          input: u.inputTokens, output: u.outputTokens, cacheRead: u.cacheReadTokens, cacheWrite: u.cacheWriteTokens,
          cacheReported: u.cacheReported, cachePromptTokens: u.cachePromptTokens,
        }
      })
      const roomUsageTotals = roomUsageRows.reduce((acc, r) => {
        acc.total += r.total
        acc.input += r.input
        acc.output += r.output
        acc.cacheRead += r.cacheRead
        acc.cacheWrite += r.cacheWrite
        acc.cachePrompt += r.cachePromptTokens || 0
        acc.cacheReported = acc.cacheReported || r.cacheReported === true
        return acc
      }, { total: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cachePrompt: 0, cacheReported: false })
      const roomCacheHit = roomUsageTotals.cacheReported && roomUsageTotals.cachePrompt > 0
        ? Math.round((roomUsageTotals.cacheRead / roomUsageTotals.cachePrompt) * 1000) / 10
        : null
      const roomArtifactGroups = (room && Array.isArray(room.bots) ? room.bots : [])
        .flatMap((b) => {
          const arts = Array.isArray(b.artifacts) ? b.artifacts : []
          const byRoot = new Map()
          for (const a of arts) {
            const root = String(a.root || '')
            if (!byRoot.has(root)) byRoot.set(root, [])
            byRoot.get(root).push(a)
          }
          return [...byRoot].map(([root, list]) => ({
            key: String(b.name) + ':' + root, label: b.label || b.name, roomTitle: '',
            room, botName: b.name, root, artifacts: list,
          }))
        })
        .concat((() => {
          const loose = room && Array.isArray(room.unattributedArtifacts) ? room.unattributedArtifacts : []
          const byRoot = new Map()
          for (const a of loose) {
            const root = String(a.root || '')
            if (!byRoot.has(root)) byRoot.set(root, [])
            byRoot.get(root).push(a)
          }
          return [...byRoot].map(([root, list]) => ({
            key: 'unattributed:' + root, label: '未归属', roomTitle: '',
            room, botName: '', root, artifacts: list,
          }))
        })())
        .filter((g) => g.artifacts.length)
      const roomArtifactCount = roomArtifactGroups.reduce((n, g) => n + g.artifacts.length, 0)
      const metricsCardBody = mTotals && mTotals.runs
        ? h('div', { className: 'tk2-rings' },
          h('div', { className: 'tk2-ringWrap' },
            h('span', {
              className: 'tk2-ring',
              style: {
                '--pct': String(mTotals.successRate),
                '--ringColor': mTotals.successRate >= 90 ? 'var(--dsw-alias-state-success-primary)'
                  : mTotals.successRate >= 60 ? 'var(--dsw-alias-state-warn-primary)' : 'var(--dsw-alias-state-error-primary)',
              },
            }, h('span', null, mTotals.successRate + '%')),
            h('span', { className: 'tk2-ringKey' }, '成功率')),
          h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', gap: 3 } },
            h('div', { className: 'tk-statRow', style: { padding: 0 } },
              h('span', { className: 'tk-stat' }, h('span', { className: 'tk-statVal' }, fmtElapsed(mTotals.p50Ms)), h('span', { className: 'tk-statKey' }, 'p50')),
              h('span', { className: 'tk-stat' }, h('span', { className: 'tk-statVal' }, fmtElapsed(mTotals.p95Ms)), h('span', { className: 'tk-statKey' }, 'p95')),
              h('span', { className: 'tk-stat' }, h('span', { className: 'tk-statVal' }, String(mTotals.steps)), h('span', { className: 'tk-statKey' }, '步骤'))),
            h('div', { className: 'tk2-liveMeta' },
              h('span', null, '失败 ', h('b', null, String(mTotals.failed))),
              h('span', null, '回收 ', h('b', null, String(mTotals.resets))),
              h('span', null, '压缩 ', h('b', null, String(mTotals.compactions || 0))),
              h('span', null, '回复 ', h('b', null, String(mTotals.replies)))),
            mTotals.routes ? h('div', { className: 'tk2-liveMeta' },
              h('span', null, '路由 ', h('b', null, String(mTotals.routes)), ' 次'),
              h('span', null, '回落 ', h('b', null, String(mTotals.routeFallbacks || 0))),
              h('span', null, '均 ', h('b', null, fmtElapsed(mTotals.routeAvgMs || 0)))) : null,
            mTotals.totalTokens ? h('div', { className: 'tk2-liveMeta' },
              h('span', null, '总 token ', h('b', null, fmtTokens(mTotals.totalTokens))),
              h('span', null, '缓存命中 ', h('b', null, fmtCacheHit(mTotals.cacheHitRate))),
              h('span', null, '输入 ', h('b', null, fmtTokens(mTotals.inputTokens))),
              h('span', null, '输出 ', h('b', null, fmtTokens(mTotals.outputTokens)))) : null))
        : h('div', { className: 'tk2-emptyMini' }, icon('chart'), '完成一次投递后这里会出现 p50 / p95、成功率和工具步骤。')
      const taskHistory = useMemo(() => events.filter((ev) => ev.kind === 'task-create' || ev.kind === 'task-update').slice(-14), [events])
      const burndown = useMemo(() => {
        let remaining = tasks.length
        const out = []
        const rows = [...taskHistory].reverse()
        for (const ev of rows) {
          out.push(Math.max(0, remaining))
          const d = ev.detail || {}
          if (ev.kind === 'task-create') remaining = Math.max(0, remaining - 1)
          else if (d.status === 'completed') remaining += 1
        }
        return out.reverse()
      }, [taskHistory, tasks.length])
      const tickerEvents = useMemo(() => {
        let list = events.filter((ev) => ev.kind !== 'route-debug')
        if (tickerFilter === 'message') list = list.filter((ev) => ev.kind === 'send' || ev.kind === 'reply')
        else if (tickerFilter === 'task') list = list.filter((ev) => ev.kind === 'task-create' || ev.kind === 'task-update')
        else if (tickerFilter === 'error') list = list.filter((ev) => ev.kind === 'send-failed' || ev.kind === 'routine-error' || ev.kind === 'resume-failed')
        return list.slice(-8).reverse()
      }, [events, tickerFilter])
      /** Last 60 minutes of real event density, 24 buckets, oldest → newest. */
      const activityWave = useMemo(() => {
        const now = Date.now()
        const span = 60 * 60 * 1000
        const buckets = Array.from({ length: 24 }, () => ({ n: 0, err: 0 }))
        for (const ev of events) {
          const ts = Number(ev.ts) || 0
          if (!ts || now - ts > span || ts > now) continue
          const idx = Math.min(23, Math.max(0, Math.floor(((now - ts) / span) * 24)))
          const b = buckets[23 - idx]
          b.n += 1
          if (ev.kind === 'send-failed' || ev.kind === 'routine-error' || ev.kind === 'chain-error') b.err += 1
        }
        const max = Math.max(1, ...buckets.map((b) => b.n))
        return buckets.map((b) => ({ h: b.n ? Math.max(10, Math.round((b.n / max) * 100)) : 6, err: b.err > 0 }))
      }, [events])
      const reactTo = useCallback((key,emoji)=>{
        studioSync(sel,{action:'reaction',key,emoji,active:!reactions[key]?.[emoji]}).catch(e=>toast(e.message,'err'))
      },[sel,reactions,studioSync])
      useEffect(() => {
        const sync = () => {
          try {
            setTouchInput(window.matchMedia('(any-pointer: coarse)').matches
              || (navigator.maxTouchPoints > 0 && window.innerWidth <= 1600))
          } catch { setTouchInput(false) }
        }
        sync()
        let mq = null
        try {
          mq = window.matchMedia('(any-pointer: coarse)')
          if (mq.addEventListener) mq.addEventListener('change', sync)
          else if (mq.addListener) mq.addListener(sync)
        } catch { /* media queries are advisory */ }
        window.addEventListener('resize', sync)
        return () => {
          window.removeEventListener('resize', sync)
          try {
            if (!mq) return
            if (mq.removeEventListener) mq.removeEventListener('change', sync)
            else if (mq.removeListener) mq.removeListener(sync)
          } catch { /* ignore */ }
        }
      }, [])
      useEffect(() => {
        const up = () => { setOnline(true) }
        const down = () => setOnline(false)
        window.addEventListener('online', up)
        window.addEventListener('offline', down)
        return () => {
          window.removeEventListener('online', up)
          window.removeEventListener('offline', down)
        }
      }, [])
      // Alt+1..9 selects a room; [ and ] walk the visible room order. These are
      // deliberately plain keys without modifiers so they do not collide with
      // the browser/OS shortcut space.
      useEffect(() => {
        const onKey = (e) => {
          if (e.defaultPrevented || e.metaKey || e.ctrlKey) return
          const t = e.target
          const tag = t && t.tagName ? t.tagName.toLowerCase() : ''
          if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return
          if (e.altKey) {
            const n = Number(e.key)
            if (Number.isInteger(n) && n >= 1 && n <= 9) {
              const hit = shownRooms[n - 1]
              if (hit) { e.preventDefault(); setSel(hit.name); setTarget('') }
            }
            return
          }
          if (e.key !== '[' && e.key !== ']') return
          if (!shownRooms.length) return
          const at = shownRooms.findIndex((r) => r.name === sel)
          const next = e.key === ']'
            ? (at < 0 ? 0 : (at + 1) % shownRooms.length)
            : (at < 0 ? shownRooms.length - 1 : (at - 1 + shownRooms.length) % shownRooms.length)
          e.preventDefault()
          setSel(shownRooms[next].name)
          setTarget('')
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [shownRooms, sel])
      // Keep keyboard focus inside the topmost dialog and focus its first
      // control when it opens. Without this, Tab escapes into the page behind
      // a modal sheet and a keyboard user can no longer reach the dialog.
      useEffect(() => {
        const onKey = (e) => {
          if (e.key !== 'Tab') return
          const dialogs = Array.from(document.querySelectorAll('.tk-root [role="dialog"]'))
          const dialog = dialogs[dialogs.length - 1]
          if (!dialog) return
          const focusable = Array.from(dialog.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'))
            .filter((el) => !el.disabled && el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length)
          if (!focusable.length) return
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [])
      useEffect(() => {
        const dialogs = Array.from(document.querySelectorAll('.tk-root [role="dialog"]'))
        const dialog = dialogs[dialogs.length - 1]
        if (!dialog || dialog.contains(document.activeElement)) return
        const first = Array.from(dialog.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'))
          .find((el) => !el.disabled && el.getClientRects().length)
        if (first) first.focus()
      }, [palette, botSheet, inspect, artifact, memberOpen, libOpen, showImport, roomSettings, searchAllOpen, runsOpen, playOpen, shortcuts, editingRoom, detail, asks.length, asks[0] && asks[0].id])
      useEffect(() => {
        // `searchHit` also exists with an empty query (it is simply the first
        // entry). Never auto-focus that synthetic hit: it used to yank every
        // newly opened room back to its oldest message after we snapped latest.
        if (ql && searchHit && searchHit.key) setFocusKey(searchHit.key)
      }, [ql, searchHit && searchHit.key])
      useEffect(() => {
        setSearchIndex(0)
      }, [q])
      useEffect(() => {
        if (!roomDrawer) return undefined
        const onKey = (e) => { if (e.key === 'Escape') setRoomDrawer(false) }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [roomDrawer])
      // A copied message link is a local hash (never the auth query string):
      // #tk=<room>:<eventKey>. It opens that room and focuses the row once the
      // first event page arrives.
      useEffect(() => {
        if (!rooms.length || deepLinkSeenRef.current) return
        const m = String(window.location.hash || '').match(/^#tk=(.+)$/)
        if (!m) return
        let roomName = ''
        let key = ''
        try {
          const raw = decodeURIComponent(m[1])
          const cut = raw.indexOf(':')
          roomName = cut < 0 ? raw : raw.slice(0, cut)
          key = cut < 0 ? '' : raw.slice(cut + 1)
        } catch { return }
        const hit = rooms.find((r) => r.name === roomName)
        if (!hit) return
        deepLinkSeenRef.current = true
        setDeepLink({ room: roomName, key })
        setSel(roomName)
        setTarget('')
      }, [rooms])
      useEffect(() => {
        if (!deepLink || !deepLink.key) return
        if (!entries.some((entry) => entry.key === deepLink.key)) return
        setDeepLink(null)
        setQ('')
        requestAnimationFrame(() => setFocusKey(deepLink.key))
      }, [entries, deepLink])
      // Close transient popovers on an outside click; each owner marks its
      // wrapper with data-menu so a click inside never closes itself.
      useEffect(() => {
        const onDown = (e) => {
          const t = e.target
          if (!(t instanceof Element) || !t.closest('[data-menu="1"]')) {
            setQuickMenu(false)
            setExportMenu(false)
            setRoomPreview('')
          }
        }
        document.addEventListener('mousedown', onDown)
        return () => document.removeEventListener('mousedown', onDown)
      }, [])
      const toast = useCallback((text, kind, action) => {
        const id = 't' + (++toastSeq.current)
        const act = action && typeof action.run === 'function' && action.label
          ? { label: String(action.label).slice(0, 12), run: action.run }
          : null
        setToasts((list) => [...list.slice(-3), { id, text, kind: kind || 'ok', action: act }])
        setTimeout(() => { setToasts((list) => list.filter((x) => x.id !== id)) }, TOAST_MS)
      }, [])

      const toggleFav = useCallback((name) => {
        setFavRooms((cur) => {
          const next = cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]
          try { localStorage.setItem('teamkit:favRooms', JSON.stringify(next)) } catch { /* private mode */ }
          savePrefs({ favRooms: next })
          return next
        })
      }, [savePrefs])

      const startEdit = useCallback((entry) => {
        if (!entry || entry.type !== 'user') return
        if (!editingRef.current) {
          editDraftRef.current = currentText.current
          editReplyRef.current = replyTo
          saveDraft(selRef.current, currentText.current)
        }
        editingRef.current = true
        editRoomRef.current = selRef.current
        setEditing({ key: entry.key, text: String(entry.text || '') })
        setMsg(String(entry.text || ''))
        setReplyTo(null)
        setMention(null)
        requestAnimationFrame(() => {
          if (!taRef.current) return
          taRef.current.focus()
          taRef.current.setSelectionRange(taRef.current.value.length, taRef.current.value.length)
          taRef.current.style.height = 'auto'
          taRef.current.style.height = Math.min(170, taRef.current.scrollHeight) + 'px'
        })
      }, [replyTo])

      const cancelEdit = useCallback(() => {
        const restore = editDraftRef.current == null ? '' : editDraftRef.current
        const restoreReply = editReplyRef.current
        editingRef.current = false
        editDraftRef.current = null
        editReplyRef.current = null
        editRoomRef.current = ''
        setEditing(null)
        setMsg(restore)
        if (restoreReply !== undefined) setReplyTo(restoreReply)
        if (taRef.current) {
          taRef.current.style.height = 'auto'
          if (restore) taRef.current.style.height = Math.min(170, taRef.current.scrollHeight) + 'px'
        }
      }, [])

      const toggleVoice = useCallback(() => {
        if (!voiceSupported) { toast('当前浏览器不支持语音输入', 'err'); return }
        if (voiceOn) {
          try { if (voiceRef.current) voiceRef.current.stop() } catch { /* already stopped */ }
          setVoiceOn(false)
          return
        }
        try {
          const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition
          const rec = new Ctor()
          rec.lang = (navigator.language || 'zh-CN')
          rec.interimResults = false
          rec.continuous = false
          rec.onresult = (ev) => {
            let text = ''
            if(voiceRef.current!==rec)return
            for (let i = ev.resultIndex; i < ev.results.length; i++) if(ev.results[i].isFinal!==false)text += ev.results[i][0].transcript
            const clean = String(text || '').trim()
            if (!clean) return
            setMsg((cur) => (cur ? cur.replace(/\s+$/, '') + ' ' : '') + clean)
          }
          rec.onerror = () => { setVoiceOn(false); toast('语音识别失败，请重试', 'err') }
          rec.onend = () => setVoiceOn(false)
          voiceRef.current = rec
          rec.start()
          setVoiceOn(true)
        } catch {
          setVoiceOn(false)
          toast('无法启动语音输入', 'err')
        }
      }, [voiceOn, voiceSupported, toast])

      const toggleNotify = useCallback(async () => {
        if (typeof Notification === 'undefined') { toast('此浏览器不支持系统通知', 'err'); return }
        if (notifyOn) {
          setNotifyOn(false)
          try { localStorage.setItem('teamkit:notify', '0') } catch { /* private mode */ }
          savePrefs({ notifyOn: false })
          toast('已关闭回复通知')
          return
        }
        let perm = Notification.permission
        if (perm === 'default') {
          try { perm = await Notification.requestPermission() } catch { perm = 'denied' }
        }
        if (perm !== 'granted') { toast('浏览器未授予通知权限，可在站点设置里开启', 'err'); return }
        setNotifyOn(true)
        try { localStorage.setItem('teamkit:notify', '1') } catch { /* private mode */ }
        savePrefs({ notifyOn: true })
        toast('已开启回复通知：页面在后台时提醒')
      }, [notifyOn, toast, savePrefs])

      const toggleTimeMode = useCallback(() => {
        setTimeMode((cur) => {
          const next = cur === 'abs' ? 'rel' : 'abs'
          try { localStorage.setItem('teamkit:timeMode', next) } catch { /* private mode */ }
          savePrefs({ timeMode: next })
          toast(next === 'abs' ? '时间显示：绝对时间' : '时间显示：相对时间')
          return next
        })
      }, [toast, savePrefs])

      const toggleReduce = useCallback(() => {
        setForceReduce((cur) => {
          const next = !cur
          try { localStorage.setItem('teamkit:reduceMotion', next ? '1' : '0') } catch { /* private mode */ }
          savePrefs({ reduceMotion: next })
          toast(next ? '已减少动效（本机偏好）' : '已恢复动效')
          return next
        })
      }, [toast, savePrefs])
      const toggleSendKey = useCallback(() => {
        setSendKey((cur) => {
          const next = cur === 'mod' ? 'enter' : 'mod'
          try { localStorage.setItem('teamkit:sendKey', next) } catch { /* private mode */ }
          savePrefs({ sendKey: next })
          toast(next === 'mod' ? '发送键：' + (isMac ? '⌘' : 'Ctrl') + '+Enter' : '发送键：Enter')
          return next
        })
      }, [toast, savePrefs, isMac])
      /* ------------------------------ attachments ------------------------------
         A screenshot paste and a picked file converge on one shape: base64 bytes
         plus a media type. The panel previews an image locally and sends the
         bytes with the next message; the host saves them under the room's
         uploads/ and (for an image) cites them as a content block. */
      const ATTACH_MAX = 20 * 1024 * 1024
      const attachSeq = React.useRef(0)
      const addAttachments = useCallback((files) => {
        const origin=selRef.current, ticket=viewSequence.current
        const list = Array.from(files || []).filter((f) => f && f.size > 0)
        if (!list.length) return
        for (const file of list.slice(0, 8)) {
          if (file.size > ATTACH_MAX) { toast('文件超过 20 MB：' + (file.name || '粘贴的图片'), 'err'); continue }
          const reader = new FileReader()
          const mediaType = String(file.type || '')
          const name = String(file.name || ('粘贴图片-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png'))
          reader.onload = () => {
            if(origin!==selRef.current||ticket!==viewSequence.current)return
            const raw = String(reader.result || '')
            const comma = raw.indexOf(',')
            const data = comma >= 0 ? raw.slice(comma + 1) : ''
            if (!data) return
            const id = 'att-' + Date.now() + '-' + (++attachSeq.current)
            setAttachments((cur) => [...cur, {
              id, name, mediaType, data, bytes: file.size,
              preview: mediaType.startsWith('image/') ? raw : '',
            }].slice(0, 8))
          }
          reader.onerror = () => toast('读取文件失败：' + name, 'err')
          reader.readAsDataURL(file)
        }
      }, [toast])
      const removeAttachment = useCallback((id) => setAttachments((cur) => cur.filter((a) => a.id !== id)), [])
      /* The `@` picker mixes members and workspace files. The file list is
         fetched once per open, not per keystroke: the effect keys on whether
         the picker is open, so typing another character cannot cancel the
         in-flight request. A new open refetches so fresh artifacts appear. */
      const wsFilesRoom = React.useRef('')
      const mentionOpen = !!mention
      const mentionRoomName = room && room.name ? room.name : ''
      const mentionRoomId = room && room.id !== undefined ? String(room.id) : ''
      useEffect(() => {
        if (!mentionOpen || !mentionRoomName) return undefined
        const key = mentionRoomName + ':' + mentionRoomId
        if (wsFilesRoom.current === key) return undefined
        wsFilesRoom.current = key
        let dead = false
        getJSON(API + '/workspace/files?room=' + encodeURIComponent(mentionRoomName)
          + (mentionRoomId ? '&roomId=' + encodeURIComponent(mentionRoomId) : ''))
          .then((r) => {
            if (dead) return
            if (r.ok) setWsFiles(Array.isArray(r.files) ? r.files : [])
            else { wsFilesRoom.current = ''; setWsFiles([]) }
          })
          .catch(() => { if (!dead) { wsFilesRoom.current = ''; setWsFiles([]) } })
        return () => { dead = true; if (wsFilesRoom.current === key) wsFilesRoom.current = '' }
      }, [mentionOpen, mentionRoomName, mentionRoomId])
      const runPreview = useCallback(async (text) => {
        const raw = String(text || '').trim()
        if (!raw) { setPreview(null); return }
        try {
          const r = await postJSON(API + '/preview', { template: raw })
          setPreview(r)
        } catch (e) { setPreview({ ok: false, error: e.message }) }
      }, [])

      const loadCatalog = useCallback(async () => {
        if (catalogRef.current) return
        try {
          const r = await getJSON(API + '/catalog')
          if (!r || r.ok === false) { setErr(r && r.error ? r.error : 'Bot 库加载失败'); return }
          catalogRef.current = r
          setCatalog(r)
        } catch (e) { setErr(e.message) }
      }, [])

      /** The provider registry is live; cache only to avoid a burst of calls. */
      const loadModels = useCallback(async (force) => {
        const hit = modelsRef.current
        if (!force && hit && Date.now() - hit.at < MODEL_CACHE_MS) {
          setModels(hit.data)
          return hit.data
        }
        setModelsLoading(true)
        try {
          const r = await getJSON(API + '/models')
          if (!r.ok) throw new Error(r.error || '模型目录加载失败')
          const data = { ok: true, providers: Array.isArray(r.providers) ? r.providers : [] }
          modelsRef.current = { at: Date.now(), data }
          setModels(data)
          return data
        } catch (e) {
          const data = { ok: false, providers: [], error: e.message }
          setModels(data)
          return data
        } finally { setModelsLoading(false) }
      }, [])

      /** ACP discovery returns real files visible to the DSH service account. */
      const loadAgents = useCallback(async (force) => {
        const hit = agentsRef.current
        if (!force && hit && Date.now() - hit.at < MODEL_CACHE_MS) {
          setAgents(hit.data)
          return hit.data
        }
        try {
          const r = await getJSON(API + '/agents')
          if (!r.ok) throw new Error(r.error || '本机候选加载失败')
          const data = {
            ok: true,
            presets: Array.isArray(r.presets) ? r.presets : [],
            discovered: Array.isArray(r.discovered) ? r.discovered : [],
            scannedAt: Number(r.scannedAt) || 0,
            dirs: Array.isArray(r.dirs) ? r.dirs : [],
            errors: Array.isArray(r.errors) ? r.errors : [],
            truncated: Boolean(r.truncated),
            sessions: r.sessions || null,
          }
          agentsRef.current = { at: Date.now(), data }
          setAgents(data)
          return data
        } catch (e) {
          const data = { ok: false, presets: [], discovered: [], sessions: null, error: e.message }
          setAgents(data)
          return data
        }
      }, [])

      /** Explicit stat-only scan; ACP support is proved later by the handshake. */
      const scanLocalAgents = useCallback(async () => {
        setAgentScanning(true)
        try {
          const r = await postJSON(API + '/agents/scan', {})
          if (!r.ok) throw new Error(r.error || '扫描失败')
          const data = {
            ok: true,
            presets: (agentsRef.current && agentsRef.current.data && agentsRef.current.data.presets) || [],
            discovered: Array.isArray(r.discovered) ? r.discovered : [],
            scannedAt: Number(r.scannedAt) || Date.now(),
            dirs: Array.isArray(r.dirs) ? r.dirs : [],
            errors: Array.isArray(r.errors) ? r.errors : [],
            truncated: Boolean(r.truncated),
            sessions: agentsRef.current && agentsRef.current.data ? agentsRef.current.data.sessions : null,
          }
          agentsRef.current = { at: Date.now(), data }
          setAgents(data)
          toast('本机候选 ' + data.discovered.length + ' 个 · 扫描 ' + data.dirs.length + ' 个目录'
            + (data.truncated ? ' · 已达目录上限' : '') + (data.errors.length ? ' · ' + data.errors.length + ' 个目录不可读' : ''))
        } catch (e) { setErr(e.message) } finally { setAgentScanning(false) }
      }, [toast])

      /** Opening the drawer always shows something actionable, never a blank box. */
      const openImportPanel = useCallback(() => {
        setErr('')
        setShowImport(true)
        setImportTab('create')
        setTpl((cur) => (cur && cur.trim() ? cur : TEMPLATES[0].text))
        setRoomName((cur) => (cur && cur.trim() ? cur : ''))
        setCreateKind('single')
        setWithMain(false)
        setResponderDraft('lead')
        setRelayDraft(4)
        if (pickedBots.length > 1) setPickedBots((cur) => cur.slice(0, 1))
        loadCatalog()
        loadModels()
      }, [loadCatalog, loadModels, pickedBots.length])

      const openSoloSheet = useCallback(() => {
        setSoloErr('')
        setSoloDraft({ label: '', name: '', persona: '' })
        setSoloOpen(true)
        loadCatalog()
        loadModels()
      }, [loadCatalog, loadModels])

      const openImport = () => {
        if (showImport) { setShowImport(false); setErr(''); return }
        openImportPanel()
      }

      const mainBot = (catalog && catalog.mainBot) || FALLBACK_MAIN_BOT

      const toggleBot = (bot) => {
        const already = pickedBots.some((b) => b.name === bot.name)
        if (already) {
          setPickedBots(pickedBots.filter((b) => b.name !== bot.name))
          setBotModels((cur) => {
            const next = { ...cur }
            delete next[bot.name]
            return next
          })
          return
        }
        // A single-bot room is a one-to-one chat. Selecting a different role
        // replaces the selection instead of silently building a group.
        if (importTab === 'create' && createKind === 'single') {
          setPickedBots([bot])
          setBotModels({ [bot.name]: { provider: '', model: '' } })
          return
        }
        if (pickedBots.length >= MAX_ROOM_BOTS - 1) {
          toast('最多选 ' + (MAX_ROOM_BOTS - 1) + ' 个角色（房间还会自动带主 Bot）', 'err')
          return
        }
        setPickedBots([...pickedBots, bot])
        setBotModels((cur) => ({ ...cur, [bot.name]: { provider: '', model: '' } }))
      }

      const uniqueRoomName = (base) => {
        let name = slugRoomName(base) || suggestRoomName()
        if (!rooms.some((r) => r.name === name)) return name
        for (let i = 2; i < 100; i++) {
          const suffix = '-' + i
          const candidate = name.slice(0, 32 - suffix.length) + suffix
          if (!rooms.some((r) => r.name === candidate)) return candidate
        }
        return suggestRoomName()
      }

      const switchCreateKind = (kind) => {
        setCreateKind(kind)
        if (kind === 'single') {
          setPickedBots((cur) => cur.slice(0, 1))
          setWithMain(false)
          setResponderDraft('lead')
        } else if (kind === 'group') {
          setResponderDraft('auto')
        }
        setErr('')
      }

      const payloadBot = (b) => {
        const route = (botModels && botModels[b.name]) || {}
        return {
          name: b.name,
          label: b.label || b.name,
          persona: b.persona || '',
          ...(b.brief ? { brief: b.brief } : {}),
          ...(route.provider ? { provider: route.provider } : {}),
          ...(route.model ? { model: route.model } : {}),
        }
      }

      const createRoomNow = async () => {
        if (creatingRoom) return
        setErr('')
        const custom = createKind === 'custom'
        const label = customBot.label.trim()
        const persona = customBot.persona.trim()
        if (custom && (!label || !persona)) { setErr('自定义 Bot 需要名称和人设'); return }
        if (!custom && !pickedBots.length) { setErr('先选择 Bot'); return }
        if (!custom && createKind === 'single' && pickedBots.length !== 1) {
          setErr('单 Bot 房间只能选 1 个 Bot；要多个请用群聊')
          return
        }
        if (createKind === 'group' && !custom && pickedBots.length < 2 && !withMain) {
          setErr('群聊至少需要 2 个成员；单 Bot 请用“单 Bot”')
          return
        }
        const selected = custom ? [] : [...pickedBots]
        if (!custom && createKind === 'group' && withMain && !selected.some((b) => b.name === mainBot.name)) {
          selected.unshift(mainBot)
        }
        const bots = custom
          ? [{
            name: slugRoomName(customBot.name || label) || ('custom-' + Date.now().toString(36)),
            label,
            persona,
          }]
          : selected.map(payloadBot)
        if (!bots.length) { setErr('先选择 Bot'); return }
        const base = roomName || (bots.length === 1 ? bots[0].name + '-chat' : bots.slice(0, 3).map((b) => b.name).join('-'))
        const name = uniqueRoomName(base)
        const title = bots.map((b) => b.label || b.name).join(' / ').slice(0, 80)
        const responder = custom || createKind === 'single' ? (responderDraft || 'lead') : (responderDraft || 'auto')
        const payload = {
          name,
          title,
          lead: bots[0].name,
          responder,
          relayDepth: Number(relayDraft),
          instructions: '按成员分工协作；先给结论，不确定就标注不确定；删除、发布与凭据操作必须交人类确认。',
          bots,
        }
        setCreatingRoom(true)
        try {
          const r = await postJSON(API + '/import', { template: JSON.stringify(payload), createOnly: true })
          if (!r.ok) { setErr(r.error || '创建失败'); return }
          const created = r.room && r.room.name ? r.room.name : name
          setShowImport(false)
          setPickedBots([])
          setBotModels({})
          setRoomName('')
          setCustomBot({ label: '', name: '', persona: '' })
          setPreview(null)
          setSel(created)
          await refresh()
          await loadEvents(created)
          toast((bots.length === 1 ? '单 Bot 房间已创建 · ' : '群聊已创建 · ') + created)
        } catch (e) { setErr(e.message) } finally { setCreatingRoom(false) }
      }

      const createSolo = async () => {
        if (soloSaving) return
        const label = soloDraft.label.trim()
        const persona = soloDraft.persona.trim()
        if (!label || !persona) { setSoloErr('独立 Bot 需要名称和人设'); return }
        const name = slugRoomName(soloDraft.name)
        setSoloSaving(true)
        setSoloErr('')
        try {
          const r = await postJSON(API + '/standalone', { label, name, persona })
          if (!r.ok) { setSoloErr(r.error || '创建失败'); return }
          const created = r.room && r.room.name ? r.room.name : name
          setSoloOpen(false)
          setSoloDraft({ label: '', name: '', persona: '' })
          await refresh()
          setSel(created)
          setTarget('')
          await loadEvents(created)
          toast('独立 Bot 已创建 · ' + label)
        } catch (e) { setSoloErr(e.message) } finally { setSoloSaving(false) }
      }

      const generateFromPicked = () => {
        if (!pickedBots.length) { toast('先选择至少一个角色', 'err'); return }
        const name = slugRoomName(roomName) || suggestRoomName()
        const includeMain = createKind === 'group' && withMain
        const list = includeMain ? [mainBot, ...pickedBots.filter((b) => b.name !== mainBot.name)] : pickedBots
        setRoomName(name)
        setTpl(templateFromBots(name, list, botModels))
        setImportTab('templates')
      }

      const refresh = useCallback(async () => {
        const request=++refreshToken.current
        const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now())
        try {
          // includeSuper=1 lets the operator panel render the global supervisor
          // as the first, ordinary room row; other callers keep the hidden room.
          const [r, s, solo] = await Promise.all([
            getJSON(API + '/rooms?includeSuper=1'),
            getJSON(API + '/status'),
            getJSON(API + '/standalone'),
          ])
          if(request!==refreshToken.current)return
          if(!r.ok||!s.ok||!solo.ok)throw Error(r.error||s.error||solo.error||'无法读取房间')
          const roomsOnly = Array.isArray(r.rooms) ? r.rooms : []
          const soloBots = Array.isArray(solo && solo.bots) ? solo.bots : []
          const list = soloBots.concat(roomsOnly)
          const ordered = list.slice().sort((a, b) => (b.super === true ? 1 : 0) - (a.super === true ? 1 : 0))
          setRooms(ordered)
          setStatus(s)
          setBootError('')
          setConnError('')
          let recent=''
          try{recent=localStorage.getItem('teamkit:lastRoom')||''}catch{}
          setSel(cur=>[cur,recent].find(name=>ordered.some(x=>x.name===name))||ordered[0]?.name||'')
        } catch (e) {
          if(request!==refreshToken.current)return
          setErr(e.message)
          setBootError(e.message)
          setConnError(e.message)
        } finally {
          if(request===refreshToken.current)setBooting(false)
          setApiLatency(Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)))
        }
      }, [])

      const loadEvents = useCallback(async (name, opts) => {
        if (!name) { setEvents([]); setCursor(0); setEventsLoading(false); return }
        const reset = !!(opts && opts.reset)
        const seq=viewSequence.current
        if (reset) setEventsLoading(true)
        try {
          const r = await getJSON(API + '/events?room=' + encodeURIComponent(name) + '&limit=' + FEED_PAGE + '&offset=0')
          if (selRef.current !== name||seq!==viewSequence.current) return
          if(!r.ok)throw Error(r.error||'读取会话失败')
          setHistoryIssue('')
          const list = Array.isArray(r.events) ? r.events : []
          // A supervisor mutation lands as an audit event beside the chat, so
          // the room rail must pick up the new room/member without a manual
          // refresh. Track the newest audit key to refresh once per event.
          const auditRows = list.filter((ev) => ev.kind === 'supervisor-room-create' || ev.kind === 'supervisor-bot-create' || ev.kind === 'supervisor-member-add')
          const audit = auditRows.length ? auditRows[auditRows.length - 1] : null
          if (audit) {
            const key = eventKey(audit)
            // A new audit key means a room/member mutation the rail has not
            // seen yet, including one that completed while another room was
            // open. Refresh once per key; an unchanged key is a no-op.
            if (superAuditRef.current !== key) refresh()
            superAuditRef.current = key
          }
          // Only a reset (room open) moves the history cursor; a poll must not,
          // or loaded pages would be re-fetched or skipped.
          if (opts && opts.reset && Number.isFinite(Number(r.start))) setCursor(Number(r.start))
          // Keep events received on the stream while the opening page was in flight.
          setEvents(prev=>{const next=mergeEvents(prev,list);return next.length===prev.length&&next.every((ev,i)=>ev===prev[i])?prev:next})
        } catch (e) { if(selRef.current===name&&seq===viewSequence.current)setHistoryIssue('消息同步中断，正在重试') } finally {
          if (reset && selRef.current === name) setEventsLoading(false)
        }
      }, [refresh])

      /**
       * One page further back. `before` is the index cursor returned with the
       * previous page, so events appended between polls cannot shift the page
       * and open a gap. Scroll position is restored around the prepend.
       */
      const loadEarlier = useCallback(async () => {
        const name = selRef.current
        if (!name || olderBusyRef.current) return
        olderBusyRef.current = true
        setLoadingOlder(true)
        try {
          const r = await getJSON(API + '/events?room=' + encodeURIComponent(name) + '&limit=' + HISTORY_PAGE + '&before=' + cursor)
          if (selRef.current !== name) return
          if (!r || r.ok === false) return
          const older = Array.isArray(r.events) ? r.events : []
          if (Number.isFinite(Number(r.start))) setCursor(Number(r.start))
          if (!older.length) return
          const el = convoRef.current
          if (el) prependRef.current = { height: el.scrollHeight, top: el.scrollTop }
          setEvents((prev) => mergeEvents(older, prev))
        } catch { /* keep the current window */ } finally {
          olderBusyRef.current = false
          setLoadingOlder(false)
        }
      }, [cursor])

      const loadTasks = useCallback(async (name) => {
        if (!name) { setTasks([]); return }
        try {
          const r = await getJSON(API + '/tasks?room=' + encodeURIComponent(name))
          // A slow response for the previous room must not replace the board
          // the user is looking at (and stale task ids must not be actionable).
          if (selRef.current !== name) return
          if (!r || r.ok === false) throw new Error((r && r.error) || '任务加载失败')
          setTasks(Array.isArray(r.tasks) ? r.tasks : [])
        } catch (e) {
          if (selRef.current === name) { setTasks([]); setErr(e.message) }
        }
      }, [])

      /** Analytics, routines and host health are advisory side panels. */
      const loadInsights = useCallback(async (name) => {
        if (!name) { setMetrics(null); setRoutines([]); setHealth(null); return }
        try {
          const r = await getJSON(API + '/metrics?room=' + encodeURIComponent(name))
          if (selRef.current === name) setMetrics(r.ok ? r : null)
        } catch { /* advisory */ }
        try {
          const r = await getJSON(API + '/routines?room=' + encodeURIComponent(name))
          if (selRef.current === name) setRoutines(r.ok && Array.isArray(r.routines) ? r.routines : [])
        } catch { /* no routines */ }
        try {
          const r = await getJSON(API + '/health')
          if (selRef.current === name) setHealth(r.ok ? r : null)
        } catch { /* footer still reports seams */ }
      }, [])

      /** Durable run summaries live in the event log; read a wide tail on demand. */
      const openRuns = useCallback(async () => {
        const name = selRef.current
        if (!name) return
        setRunsOpen(true)
        setRunsLoading(true)
        try {
          const r = await getJSON(API + '/events?room=' + encodeURIComponent(name) + '&limit=200')
          if (selRef.current !== name) return
          const list = (Array.isArray(r.events) ? r.events : []).filter((ev) => ev.kind === 'work-run')
          setRuns(list.reverse())
        } catch (e) { setErr(e.message) } finally { setRunsLoading(false) }
      }, [])

      useEffect(() => { refresh() }, [refresh])
      // E15 — while the panel is offline or degraded, run a visible 15 s retry
      // clock and refresh once per cycle. The countdown is real; a failed
      // attempt simply restarts it, and the manual button retries immediately.
      useEffect(() => {
        if (online && !connError) { setRetryIn(0); return undefined }
        setRetryIn(15)
        const t = setInterval(() => setRetryIn((v) => (v > 1 ? v - 1 : 15)), 1000)
        return () => clearInterval(t)
      }, [online, connError])
      useEffect(() => {
        if (online && !connError) return undefined
        if (retryIn !== 15) return undefined
        const t = setTimeout(() => { refresh() }, 900)
        return () => clearTimeout(t)
      }, [retryIn, online, connError, refresh])
      useEffect(() => { loadInsights(sel) }, [sel, loadInsights])
      useEffect(() => {
        if (!sel) return undefined
        const id = setInterval(() => { if (!document.hidden) loadInsights(sel) }, 30000)
        return () => clearInterval(id)
      }, [sel, loadInsights])
      useEffect(() => {
        viewSequence.current++
        setHistoryIssue('')
        // A room switch starts a fresh transcript window; polling merges from
        // then on so loaded history pages are not thrown away every 8 s.
        setEvents([])
        setCursor(0)
        prevNewestRef.current = 0
        prependRef.current = null
        olderBusyRef.current = false
        loadEvents(sel, { reset: true })
        loadTasks(sel)
      }, [sel, loadEvents, loadTasks])
      useEffect(() => {
        if (tab !== 'tasks' || !sel) return
        loadTasks(sel)
      }, [tab, sel, loadTasks])
      useEffect(() => {
        if (!sel) return undefined
        let alive = true
        const tick = () => { if (!alive || document.hidden) return; void loadEvents(sel) }
        // The reset effect fetches the opening page. The stream covers intervening events.
        // While a turn runs the transcript needs to land as it finishes, not
        // on the idle five-second cadence. Idle rooms stay at POLL_MS.
        let lastReconcile=Date.now()
        const id = setInterval(()=>{if(!streamOkRef.current || Date.now()-lastReconcile>20000){lastReconcile=Date.now();tick()}}, (pending || liveWork) ? 1500 : POLL_MS)
        const visible=()=>{if(!document.hidden)tick()}
        document.addEventListener('visibilitychange',visible)
        return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange',visible) }
      }, [sel, loadEvents, pending, liveWork])
      const prevLiveRef = useRef(false)
      useEffect(() => {
        const prev = prevLiveRef.current
        prevLiveRef.current = liveWork
        if (!prev || liveWork || !sel) return undefined
        // The live row ended; its reply event is written around the same time
        // as turn/end. Pull immediately instead of waiting for the next poll.
        const name = sel
        const pull = () => { if (selRef.current === name) void loadEvents(name) }
        pull()
        const t1 = setTimeout(pull, 350)
        const t2 = setTimeout(pull, 1200)
        return () => { clearTimeout(t1); clearTimeout(t2) }
      }, [liveWork, sel, loadEvents])
      useEffect(() => {
        const id = setInterval(() => setNowTs(Date.now()), 60000)
        return () => clearInterval(id)
      }, [])
      useEffect(() => {
        const previousRoom=draftForRef.current
        if(previousRoom && previousRoom!==sel){
          const prevEditing=editingRef.current&&editRoomRef.current===previousRoom
          saveDraft(previousRoom,prevEditing?(editDraftRef.current||''):currentText.current)
          if(attachments.length)draftsByRoom.current.set(previousRoom,attachments)
          else draftsByRoom.current.delete(previousRoom)
        }
        setAttachments(draftsByRoom.current.get(sel)||[])
        setTarget('');setQ('');setTaskDraft('');setTaskDesc('');setTaskQ('');setTaskFilter('all');setErr('');setWsFiles([]);wsFilesRoom.current=''
        setSyncIssue('');setArtifact(null);setInspect(null);setRoomSettings(false)
        if(voiceRef.current){const rec=voiceRef.current;voiceRef.current=null;rec.onresult=null;rec.onerror=null;rec.onend=null;try{rec.abort()}catch{};setVoiceOn(false)}
        if(sel)try{localStorage.setItem('teamkit:lastRoom',sel)}catch{}
        // Switching rooms resets scroll/unread bookkeeping and restores the draft.
        openingRoomRef.current = true
        stickRef.current = true
        prevNewestRef.current = 0
        prependRef.current = null
        olderBusyRef.current = false
        setUnread(0)
        setAtBottom(true)
        setPending(null)
        setWork([])
        setWorkMeta(null)
        setScrollPct(1)
        setTasks([])
        setRunsOpen(false)
        setRuns([])
        setPlayOpen(false)
        setDetail(null)
        setMention(null)
        setMentionIndex(0)
        setReplyTo(null)
        editingRef.current=false
        editDraftRef.current=null
        editReplyRef.current=null
        editRoomRef.current=''
        setEditing(null)
        setEditingRoom(false)
        setBotSheet('')
        setMemberOpen(false)
        // The member filter is per-room context; keep it from leaking into the
        // next room where it may match nothing and hide every member.
        setMemberQ('')
        setLibOpen(false)
        setShowTaskForm(false)
        setTaskDeps([])
        let draft = ''
        try { draft = localStorage.getItem('teamkit:draft:' + sel) || '' } catch { /* private mode */ }
        draftForRef.current = sel
        setMsg(draft)
        if (taRef.current) {
          taRef.current.style.height = 'auto'
          if (draft) taRef.current.style.height = Math.min(170, taRef.current.scrollHeight) + 'px'
        }
      }, [sel])
      useEffect(() => {
        if (!sel || draftForRef.current !== sel || editingRef.current) return undefined
        const flush=()=>{if(draftForRef.current===sel&&!editingRef.current)saveDraft(sel,currentText.current)}
        const t=setTimeout(flush,220)
        window.addEventListener('pagehide',flush)
        return ()=>{clearTimeout(t);window.removeEventListener('pagehide',flush)}
      }, [msg,sel,editing])
      useEffect(()=>()=>{
        const name=draftForRef.current
        saveDraft(name,editingRef.current&&editRoomRef.current===name?(editDraftRef.current||''):currentText.current)
      },[])
      useEffect(() => {
        const el = convoRef.current
        if (!el || (!stickRef.current && !openingRoomRef.current)) return undefined
        snapConvoToLatest(el)
        if (!openingRoomRef.current || !events.length) return undefined
        // A late font/layout pass can change scrollHeight after the first event
        // page paints. Follow it twice, then hand control back to the reader.
        openingRoomRef.current = false
        const frame = requestAnimationFrame(() => { if (stickRef.current) snapConvoToLatest(el) })
        const settle = setTimeout(() => { if (stickRef.current) snapConvoToLatest(el) }, 80)
        return () => { cancelAnimationFrame(frame); clearTimeout(settle) }
      }, [events, work])
      useEffect(() => {
        // Prepending history must not move the message under the reader's eyes.
        const anchor = prependRef.current
        const el = convoRef.current
        if (anchor && el) {
          el.scrollTop = el.scrollHeight - anchor.height + anchor.top
          prependRef.current = null
        }
      }, [events])
      // One push channel per open room. `/work` used to be polled every 300 ms
      // while a turn ran, with no visibility check, so several tabs each
      // re-rendered the panel several times a second. The stream replaces that;
      // the poll below stays as the fallback and stays quiet while it is up.
      const streamOkRef = useRef(false)
      useEffect(() => {
        if (!sel || typeof EventSource === 'undefined') return undefined
        let alive = true
        let source = null
        let reconnecting=false
        let retry = null
        const open = () => {
          if (!alive) return
          try {
            source = new EventSource(API + '/stream?room=' + encodeURIComponent(sel))
          } catch { schedule(); return }
          source.onopen = () => { if (alive) streamOkRef.current = true }
          source.onmessage = (msg) => {
            if (!alive || selRef.current !== sel) return
            let frame = null
            try { frame = JSON.parse(msg.data) } catch { return }
            if (!frame || typeof frame !== 'object') return
            if(frame.type==='hello'){
              setWorkMeta(frame.meta||null)
              if(!frame.meta?.active)setWork([])
              if(reconnecting)void loadEvents(sel)
              reconnecting=false
              return
            }
            if (frame.type === 'work') {
              if(frame.meta)setWorkMeta(frame.meta)
              setWork(Array.isArray(frame.rows) ? frame.rows : [])
              return
            }
            if (frame.type !== 'event') return
            const event = frame.event
            if (!event || !event.kind) return
            if(event.kind==='review-end')setWorkMeta(m=>m?{...m,reviews:(m.reviews||[]).filter(r=>r.threadId!==event.detail?.threadId)}:m)
            if(event.kind==='task-create'||event.kind==='task-update')void loadTasks(sel)
            if(['supervisor-room-create','supervisor-bot-create','supervisor-member-add','execution-changed','job-state'].includes(event.kind))void refresh()
            if(['ask-requested','ask-answered','ask-expired','ask-cancelled'].includes(event.kind))void loadAsks()
            if(event.kind==='artifact-produced')void refresh()
            if(event.kind==='workspace-changed'){setWorkspaceRev(v=>v+1);refresh()}
            setEvents((prev) => mergeEvents(prev, [event]))
            // A settling record is the moment the transcript catches up: paging
            // state and unread counts come from a full page, not this frame.
            if (event.kind === 'reply' || event.kind === 'send-failed'
              || event.kind === 'send-paused' || event.kind === 'turn-stopped') {
              const name = sel
              setTimeout(() => { if (alive && selRef.current === name) void loadEvents(name) }, 120)
            }
            // The rail mark follows the stream in the open room.
            if (event.kind === 'approval-requested' && event.detail && event.detail.id) {
              const item = { ...event.detail, room: event.room || sel }
              setApprovals((list) => (list.some((a) => a && a.id === item.id) ? list : [...list, item]))
            } else if (event.kind === 'approval-decided' && event.detail && event.detail.id) {
              setApprovals((list) => list.filter((a) => !(a && a.id === event.detail.id)))
            }
          }
          source.onerror = () => {
            if (!alive) return
            streamOkRef.current = false
            try { source.close() } catch { /* already closed */ }
            schedule()
          }
        }
        // A dropped stream must not become a tight reconnect loop against a
        // restarting host; back off and let the poll cover the gap meanwhile.
        const schedule = () => {
          if (!alive) return
          clearTimeout(retry)
          reconnecting=true
          retry = setTimeout(open, 4000)
        }
        open()
        return () => {
          alive = false
          streamOkRef.current = false
          clearTimeout(retry)
          try { if (source) source.close() } catch { /* already closed */ }
        }
      }, [sel, loadEvents])
      useEffect(() => {
        if (!sel) { setWork([]); setWorkMeta(null); return undefined }
        let alive = true
        const pull = async () => {
          // A hidden tab does no work at all; the stream resends room state on
          // every open, so coming back does not need a backlog of polls.
          if (document.hidden) return
          // The stream is attached: it already delivered these rows.
          if (streamOkRef.current) return
          try {
            const r = await getJSON(API + '/work?room=' + encodeURIComponent(sel))
            if (!alive) return
            setWork(Array.isArray(r.work) ? r.work : [])
            setWorkMeta(r.meta && typeof r.meta === 'object' ? r.meta : null)
          } catch { /* the footer seams report connectivity */ }
        }
        pull()
        // Fallback cadence while the stream is unavailable.
        const id = setInterval(pull, liveWork ? 950 : pending ? 1800 : 7000)
        return () => { alive = false; clearInterval(id) }
      }, [sel, pending, work.length, liveWork])
      useEffect(() => {
        // Unread counts only rows newer than the previous newest timestamp, so
        // loading older pages (which do not change the tail) never inflates it.
        // It mirrors the transcript: only real chat rows worth reading bump
        // the badge — bot replies, 总 Bot deliveries, finished review
        // receipts, approval cards. Status lines (task ticks, tool runs,
        // routing notices) are noise, not reading material.
        const unreadWorthy = (ev) => {
          const d = ev.detail || {}
          if (ev.kind === 'reply') return true
          if (ev.kind === 'supervisor-delivery') return !!d.text
          if (ev.kind === 'approval-requested') return true
          if (ev.kind === 'review-end') return true
          return false
        }
        const newest = events.length ? Number(events[events.length - 1].ts) || 0 : 0
        const prev = prevNewestRef.current
        prevNewestRef.current = newest
        if (stickRef.current) { setUnread(0); setAtBottom(true); return }
        if (!prev || newest <= prev) return
        const grew = events.filter((ev) => (Number(ev.ts) || 0) > prev && unreadWorthy(ev)).length
        if (grew) { setUnread((u) => u + grew); setAtBottom(false) }
      }, [events])
      // Browser notification for replies that land while the panel is in the
      // background. Opt-in only; permission is requested from the settings
      // toggle (a user gesture), never on page load.
      useEffect(() => {
        const newest = events.length ? Number(events[events.length - 1].ts) || 0 : 0
        const prev = notifyLastRef.current
        if (newest > prev) notifyLastRef.current = newest
        if (!notifyOn || !prev || newest <= prev) return undefined
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return undefined
        if (!document.hidden && document.hasFocus()) return undefined
        const fresh = events
          .filter((ev) => (Number(ev.ts) || 0) > prev && (ev.kind === 'reply' || ev.kind === 'send-failed'))
          .slice(-3)
        for (const ev of fresh) {
          const d = ev.detail || {}
          const title = ev.kind === 'reply'
            ? (labelOf(d.bot) || d.bot || 'Bot') + ' 回复了'
            : '投递失败 · ' + (labelOf(d.bot) || d.bot || '')
          const body = ev.kind === 'reply' ? String(d.text || '').slice(0, 120) : String(d.error || '')
          try {
            new Notification(title, { body, tag: 'teamkit:' + sel + ':' + ev.ts, silent: false })
          } catch { /* notification service may be blocked */ }
        }
        return undefined
      }, [events, notifyOn, sel, labelOf])
      // Release the microphone if the panel unmounts while listening.
      useEffect(() => () => {
        try { if (voiceRef.current) voiceRef.current.abort() } catch { /* already stopped */ }
      }, [])
      // Restore the context rail's scroll position per room.
      useEffect(() => {
        const t = setTimeout(() => {
          const el = ctxScrollRef.current
          if (!el || !sel) return
          try {
            const v = Number(localStorage.getItem('teamkit:ctxScroll:' + sel))
            if (Number.isFinite(v) && v > 0) el.scrollTop = v
          } catch { /* private mode */ }
        }, 80)
        return () => clearTimeout(t)
      }, [sel])
      useEffect(() => {
        if (!pending) return undefined
        const terminal = new Set()
        for (const ev of events) {
          const d = ev.detail || {}
          if(pending.threadId && d.threadId && pending.threadId!==d.threadId)continue
          if (((ev.kind === 'reply' && d.interim !== true) || ev.kind === 'send-failed' || ev.kind === 'turn-stopped' || ev.kind === 'send-paused')
            && Number(ev.ts) >= Number(pending.since || 0) - 1500 && d.bot) terminal.add(String(d.bot))
        }
        // A single target is finished on its first terminal event. A global
        // send keeps every remaining member visible until they have all
        // replied/failed — clearing on the first reply would erase the others.
        const names = Array.isArray(pending.targets)
          ? pending.targets.filter((name) => name && name !== '__route__')
          : []
        const hit = names.length
          ? names.every((name) => terminal.has(String(name)))
          : terminal.size > 0
        if (hit || events.some(ev=>ev.kind==='review-end'&&pending.threadId&&ev.detail?.threadId===pending.threadId)) { setPending(null); return undefined }
        const t = setTimeout(() => setPending(null), Math.max(0,turnTimeoutMs-(Date.now()-pending.since)))
        return () => clearTimeout(t)
      }, [events, pending, turnTimeoutMs])
      useEffect(() => {
        const onKey = (e) => {
          const root = document.querySelector('.tk-root')
          const inside = !!(root && document.activeElement && root.contains(document.activeElement))
          if (inside && (e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'j') {
            e.preventDefault()
            toggleZenMode()
            return
          }
          if (inside && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
            e.preventDefault()
            focusChatSearch()
            return
          }
          if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
          const t = e.target
          const tag = t && t.tagName ? t.tagName.toLowerCase() : ''
          if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return
          if (e.key === '/') {
            e.preventDefault()
            if (taRef.current) taRef.current.focus()
          } else if (e.key === '?') {
            e.preventDefault()
            setShortcuts(true)
          }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [focusChatSearch, toggleZenMode])
      useEffect(() => {
        if (!showImport) { setPreview(null); return undefined }
        const t = setTimeout(() => { runPreview(tpl) }, 500)
        return () => clearTimeout(t)
      }, [tpl, showImport, runPreview])
      useEffect(() => {
        const onKey = (e) => {
          if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
            e.preventDefault()
            setPalette((v) => !v)
            setPalQuery('')
            setPalIndex(0)
            return
          }
          if (e.key === 'Escape') {
            closeSheet(() => setPalette(false))
            setDetail(null)
            setRunsOpen(false)
            setPlayOpen(false)
            setShortcuts(false)
            setEditingRoom(false)
            // Derived sheets step back to 房间设置; a top-level sheet just closes.
            if (sheetBackRef.current) { setSheetBack(false); setRoomSettings(true) } else setRoomSettings(false)
            setSearchAllOpen(false)
            setConfirmRemove(false)
            setBotSheet('')
            setInspect(null)
            setArtifact(null)
            setMemberOpen(false)
            setLibOpen(false)
            setSoloOpen(false)
            setShowImport(false)
          }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [])

      const sendText = async (text, botName, reply, fromComposer=false) => {
        const body = String(text || '').trim()
        // An attachment alone is a valid turn ("look at this"): the bot gets the
        // file and an empty instruction would fail the text check, so name it.
        const staged = fromComposer ? attachments.slice() : []
        const fallbackText = staged.length ? '请查看附件' : ''
        const outgoing = body || fallbackText
        const origin = room ? room.name : ''
        if (!room || !outgoing || sendingRoomsRef.current.has(origin) || savingAccess) return false
        if(amend&&(!fromComposer||!room.super)){toast('请先完成或取消补充要求','err');return false}
        if(!fromComposer&&redirect){toast('请先完成或取消改派','err');return false}
        if(redirect&&!window.confirm('将中止 '+labelOf(redirect.bot)+' 的原任务及排队项，并交给该成员执行新要求。已发生的操作不会撤销。确认改派？'))return false
        const review=botName==='__review__'
        if(review && (!reviewEligible(room)||reply||redirect||mentionedBot(room.bots,outgoing))){
          setErr('并行会审需 1 至 8 位主 Bot 以外的成员，请取消引用、改派和 @ 点名后再试。');return false
        }
        const global = botName === '__all__'||review
        if (outgoing.length > MESSAGE_MAX) { setErr('消息超过 ' + MESSAGE_MAX + ' 字，删减后再发'); return false }
        sendingRoomsRef.current.add(origin)
        setSendingRooms((m) => ({ ...m, [origin]: true }))
        setErr('')
        // The live presence rows need the real target list right away: the
        // composer knows it before the request returns, and the response only
        // fills in the route placeholder afterwards.
        const initialTargets = global
          ? (room.bots || []).filter(b=>!review||b.name!==room.lead).map((b) => String(b.name || '')).filter(Boolean)
          : (botName ? [String(botName)] : ['__route__'])
        const pendingId = 'send-' + Date.now() + '-' + (++sendSeqRef.current)
        setPending({ id: pendingId, bot: global ? '全员' : (botName || '路由'), targets: initialTargets, since: Date.now() })
        const quote = reply && reply.text ? { bot: reply.bot || '', text: String(reply.text).slice(0, 1000) } : null
        try {
          const fingerprint=JSON.stringify([origin,botName,outgoing,reply,topic,redirect,dispatchMode,room.execution,amend?.workId,staged.map(a=>a.id)])
          if(sendStamp.current?.key!==fingerprint)sendStamp.current={key:fingerprint,id:globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2)}
          const sendId=sendStamp.current.id
          const r = await postJSON(API + '/send', {
            sendId,redirect,execution:room.execution||"auto",...(room.super?{dispatchMode,amend:amend?{workId:amend.workId,roomId:amend.roomId}:undefined}:{}),...(review?{synthesize:true}:{}),
            room: origin, ...(global ? { all: true } : (botName ? { bot: botName } : {})),
            message: outgoing, detached: true, ...(quote ? { replyTo: quote,quoteOnly:!!reply.quoteOnly } : {}),
            threadId: reply?.threadId||topic||undefined,
            ...(staged.length ? {
              attachments: staged.map((a) => ({ name: a.name, mediaType: a.mediaType, data: a.data })),
            } : {}),
          })
          // The user switched rooms while the detached send was in flight. Its
          // result belongs to the old room; do not reopen pending/typing or
          // clear the new room's draft with it.
          if (selRef.current !== origin) {
            if(r.ok&&!r.skipped){
              try{if(fromComposer&&localStorage.getItem('teamkit:draft:'+origin)===text)saveDraft(origin,'')}catch{}
              const sent=new Set(staged.map(a=>a.id))
              draftsByRoom.current.set(origin,(draftsByRoom.current.get(origin)||[]).filter(a=>!sent.has(a.id)))
            }else toast('「'+roomTitle+'」消息未发出，已保留草稿','err')
            return false
          }
          if (!r.ok) { setErr(r.error || '发送失败'); setPending(null); return false }
          if (r.skipped === 'mentions-only') {
            if(sendStamp.current?.id===sendId)sendStamp.current=null
            setPending(null)
            toast('这个房间只响应被 @ 的成员；请点名或 @everyone', 'err')
            return false
          }
          if(sendStamp.current?.id===sendId)sendStamp.current=null
          setRedirect(null)
          if (quote) setReplyTo(null)
          // A detached delivery returns before the turn starts. Keep the
          // pending indicator, but fill in the resolved targets (the router may
          // have picked different members than the placeholder) without
          // resetting the original send time.
          if(r.assignment){
            setPending(null)
            void refresh()
          }else if (r.bot) {
            const resolved = Array.isArray(r.bots) && r.bots.length ? r.bots : [r.bot]
            setPending((cur) => (cur ? { ...cur, bot: r.bot, targets: resolved,threadId:r.threadId } : cur))
          } else if (!r.queued) setPending(null)
          if(room.super){setDispatchMode('auto');setAmend(null)}
          if(review)setTarget(cur=>cur==='__review__'?'':cur)
          if (fromComposer && text === currentText.current) {
            setMsg('')
            try { localStorage.removeItem('teamkit:draft:' + origin) } catch { /* private mode */ }
          }
          // Attachments belong to the message that just left; a failed send
          // returns before this line, so nothing is dropped on error.
          if (staged.length) setAttachments(cur=>cur.filter(a=>!staged.some(s=>s.id===a.id)))
          if (fromComposer && taRef.current && text === currentText.current) taRef.current.style.height = 'auto'
          stickRef.current = true
          setSendDone(true)
          setTimeout(() => setSendDone(false), 650)
          await loadEvents(origin)
          // A resumed turn answers asynchronously. Look again early enough to
          // catch a fast first token, then back off.
          if (r.queued) for (const ms of [600, 2000, 7000]) setTimeout(() => { if(!streamOkRef.current && selRef.current===origin)loadEvents(origin) }, ms)
          if (tab === 'tasks') await loadTasks(origin)
          return true
        } catch (e) {
          if (selRef.current === origin) { setErr(e.message); setPending(null) }
          return false
        }
        finally {
          sendingRoomsRef.current.delete(origin)
          setSendingRooms((m) => {
            if (!m[origin]) return m
            const next = { ...m }
            delete next[origin]
            return next
          })
        }
      }

      const doSend = () => {
        const wasEditing = !!editing
        // A command typed with its argument is the menu item plus input, and
        // Enter is the user's way of choosing it.
        const typedCommand = !wasEditing ? slashCommandOf(msg) : null
        if (typedCommand) { runSlash(typedCommand.hit, typedCommand.rest); return }
        const outgoing = msg
        const editOrigin = room && room.name
        // The draft may be only an attachment; sendText derives the fallback
        // line and clears the staged files after the POST succeeds.
        const attachCount = attachments.length
        sendText(outgoing, target, replyTo, true).then((ok) => {
          if (!attachCount && !wasEditing) return
          if (!ok) return
          if (wasEditing) {
            const restoreDraft = editDraftRef.current == null ? '' : editDraftRef.current
            const restoreReply = editReplyRef.current
            editingRef.current = false
            editDraftRef.current = null
            editReplyRef.current = null
            editRoomRef.current = ''
            setEditing(null)
            setMsg(restoreDraft)
            saveDraft(editOrigin, restoreDraft)
            if (restoreReply !== undefined) setReplyTo(restoreReply)
            toast('已重新发送编辑后的消息（原消息保留）')
          } else {
            toast('已发送，附件 ' + attachCount + ' 个')
          }
        })
      }

      const resend = (entry) => {
        if (sendingRoomsRef.current.has(room && room.name ? room.name : '')) return
        setTarget(entry.bot || '')
        sendText(entry.text, entry.bot || '')
      }

      const pinEntry = async (entry) => {
        if (!room || !entry) return
        const existing = pins.find((p) => p.key === entry.key)
        const mine = entry.type === 'user'
        try {
          const r = await postJSON(API + '/pin', {
            room: room.name, op: existing ? 'unpin' : 'pin',
            key: entry.key, text: String(entry.text || '').slice(0, 4000),
            bot: mine ? '' : (entry.bot || ''), threadId:entry.threadId,quoteOnly:false, who: mine ? '我' : (entry.who || ''), ts: entry.ts || Date.now(),
          })
          if (!r.ok) { toast(r.error || '图钉操作失败', 'err'); return }
          setRooms((list) => list.map((x) => (x.name === room.name ? { ...x, pins: r.pins || [] } : x)))
          toast(existing ? '已取消图钉' : '已钉到房间顶部', undefined, {
            label: '撤销',
            run: async () => {
              try {
                const u = await postJSON(API + '/pin', {
                  room: room.name, op: existing ? 'pin' : 'unpin', key: entry.key,
                  text: String(entry.text || '').slice(0, 4000),
                  bot: mine ? '' : (entry.bot || ''), who: mine ? '我' : (entry.who || ''), ts: entry.ts || Date.now(),
                })
                if (!u.ok) { toast(u.error || '撤销失败', 'err'); return }
                setRooms((list) => list.map((x) => (x.name === room.name ? { ...x, pins: u.pins || [] } : x)))
                toast(existing ? '已重新钉住' : '已取消图钉')
              } catch (e) { toast(e.message, 'err') }
            },
          })
        } catch (e) { toast(e.message, 'err') }
      }

      const taskFromEntry = (entry) => {
        if (!entry) return
        const text = String(entry.text || '').trim()
        setTaskDraft(text.split('\n')[0].slice(0, 80) || '跟进一条消息')
        setTaskDesc(text.slice(0, 2000))
        setTab('tasks')
        setShowTaskForm(true)
        setTimeout(() => { if (taskRef.current) { taskRef.current.focus(); taskRef.current.select() } }, 80)
        toast('已把消息带进任务草稿，确认后添加', undefined, { label: '去任务板', run: () => { setTab('tasks'); setTimeout(() => { if (taskRef.current) taskRef.current.focus() }, 60) } })
      }

      const handoffEntry = (entry) => {
        if (!entry) return
        setReplyTo({
          key: entry.key, bot: entry.bot || '', who: entry.who || '',
          text: String(entry.text || '').slice(0, 1000),
        })
        setTarget('')
        if (taRef.current) taRef.current.focus()
        toast('已引用该消息；选择接手成员并说明交接内容')
      }

      const linkEntry = async (entry) => {
        if (!room || !entry || !entry.key) return
        const url = window.location.origin + window.location.pathname
          + '#tk=' + encodeURIComponent(room.name + ':' + entry.key)
        const ok = await copyText(url)
        toast(ok ? '消息链接已复制' : '复制链接失败', ok ? undefined : 'err')
      }

      const jumpToPin = (pin) => {
        if (!pin) return
        setQ('')
        setFocusKey('')
        requestAnimationFrame(() => setFocusKey(pin.key))
      }

      /** Turn an installed playbook into a bounded, explicit lead prompt. */
      const runPlaybook = (p) => {
        if (!room || !p) return
        const lead = room.lead
        const who = labelOf(lead) || lead
        const steps = (Array.isArray(p.steps) ? p.steps : []).map((s, i) => (i + 1) + '. ' + s).join('\n')
        const head = '【流程：' + (p.name || '未命名') + '】\n请由 ' + who + ' 按以下步骤执行；每完成一步用一行报告状态。'
          + '删除、发布、凭据类操作先停下等人工确认，未验证不要宣布完成。\n'
        setPlayOpen(false)
        sendText((head + steps).slice(0, 4000), lead, null).then((ok) => {
          if (ok) toast('流程已交给 ' + who)
        })
      }

      const doImport = async () => {
        setErr('')
        setBusyImport(true)
        try {
          const r = await postJSON(API + '/import', { template: tpl })
          if (!r.ok) { setErr(r.error || '导入失败'); return }
          const name = r.room && r.room.name ? r.room.name : sel
          setTpl('')
          setPickedBots([])
          setBotModels({})
          setRoomName('')
          setShowImport(false)
          setPreview(null)
          setSel(name)
          await refresh()
          await loadEvents(name)
          toast('模板已安装 · ' + name)
        } catch (e) { setErr(e.message) } finally { setBusyImport(false) }
      }

      const doRemove = async () => {
        if (!room) return
        setErr('')
        try {
          const r = await postJSON(API + '/remove', { room: room.name, confirm: true })
          if (!r.ok) { setErr(r.error || '删除失败'); return }
          setConfirmRemove(false)
          setSel('')
          await refresh()
          toast('房间已删除')
        } catch (e) { setErr(e.message) }
      }

      const memberOp = async (bot, op) => {
        if (!room || !bot) return
        if (op === 'delete-standalone') {
          if (!window.confirm('删除独立 Bot「' + labelOf(bot.name) + '」？它的对话记录与记忆会保留在本地。')) return
          try {
            const r = await postJSON(API + '/remove', { room: room.name, confirm: true })
            if (!r.ok) { toast(r.error || '删除失败', 'err'); return }
            setBotSheet('')
            setInspect(null)
            setSel('')
            await refresh()
            toast('独立 Bot 已删除')
          } catch (e) { toast(e.message, 'err') }
          return
        }
        if (op === 'remove' && !window.confirm('把 ' + labelOf(bot.name) + ' 移出房间？它的独立记忆文件会保留在本地。')) return
        setErr('')
        try {
          const r = await postJSON(API + '/member', { room: room.name, bot: bot.name, op })
          if (!r.ok) { toast(r.error || '成员操作失败', 'err'); return }
          await refresh()
          if (op === 'remove') { setBotSheet(''); setInspect(null) }
          toast(op === 'lead' ? '已设为主 Bot'
            : op === 'duplicate' ? '已复制为 ' + (r.bot && r.bot.label || '新成员')
              : '已移出 ' + labelOf(bot.name))
        } catch (e) { toast(e.message, 'err') }
      }

      const resumeTask = async (bot) => {
        if (!room || !bot || !bot.pendingTurn) return
        setErr('')
        try {
          const r = await postJSON(API + '/resume', { room: room.name, bot: bot.name })
          if (!r.ok) { toast(r.error || '继续任务失败', 'err'); return }
          await refresh()
          toast('已继续暂停任务')
        } catch (e) { toast(e.message, 'err') }
      }

      const duplicateRoom = async () => {
        if (!room) return
        setErr('')
        try {
          const r = await postJSON(API + '/room', { room: room.name, op: 'duplicate' })
          if (!r.ok) { toast(r.error || '复制房间失败', 'err'); return }
          await refresh()
          if (r.room && r.room.name) { setSel(r.room.name); toast('已复制房间 · ' + r.room.title) }
        } catch (e) { toast(e.message, 'err') }
      }

      const doAddTask = async () => {
        const subject = taskDraft.trim()
        if (!room || !subject || busyTask) return
        setErr('')
        setBusyTask(true)
        try {
          const r = await postJSON(API + '/task', {
            room: room.name, subject,
            description: taskDesc.trim() || undefined,
            blockedBy: taskDeps.length ? taskDeps : undefined,
          })
          if (!r.ok) { setErr(r.error || '新建失败'); return }
          setTaskDraft('')
          setTaskDesc('')
          setTaskDeps([])
          setShowTaskForm(false)
          await loadTasks(room.name)
          await loadEvents(room.name)
          toast('任务已创建')
        } catch (e) { setErr(e.message) } finally { setBusyTask(false) }
      }

      const taskAction = async (t, op) => {
        if (!room || !t) return
        setErr('')
        try {
          // Completing an unclaimed task first claims it, so the board keeps its
          // owner/revision contract instead of allowing a bare completion.
          let cur = t
          if (op === 'complete' && t.status === 'pending') {
            const claim = await postJSON(API + '/task/update', { room: room.name, taskId: t.id, revision: t.revision, op: 'claim' })
            if (!claim.ok) { setErr(claim.error || '认领失败'); return }
            cur = claim.task
          }
          const r = await postJSON(API + '/task/update', { room: room.name, taskId: cur.id, revision: cur.revision, op })
          if (!r.ok) {
            if (/revision|conflict|mismatch|已(被|更新)/i.test(String(r.error || ''))) {
              await loadTasks(room.name)
              toast('任务已被更新，已刷新', 'err')
            } else setErr(r.error || '更新失败')
            return
          }
          await loadTasks(room.name)
          await loadEvents(room.name)
          setDetail((cur) => (cur && cur.id === r.task.id ? r.task : cur))
          if (op === 'complete') {
            setTaskBurst(r.task.id)
            setTimeout(() => setTaskBurst((cur) => (cur === r.task.id ? '' : cur)), 950)
          }
          toast(op === 'complete' ? '任务已完成' : op === 'claim' ? '已认领任务' : op === 'release' ? '已释放任务' : '任务已重新打开')
        } catch (e) { setErr(e.message) }
      }

      /** Drag-and-drop maps a target column to the same explicit task op. */
      const dropTask = (status, e) => {
        e.preventDefault()
        let id = dragTaskRef.current
        try { id = e.dataTransfer.getData('text/plain') || id } catch { /* keep ref */ }
        dragTaskRef.current = ''
        setDropCol('')
        const t = tasks.find((x) => x.id === id)
        if (!t) return
        const op = status === 'completed' ? 'complete'
          : status === 'in_progress' ? (t.status === 'pending' ? 'claim' : '')
            : status === 'pending' ? (t.status === 'in_progress' ? 'release' : t.status === 'completed' ? 'reopen' : '')
              : ''
        if (!op) {
          toast(t.status === 'completed' && status === 'in_progress' ? '先重开任务，再认领' : '不支持的状态变更', 'err')
          return
        }
        taskAction(t, op)
      }

      const saveRoom = async () => {        if (!room) return
        setErr('')
        try {
          const r = await postJSON(API + '/room', {
            room: room.name, instructions: roomDraft,
            title: roomTitleDraft, goal: roomGoalDraft,
            responder: responderDraft, relayDepth: Number(relayDraft),
          })
          if (!r.ok) { setErr(r.error || '保存失败'); return }
          setEditingRoom(false)
          setRoomSettings(false)
          await refresh()
          toast('房间设置已保存')
        } catch (e) { setErr(e.message) }
      }

      const openRoomSettings = () => {
        if (!room || room.standalone === true) return
        setRoomDraft(room.instructions || '')
        setRoomTitleDraft(room.title || room.name)
        setRoomGoalDraft(room.goal || '')
        setResponderDraft(room.responder || ((room.bots || []).length > 1 ? 'auto' : 'lead'))
        setRelayDraft(Number.isInteger(Number(room.relayDepth)) ? Number(room.relayDepth) : 4)
        setGlobalModelDraft({ ...globalModel })
        setRoomSettings(true)
        setErr('')
        loadModels()
      }

      const saveGlobalModel = async () => {
        setErr('')
        if (globalModelDraft.provider && !globalModelDraft.model.trim()) {
          setErr('选择提供方时也要选择模型')
          return
        }
        try {
          const r = await postJSON(API + '/prefs', {
            defaultProvider: globalModelDraft.provider,
            defaultModel: globalModelDraft.model.trim(),
          })
          if (!r.ok) throw new Error(r.error || '保存失败')
          const next = {
            provider: (r.prefs && r.prefs.defaultProvider) || '',
            model: (r.prefs && r.prefs.defaultModel) || '',
          }
          setGlobalModel(next)
          setGlobalModelDraft(next)
          toast(next.provider ? '全局模型已保存' : '全局模型已清除')
        } catch (e) { setErr(e.message) }
      }

      const openBotSheet = (bot) => {
        if (!bot) return
        setBotSheet(bot.name)
        setErr('')
        loadModels()
        loadAgents()
        loadCatalog()
      }

      const saveBot = async (patch) => {
        if (!room || !botSheet) return '没有选中的成员'
        setBotSaving(true)
        setErr('')
        try {
          const r = await postJSON(API + '/bot', { room: room.name, bot: botSheet, ...patch })
          if (!r.ok) {
            const message = r.error || '保存失败'
            setErr(message)
            return message
          }
          const reset = r.reset === true
          setBotSheet('')
          await refresh()
          toast(reset ? '成员已更新 · 下一条消息会重建会话' : '成员已更新')
          return true
        } catch (e) { setErr(e.message); return false } finally { setBotSaving(false) }
      }

      const openMemberSheet = () => {
        setBotSheet('')
        setMemberOpen(true)
        setErr('')
        loadCatalog()
        loadModels()
      }

      const addMembers = async (bots) => {
        if (!room || !bots.length) return
        setMemberAdding(true)
        setErr('')
        try {
          const r = await postJSON(API + '/member', {
            room: room.name,
            bots: bots.map((b) => ({ bot: b.name })),
          })
          if (!r.ok) { setErr(r.error || '添加失败'); return }
          setMemberOpen(false)
          await refresh()
          toast('已添加 ' + bots.length + ' 位成员；点头像可单独设置模型')
        } catch (e) { setErr(e.message) } finally { setMemberAdding(false) }
      }

      const onMsgInput = (e) => {
        const value = e.target.value
        setMsg(value)
        const caret = e.target.selectionStart == null ? value.length : e.target.selectionStart
        setMention(mentionQueryAt(value, caret))
        setMentionIndex(0)
        const el = e.target
        el.style.height = 'auto'
        el.style.height = Math.min(340, Math.max(Number(composerMin) || 52, el.scrollHeight)) + 'px'
      }

      /** Drag the grip under the composer; double-click restores the default. */
      const startComposerResize = (e) => {
        e.preventDefault()
        const el = taRef.current
        if (!el) return
        const startY = e.clientY
        const startH = el.getBoundingClientRect().height
        const move = (ev) => {
          const next = Math.max(52, Math.min(340, startH + (startY - ev.clientY)))
          setComposerMin(Math.round(next))
          el.style.height = Math.round(next) + 'px'
        }
        const up = () => {
          document.removeEventListener('mousemove', move)
          document.removeEventListener('mouseup', up)
        }
        document.addEventListener('mousemove', move)
        document.addEventListener('mouseup', up)
      }

      /** Recompute the `@` token after a caret move, without changing the draft. */
      const syncMention = () => {
        const el = taRef.current
        if (!el) return
        setMention(mentionQueryAt(el.value, el.selectionStart))
      }

      const pickMention = (candidate) => {
        if (!candidate || !mention) return
        // A workspace file becomes a plain `@relative/path` token: the prompt
        // already tells every bot that its cwd is the room workspace, so the
        // path is usable as written. A member sets the send target as before.
        const isFile = candidate.file === true
        const label = isFile ? String(candidate.path || '') : (candidate.label || candidate.name)
        const caret = mention.caret
        const next = msg.slice(0, mention.start) + '@' + label + ' ' + msg.slice(caret)
        setMsg(next)
        if (!isFile) setTarget(candidate.name)
        setMention(null)
        setMentionIndex(0)
        requestAnimationFrame(() => {
          const el = taRef.current
          if (!el) return
          const pos = mention.start + label.length + 2
          el.focus()
          el.setSelectionRange(pos, pos)
          el.style.height = 'auto'
          el.style.height = Math.min(170, el.scrollHeight) + 'px'
        })
      }

      const startReply = (entry) => {
        if (!entry || entry.type === 'route' || entry.type === 'system') return
        setTarget('')
        const mine = entry.type === 'user'
        setReplyTo({
          key: entry.key, threadId:entry.threadId,
          bot: mine ? '' : (entry.bot || ''),
          who: mine ? '我' : (entry.who || entry.bot || ''),
          text: String(entry.text || '').slice(0, 1000),
        })
        if (taRef.current) taRef.current.focus()
      }

      const toggleDensity = () => {
        setDensity((cur) => {
          const next = cur === 'compact' ? 'cozy' : 'compact'
          try { localStorage.setItem('teamkit:density', next) } catch { /* private mode */ }
          savePrefs({ density: next })
          return next
        })
      }
      function toggleZenMode() {
        setZenMode((cur) => {
          const next = !cur
          try { localStorage.setItem('teamkit:zenMode', next ? '1' : '0') } catch { /* private mode */ }
          return next
        })
      }

      const exportRoom = async (format) => {
        if (!room) return
        const fmt = ['md', 'json', 'html'].includes(format) ? format : 'md'
        const type = fmt === 'json' ? 'application/json;charset=utf-8'
          : fmt === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8'
        try {
          const res = await fetch(API + '/export?room=' + encodeURIComponent(room.name) + '&format=' + fmt)
          if (!res.ok) { toast('导出失败', 'err'); return }
          const cd = res.headers.get('content-disposition') || ''
          const m = cd.match(/filename="([^"]+)"/)
          const fallback = 'teamkit-' + room.name + '.' + fmt
          if (fmt === 'md') downloadMarkdown(m ? m[1] : fallback, await res.text())
          else downloadBlob(m ? m[1] : fallback, await res.text(), type)
          setExportMenu(false)
          toast('已导出 ' + fmt.toUpperCase())
        } catch { toast('导出失败', 'err') }
      }

      const copySession = async () => {
        if (!room || !room.sessionId) return
        const ok = await copyText(room.sessionId)
        toast(ok ? '已复制会话 ID' : '复制失败', ok ? undefined : 'err')
      }

      const rememberRoomQ = useCallback((value) => {
        const v = String(value || '').trim()
        if (!v) return
        setRoomQHistory((cur) => {
          const next = [v, ...cur.filter((x) => x !== v)].slice(0, 5)
          try { localStorage.setItem('teamkit:roomQHistory', JSON.stringify(next)) } catch { /* private mode */ }
          return next
        })
      }, [])
      const sendCount = events.filter((ev) => ev.kind === 'send').length
      const hasMore = cursor > 0
      const taskCount = { pending: 0, in_progress: 0, completed: 0 }
      for (const t of tasks) {
        if (taskCount[t.status] !== undefined) taskCount[t.status] += 1
      }
      const taskTotal = tasks.length
      const openCount = taskCount.pending + taskCount.in_progress
      const visibleTasks = useMemo(() => {
        const needle = taskQ.trim().toLowerCase()
        return tasks.filter((t) => {
          if (taskFilter === 'open' && t.status === 'completed') return false
          if (taskFilter === 'done' && t.status !== 'completed') return false
          if (!needle) return true
          const hay = [t.subject, t.description, t.id].map((x) => String(x || '').toLowerCase()).join('\n')
          return hay.includes(needle)
        })
      }, [tasks, taskQ, taskFilter])
      const pct = (n) => (taskTotal > 0 ? Math.round((n / taskTotal) * 100) : 0)
      const hotTasks = tasks.filter((t) => t.status !== 'completed').slice(0, 3)
      const visibleBots = useMemo(() => {
        const all = catalog && Array.isArray(catalog.bots) ? catalog.bots : []
        const needle = botQuery.trim().toLowerCase()
        return all.filter((b) => {
          if (botCat && b.category !== botCat) return false
          if (!needle) return true
          return [b.label, b.name, b.persona, b.categoryLabel].map((x) => String(x || '').toLowerCase()).join(' ').includes(needle)
        })
      }, [catalog, botQuery, botCat])
      const recent = events
        .filter((ev) => ev.kind !== 'route' && ev.kind !== 'route-debug' && ev.kind !== 'spawn')
        .slice(-4).reverse()
      // Run summaries are written at turn end; use the latest events window for
      // a compact stat card and only real bots (the routing row is separate).
      const runRows = events
        .filter((ev) => ev.kind === 'work-run' && ev.detail && ev.detail.bot !== '__route__')
        .slice(-8)
      const runTotal = runRows.length
      const runOk = runRows.filter((ev) => ev.detail.status !== 'error').length
      const runAvg = runTotal ? Math.round(runRows.reduce((n, ev) => n + (Number(ev.detail.elapsedMs) || 0), 0) / runTotal) : 0
      const runSteps = runRows.reduce((n, ev) => n + (Array.isArray(ev.detail.steps) ? ev.detail.steps.length : 0), 0)
      const runMax = Math.max(1, ...runRows.map((ev) => Number(ev.detail.elapsedMs) || 0))
      const stack = (room ? room.bots : []).slice(0, 4)
      const nativeCount = (room ? room.bots : []).filter((b) => b.agent !== 'acp' && b.agent !== 'cli').length
      const roomAcp = (room ? room.bots : []).filter((b) => b.agent === 'acp').length
      const roomCli = (room ? room.bots : []).filter((b) => b.agent === 'cli').length
      const nativePct = room && (room.bots || []).length ? Math.round((nativeCount / room.bots.length) * 100) : 0
      const activePct = room && (room.bots || []).length ? Math.round((activeBots.size / (room.bots || []).length) * 100) : 0
      const budgetTotal = (room ? room.bots : []).reduce((n, b) => n + (Number(b.contextWindow) || 0), 0)
      // One rail for every foreground operation, so the panel never looks idle while
// a scan, save, import, task update or message send is actually running.
      const globalBusy = sending || botSaving || busyImport || busyTask || agentScanning || loadingOlder || modelsLoading || memberAdding
      const usedTotal = (room ? room.bots : []).reduce((n, b) => n + (Number(b.contextUsed) || 0), 0)
      const contextTrend = useMemo(() => events
        .filter((ev) => ev.kind === 'context-reset' && ev.detail)
        .slice(-12)
        .map((ev) => {
          const d = ev.detail || {}
          const used = Number(d.used) || 0
          const budget = Number(d.budget) || 0
          return budget ? Math.max(2, Math.min(100, Math.round((used / budget) * 100))) : 0
        }), [events])
      const openInspect = useCallback((kind, bot) => {
        if (!room || !bot) return
        setInspect({ kind, bot: bot.name })
      }, [room])
      const commands = useMemo(() => {
        const base = [
          { id: 'feed', label: '打开动态', hint: '视图', run: () => setTab('feed') },
          { id: 'tasks', label: '打开任务板', hint: '视图', run: () => setTab('tasks') },
          { id: 'newtask', label: '新建任务', hint: '任务', run: () => { setTab('tasks'); setTimeout(() => { if (taskRef.current) taskRef.current.focus() }, 80) } },
          { id: 'import', label: '导入团队模板 / Bot 库', hint: '房间', run: openImportPanel },
          { id: 'library', label: '打开基础信息 / 用户信息库', hint: '知识', run: () => setLibOpen(true) },
          { id: 'add-member', label: '添加成员', hint: '房间', run: openMemberSheet },
          { id: 'room-edit', label: '打开房间设置', hint: '房间', run: openRoomSettings },
          { id: 'export', label: '导出 Markdown', hint: '房间', run: exportRoom },
          { id: 'room-duplicate', label: '复制当前房间', hint: '房间', run: duplicateRoom },
          { id: 'prompt-preview', label: '查看主 Bot 提示词', hint: '诊断', run: () => { const lead = room && (room.bots || []).find((b) => b.name === room.lead); openInspect('prompt', lead) } },
          { id: 'memory-preview', label: '查看主 Bot 长期记忆', hint: '诊断', run: () => { const lead = room && (room.bots || []).find((b) => b.name === room.lead); openInspect('memory', lead) } },
          { id: 'copy-room-link', label: '复制当前房间链接', hint: '分享', run: async () => { if (!room) return; const ok = await copyText(window.location.origin + window.location.pathname + '#tk=' + encodeURIComponent(room.name)); if (ok) toast('房间链接已复制') } },
          { id: 'runs', label: '打开工作记录', hint: '视图', run: openRuns },
          { id: 'playbooks', label: '打开流程', hint: '房间', run: () => { if (room && (room.playbooks || []).length) setPlayOpen(true) } },
          { id: 'shortcuts', label: '键盘快捷键', hint: '帮助', run: () => setShortcuts(true) },
          { id: 'density', label: '切换密度：' + (density === 'compact' ? '舒适' : '紧凑'), hint: '视图', run: toggleDensity },
          { id: 'zen', label: zenMode ? '退出专注模式' : '进入专注模式', hint: '视图 · Ctrl+Shift+J', run: toggleZenMode },
          { id: 'refresh', label: '刷新房间与状态', hint: '数据', run: () => { refresh() } },
        ]
        const roomCmds = rooms.map((r) => ({
          id: 'room:' + r.name, label: '切换到 ' + (r.title || r.name), hint: '房间',
          run: () => { setSel(r.name); setTarget('') },
        }))
        return [...base, ...roomCmds]
      }, [rooms, room, refresh, density, zenMode, toggleZenMode, openImportPanel, openRuns, openMemberSheet, duplicateRoom, openInspect, openRoomSettings, toast])
      const palItems = useMemo(() => {
        const needle = palQuery.trim().toLowerCase()
        if (!needle) return commands
        return commands
          .map((c) => ({ c, s: fuzzyScore(c.label + ' ' + c.hint, needle) }))
          .filter((x) => x.s >= 0)
          .sort((a, b) => b.s - a.s)
          .map((x) => x.c)
      }, [commands, palQuery])
      const runCommand = (c) => {
        closeSheet(() => setPalette(false))
        setPalQuery('')
        setPalIndex(0)
        try { c.run() } catch { /* the panel stays usable */ }
      }

      const SLASH = useMemo(() => ([
        { id: 'task', cmd: '/task', label: '把这句话变成任务', hint: '任务板', run: (rest) => { taskFromEntry({ text: rest || msg.replace(/^\/task\s*/, '') || '新任务' }) } },
        { id: 'summary', cmd: '/summary', label: '让主 Bot 总结当前进展', hint: '协作', run: () => sendText('请用三行总结当前房间进展：已完成、进行中、待决策。只陈述事实，未验证的标未验证。', '') },
        { id: 'handoff', cmd: '/handoff', label: '把上一条回复转交给另一位成员', hint: '协作', run: () => { if (lastBot) handoffEntry(lastBot); else toast('还没有可转交的回复', 'err') } },
        { id: 'model', cmd: '/model', label: '打开主 Bot 的运行设置', hint: '设置', run: () => { if (room && room.lead) setBotSheet(room.lead) } },
        { id: 'clear', cmd: '/clear', label: '清空当前草稿', hint: '输入', run: () => { setMsg(''); setReplyTo(null); try { localStorage.removeItem('teamkit:draft:' + (room && room.name)) } catch { /* private */ } } },
        { id: 'export', cmd: '/export', label: '导出 Markdown 记录', hint: '导出', run: () => exportRoom('md') },
        { id: 'help', cmd: '/help', label: '查看快捷键与命令', hint: '帮助', run: () => setShortcuts(true) },
      ]), [lastBot, msg, room, sendText, handoffEntry, taskFromEntry, exportRoom, toast])
      // A typed command with arguments (e.g. "/task fix the login bug") used to
      // go out as a plain message: the menu only matched a bare "/ta". Enter
      // now runs the command instead — doSend checks this before sending.
      const slashToken = msg.trim().match(/^\/([a-zA-Z]*)$/)
      const slashItems = slashToken
        ? SLASH.filter((c) => c.cmd.slice(1).startsWith(slashToken[1].toLowerCase()))
        : []
      const slashCommandOf = (text) => {
        const m = String(text || '').trim().match(/^\/([a-zA-Z]+)\s+([\s\S]+)$/)
        if (!m) return null
        const hit = SLASH.find((c) => c.cmd === '/' + m[1].toLowerCase())
        return hit ? { hit, rest: m[2] } : null
      }
      const runSlash = (c, rest) => {
        setMsg('')
        setSlashIndex(0)
        try { localStorage.removeItem('teamkit:draft:' + (room && room.name)) } catch { /* private mode */ }
        try { c.run(String(rest || '')) } catch { /* command stays optional */ }
        if (taRef.current) { taRef.current.style.height = 'auto'; taRef.current.focus() }
      }
      /* 0.37.8: the phone room drawer follows a leftward drag and dismisses
         past a threshold. Vertical scrolling still wins until the gesture is
         clearly horizontal. */
      const drawerRef = useRef(null)
      const drawerTouch = useRef(null)
      const onDrawerTouchStart = (e) => {
        const t = e.touches[0]
        drawerTouch.current = { x: t.clientX, y: t.clientY, dx: 0, active: false }
      }
      const onDrawerTouchMove = (e) => {
        const s = drawerTouch.current
        if (!s) return
        const t = e.touches[0]
        const dx = t.clientX - s.x
        const dy = t.clientY - s.y
        if (!s.active) {
          if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) s.active = true
          else if (Math.abs(dy) > 12) { drawerTouch.current = null; return }
        }
        if (!s.active) return
        s.dx = Math.min(0, dx)
        const el = drawerRef.current
        if (el) {
          el.style.transition = 'none'
          el.style.transform = 'translateX(' + s.dx + 'px)'
        }
      }
      const onDrawerTouchEnd = () => {
        const s = drawerTouch.current
        drawerTouch.current = null
        if (!s || !s.active) return
        const el = drawerRef.current
        if (el) { el.style.transition = ''; el.style.transform = '' }
        if (s.dx < -72) setRoomDrawer(false)
      }

      const renderRoomTab = (r) => {
        const isSuper = r.super === true
        const avatarName = isSuper ? '总 Bot' : (r.standalone === true ? (r.title || r.name) : r.name)
        const busyRow = isSuper ? null : busyRooms[r.name]
        const busyNode = busyRow ? h('span', { className: 'ws-busyLine' },
          h('span', { className: 'ws-busyCard' }, '工作中',
            h('i', { className: 'ws-busyDots', 'aria-hidden': 'true' }, h('b', null, '.'), h('b', null, '.'), h('b', null, '.'))),
          h('span', { className: 'ws-busyTime' }, fmtElapsed(busyRow.elapsedMs + Math.max(0, Date.now() - busyRow.syncAt)))) : null
        return h('button', {        key: r.id, type: 'button', role: 'tab',
        className: 'tk-roomTab' + (isSuper ? ' tk-roomTabSuper' : '') + (r.standalone === true ? ' tk-roomTabSolo' : ''),
        'aria-current': r.name === sel ? 'true' : undefined,
        'aria-selected':r.name===sel, title: r.title || r.name,
        onMouseEnter: () => setRoomPreview(r.name),
        onFocus: () => setRoomPreview(r.name),
        onClick: () => {
          setSel(r.name); setTarget(''); setConfirmRemove(false); setErr('')
          setTab('feed')
          setRoomDrawer(false)
        },
      },
        h('span',{className:'tk-roomTabAvatar'},roomPortrait(r,rooms.filter(item=>!item.super&&!item.standalone).indexOf(r))),
        h('span', { className: 'tk-roomTabBody' },
          h('span', { className: 'tk-roomTabName' }, isSuper ? '总 Bot' : (r.title || r.name)),
          h('span', { className: 'tk-roomTabSub' }, isSuper
            ? '跨团队协调'
            : (r.standalone === true
              ? (busyNode || '独立 Bot')
              : h(React.Fragment, null, (r.bots || []).length + ' 位 · ', busyNode || labelIn(r, r.lead) || '主 Bot'))),
        ),
        (r.standalone === true || isSuper) ? null : h('span', {
          className: 'tk4-favStar' + (favRooms.includes(r.name) ? ' is-on' : ''),
          role: 'button', tabIndex: 0,
          title: favRooms.includes(r.name) ? '取消置顶房间' : '置顶房间',
          'aria-label': favRooms.includes(r.name) ? '取消置顶房间' : '置顶房间',
          'aria-pressed': favRooms.includes(r.name) ? 'true' : 'false',
          onClick: (e) => { e.stopPropagation(); toggleFav(r.name) },
          onKeyDown: (e) => {
            e.stopPropagation()
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleFav(r.name) }
          },
        }, favRooms.includes(r.name) ? '★' : '☆'),
        waitingApprovals(r.name)
          ? h('span', { className: 'tk-approvalBadge' }, '待审批' + (waitingApprovals(r.name) > 1 ? ' ' + waitingApprovals(r.name) : ''))
          : null,
        r.name === sel ? h('span', { className: 'tk2-roomDot', 'aria-hidden': 'true' }) : null,
      )
      }

      return h(Portraits.Provider,{value:identities},h('div', { className: 'tk-root bt air ws' + (night?' bt-night':'') + (touchInput ? ' tk-touch' : '') + (contextOpen ? '' : ' is-contextHidden') + (zenMode ? ' tk5-zen' : '') + (forceReduce ? ' tk-reduce' : ''), 'data-density': density, 'data-input': touchInput ? 'touch' : 'point', 'data-view': tab },
        h('style', null, CSS + BT_STYLE + AIR_STYLE + WORKSPACE_STYLE),
        room && studioPanel?h(StudioPanel,{key:sel+studioPanel,room,mode:studioPanel,close:()=>openStudio(''),toast,events,labelOf,notes,routines,
          updateRoutines:rows=>{if(selRef.current===sel)setRoutines(rows)},commit:body=>studioSync(sel,body),
          insert:text=>{setTab('feed');setMsg(v=>(v?v+'\n':'')+text);setTimeout(()=>taRef.current?.focus(),50)}
        }):null,
        (globalBusy || liveWork) ? h('div', {
          className: 'tk4-aurora', role: 'progressbar',
          'aria-label': '正在处理', 'aria-valuetext': '进行中',
          style: { '--tk4-speed': (1.8 - Math.min(1.05, activeBots.size * 0.28)) + 's' },
        }, h('i'), h('i')) : null,
        h('div', { className: 'tk-srOnly', role: 'status', 'aria-live': 'polite' },
          lastBot ? (lastBot.who || lastBot.bot) + '：' + String(lastBot.text || '').slice(0, 200) : ''),

        (!online || connError) ? h('div', { className: 'tk-connBanner', role: 'status' },
          h('span', { className: 'tkx-beacon', style: { color: online ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-warn-primary)' }, 'aria-hidden': 'true' }),
          h('span', null, online ? '连接不稳定，显示的是最近一次成功数据' : '网络已断开，正在使用本地缓存'),
          retryIn > 0 ? h('span', { className: 'tk4-retry' }, '将在 ', h('b', null, retryIn + 's'), ' 后自动重试') : null,
          h('button', { type: 'button', className: 'tk-btn', onClick: () => { setErr(''); setRetryIn(15); refresh() } }, '重试')) : null,

        /* 0.37 workbench: the room list is a real left rail again. The header
           only describes the current room and owns the view switch; global
           actions live at the bottom of the rail. */
        h('aside', { className: 'tk-rail' + (roomsCollapsed ? ' is-collapsed' : ''), 'aria-label': '房间导航' },
          h('div', { className: 'tk-railHead' },
            h('div', { className: 'tk-railBrand' },
              h('div',{className:'bt-brand'},h('span',{className:'air-logo'},botMark(31)),
                h('span', { className: 'tk-railTitle' }, BOT_LABEL))),
            h('button', {
              type: 'button', className: 'tk-iconBtn', title: '创建房间', 'aria-label': '创建房间',
              onClick: () => openImportPanel(),
            },lineIcon('plus',18))),
          h('div', { className: 'tk-railSearch' },
            icon('search'),
            h('input', {
              value: roomQ, type: 'search', placeholder: '搜索会话或成员', 'aria-label': '筛选房间',
              onChange: (e) => setRoomQ(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Escape') setRoomQ('') },
            })),
          h('div', {
            className: 'tk-railList', role: 'tablist', 'aria-label': 'Bot 房间',
            onMouseLeave: () => setRoomPreview(''),
          },
            /* 总 Bot 是全局入口，不属于任何分组：固定在所有隔断之前，也不参与
               房间筛选和房间置顶。独立 Bot 与房间才有分组标题。 */
            rooms.filter((r) => r.super === true).map((r) => renderRoomTab(r)),
            (rooms.some(r=>r.standalone) ? h(React.Fragment,null,
              h('div',{className:'tk-railSection'},h('span',null,'独立 Bot'),
                h('button',{className:'tk-railSectionAdd',type:'button',title:'新建独立 Bot','aria-label':'新建独立 Bot',onClick:openSoloSheet},lineIcon('plus',16))),
              shownRooms.filter(r=>r.standalone).map(renderRoomTab))
              : h('button',{className:'air-solo',type:'button',onClick:openSoloSheet,title:'新建独立 Bot'},lineIcon('plus',17),h('span',null,'新建独立 Bot'))),
            h('div', { className: 'tk-railSection' }, h('span', null, '团队会话'),h('span',null,shownRooms.filter(r=>!r.standalone&&!r.super).length)),
            shownRooms.filter((r) => r.super !== true && r.standalone !== true).map((r) => renderRoomTab(r)),
            rooms.filter((r) => r.super !== true).length === 0
              ? h('button', { type: 'button', className: 'tk-btn', onClick: openImportPanel }, icon('plus'), '创建房间')
              : null,
            rooms.filter((r) => r.super !== true).length > 0 && shownRooms.filter((r) => r.super !== true).length === 0
              ? h('div', { className: 'tk-railEmpty' }, '没有匹配的房间') : null,
          ),
          h('div',{className:'air-shelf'},
            h('div',{className:'air-caption'},'工作区'),
            studioButton('schedule','自动化','clock'),
            studioButton('memo','记忆与指令','book'),
            studioButton('log','协作记录','history')),
          h('div', { className: 'tk-railFoot' },
            themeToggle(),
            h('button', {
              type: 'button', className: 'tk-railAction', title: '全库搜索', 'aria-label': '全库搜索',
              onClick: () => setSearchAllOpen(true),
            }, icon('layers'), h('span', { className: 'tk-railActionLabel' }, '全库搜索')),
            h('button', {
              type: 'button', className: 'tk-railAction', title: '命令面板', 'aria-label': '命令面板',
              onClick: () => setPalette(true),
            }, icon('terminal'), h('span', { className: 'tk-railActionLabel' }, '命令面板')),
            h('button', {
              type: 'button', className: 'tk-railAction', title: roomsCollapsed ? '展开房间列表' : '收起房间列表',
              'aria-label': roomsCollapsed ? '展开房间列表' : '收起房间列表', 'aria-pressed': roomsCollapsed ? 'true' : 'false',
              onClick: () => setRoomsCollapsed((v) => !v),
            }, icon(roomsCollapsed ? 'chevronRight' : 'chevronLeft'),
              h('span', { className: 'tk-railActionLabel' }, roomsCollapsed ? '展开' : '收起'))),
        ),

        h('div', { className: 'tk-main' },
        h('div', { className: 'tk-top' },
          h('button',{type:'button',className:'tk-iconBtn tk-railOpen',title:'房间列表','aria-label':'房间列表',onClick:()=>setRoomDrawer(true)},lineIcon('menu',21)),
          h('button',{type:'button',className:'air-heading',onClick:()=>{if(tab==='overview')setTab('feed');else setPeople(v=>!v)},'aria-expanded':people,title:'查看成员'},
            h('span',{className:'tk-topBrand'},
              h('span',{className:'tk-topTitle'},h('span',null,roomTitle),lineIcon('down',15)),
              h('span',{className:'tk-topSub'},room?(superRoom?'跨团队协调':(room.goal|| (room.standalone?'独立 Bot':room.bots.length+' 位成员'))):'选择会话'))),
          room && !room.standalone && !superRoom?h('button',{type:'button',className:'air-stack',onClick:()=>{if(tab==='overview')setTab('feed');else setPeople(v=>!v)},'aria-label':'查看成员'},
            room.bots.slice(0,3).map(b=>h('span',{key:b.name,title:labelOf(b.name),'data-working':activeBots.has(b.name)?'true':undefined},orb(b.name))),room.bots.length>3?h('em',null,'+'+(room.bots.length-3)):null):null,
          h('div', { className: 'tk-seg tk-topViews', role: 'tablist', 'aria-label': '房间视图' },
            h('button', { type: 'button', role: 'tab', className: 'tk-segBtn', 'aria-selected': tab === 'feed' ? 'true' : 'false', onClick: () => setTab('feed') }, '对话'),
            room && room.standalone === true
              ? h('button', { type: 'button', role: 'tab', className: 'tk-segBtn tk5-overviewTab', 'aria-selected': tab === 'overview' ? 'true' : 'false', onClick: () => setTab('overview') }, '数据')
              : h(React.Fragment, null,
                h('button', { type: 'button', role: 'tab', className: 'tk-segBtn', 'aria-selected': tab === 'tasks' ? 'true' : 'false', onClick: () => setTab('tasks') },
                  '任务板', openCount > 0 ? h('span', { className: 'tk-tabBadge' }, String(openCount)) : null),
                h('button', { type: 'button', role: 'tab', className: 'tk-segBtn tk5-overviewTab', 'aria-selected': tab === 'overview' ? 'true' : 'false', onClick: () => setTab('overview') },
                  '团队')),
          ),
          tab!=='feed'?h('button',{type:'button',className:'air-return',onClick:()=>setTab('feed')},'回到对话'):null,
          h('div',{className:'tk-topActions'},
            room&&!room.standalone&&!superRoom&&tab==='feed'?h('button',{type:'button',className:'air-ic ws-rail-toggle','aria-pressed':showRail,title:showRail?'隐藏协作概览':'显示协作概览','aria-label':showRail?'隐藏协作概览':'显示协作概览',onClick:()=>changeRail(!showRail)},lineIcon('side',19)):null,
            h('button',{className:'air-ic',type:'button',title:'搜索对话','aria-label':'搜索对话',onClick:()=>{if(showSearch){setShowSearch(false);setQ('')}else focusChatSearch()}},lineIcon('find',19)),
            h('button',{type:'button',className:'air-ic air-files',title:'产物','aria-label':'产物',onClick:()=>setArtifact({path:''})},lineIcon('folder',19)),
            h('button',{className:'air-ic air-more',type:'button',title:'更多操作','aria-label':'更多操作','aria-expanded':toolsOpen,onClick:()=>setToolsOpen(v=>!v)},lineIcon('dots',20)))),
        toolsOpen?h(React.Fragment,null,
          h('button',{className:'air-scrim air-dismiss',type:'button','aria-label':'收起操作',onClick:()=>setToolsOpen(false)}),
          h('div',{className:'air-dropdown air-mainMenu',onClick:()=>setToolsOpen(false)},
            h('div',{className:'air-handle'}),
            h('div',{className:'air-mobileNav'},
              toolEntry('对话','conversation',()=>setTab('feed')),
              room&&!room.standalone?toolEntry('任务板','check',()=>setTab('tasks')):null,
              room?toolEntry(room.standalone?'数据':'团队','side',()=>setTab('overview')):null),
            h('div',{className:'air-mobileTools'},
              studioButton('schedule','自动化','clock'),studioButton('memo','记忆与指令','book'),studioButton('log','协作记录','history'),
              toolEntry('产物','folder',()=>setArtifact({path:''})),themeToggle()),
            toolEntry(people?'收起成员':'查看成员','conversation',()=>{if(tab==='overview')setTab('feed');else setPeople(v=>!v)}),
            reviewEligible(room)?toolEntry('并行会审','sparkle',pickReview):null,
            toolEntry('全库搜索','find',()=>setSearchAllOpen(true)),
            toolEntry('命令面板','sparkle',()=>setPalette(true)),

            room&&!room.standalone?toolEntry('房间设置','compose',openRoomSettings):null,
            toolEntry(zenMode?'退出专注模式':'专注模式','conversation',toggleZenMode),
            toolEntry('返回 DSH','side',leavePanel))):null,

        room&&(syncIssue||historyIssue||topic)?h('div',{className:'bt-tools'},
          syncIssue?h('small',{role:'status'},syncIssue):null,
          historyIssue?h('small',{role:'status'},historyIssue):null,
          topic?h('button',{type:'button',className:'bt-topic',onClick:()=>setTopic('')},'退出话题 ×'):null):null,
        liveWork ? h('div', { className:'ws-liveStrip' },
          h('div', { className: 'tk4-liveRail', role: 'status', 'aria-label': '正在工作的成员' },
          tab==='feed'&&workMeta?.reviews?.length?h('div',{className:'ws-running',role:'status'},
          workMeta.reviews.map(r=>h('button',{key:r.threadId,type:'button',onClick:()=>setTopic(t=>t===r.threadId?'':r.threadId)},lineIcon('sparkle',15),r.phase==='summary'?'主 Bot 正在汇总':'并行会审 · 已返回 '+r.completed+'/'+r.total))):null,
          liveBotRows.length?null:h('span',{className:'ws-route'},'正在选择成员…'),
          liveBotRows.map((w) => h('span', {
            key: w.bot, className: 'tk4-liveChip',
            title: (labelOf(w.bot) || w.bot) + ' · ' + (w.currentLabel || WORK_STAGE[w.stage] || '处理中'),
          },
            h('span', { className: 'tk4-liveChipAvatar', style: avatarStyle(w.bot) }, initial(w.bot)),
            h('span', { className: 'tk4-liveChipName' }, labelOf(w.bot)),
            h('span', { className: 'tk4-liveChipStage' },
              w.stage === 'tool' ? (w.currentLabel || '调用工具') : (WORK_STAGE[w.stage] || '处理中')),
            h('span', { className: 'tk4-liveChipTime' }, fmtElapsed(w.elapsedMs)),
            h('button',{type:'button',className:'bt-inline',onClick:()=>{setTarget(w.bot);setRedirect({bot:w.bot,startedAt:w.startedAt});setTab('feed');setTimeout(()=>taRef.current?.focus(),0)}},'改派'),
            h('button',{type:'button',className:'bt-stop',onClick:()=>stopTurn(w.bot),'aria-label':'停止 '+labelOf(w.bot)},'停止'))),

          workMeta && workMeta.queue > 0
            ? h('span', { className: 'tk4-queueChip' }, icon('clock'), '排队 ' + workMeta.queue)
            : null),
          h('button',{type:'button',className:'bt-stop ws-stop',onClick:()=>stopTurn()},'全部停止')) : null,

        h('button', {
          type: 'button', className: 'tk-roomBackdrop' + (roomDrawer ? ' is-open' : ''),
          'aria-label': '关闭房间列表', tabIndex: roomDrawer ? 0 : -1,
          onClick: () => setRoomDrawer(false),
        }),
        h('aside', {
          inert:roomDrawer?undefined:'',id: 'tkRoomDrawer', className: 'tk-roomDrawer' + (roomDrawer ? ' is-open' : ''),
          'aria-label': '房间列表', 'aria-hidden': roomDrawer ? 'false' : 'true',
          ref: drawerRef,
          onTouchStart: onDrawerTouchStart, onTouchMove: onDrawerTouchMove,
          onTouchEnd: onDrawerTouchEnd, onTouchCancel: onDrawerTouchEnd,
        },
          h('div', { className: 'tk-roomDrawerHead' },
            h('div', { className: 'tk-roomDrawerHeadText' },
              h('div', { className: 'tk-roomDrawerTitle' }, '房间'),
              h('div', { className: 'tk-roomDrawerSub' }, roomCount + ' 个房间 · ' + memberTotal + ' 位成员')),
            h('button', {
              type: 'button', className: 'tk-btn', title: '创建房间', 'aria-label': '创建房间',
              onClick: () => { setRoomDrawer(false); openImportPanel() },
            }, icon('plus'), '创建')),
          h('div', { className: 'tk-roomDrawerSearch' },
            icon('search'),
            h('input', {
              value: roomQ, type: 'search', placeholder: '搜索会话或成员', 'aria-label': '筛选房间',
              onChange: (e) => setRoomQ(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Escape') { setRoomQ(''); setRoomDrawer(false) } },
            })),
          h('div', { className: 'tk-roomDrawerList' },
            rooms.filter((r) => r.super === true).map((r) => renderRoomTab(r)),
            h('div', { className: 'tk-railSection' },
              h('span', null, '独立 Bot'),
              h('button', {
                type: 'button', className: 'tk-railSectionAdd', title: '新建独立 Bot', 'aria-label': '新建独立 Bot',
                onClick: () => { setRoomDrawer(false); openSoloSheet() },
              }, icon('plus'))),
            shownRooms.filter((r) => r.standalone === true).map((r) => renderRoomTab(r)),
            h('div', { className: 'tk-railSection' }, h('span', null, '房间')),
            shownRooms.filter((r) => r.super !== true && r.standalone !== true).map((r) => renderRoomTab(r)),
            rooms.filter((r) => r.super !== true).length === 0 ? h('button', { type: 'button', className: 'tk-btn', onClick: openImportPanel }, icon('plus'), '导入模板') : null,
            rooms.filter((r) => r.super !== true).length > 0 && shownRooms.filter((r) => r.super !== true).length === 0 ? h('div', { className: 'tk-roomDrawerEmpty' }, '没有匹配的房间') : null),
        ),

        booting && rooms.length === 0
          ? h('div', { className: 'tk4-boot', 'aria-label': '正在加载 ' + BOT_LABEL },
            h('div', { className: 'tk4-bootCard' },
              h('span', { className: 'tk4-bootOrb', 'aria-hidden': 'true' }, h('b', null, BOT_LABEL), h('i')),
              h('div', { className: 'tk4-bootTitle' }, '正在连接团队'),
              h('div', { className: 'tk4-bootSub' }, '加载房间、成员与最近的对话记录'),
              h('div', { className: 'tk4-bootTrack', 'aria-hidden': 'true' }, h('i')),
              h('div', { className: 'tk4-bootSteps' },
                [['面板已加载', true], ['读取房间与成员', rooms.length > 0], ['恢复最近对话', false]].map(([label, done], i) =>
                  h('span', {
                    className: 'tk4-bootStep', key: label,
                    'data-done': done ? 'true' : 'false', style: { '--i': i },
                  }, h('b', null, done ? '✓' : '●'), label)))))
          : rooms.length === 0 && bootError
            ? h('div', { className: 'tk-bootError' },
              h('div', { className: 'tk-bootErrorCard', role: 'alert' },
                h('div', { className: 'tk-bootErrorTitle' }, '房间列表没有加载出来'),
                h('div', { className: 'tk-bootErrorHint' }, '服务端没有返回房间数据。检查连接后重试；已有房间不会因为这次失败被删除。'),
                h('div', { className: 'tk-inspectMeta' }, bootError.slice(0, 240)),
                h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
                  h('button', { type: 'button', className: 'tk-btn primary', onClick: () => { setErr(''); refresh() } }, icon('refresh'), '重试'))))
            : h('div', { className: 'tk-body' },
          h('div', { className: 'tk-work' },
            room && (people || tab==='overview') ? h(React.Fragment, null,
              (room.bots || []).length > 4 ? h('div', { className: 'tk2-membersTools' },
                (room.bots || []).length > 8 ? h('div', { className: 'tk2-field' },
                  icon('search'),
                  h('input', {
                    value: memberQ, placeholder: '筛选成员', 'aria-label': '筛选成员',
                    onChange: (e) => setMemberQ(e.target.value),
                  }),
                  memberQ ? h('button', { type: 'button', className: 'tk2-fieldClear', 'aria-label': '清空成员筛选', onClick: () => setMemberQ('') }, icon('close')) : null) : null,
                h('button', {
                  type: 'button', className: 'tk2-memberToggle',
                  'aria-expanded': membersOpen ? 'true' : 'false',
                  onClick: () => setMembersOpen((v) => !v),
                }, icon('users'), membersOpen ? '收起成员' : '展开成员', icon(membersOpen ? 'chevronDown' : 'chevronRight')),
                h('span', { className: 'tk2-targetHint' }, icon('send'), memberQ ? memberList.length + ' / ' + (room.bots || []).length + ' 位' : '点成员可单独发送')) : null,
              h('div', { className: 'tk-members' },
                (membersOpen ? memberList : memberList.slice(0, 4)).map((b) => {
                  const soloBot = room.standalone === true
                  const isLead = !soloBot && b.name === room.lead
                  const hp = roomHealth.find((x) => x.name === b.name)
                  const used = hp ? hp.contextUsed : (Number(b.contextUsed) || 0)
                  const budget = hp ? hp.contextWindow : (Number(b.contextWindow) || 1)
                  const pctUsed = usedPct(used, budget)
                  const last = lastActive.get(b.name)
                  const working = activeBots.has(b.name)
                  const presence = working ? 'work' : (b.agent === 'acp' ? (hp ? 'ok' : '') : 'ok')
                  const brief = String(b.brief || '')
                  // summaryZh is the Chinese one-liner every built-in role now
                  // carries. `brief` is the English executable persona, so the
                  // old Chinese-character test labelled all 135 roles 自定义角色.
                  const zh = String(b.summaryZh || '')
                  const roleText = soloBot
                    ? (zh || brief || '独立 Bot')
                    : (isLead ? (zh || '负责分派与协调')
                      : (zh || (/[\u3400-\u9fff]/.test(brief) ? brief
                        : (b.agent === 'acp' ? acpLabel(b, agents.presets, agents.discovered)
                          : (b.agent === 'cli' ? cliLabel(b, agents.presets, agents.discovered) : '自定义角色')))))
                  return h('div', {
                    key: b.name, className: 'tk-member',
                    'data-target': target === b.name ? 'true' : 'false',
                    'data-working': working ? 'true' : 'false',
                    'data-lead': isLead ? 'true' : undefined,
                  },
                    isLead ? h('span', { className: 'tk2-crown', title: '主 Bot', 'aria-hidden': 'true' }, icon('star')) : null,
                    h('button', {
                      type: 'button', className: 'tk-memberAvatarBtn',
                      title: '设置 ' + labelOf(b.name) + ' 的运行方式、模型与工具', 'aria-label': '设置 ' + labelOf(b.name) + ' 的运行方式、模型与工具',
                      onClick: () => openBotSheet(b),
                    }, h('span', { className: 'tk-memberAvatar', 'data-working':working?'true':undefined, style: avatarStyle(b.name) }, initial(b.name))),
                    h('button', {
                      type: 'button', className: 'tk-memberBodyBtn',
                      title: '发送给 ' + labelOf(b.name) + (last ? ' · 最近活跃 ' + relTime(last, nowTs) : ''),
                      onClick: () => { setTarget(target === b.name ? '' : b.name); if (taRef.current) taRef.current.focus() },
                    },
                      h('span', { className: 'tk-memberName' },
                        h('span', { className: 'tk-memberNameText' }, labelOf(b.name)),
                        b.agent === 'acp' ? h('span', { className: 'tk-memberAcp' }, 'ACP')
                          : (b.agent === 'cli' ? h('span', { className: 'tk-memberAcp' }, 'CLI') : null)),
                      h('span', { className: 'tk2-memberMeta' },
                        h('span', { className: 'tk2-presence ' + presence, title: working ? '正在处理' : (last ? '最近活跃 ' + relTime(last, nowTs) : '暂无活动') }),
                        working ? h('span', { className: 'tk4-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')) : null,
                        h('span', { className: 'tk2-modelBadge', title: agentText(b, agents.presets, agents.discovered, globalModel) },
                          agentText(b, agents.presets, agents.discovered, globalModel))),
                      h('span', { className: 'tk-memberRole' }, (last ? relTime(last, nowTs) + ' · ' : '') + roleText),
                    ),
                    h('span', { className: 'tk-memberGauge', style: { '--used': String(pctUsed) }, title: '上下文预算 ' + fmtTokens(used) + ' / ' + fmtTokens(budget) + '（' + pctUsed + '%）' },
                      h('span', { title: '上下文已用 ' + fmtTokens(used) + ' / ' + fmtTokens(budget) + '（' + pctUsed + '%）' }, fmtTokens(used))),
                    !soloBot && b.name === room.lead && labelOf(b.name) !== '主 Bot' ? h('span', { className: 'tk-memberLead' }, '主 Bot') : null,
                    h('span', { className: 'tk2-memberQuick' },
                      h('button', { type: 'button', title: '发送给 ' + labelOf(b.name), 'aria-label': '发送给 ' + labelOf(b.name), onClick: (e) => { e.stopPropagation(); setTarget(b.name); if (taRef.current) taRef.current.focus() } }, icon('send')),
                      h('button', { type: 'button', title: '成员设置', 'aria-label': '成员设置', onClick: (e) => { e.stopPropagation(); openBotSheet(b) } }, icon('edit')),
                      h('button', {
                        type: 'button', title: '重置会话', 'aria-label': '重置会话',
                        onClick: async (e) => {
                          e.stopPropagation()
                          if (!window.confirm('重置 ' + labelOf(b.name) + ' 的会话？下一轮会重新开始，历史仍保留在记录里。')) return
                          try {
                            const r = await postJSON(API + '/bot', { room: room.name, bot: b.name, reset: true })
                            if (!r.ok) { toast(r.error || '重置失败', 'err'); return }
                            await refresh()
                            toast('已重置 ' + labelOf(b.name) + ' 的会话')
                          } catch (err) { toast(err.message, 'err') }
                        },
                      }, icon('refresh'))),
                  )
                }),
                !membersOpen && memberList.length > 4
                  ? h('button', { type: 'button', className: 'tk2-toolBtn', onClick: () => setMembersOpen(true) }, icon('plus'), '+ ' + (memberList.length - 4) + ' 位成员')
                  : null,
              )) : null,

            room && editingRoom ? h('div', { className: 'tk-roomEdit' },
              h('div', { className: 'tk-roomEditGrid' },
                h('label', { className: 'tk-roomEditField' },
                  h('span', { className: 'tk-label' }, '显示标题'),
                  h('input', {
                    className: 'tk-lineInput', value: roomTitleDraft, maxLength: 80,
                    placeholder: '房间在面板里显示的名字',
                    onChange: (e) => setRoomTitleDraft(e.target.value),
                  })),
                h('label', { className: 'tk-roomEditField' },
                  h('span', { className: 'tk-label' }, '目标 / 用途'),
                  h('input', {
                    className: 'tk-lineInput', value: roomGoalDraft, maxLength: 300,
                    placeholder: '一句话目标，例如：保持生产可用性',
                    onChange: (e) => setRoomGoalDraft(e.target.value),
                  })),
              ),
              h('span', { className: 'tk-label' }, '房间说明'),
              h('textarea', {
                className: 'tk-code', style: { minHeight: 64 }, value: roomDraft,
                placeholder: '一句话说明这个房间的用途、边界与默认流程',
                onChange: (e) => setRoomDraft(e.target.value),
              }),
              h('div', { className: 'tk-row' },
                h('button', { type: 'button', className: 'tk-btn primary', onClick: saveRoom }, icon('check'), '保存'),
                h('button', { type: 'button', className: 'tk-btn', onClick: () => setEditingRoom(false) }, '取消'),
                h('span', { className: 'tk-hint' }, '只改房间信息，不重置成员与会话'),
              ),
            ) : null,

            showImport ? h('div', { className: 'tk-import' },
              h('div', { className: 'tk-importHead' },
                h('div', { className: 'tk-importTabs', role: 'tablist', 'aria-label': '团队来源' },
                  [['create', '新建'], ['templates', '团队模板'], ['bots', 'Bot 库' + (catalog ? ' · ' + catalog.count : '')]].map(([k, label]) => h('button', {
                    key: k, type: 'button', role: 'tab', className: 'tk-importTab',
                    'aria-selected': importTab === k ? 'true' : 'false',
                    onClick: () => setImportTab(k),
                  }, label)),
                ),
                h('button', { type: 'button', className: 'tk-iconBtn', 'aria-label': '收起导入', onClick: () => { setShowImport(false); setErr('') } }, icon('close')),
              ),
              importTab === 'create'
                ? h(React.Fragment, null,
                  h('div', { className: 'tk-createModes', role: 'tablist', 'aria-label': '创建方式' },
                    [['single', '单 Bot', '一个 Bot 的私聊房间'], ['group', '群聊', '多个 Bot 同屋协作'], ['custom', '自定义', '自己写名称与人设']].map(([k, label, hint]) => h('button', {
                      key: k, type: 'button', role: 'tab', className: 'tk-createMode',
                      'aria-selected': createKind === k ? 'true' : 'false', title: hint,
                      onClick: () => switchCreateKind(k),
                    }, label))),
                  createKind === 'custom'
                    ? h('div', { className: 'tk-createCustom' },
                      h('label', { className: 'tk-roomEditField' },
                        h('span', { className: 'tk-label' }, '显示名称'),
                        h('input', {
                          className: 'tk-lineInput', value: customBot.label, maxLength: 24,
                          placeholder: '例如：资料管家',
                          onChange: (e) => setCustomBot((cur) => ({ ...cur, label: e.target.value })),
                        })),
                      h('label', { className: 'tk-roomEditField' },
                        h('span', { className: 'tk-label' }, '内部名（可选，小写字母/数字/-）'),
                        h('input', {
                          className: 'tk-lineInput', value: customBot.name, maxLength: 32,
                          placeholder: '例如：archivist',
                          onChange: (e) => setCustomBot((cur) => ({ ...cur, name: e.target.value })),
                        })),
                      h('label', { className: 'tk-roomEditField' },
                        h('span', { className: 'tk-label' }, '人设 / 工作说明'),
                        h('textarea', {
                          className: 'tk-code', style: { minHeight: 120 }, value: customBot.persona,
                          placeholder: '写清职责、输入、产出、验收和红线；不要写凭据。',
                          onChange: (e) => setCustomBot((cur) => ({ ...cur, persona: e.target.value })),
                        })))
                    : h(React.Fragment, null,
                      h('div', { className: 'tk-botTools' },
                        h('input', {
                          className: 'tk-lineInput', type: 'search', value: botQuery,
                          placeholder: createKind === 'single' ? '搜索一个 Bot' : '搜索群聊成员',
                          'aria-label': '搜索 Bot',
                          onChange: (e) => setBotQuery(e.target.value),
                        }),
                        h('div', { className: 'tk-catChips' },
                          h('button', {
                            type: 'button', className: 'tk-catChip', 'aria-pressed': botCat === '' ? 'true' : 'false',
                            onClick: () => setBotCat(''),
                          }, '全部'),
                          ((catalog && catalog.categories) || []).map((c) => h('button', {
                            key: c.id, type: 'button', className: 'tk-catChip',
                            'aria-pressed': botCat === c.id ? 'true' : 'false',
                            onClick: () => setBotCat(botCat === c.id ? '' : c.id),
                          }, c.label)),
                        ),
                      ),
                      !catalog
                        ? h('div', { className: 'tk-cardHint' }, '正在载入 Bot 库…')
                        : h('div', { className: 'tk-botList' },
                          visibleBots.map((b) => {
                            const idx = pickedBots.findIndex((x) => x.name === b.name)
                            return h('button', {
                              key: b.name, type: 'button', className: 'tk-botCard',
                              'aria-pressed': idx >= 0 ? 'true' : 'false',
                              title: idx >= 0 ? '已选，点击取消' : '选择 ' + b.label,
                              onClick: () => toggleBot(b),
                            },
                              h('span', { className: 'tk-botCheck', 'aria-hidden': 'true' }, idx >= 0 ? (createKind === 'single' ? '✓' : String(idx + 1)) : '+'),
                              h('span', { className: 'tk-botMain' },
                                h('span', { className: 'tk-botName' }, b.label),
                                h('span', { className: 'tk-botPersona' }, b.brief || b.persona),
                              ),
                              h('span', { className: 'tk-botCat' }, b.categoryLabel),
                            )
                          }),
                          visibleBots.length === 0 ? h('div', { className: 'tk-cardHint', style: { gridColumn: '1 / -1' } }, '没有匹配的 Bot，换个关键词或分类。') : null,
                        ),
                      createKind === 'group'
                        ? h('label', { className: 'tk-checkRow' },
                          h('input', {
                            type: 'checkbox', checked: withMain,
                            onChange: (e) => setWithMain(e.target.checked),
                          }),
                          h('span', null, '加入主 Bot（协调与分派；不加也可以）'))
                        : null),
                  h('div', { className: 'tk-createPolicy' },
                    h('label', { className: 'tk-roomEditField' },
                      h('span', { className: 'tk-label' }, '没有 @ 时谁回复'),
                      h('select', {
                        className: 'tk-select', value: responderDraft,
                        onChange: (e) => setResponderDraft(e.target.value),
                      },
                        h('option', { value: 'auto' }, '智能路由 · 自动选一个'),
                        h('option', { value: 'lead' }, '只给主 Bot'),
                        h('option', { value: 'mentions' }, '只回复被 @ 的成员'),
                        h('option', { value: 'everyone' }, '全员回复')),
                      h('span', { className: 'tk-hint' }, '显式 @ 始终优先；@everyone 会让全员回答。')),
                    h('label', { className: 'tk-roomEditField' },
                      h('span', { className: 'tk-label' }, 'Bot 互相 @ 接力'),
                      h('input', {
                        className: 'tk-lineInput', type: 'number', min: 0, max: 6, value: relayDraft,
                        onChange: (e) => setRelayDraft(Math.max(0, Math.min(6, Number(e.target.value) || 0))),
                      }),
                      h('span', { className: 'tk-hint' }, '0 = 关闭；建议 2–4 跳，超过自动停止。')),
                  ),
                  h('div', { className: 'tk-botBar' },
                    h('span', { className: 'tk-botCount' },
                      createKind === 'custom'
                        ? (customBot.label ? '自定义 · ' + customBot.label : '未填写自定义 Bot')
                        : pickedBots.length
                          ? '已选 ' + pickedBots.length + ' 个' + (createKind === 'group' && withMain ? ' + 主 Bot' : '')
                          : (createKind === 'single' ? '选择 1 个 Bot' : '选择至少 2 个成员')),
                    h('input', {
                      className: 'tk-lineInput', value: roomName,
                      placeholder: '房间名（可选，小写字母/数字/-）',
                      'aria-label': '房间名', onChange: (e) => setRoomName(e.target.value),
                    }),
                    h('button', {
                      type: 'button', className: 'tk-btn primary',
                      disabled: creatingRoom || (createKind === 'custom'
                        ? !customBot.label.trim() || !customBot.persona.trim()
                        : !pickedBots.length),
                      onClick: createRoomNow,
                    }, creatingRoom ? h('span', { className: 'tk-spin' }) : icon('check'),
                      creatingRoom ? '创建中' : (createKind === 'single' ? '创建单 Bot 房间' : createKind === 'group' ? '创建群聊' : '创建自定义 Bot')),
                    createKind !== 'custom' && pickedBots.length ? h('button', {
                      type: 'button', className: 'tk-btn', onClick: generateFromPicked,
                    }, '生成模板') : null,
                  ),
                  createKind !== 'custom' && pickedBots.length ? h('div', { className: 'tk-picked' },
                    createKind === 'group' && withMain ? h('div', { className: 'tk-pickedRow tk-pickedMain' },
                      h('span', { className: 'tk-pickedAvatar', style: avatarStyle(mainBot.name) }, orb('core',0)),
                      h('span', { className: 'tk-pickedName' }, '主 Bot'),
                      h(ModelFields, {
                        models, compact: true, listKey: 'create-' + mainBot.name,
                        provider: (botModels[mainBot.name] || {}).provider || globalModel.provider,
                        model: (botModels[mainBot.name] || {}).model || globalModel.model,
                        onChange: (next) => setBotModels((cur) => ({ ...cur, [mainBot.name]: next })),
                      })) : null,
                    pickedBots.map((b) => h('div', { className: 'tk-pickedRow', key: b.name },
                      h('span', { className: 'tk-pickedAvatar', style: avatarStyle(b.name) }, initial(b.name)),
                      h('span', { className: 'tk-pickedName' }, b.label),
                      h(ModelFields, {
                        models, compact: true, listKey: 'create-' + b.name,
                        provider: (botModels[b.name] || {}).provider || globalModel.provider,
                        model: (botModels[b.name] || {}).model || globalModel.model,
                        onChange: (next) => setBotModels((cur) => ({ ...cur, [b.name]: next })),
                      }))),
                  ) : null,
                )
                : importTab === 'bots'
                ? h(React.Fragment, null,
                  h('div', { className: 'tk-botTools' },
                    h('input', {
                      className: 'tk-lineInput', type: 'search', value: botQuery,
                      placeholder: '搜索角色或职责，例如 检索 / 发布 / 财务',
                      'aria-label': '搜索 Bot',
                      onChange: (e) => setBotQuery(e.target.value),
                    }),
                    h('div', { className: 'tk-catChips' },
                      h('button', {
                        type: 'button', className: 'tk-catChip', 'aria-pressed': botCat === '' ? 'true' : 'false',
                        onClick: () => setBotCat(''),
                      }, '全部'),
                      ((catalog && catalog.categories) || []).map((c) => h('button', {
                        key: c.id, type: 'button', className: 'tk-catChip',
                        'aria-pressed': botCat === c.id ? 'true' : 'false',
                        onClick: () => setBotCat(botCat === c.id ? '' : c.id),
                      }, c.label)),
                    ),
                  ),
                  !catalog
                    ? h('div', { className: 'tk-cardHint' }, '正在载入 Bot 库…')
                    : h('div', { className: 'tk-botList' },
                      visibleBots.map((b) => {
                        const idx = pickedBots.findIndex((x) => x.name === b.name)
                        return h('button', {
                          key: b.name, type: 'button', className: 'tk-botCard',
                          'aria-pressed': idx >= 0 ? 'true' : 'false',
                          title: idx >= 0 ? '已选，点击取消' : '选择 ' + b.label,
                          onClick: () => toggleBot(b),
                        },
                          h('span', { className: 'tk-botCheck', 'aria-hidden': 'true' }, idx >= 0 ? String(idx + 1) : '+'),
                          h('span', { className: 'tk-botMain' },
                            h('span', { className: 'tk-botName' }, b.label),
                            h('span', { className: 'tk-botPersona' }, b.brief || b.persona),
                          ),
                          h('span', { className: 'tk-botCat' }, b.categoryLabel),
                        )
                      }),
                      visibleBots.length === 0 ? h('div', { className: 'tk-cardHint', style: { gridColumn: '1 / -1' } }, '没有匹配的 Bot，换个关键词或分类。') : null,
                    ),
                  h('div', { className: 'tk-mainBotNote' },
                    h('span', { className: 'tk-mainBotAvatar', style: avatarStyle((catalog && catalog.mainBot ? catalog.mainBot.name : FALLBACK_MAIN_BOT.name)) }, orb('core',0)),
                    h('span', null, h('strong', null, '自动带 1 个主 Bot'), '：负责分派、协调，也能用 member-add 自己加成员；不需要你手动选。')),
                  h('div', { className: 'tk-botBar' },
                    h('span', { className: 'tk-botCount' + (pickedBots.length + 1 > ROOM_BOT_WARN ? ' over' : '') },
                      pickedBots.length
                        ? h(React.Fragment, null, '已选 ', h('strong', null, pickedBots.length + ' 个角色'), ' + 主 Bot · 共 ', h('strong', null, (pickedBots.length + 1) + '/' + MAX_ROOM_BOTS))
                        : h(React.Fragment, null, '已选 0 个角色 · 房间会自动带主 Bot')),
                    h('input', {
                      className: 'tk-lineInput', value: roomName, placeholder: '房间名（小写字母/数字/-）',
                      'aria-label': '房间名', onChange: (e) => setRoomName(e.target.value),
                    }),
                    pickedBots.length ? h('button', {
                      type: 'button', className: 'tk-btn',
                      onClick: () => { setPickedBots([]); setBotModels({}) },
                    }, '清空') : null,
                    h('button', {
                      type: 'button', className: 'tk-btn primary', disabled: !pickedBots.length,
                      onClick: generateFromPicked,
                    }, icon('check'), '生成模板'),
                  ),
                  pickedBots.length ? h('div', { className: 'tk-picked' },
                    h('div', { className: 'tk-pickedRow tk-pickedMain' },
                      h('span', { className: 'tk-pickedAvatar', style: avatarStyle(mainBot.name) }, orb('core',0)),
                      h('span', { className: 'tk-pickedName' }, '主 Bot（自动）'),
                      h(ModelFields, {
                        models, compact: true, listKey: 'pick-' + mainBot.name,
                        provider: (botModels[mainBot.name] || {}).provider || globalModel.provider,
                        model: (botModels[mainBot.name] || {}).model || globalModel.model,
                        onChange: (next) => setBotModels((cur) => ({ ...cur, [mainBot.name]: next })),
                      })),
                    pickedBots.map((b) => h('div', { className: 'tk-pickedRow', key: b.name },
                      h('span', { className: 'tk-pickedAvatar', style: avatarStyle(b.name) }, initial(b.name)),
                      h('span', { className: 'tk-pickedName' }, b.label),
                      h(ModelFields, {
                        models, compact: true, listKey: 'pick-' + b.name,
                        provider: (botModels[b.name] || {}).provider || globalModel.provider,
                        model: (botModels[b.name] || {}).model || globalModel.model,
                        onChange: (next) => setBotModels((cur) => ({ ...cur, [b.name]: next })),
                      }))),
                  ) : null,
                  h('span', { className: 'tk-hint' }, '建议 3–8 个角色；上限 ' + MAX_ROOM_BOTS + '（含主 Bot）。每个角色可在生成前单独选模型，建好后点头像也能改。'),
                )
                : h(React.Fragment, null,
                  h('div', { className: 'tk-tplGallery' },
                    TEMPLATES.map((t) => h('button', {
                      key: t.id, type: 'button', className: 'tk-tplCard',
                      'aria-pressed': tpl === t.text ? 'true' : 'false',
                      title: '点击填入编辑器',
                      onClick: () => setTpl(t.text),
                    },
                      h('span', { className: 'tk-tplName' }, t.name),
                      h('span', { className: 'tk-tplSub' }, t.sub),
                    )),
                  ),
                  h('textarea', {
                    className: 'tk-code', value: tpl, spellCheck: false,
                    placeholder: '---\nname: ops\nlead: chief\nbots:\n  - name: chief\n    persona: 协调工作并给出简洁答复\n  - name: scout\n    persona: 检索事实并给出简洁报告\n---\n房间说明写在正文里。',
                    onChange: (e) => setTpl(e.target.value),
                  }),
                  preview ? h('div', { className: 'tk-preview' },
                    preview.ok && preview.valid
                      ? h(React.Fragment, null,
                        h('span', { className: 'tk-label' }, '预览 · ' + (preview.room.title || preview.room.name)),
                        h('span', null, '主 Bot' + (labelIn(preview.room, preview.room.lead) && labelIn(preview.room, preview.room.lead) !== '主 Bot' ? ' · ' + labelIn(preview.room, preview.room.lead) : '') + ' · ' + preview.room.bots.length + ' 位成员' +
                          (preview.room.routines ? ' · ' + preview.room.routines + ' 条例程' : '')),
                        h('span', { className: 'tk-tplSub' }, preview.room.bots.map((b) => (b.label || b.name) + (b.model ? '（' + (b.provider ? b.provider + '/' : '') + b.model + '）' : '')).join(' / ')),
                      )
                      : h('span', { className: 'tk-previewErr' }, '模板有问题：' + (preview.error || '无法解析')),
                  ) : null,
                  h('div', { className: 'tk-row' },
                    h('button', { type: 'button', className: 'tk-btn primary', disabled: busyImport || !tpl.trim(), onClick: doImport },
                      busyImport ? h('span', { className: 'tk-spin' }) : icon('check'), busyImport ? '安装中' : '安装'),
                    h('button', { type: 'button', className: 'tk-btn', onClick: () => { setShowImport(false); setErr('') } }, '取消'),
                    h('span', { className: 'tk-hint' }, '模板只放人设与分工，不放任何凭据'),
                  ),
                ),
            ) : null,

            err ? h('div', { className: 'tk-alert', role: 'alert' },
              icon('alert'),
              h('span', { className: 'tk-alertText' }, err),
              h('button', { type: 'button', className: 'tk-alertClose', 'aria-label': '关闭提示', onClick: () => setErr('') }, icon('close')),
            ) : null,

            !room
              ? h('div', { className: 'tk-empty' },
                h('span', { className: 'tk-emptyOrb' }, icon('users')),
                h('span', { className: 'tk-emptyTitle' }, '选择一个房间'),
                h('span', { className: 'tk-emptyHint' }, '左侧列出已安装的团队；没有房间时先导入一份模板。'),
              )
              : (tab === 'feed' || tab === 'overview')
                ? h('div', { className: 'tk-feed tk4-roomSwap' + (contextOpen ? '' : ' is-contextHidden'), key: sel },
                  h('div', { className: 'tk-feedMain' },
                  pins.length ? h('div', { className: 'tk2-pinBar', role: 'list', 'aria-label': '已图钉消息' },
                    pins.slice(0, 6).map((p) => h('span', {
                      key: p.key, className: 'tk2-pinChip', role: 'button', tabIndex: 0, title: '定位：' + p.text,
                      onClick: () => jumpToPin(p),
                      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jumpToPin(p) } },
                    },
                      icon('pin'),
                      h('b', null, p.who || p.bot || '消息'),
                      h('span', null, quoteSnippet(p.text, 54)),
                      h('button', {
                        type: 'button', className: 'tk2-fieldClear', title: '取消图钉', 'aria-label': '取消图钉',
                        onClick: (e) => { e.stopPropagation(); pinEntry(p) },
                      }, icon('close')))),
                    pins.length > 6 ? h('span', { className: 'tk2-badge' }, '+' + (pins.length - 6)) : null,
                  ) : null,
                  showSearch||q ? h('div',{className:'tk-convoBar'},renderSearchTools(searchRef,'is-feed'),
                    h('button',{className:'air-ic',type:'button',title:'关闭搜索','aria-label':'关闭搜索',onClick:()=>{setShowSearch(false);setQ('')}},lineIcon('close'))):null,
                  h(Conversation, {
                    entries: shown, total: entries.length, q,
                    onTopic:id=>setTopic(v=>v===id?'':id),
                    onOpenJob:async job=>{
                      const current=rooms.find(x=>x.name===job.target&&x.id===job.roomId)
                      if(!current){
                        try{
                          const r=await getJSON(API+(job.kind==='solo'?'/standalone':'/rooms'))
                          if(!(r.bots||r.rooms||[]).some(x=>x.name===job.target&&x.id===job.roomId))return toast('这个任务已被移除，原回报仍保留在这里','err')
                          await refresh()
                        }catch(e){return toast('读取任务失败，请重试','err')}
                      }
                      setTopic('');setTarget('');setSel(job.target);setTab('feed');void refresh()
                    },
                    onAmendJob:job=>{
                      setAmend(job);setDispatchMode('auto');setRedirect(null);setReplyTo(null);setTarget('')
                      taRef.current?.focus()
                    },
                    onResumeJob:async job=>{
                      try{
                        const r=await postJSON(API+'/delegation/resume',{workId:job.workId,roomId:job.roomId})
                        if(!r.ok)toast(r.error,'err')
                        if(selRef.current==='supervisor')await loadEvents('supervisor')
                      }catch(e){toast(e.message,'err')}
                    },
                    onStopJob:async job=>{
                      try{
                        const r=await postJSON(API+'/delegation/stop',{workId:job.workId,roomId:job.roomId})
                        if(!r.ok)toast(r.error,'err')
                        if(selRef.current==='supervisor')await loadEvents('supervisor')
                      }catch(e){toast(e.message,'err')}
                    },
                    roomKey: sel, room, teamCount:rooms.filter(r=>!r.super&&!r.standalone).length,
                    scrollRef: convoRef,
                    hasMore, loadingOlder, onLoadEarlier: loadEarlier,
                    now: nowTs,
                    labelOf,
                    pending: pending || null,
                    work,
                    events,
                    scrollPct,
                    timeMode,
                    loading: eventsLoading,
                    jump: !atBottom && !q,
                    unread,
                    onResend: resend,
                    onEdit: startEdit,
                    onReply: startReply,
                    onPin: pinEntry,
                    onTask: room.standalone === true ? null : taskFromEntry,
                    onHandoff: room.standalone === true ? null : handoffEntry,
                    onLink: linkEntry,
                    onApproval: decideApproval,
                    onFindText: (text) => {
                      setJumpText('')
                      requestAnimationFrame(() => setJumpText(text))
                    },
                    onStart: (prompt,mode) => {
                      if(mode==='review')pickReview()
                      setMsg(curr=>curr?curr+'\n'+prompt:prompt)
                      requestAnimationFrame(()=>taRef.current?.focus())
                    },
                    pins, reactions, onReact: reactTo,
                    focusKey, jumpText, onJumpUsed: () => setJumpText(''), failedKeys,
                    onJump: () => {
                      const el = convoRef.current
                      if (el) el.scrollTop = el.scrollHeight
                      stickRef.current = true
                      setUnread(0)
                      setAtBottom(true)
                      if (taRef.current) taRef.current.focus()
                    },
                    onScroll: (e) => {
                      const el = e.currentTarget
                      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 60
                      const span = Math.max(1, el.scrollHeight - el.clientHeight)
                      setScrollPct(Math.max(0, Math.min(1, el.scrollTop / span)))
                      stickRef.current = near
                      setAtBottom(near)
                      if (near) setUnread(0)
                    },
                  }),
                  h('div', { className: 'tk-composer' },
                    h('div', { className: 'tk-composerCard' },
                      room.super&&amend?h('div',{className:'ws-notice'},lineIcon('conversation',16),
                        h('span',null,'补充给「'+amend.title+'」 · 保留原任务进度'),
                        h('button',{type:'button',onClick:()=>setAmend(null),'aria-label':'取消补充'},lineIcon('close',16))):null,
                      redirect?h('div',{className:'bt-recipient'},'停止并改派给 '+labelOf(redirect.bot)+' ',h('button',{type:'button',className:'bt-inline',onClick:()=>setRedirect(null)},'取消改派')):null,
                      target==='__review__'?h('div',{className:'ws-notice'},lineIcon('sparkle',16),h('span',null,(room.bots.length-1)+' 位成员分别分析，'+labelOf(room.lead)+' 汇总。仅本次发送生效。'),h('button',{type:'button',onClick:()=>setTarget(''),'aria-label':'取消会审'},lineIcon('close',16))):
                      replyTo || target || mentionedBot(room.bots,msg) ? h('div',{className:'bt-recipient'},'收件人 · ',(()=>{const to=mentionedBot(room.bots,msg)||target||(replyTo&&!replyTo.quoteOnly&&replyTo.bot);return to==='__all__'?'全员':to?to.split(',').map(labelOf).join('、'):'按房间规则'})()):null,
                      h('div', {
                        className: 'tk2-resizeHandle', title: '拖动调高输入框，双击复位', 'aria-hidden': 'true',
                        onMouseDown: startComposerResize,
                        onDoubleClick: () => { setComposerMin(52); if (taRef.current) { taRef.current.style.height = '52px'; taRef.current.focus() } },
                      }),
                      slashItems.length ? h('div', { className: 'tk2-slashMenu', role: 'listbox', 'aria-label': '斜杠命令' },
                        slashItems.map((c, i) => h('button', {
                          key: c.id, type: 'button', role: 'option', className: 'tk2-slashItem',
                          'data-active': i === Math.min(slashIndex, slashItems.length - 1) ? 'true' : 'false',
                          onMouseDown: (e) => e.preventDefault(),
                          onMouseEnter: () => setSlashIndex(i),
                          onClick: () => runSlash(c, ''),
                        }, icon('terminal'), h('code', null, c.cmd), h('span', null, c.label), h('span', null, c.hint)))) : null,
                      target && target!=='__review__' ? h('div', { className: 'tk2-targetRibbon' },
                        h('span', null, target === '__all__' ? '全局' : ('发送给 ' + labelOf(target))),
                        h('button', { type: 'button', onClick: () => setTarget('') }, '改回自动路由')) : null,
                      editing ? h('div', { className: 'tk4-editRibbon' },
                        icon('edit'),
                        h('span', null, '正在编辑并重发 · 原消息保留'),
                        h('button', { type: 'button', onClick: cancelEdit }, '取消')) : null,
                      mention && mentionCandidates.length ? h('div', { className: 'tk-mentionPop', role: 'listbox', 'aria-label': '选择成员或文件' },
                        mentionCandidates.map((b, i) => h('button', {
                          key: (b.file ? 'f:' : 'b:') + String(b.path || b.name),
                          type: 'button', role: 'option', className: 'tk-mentionItem',
                          'aria-selected': i === mentionIndex ? 'true' : 'false',
                          onMouseDown: (e) => e.preventDefault(),
                          onMouseEnter: () => setMentionIndex(i),
                          onClick: () => pickMention(b),
                        },
                          b.file
                            ? h(React.Fragment, null,
                              h('span', { className: 'tk-avatarSm tk2-mentionFile', 'aria-hidden': 'true' }, icon('file')),
                              h('span', { className: 'tk-mentionName' }, b.path))
                            : h(React.Fragment, null,
                              h('span', { className: 'tk-avatarSm', style: avatarStyle(b.name) }, initial(b.name)),
                              h('span', { className: 'tk-mentionName' }, b.label || b.name),
                              h('span', { className: 'tk-mentionSlug' }, b.name)),
                        ))) : null,
                      replyTo ? h('div', { className: 'tk-replyStrip' },
                        h('span', { className: 'tk-replyBar', 'aria-hidden': 'true' }),
                        h('div', { className: 'tk-replyMain' },
                          h('span', { className: 'tk-replyWho' }, (replyTo.quoteOnly?'引用 ':'回复 ') + (replyTo.who || '消息')),
                          h('span', { className: 'tk-replyText' }, quoteSnippet(replyTo.text, 90))),
                        replyTo.bot?h('button',{type:'button',className:'bt-action',onClick:()=>setReplyTo({...replyTo,quoteOnly:!replyTo.quoteOnly})},replyTo.quoteOnly?'定向回复':'仅引用'):null,
                        h('button', {
                          type: 'button', className: 'tk-iconBtn', 'aria-label': '取消回复', title: '取消回复',
                          onClick: () => setReplyTo(null),
                        }, icon('close')),
                      ) : null,
                      attachments.length ? h('div', { className: 'tk2-attachStrip', role: 'list', 'aria-label': '待发送附件' },
                        attachments.map((a) => h('div', { className: 'tk2-attachChip', key: a.id, role: 'listitem' },
                          a.preview
                            ? h('img', { className: 'tk2-attachThumb', src: a.preview, alt: a.name })
                            : h('span', { className: 'tk2-attachIcon', 'aria-hidden': 'true' }, icon('file')),
                          h('span', { className: 'tk2-attachName', title: a.name }, a.name),
                          h('span', { className: 'tk2-attachSize' }, a.bytes >= 1048576
                            ? (a.bytes / 1048576).toFixed(1) + ' MB'
                            : Math.max(1, Math.round(a.bytes / 1024)) + ' KB'),
                          h('button', {
                            type: 'button', className: 'tk2-attachDrop', title: '移除附件', 'aria-label': '移除 ' + a.name,
                            onClick: () => removeAttachment(a.id),
                          }, icon('close'))))) : null,
                      h('textarea', {
                        ref: taRef, className: 'tk-composerInput', value: msg, rows: touchInput ? 1 : 2,
                        placeholder: room.super&&amend?'补充或修改这项任务的要求…':room.super ? (dispatchMode==='chat'?'和总 Bot 聊聊，或询问各团队进度…':'描述任务，或告诉总 Bot 需要改什么…') : room.standalone === true
                          ? '给 ' + labelOf(((room.bots || [])[0] || {}).name || '') + ' 发消息…'
                          : '发消息，@ 选择成员',
                        'aria-label': '消息',
                        onChange: onMsgInput,
                        onClick: syncMention,
                        onBlur: () => setTimeout(() => setMention(null), 120),
                        onKeyUp: (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) syncMention() },
                        onKeyDown: (e) => {
                          if (e.nativeEvent.isComposing || e.keyCode===229) return
                          if (slashItems.length) {
                            if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex((i) => (i + 1) % slashItems.length); return }
                            if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex((i) => (i - 1 + slashItems.length) % slashItems.length); return }
                            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); runSlash(slashItems[Math.min(slashIndex, slashItems.length - 1)], ''); return }
                            if (e.key === 'Escape') { e.preventDefault(); setMsg(''); return }
                          }
                          if (mention && mentionCandidates.length) {
                            if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIndex((i) => (i + 1) % mentionCandidates.length); return }
                            if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length); return }
                            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(mentionCandidates[Math.min(mentionIndex, mentionCandidates.length - 1)]); return }
                            if (e.key === 'Escape') { e.preventDefault(); setMention(null); return }
                          }
                          if (replyTo && e.key === 'Escape') { e.preventDefault(); setReplyTo(null); return }
                          // The send key is a preference; Enter completing an
                          // IME composition must never send (isComposing above).
                          if (sendKey === 'mod') {
                            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); doSend() }
                            return
                          }
                          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); doSend(); return }
                          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend() }
                        },
                        onPaste: (e) => {
                          // A screenshot pasted from the clipboard arrives as a
                          // file item, not text; a text paste keeps its normal
                          // path through onChange.
                          const items = e.clipboardData && e.clipboardData.items
                          if (!items) return
                          const files = []
                          for (const item of items) {
                            if (item.kind !== 'file') continue
                            const file = item.getAsFile()
                            if (file) files.push(file)
                          }
                          if (!files.length) return
                          e.preventDefault()
                          addAttachments(files)
                        },
                        onDragOver: (e) => { e.preventDefault() },
                        onDrop: (e) => {
                          const files = e.dataTransfer && e.dataTransfer.files
                          if (!files || !files.length) return
                          e.preventDefault()
                          addAttachments(files)
                        },
                      }),
                      h('div', { className: 'tk-composerBar' },
                        room.super ? h(DispatchChoice,{value:dispatchMode,onChange:setDispatchMode,disabled:sending||!!amend}) :
                        room.standalone === true && (room.bots || [])[0]
                          ? h('div', {
                            className: 'tk-targetBtn tk-targetStatic',
                            'aria-label': '发送对象：' + labelOf(room.bots[0].name),
                          },
                            h('span', { className: 'tk-avatarSm', style: avatarStyle(room.bots[0].name) }, initial(room.bots[0].name)),
                            h('span', null, labelOf(room.bots[0].name)))
                          : h(TargetPicker, {
                            bots: room.bots || [], lead: room.lead,
                            value: target, onChange: v=>v==='__review__'?pickReview():setTarget(v), disabled: sending, labelOf, canReview:reviewEligible(room),
                          }),
                        !(room.super&&(dispatchMode==='chat'||amend))?h(ExecutionChoice,{room,disabled:sending||savingAccess,onChange:async execution=>{
                          setSavingAccess(true)
                          try{
                            const r=await postJSON(API+'/execution',{room:room.name,roomId:room.id,execution})
                            if(!r.ok)throw Error(r.error)
                            setRooms(rows=>rows.map(x=>x.id===room.id?{...x,execution,botDefault:undefined}:x))
                            toast(execution==='full'?'下一任务可访问工作区外的文件和网络':execution==='sandbox'?'下一任务使用沙箱':'下一任务按房间和派工设置执行')
                          }catch(e){toast(e.message,'err')}finally{setSavingAccess(false)}
                        }}):null,
                        room.super && !(dispatchMode==='chat'||amend) ? h(WorkspaceChoice,{disabled:sending,rev:workspaceRev}) : null,
                        msg.length ? h('span', {
                          className: 'tk2-charRing' + (msg.length > MESSAGE_MAX ? ' over' : ''),
                          style: { '--pct': String(Math.min(100, Math.round((msg.length / MESSAGE_MAX) * 100))) },
                          title: msg.length + ' / ' + MESSAGE_MAX + ' 字',
                        }, h('span', null, Math.min(99, Math.round((msg.length / MESSAGE_MAX) * 100)) + '%')) : null,
                        h('button', {
                          type: 'button', className: 'tk4-micBtn', title: '添加图片或文件', 'aria-label': '添加图片或文件',
                          onClick: () => { if (fileRef.current) fileRef.current.click() },
                        }, lineIcon('paperclip',20)),
                        h('input', {
                          ref: fileRef, type: 'file', multiple: true, style: { display: 'none' },
                          onChange: (e) => {
                            addAttachments(e.target.files)
                            // Reset so picking the same file twice still fires.
                            try { e.target.value = '' } catch { /* read-only in some browsers */ }
                          },
                        }),
                        voiceSupported ? h('button', {
                          type: 'button', className: 'tk4-micBtn' + (voiceOn ? ' is-on' : ''),
                          title: voiceOn ? '停止语音输入' : '语音输入（浏览器语音识别）',
                          'aria-label': voiceOn ? '停止语音输入' : '语音输入', 'aria-pressed': voiceOn ? 'true' : 'false',
                          onClick: toggleVoice,
                        }, voiceOn?icon('pause'):lineIcon('mic',20)) : null,
                        h('button', {
                          type: 'button',
                          className: 'tk-send' + (sending ? ' is-sending' : '') + (sendDone ? ' is-done' : '')
                            + (msg.trim() && !sending ? ' is-charging' : ''),
                          style: { '--charge': String(Math.min(100, Math.round(msg.trim().length / 500 * 100))) },
                          disabled: sending || (!msg.trim() && !attachments.length) || msg.length > MESSAGE_MAX, onClick: doSend,
                          'aria-label': sending ? '发送中' : '发送', title: sending ? '发送中' : '发送',
                        }, sendDone ? h('span', { className: 'tkx-ripple', 'aria-hidden': 'true' }) : null,
                          sending ? h('span', { className: 'tk-spin' }) : sendDone?icon('check'):lineIcon('arrow',20)),
                      ),
                    ),
                  ),
                  ),
                  tab==='feed'&&showRail&&!zenMode&&!room.standalone&&!superRoom?h(WorkRail,{
                    key:room.name,room,work,active:activeBots,updated:lastActive,now:nowTs,tasks,
                    inspect:name=>openBotSheet(room.bots.find(b=>b.name===name)),
                    select:name=>{setTarget(name);setRedirect(null);taRef.current?.focus()},
                    board:()=>setTab('tasks'),log:()=>openStudio('log'),review:pickReview,
                    close:()=>changeRail(false),add:openMemberSheet
                  }):null,
                  (room && tab === 'overview') ? h('aside', { className: 'tk-context', 'aria-label': '房间概览' },
                    h('div', { className: 'tk-contextTools' }, renderSearchTools(ctxSearchRef, 'is-context')),
                    h('div', {
                      className: 'tk-contextScroll', ref: ctxScrollRef,
                      onScroll: (e) => {
                        const v = e.currentTarget.scrollTop
                        clearTimeout(ctxSaveTimer.current)
                        ctxSaveTimer.current = setTimeout(() => {
                          try { localStorage.setItem('teamkit:ctxScroll:' + sel, String(v)) } catch { /* private mode */ }
                        }, 250)
                      },
                    }, superRoom
                      ? h(SuperOverview, {
                        room, labelOf, now: nowTs, toast,
                        onSelect: (name) => { setSel(name); setTarget('') },
                        onOpenArtifact: (artRoom, botName, path, root) => { if (artRoom) setArtifact({ path, root, owner: artRoom, bot: botName }) },
                      })
                      : h(React.Fragment, null,
                    h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('users')),
                        h('div', { className: 'tk-cardTitle' }, '房间'),
                        h('span', { className: 'tk2-badge ' + (activeBots.size ? 'live' : 'ok') }, activeBots.size ? activeBots.size + ' 在跑' : '空闲')),
                      h('div', { className: 'tk-kv' },
                        h('span', { className: 'tk-kvKey' }, room.standalone ? '成员' : '主 Bot'),
                        h('span', { className: 'tk-kvVal' }, labelOf(room.lead) === '主 Bot' ? room.lead : labelOf(room.lead))),
                      h('div', { className: 'tk-kv' },
                        h('span', { className: 'tk-kvKey' }, '成员'),
                        h('span', { className: 'tk-kvVal' }, (room.bots || []).length + ' 位 · ' + roomAcp + ' ACP · ' + roomCli + ' CLI')),
                      h('div', { className: 'tk-kv' },
                        h('span', { className: 'tk-kvKey' }, '会话'),
                        h('span', { className: 'tk-kvVal tk-mono', title: room.sessionId || '', style: { flex: 1 } },
                          room.sessionId || '首次发送时建立'),
                        room.sessionId ? h('button', {
                          type: 'button', className: 'tk-copyBtn', title: '复制会话 ID', 'aria-label': '复制会话 ID',
                          onClick: copySession,
                        }, icon('copy')) : null),
                      h('div', { className: 'tk-kv' },
                        h('span', { className: 'tk-kvKey' }, '投递'),
                        h('span', { className: 'tk-kvVal' }, sendCount + ' 次')),
                      h('div', { className: 'tk2-teamPulse', 'aria-label': '团队脉冲' },
                        (room.bots || []).slice(0, 8).map((b, i) => h(React.Fragment, { key: b.name },
                          i ? h('span', { className: 'tk2-pulseLine', 'aria-hidden': 'true' }) : null,
                          h('span', {
                            className: 'tk2-pulseNode' + (activeBots.has(b.name) ? ' active' : '') + (b.name === room.lead ? ' lead' : ''),
                            style: avatarStyle(b.name), title: labelOf(b.name) + (activeBots.has(b.name) ? ' · 正在工作' : ''),
                          }, initial(b.name)))),
                      ),
                      h('div', { className: 'tk2-rings' },
                        h('div', { className: 'tk2-ringWrap' },
                          h('span', { className: 'tk2-ring', style: { '--pct': String(activePct) } }, h('span', null, activePct + '%')),
                          h('span', { className: 'tk2-ringKey' }, '活跃占比')),
                        h('div', { className: 'tk2-ringWrap', title: '团队构成：原生 ' + nativeCount + ' / ACP ' + roomAcp + ' / CLI ' + roomCli },
                          h('span', { className: 'tk2-ring split', style: { '--native': String(nativePct) } }, h('span', null, String((room.bots || []).length))),
                          h('span', { className: 'tk2-ringKey' }, '团队构成')),
                        h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', gap: 4 } },
                          h('span', { className: 'tk2-badge ok' }, h('span', { className: 'tk-dot ok' }), '原生 ' + nativeCount),
                          h('span', { className: 'tk2-badge live' }, h('span', { className: 'tk-dot queue' }), 'ACP ' + acpTotal),
                          h('span', { className: 'tk2-badge' }, 'CLI ' + cliTotal),
                          h('span', { className: 'tk2-badge' }, '预算 ' + fmtTokens(budgetTotal))),
                      ),
                    ),
                    h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('gauge')),
                        h('div', { className: 'tk-cardTitle' }, '上下文'),
                        h('span', { className: 'tk2-badge' }, fmtTokens(usedTotal) + ' 已用')),
                      (roomHealth.length ? roomHealth : (room.bots || []).map((b) => ({
                        name: b.name, label: b.label || b.name, agent: b.agent || 'native',
                        contextUsed: Number(b.contextUsed) || 0, contextWindow: Number(b.contextWindow) || 1,
                        contextRatio: Math.min(1, (Number(b.contextUsed) || 0) / Math.max(1, Number(b.contextWindow) || 1)),
                      }))).slice(0, 8).map((b) => {
                        const p = Math.round((Number(b.contextRatio) || 0) * 100)
                        return h('div', { className: 'tk2-contextRow', key: b.name, title: fmtTokens(b.contextUsed) + ' / ' + fmtTokens(b.contextWindow) },
                          h('span', { className: 'tk2-contextName' }, b.label || b.name),
                          h('span', { className: 'tk2-contextTrack' },
                            h('span', { className: 'tk2-contextFill' + (p >= 85 ? ' warn' : ''), style: { width: Math.max(2, p) + '%' } })),
                          h('span', { className: 'tk2-contextPct', title: p + '% · ' + fmtTokens(b.contextUsed) + ' / ' + fmtTokens(b.contextWindow) }, fmtTokens(b.contextUsed)))
                      }),
                      health ? h('div', { className: 'tk2-healthGrid', style: { marginTop: 6 } },
                        h('span', { className: 'tk2-healthCell' },
                          h('span', { className: 'tk2-healthVal' }, String(health.acp && health.acp.sessions != null ? health.acp.sessions : 0)),
                          h('span', { className: 'tk2-healthKey' }, 'ACP 会话')),
                        h('span', { className: 'tk2-healthCell' },
                          h('span', { className: 'tk2-healthVal' }, String(health.contextResets || 0)),
                          h('span', { className: 'tk2-healthKey' }, '上下文回收')),
                        h('span', { className: 'tk2-healthCell' },
                          h('span', { className: 'tk2-healthVal' }, health.eventBytes ? fmtTokens(health.eventBytes) : '0'),
                          h('span', { className: 'tk2-healthKey' }, '事件日志')),
                        h('span', { className: 'tk2-healthCell' },
                          h('span', { className: 'tk2-healthVal' }, health.lastEventAt ? relTime(health.lastEventAt, nowTs) : '—'),
                          h('span', { className: 'tk2-healthKey' }, '最近事件'))) : null,
                      contextTrend.length
                        ? h('div', { className: 'tk2-spark', title: '最近 12 次上下文压缩时的占用比例' },
                          h('svg', { className: 'tkx-sparkLine', viewBox: '0 0 100 24', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
                            h('polyline', {
                              points: contextTrend.map((pct, i) => {
                                const x = contextTrend.length === 1 ? 50 : (i / (contextTrend.length - 1)) * 100
                                const y = 22 - Math.max(1, Math.min(22, (Number(pct) || 0) / 100 * 22))
                                return x.toFixed(1) + ',' + y.toFixed(1)
                              }).join(' '),
                            })),
                          contextTrend.map((pct, i) => h('span', {
                            key: i, className: 'tk2-sparkBar' + (pct >= 85 ? ' warn' : ''),
                            style: { height: Math.max(3, Math.round(pct / 100 * 22)) + 'px' },
                            'aria-label': '第 ' + (i + 1) + ' 次压缩 ' + pct + '%',
                          })))
                        : h('div', { className: 'tk2-sparkEmpty' }, '暂无压缩记录'),
                    ),
                    h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('gauge')),
                        h('div', { className: 'tk-cardTitle' }, '成员用量'),
                        h('span', { className: 'tk2-badge', title: '总 token · 缓存命中率' },
                          fmtTokens(roomUsageTotals.total) + ' · 缓存 ' + fmtCacheHit(roomCacheHit))),
                      h(UsageRows, { rows: roomUsageRows, showRoom: false })),
                    h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('folder')),
                        h('div', { className: 'tk-cardTitle' }, '产物文件'),
                        h('span', { className: 'tk2-badge' }, String(roomArtifactCount))),
                      h(ArtifactGroups, {
                        groups: roomArtifactGroups, now: nowTs, toast,
                        onOpen: (artRoom, botName, path, root) => { setArtifact({ path, root, owner: artRoom || room, bot: botName }) },
                      })),
                    !room.standalone ? h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('task')),
                        h('div', { className: 'tk-cardTitle' }, '任务进度'),
                        h('span', { className: 'tk-countPill' }, h(AnimatedNumber, { value: taskTotal }), ' 个')),
                      h('div', { className: 'tk2-taskRing' },
                        h('span', { className: 'tk2-ring', style: { '--pct': String(taskTotal ? Math.round((taskCount.completed / taskTotal) * 100) : 0), '--ringColor': 'var(--dsw-alias-state-success-primary)' } },
                          h('span', null, (taskTotal ? Math.round((taskCount.completed / taskTotal) * 100) : 0) + '%')),
                        h('div', { className: 'tk2-burndown', role: 'img', 'aria-label': '任务剩余趋势' },
                          (burndown.length ? burndown : [taskTotal]).map((n, i) => h('i', {
                            key: i, title: '剩余 ' + n,
                            style: { height: Math.max(3, Math.round((n / Math.max(1, taskTotal)) * 22)) + 'px', opacity: 0.35 + (i / Math.max(1, (burndown.length || 1))) * 0.65 },
                          }))),
                      ),
                      h('div', { className: 'tk-legend' },
                        h('span', { className: 'tk-legendItem' }, h('span', { className: 'tk-dot' }), '待认领 ' + taskCount.pending),
                        h('span', { className: 'tk-legendItem' }, h('span', { className: 'tk-dot queue' }), '进行中 ' + taskCount.in_progress),
                        h('span', { className: 'tk-legendItem' }, h('span', { className: 'tk-dot ok' }), '已完成 ' + taskCount.completed)),
                      hotTasks.length === 0
                        ? h('div', { className: 'tk-cardHint' }, taskTotal === 0 ? '还没有任务' : '全部完成')
                        : hotTasks.map((t) => h('div', { className: 'tk-miniTask', key: t.id },
                          h('span', { className: 'tk-dot ' + (t.status === 'in_progress' ? 'queue' : '') }),
                          h('span', { className: 'tk-miniText', title: t.subject || t.id }, t.subject || t.id),
                        )),
                      h('button', { type: 'button', className: 'tk-linkBtn', onClick: () => setTab('tasks') }, '打开任务板 →'),
                    ) : null,
                    h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('chart')),
                        h('div', { className: 'tk-cardTitle' }, '运行分析'),
                        metrics && metrics.totals ? h('span', { className: 'tk-countPill' }, metrics.totals.runs + ' 次') : null),
                      metricsCardBody,
                      h('button', { type: 'button', className: 'tk-linkBtn', onClick: openRuns }, '查看工作记录 →'),
                    ),
                    routines.length ? h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('calendar')),
                        h('div', { className: 'tk-cardTitle' }, '定时例程'),
                        h('span', { className: 'tk2-badge' }, routines.length + ' 条')),
                      routines.slice(0, 5).map((r) => h('div', { className: 'tk2-routine', key: r.index },
                        h('code', null, r.cron || '—'),
                        h('span', { title: r.prompt }, r.prompt || '未写提示词'),
                        h('time', { title: r.nextRun ? new Date(r.nextRun).toLocaleString() : '' }, r.valid ? nextRunText(r.nextRun) : '无效'))),
                    ) : null,
                    h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('activity')),
                        h('div', { className: 'tk-cardTitle' }, '实时活动'),
                        h('span', { className: 'tk2-badge live' }, h('span', { className: 'tk-dot queue' }), 'live'),
                        health && health.lastEventAt
                          ? h('span', { className: 'tk2-hint', title: absTime(health.lastEventAt) }, relTime(health.lastEventAt, nowTs))
                          : null),
                      h('div', { className: 'tk4-wave', role: 'img', 'aria-label': '最近一小时的活动密度' },
                        activityWave.map((b, i) => {
                          const at = new Date(Date.now() - (23 - i) * 2.5 * 60000)
                          const hm = String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0')
                          return h('i', {
                            key: i, className: b.err ? 'is-err' : '', style: { '--h': b.h + '%', '--i': i },
                            title: hm + ' 附近的事件密度',
                          })
                        })),
                      h('div', { className: 'tk2-ticker' },
                        [['all', '全部'], ['message', '消息'], ['task', '任务'], ['error', '异常']].map(([k, label]) => h('button', {
                          key: k, type: 'button', className: 'tk2-tickerChip', 'aria-pressed': tickerFilter === k ? 'true' : 'false',
                          onClick: () => setTickerFilter(k),
                        }, label))),
                      tickerEvents.length === 0
                        ? h('div', { className: 'tk-cardHint' }, '暂无记录')
                        : h('div', { className: 'tk2-tickerList' }, tickerEvents.map((ev) => h('div', { className: 'tk2-tickerRow', key: String(ev.ts) + ':' + ev.kind },
                          icon(ev.kind === 'send' ? 'arrowRight' : ev.kind === 'reply' ? 'users' : ev.kind.includes('fail') || ev.kind.includes('error') ? 'alert' : ev.kind.startsWith('task') ? 'task' : 'activity'),
                          h('span', { title: systemText(ev, labelOf) }, systemText(ev, labelOf)),
                          h('time', null, hhmm(ev.ts))))),
                    ),
                    ),
                    ),
                    h('div', { className: 'tk-contextFoot' },
                      h('div', { className: 'tk-contextSeams' }, SEAMS.map(([k, label]) => h('span', { className: 'tk-seam', key: k },
                        h('span', { className: 'tk-dot ' + (status && status.services && status.services[k] ? 'ok' : 'err') }),
                        label,
                      ))),
                    h('div', { className: 'tk-contextFootRow' },
                      h('span', { className: 'tk-footRight' },
                        sendCount + ' 条投递 · ' + tasks.length + ' 个任务'))),
                  ) : null,
                )
                : h('div', { className: 'tk-kanban' },
                  h('div', { className: 'tk-taskTools' },
                    h('input', {
                      ref: taskRef, className: 'tk-lineInput', value: taskDraft, placeholder: '新建任务：一句话标题',
                      'aria-label': '新任务标题',
                      onChange: (e) => setTaskDraft(e.target.value),
                      onKeyDown: (e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); doAddTask() } },
                    }),
                    h('button', { type: 'button', className: 'tk-btn primary', disabled: busyTask || !taskDraft.trim(), onClick: doAddTask },
                      busyTask ? h('span', { className: 'tk-spin' }) : icon('plus'), '添加'),
                    h('button', { type: 'button', className: 'tk-btn', onClick: () => setShowTaskForm((v) => !v) },
                      icon(showTaskForm ? 'close' : 'board'), showTaskForm ? '收起' : '详细'),
                    h('input', {
                      className: 'tk-lineInput tk-taskSearch', value: taskQ, placeholder: '搜索任务',
                      'aria-label': '搜索任务', type: 'search',
                      onChange: (e) => setTaskQ(e.target.value),
                    }),
                    h('div', { className: 'tk-seg', role: 'tablist', 'aria-label': '任务筛选' },
                      [['all', '全部'], ['open', '未完成'], ['done', '已完成']].map(([k, l]) => h('button', {
                        key: k, type: 'button', role: 'tab', className: 'tk-segBtn',
                        'aria-selected': taskFilter === k ? 'true' : 'false', onClick: () => setTaskFilter(k),
                      }, l)),
                    ),
                  ),
                  showTaskForm ? h('div', { className: 'tk-taskForm' },
                    h('textarea', {
                      className: 'tk-code tk-desc', value: taskDesc,
                      placeholder: '补充说明（可选）：验收标准、上下文、注意事项',
                      onChange: (e) => setTaskDesc(e.target.value),
                    }),
                    tasks.filter((t) => t.status !== 'completed').length > 0
                      ? h(React.Fragment, null,
                        h('span', { className: 'tk-label' }, '依赖（勾选的任务完成后才可认领）'),
                        h('div', { className: 'tk-depChips' },
                          tasks.filter((t) => t.status !== 'completed').map((t) => h('button', {
                            key: t.id, type: 'button', className: 'tk-depChip',
                            'aria-pressed': taskDeps.includes(t.id) ? 'true' : 'false',
                            onClick: () => setTaskDeps((cur) => (cur.includes(t.id) ? cur.filter((x) => x !== t.id) : [...cur, t.id])),
                          }, t.id + ' · ' + (t.subject || '').slice(0, 18)))),
                      )
                      : null,
                  ) : null,
                  h('div', { className: 'tk-cols' },
                    KANBAN.map(([status, label]) => {
                      const items = visibleTasks.filter((t) => t.status === status)
                      return h('section', {
                        className: 'tk-col', key: status,
                        'data-drop': dropCol === status ? 'true' : undefined,
                        onDragOver: (e) => {
                          if (!dragTaskRef.current) return
                          e.preventDefault()
                          try { e.dataTransfer.dropEffect = 'move' } catch { /* optional */ }
                          if (dropCol !== status) setDropCol(status)
                        },
                        onDragLeave: (e) => {
                          if (!e.currentTarget.contains(e.relatedTarget)) setDropCol('')
                        },
                        onDrop: (e) => dropTask(status, e),
                      },
                        h('header', { className: 'tk-colHead' },
                          h('span', { className: 'tk-colName' }, label),
                          h('span', { className: 'tk-countPill' }, h(AnimatedNumber, { value: items.length })),
                        ),
                        items.map((t) => h(TaskCard, {
                          key: t.id, t, burst: taskBurst === t.id, onOpen: setDetail, onAction: taskAction, labelOf,
                          onDragStartTask: (task) => { dragTaskRef.current = task.id },
                          onDragEndTask: () => { dragTaskRef.current = ''; setDropCol('') },
                        })),
                        items.length === 0 ? h('div', { className: 'tk-colEmpty' },
                          h('span', null, taskQ || taskFilter !== 'all' ? '没有匹配' : (status === 'pending' ? '还没有任务' : '空')),
                          status === 'pending' && !taskQ && taskFilter === 'all'
                            ? h('button', {
                              type: 'button', className: 'tk-linkBtn',
                              onClick: () => { setShowTaskForm(true); setTimeout(() => { if (taskRef.current) taskRef.current.focus() }, 60) },
                            }, '+ 新建任务')
                            : null) : null,
                      )
                    }),
                  ),
                ),
          ),
        ),
        /* The service footer belongs to the chat column; at the root it became a
           fourth flex item and ate a third of a phone screen. */
        h('div', { className: 'tk-foot' },
          SEAMS.map(([k, label]) => h('span', { className: 'tk-seam', key: k },
            h('span', { className: 'tk-dot ' + (status && status.services && status.services[k] ? 'ok' : 'err') }),
            label,
          )),
          h('span', { className: 'tk-footRight' },
            sendCount + ' 条投递 · ' + tasks.length + ' 个任务'),
        ),
        ),

        roomSettings && room ? h(React.Fragment, null,
          h('div', { className: 'tk-sheetMask', onClick: () => setRoomSettings(false) }),
          h('aside', {
            className: 'tk-sheet tk-settingsSheet', role: 'dialog', 'aria-modal': 'true',
            'aria-label': '房间设置',
          },
            h('div', { className: 'tk-sheetHead' },
              h('button', { type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层', onClick: () => setRoomSettings(false) }, icon('chevronLeft')),
              h('span', { className: 'tk-sheetTitle' }, '房间设置'),
              h('span', { className: 'tk-countPill' }, room.title || room.name),
            ),
            h('div', { className: 'tk-sheetBody' },
              h('section', { className: 'tk-settingsSection' },
                h('div', { className: 'tk-settingsHead' }, icon('llm'), '全局模型'),
                h(ModelFields, {
                  models, provider: globalModelDraft.provider, model: globalModelDraft.model,
                  listKey: 'global-default',
                  onChange: (next) => setGlobalModelDraft(next),
                }),
                h('div', { className: 'tk-row' },
                  h('button', { type: 'button', className: 'tk-btn primary', onClick: saveGlobalModel }, icon('check'), '保存模型'))),
              superRoom ? null : h('section', { className: 'tk-settingsSection' },
                h('div', { className: 'tk-settingsHead' }, icon('edit'), '房间信息'),
                h('label', { className: 'tk-roomEditField' },
                  h('span', { className: 'tk-label' }, '显示标题'),
                  h('input', {
                    className: 'tk-lineInput', value: roomTitleDraft, maxLength: 80,
                    onChange: (e) => setRoomTitleDraft(e.target.value),
                  })),
                h('label', { className: 'tk-roomEditField' },
                  h('span', { className: 'tk-label' }, '目标 / 用途'),
                  h('input', {
                    className: 'tk-lineInput', value: roomGoalDraft, maxLength: 300,
                    onChange: (e) => setRoomGoalDraft(e.target.value),
                  })),
                h('label', { className: 'tk-roomEditField' },
                  h('span', { className: 'tk-label' }, '房间说明'),
                  h('textarea', {
                    className: 'tk-code', style: { minHeight: 78 }, value: roomDraft,
                    onChange: (e) => setRoomDraft(e.target.value),
                  })),
              ),
              superRoom ? null : h('section', { className: 'tk-settingsSection' },
                h('div', { className: 'tk-settingsHead' }, icon('route'), '群聊协作'),
                h('label', { className: 'tk-roomEditField' },
                  h('span', { className: 'tk-label' }, '没有 @ 时谁回复'),
                  h('select', {
                    className: 'tk-select', value: responderDraft,
                    onChange: (e) => setResponderDraft(e.target.value),
                  },
                    h('option', { value: 'auto' }, '智能路由 · 自动选一个'),
                    h('option', { value: 'lead' }, '只给主 Bot'),
                    h('option', { value: 'mentions' }, '只回复被 @ 的成员'),
                    h('option', { value: 'everyone' }, '全员回复')),
                  h('span', { className: 'tk-hint' }, '显式 @ 优先；@everyone 让全员回答。')),
                h('label', { className: 'tk-roomEditField' },
                  h('span', { className: 'tk-label' }, 'Bot 互相 @ 接力深度'),
                  h('input', {
                    className: 'tk-lineInput', type: 'number', min: 0, max: 6,
                    value: relayDraft,
                    onChange: (e) => setRelayDraft(Math.max(0, Math.min(6, Number(e.target.value) || 0))),
                  }),
                  h('span', { className: 'tk-hint' }, '0 = 关闭；Bot 回复里的 @队友 会接力，超过深度自动停止。')),
                h('div', { className: 'tk-row' },
                  h('button', { type: 'button', className: 'tk-btn primary', onClick: saveRoom }, icon('check'), '保存设置'),
                  h('span', { className: 'tk-hint' }, '保存房间信息与协作策略；不会重置成员会话')),
              ),
              superRoom ? null : h('section', { className: 'tk-settingsSection' },
                h('div', { className: 'tk-settingsHead' }, icon('users'), '成员与知识'),
                h('div', { className: 'tk-settingsGrid' },
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => openFromSettings(openMemberSheet) }, icon('plus'), '添加成员'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => openFromSettings(() => setLibOpen(true)) }, icon('info'), '基础信息 / 用户库'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => openFromSettings(openRuns) }, icon('history'), '工作记录'),
                  room && (room.playbooks || []).length
                    ? h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => openFromSettings(() => setPlayOpen(true)) }, icon('book'), '流程')
                    : null,
                )),
              h('section', { className: 'tk-settingsSection' },
                h('div', { className: 'tk-settingsHead' }, icon('layers'), '视图与数据'),
                h('div', { className: 'tk-settingsGrid' },
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: toggleDensity }, icon('compact'), density === 'compact' ? '切到舒适' : '切到紧凑'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: toggleZenMode }, icon(zenMode ? 'minimize' : 'maximize'), zenMode ? '退出专注模式' : '进入专注模式'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: toggleTimeMode }, icon('clock'), '时间：' + (timeMode === 'abs' ? '绝对' : '相对')),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: toggleSendKey }, icon('keyboard'), '发送键：' + (sendKey === 'mod' ? (isMac ? '⌘' : 'Ctrl') + '+Enter' : 'Enter')),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: toggleReduce }, icon('activity'), '头像与界面动效：' + (forceReduce ? '关' : '开')),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: toggleNotify }, icon('bell'), '回复通知：' + (notifyOn ? '开' : '关')),
                  superRoom ? null : h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => toggleFav(room.name) }, icon('star'), favRooms.includes(room.name) ? '取消置顶房间' : '置顶房间'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => exportRoom('md') }, icon('download'), '导出 Markdown'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => exportRoom('json') }, icon('terminal'), '导出 JSON'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => exportRoom('html') }, icon('layers'), '导出 HTML'),
                  superRoom ? null : h('button', { type: 'button', className: 'tk-settingsAction', onClick: duplicateRoom }, icon('copy'), '复制房间'),
                  h('button', {
                    type: 'button', className: 'tk-settingsAction',
                    onClick: async () => {
                      const ok = await copyText(window.location.origin + window.location.pathname + '#tk=' + encodeURIComponent(room.name))
                      toast(ok ? '房间链接已复制' : '复制链接失败', ok ? undefined : 'err')
                    },
                  }, icon('link'), '复制房间链接'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => { refresh() } }, icon('refresh'), '刷新房间'),
                )),
              h('section', { className: 'tk-settingsSection' },
                h('div', { className: 'tk-settingsHead' }, icon('keyboard'), '快捷键与版本'),
                h('div', { className: 'tk-settingsGrid' },
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => openFromSettings(() => setShortcuts(true)) }, icon('keyboard'), '查看全部快捷键'),
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: () => openFromSettings(() => setPalette(true)) }, icon('terminal'), '命令面板'),
                ),
                h('div', { className: 'tk-settingsMeta' },
                  h('span', null, status && status.version ? BOT_LABEL + ' v' + status.version : BOT_LABEL + ' 版本未上报'),
                  h('span', null, sendCount + ' 条投递 · ' + tasks.length + ' 个任务'))),
              superRoom ? null : h('section', { className: 'tk-settingsSection tk-settingsDanger' },
                h('div', { className: 'tk-settingsHead' }, icon('trash'), '危险操作'),
                confirmRemove
                  ? h('div', { className: 'tk-row' },
                    h('button', { type: 'button', className: 'tk-btn danger', onClick: doRemove }, '确认删除房间'),
                    h('button', { type: 'button', className: 'tk-btn', onClick: () => setConfirmRemove(false) }, '取消'))
                  : h('button', { type: 'button', className: 'tk-settingsAction danger', onClick: () => setConfirmRemove(true) }, icon('trash'), '删除这个房间'),
                h('span', { className: 'tk-hint' }, '删除会移除房间配置；成员独立记忆文件保留在本地。')),
            ),
          ),
        ) : null,

        h(TaskSheet, { t: detail, onClose: () => setDetail(null), onAction: taskAction, labelOf }),
        soloOpen ? h(React.Fragment, null,
          h('div', { className: 'tk-sheetMask', onClick: () => setSoloOpen(false) }),
          h('aside', { className: 'tk-sheet tk-botSheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '新建独立 Bot' },
            h('div', { className: 'tk-sheetHead' },
              h('span', { className: 'tk-sheetTitle' }, '新建独立 Bot'),
              h('button', { type: 'button', className: 'tk-iconBtn', 'aria-label': '关闭', onClick: () => setSoloOpen(false) }, icon('close'))),
            h('div', { className: 'tk-sheetBody' },
              h('label', { className: 'tk-roomEditField' },
                h('span', { className: 'tk-label' }, '角色库'),
                h('select', {
                  className: 'tk-select', value: '',
                  onChange: (e) => {
                    const hit = ((catalog && catalog.bots) || []).find((b) => b.name === e.target.value)
                    if (hit) setSoloDraft((cur) => ({ ...cur, label: hit.label, persona: hit.persona }))
                  },
                },
                  h('option', { value: '' }, '选择角色（可选）'),
                  ((catalog && catalog.bots) || []).map((b) => h('option', { key: b.name, value: b.name }, b.label + ' · ' + b.categoryLabel)))),
              h('label', { className: 'tk-roomEditField' },
                h('span', { className: 'tk-label' }, '显示名称'),
                h('input', {
                  className: 'tk-lineInput', value: soloDraft.label, maxLength: 24,
                  placeholder: '例如：资料管家',
                  onChange: (e) => setSoloDraft((cur) => ({ ...cur, label: e.target.value })),
                })),
              h('label', { className: 'tk-roomEditField' },
                h('span', { className: 'tk-label' }, '内部名（可选）'),
                h('input', {
                  className: 'tk-lineInput', value: soloDraft.name, maxLength: 32,
                  placeholder: '留空自动生成',
                  onChange: (e) => setSoloDraft((cur) => ({ ...cur, name: e.target.value })),
                })),
              h('label', { className: 'tk-roomEditField' },
                h('span', { className: 'tk-label' }, '人设 / 工作说明'),
                h('textarea', {
                  className: 'tk-code', style: { minHeight: 120 }, value: soloDraft.persona,
                  placeholder: '写清职责、输入、产出、验收和红线；不要写凭据。',
                  onChange: (e) => setSoloDraft((cur) => ({ ...cur, persona: e.target.value })),
                })),
              soloErr ? h('div', { className: 'tk-formErr' }, soloErr) : null),
            h('div', { className: 'tk-sheetFoot tk-sheetFootSplit' },
              h('div', { className: 'tk-sheetFootCommit' },
                h('button', { type: 'button', className: 'tk-btn', onClick: () => setSoloOpen(false) }, '取消'),
                h('button', {
                  type: 'button', className: 'tk-btn primary', disabled: soloSaving || !soloDraft.label.trim() || !soloDraft.persona.trim(),
                  onClick: createSolo,
                }, soloSaving ? h('span', { className: 'tk-spin' }) : icon('check'), '创建'))))
        ) : null,
        sheetBot && room ? h(BotSheet, {
          room, bot: sheetBot, models, defaultModel: globalModel, presets: agents.presets,
          discovered: agents.discovered, scanning: agentScanning, onScan: scanLocalAgents,
          catalog, saving: botSaving,
          onClose: () => setBotSheet(''), onSave: saveBot, onAddMember: openMemberSheet,
          onMemberOp: memberOp, onInspect: openInspect, onResume: resumeTask,
        }) : null,
        inspect && room ? (() => {
          const target = (room.bots || []).find((b) => b.name === inspect.bot)
          return target ? h(InspectSheet, { kind: inspect.kind, room, bot: target, onClose: () => setInspect(null) }) : null
        })() : null,
        asks.length ? h(AskUserModal, {
          key: asks[0].id, ask: asks[0], toast,
          onDone: (id) => {
            setAsks((list) => list.filter((a) => a && a.id !== id))
            // A confirmed supervisor proposal may have switched the default
            // workspace; every workspace picker reloads its label.
            setWorkspaceRev((v) => v + 1)
          },
        }) : null,
        artifact && room ? h(ArtifactSheet, {
          room: artifact.owner || room, initialPath: artifact.path, bot: artifact.bot || '', initialRoot: artifact.root || '',
          onClose: () => setArtifact(null),
        }) : null,
        memberOpen && room ? h(AddMemberSheet, {
          room, catalog, adding: memberAdding,
          onClose: () => closeSheet(() => setMemberOpen(false)), onAdd: addMembers,
        }) : null,
        libOpen && room ? h(LibrarySheet, { room, onClose: () => closeSheet(() => setLibOpen(false)), toast }) : null,
        searchAllOpen && room ? h(SearchSheet, {
          room, toast, onClose: () => setSearchAllOpen(false),
          onLocate: (hit) => {
            if (entries.some((e) => e.key === hit.key)) {
              setQ('')
              setFocusKey('')
              requestAnimationFrame(() => setFocusKey(hit.key))
            } else {
              copyText(hit.text)
              toast('这条在更早的历史页，原文已复制')
            }
          },
        }) : null,
        runsOpen ? h(RunsSheet, { runs, loading: runsLoading, onClose: () => closeSheet(() => setRunsOpen(false)), labelOf }) : null,
        playOpen && room ? h(PlaybookSheet, {
          playbooks: room.playbooks || [], lead: room.lead, labelOf,
          onRun: runPlaybook, onClose: () => closeSheet(() => setPlayOpen(false)),
        }) : null,
        shortcuts ? h(ShortcutsSheet, { isMac, sendKey, onClose: () => closeSheet(() => setShortcuts(false)) }) : null,
        toasts.length ? h('div', { className: 'tk-toastWrap', 'aria-live': 'polite' },
          toasts.map((t, i) => h('div', {
            key: t.id, className: 'tk-toast' + (t.kind === 'err' ? ' err' : ''),
            style: { '--tk-i': i },
            role: 'status',
            onClick: () => setToasts((list) => list.filter((x) => x.id !== t.id)),
          },
            h('span', { className: 'tk4-toastIcon' + (t.kind === 'err' ? ' is-err' : ''), 'aria-hidden': 'true' },
              icon(t.kind === 'err' ? 'alert' : 'check')),
            h('span', null, t.text),
            t.action ? h('button', {
              type: 'button', className: 'tk2-toastAction',
              onClick: (e) => {
                e.stopPropagation()
                setToasts((list) => list.filter((x) => x.id !== t.id))
                try { t.action.run() } catch { /* action is best-effort */ }
              },
            }, t.action.label) : null))) : null,
        palette ? h('div', { className: 'tk-paletteMask', onMouseDown: () => closeSheet(() => setPalette(false)) },
          h('span', { className: 'tk4-spot', 'aria-hidden': 'true' }),
          h('div', { className: 'tk-palette tk4-paletteCard', role: 'dialog', 'aria-modal': 'true', 'aria-label': '命令面板',
            onMouseDown: (e) => e.stopPropagation() },
            h('input', {
              className: 'tk-paletteInput', autoFocus: true, value: palQuery,
              placeholder: '输入命令或房间名…', 'aria-label': '命令',
              onChange: (e) => { setPalQuery(e.target.value); setPalIndex(0) },
              onKeyDown: (e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setPalIndex((i) => Math.min(palItems.length - 1, i + 1)) }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setPalIndex((i) => Math.max(0, i - 1)) }
                else if (e.key === 'Enter') {
                  e.preventDefault()
                  const c = palItems[Math.min(palIndex, palItems.length - 1)]
                  if (c) runCommand(c)
                } else if (e.key === 'Escape') { e.preventDefault(); closeSheet(() => setPalette(false)) }
              },
            }),
            h('div', { className: 'tk-paletteList' },
              palItems.map((c, i) => h('button', {
                key: c.id, type: 'button', className: 'tk-paletteItem',
                'data-active': i === Math.min(palIndex, palItems.length - 1) ? 'true' : 'false',
                onMouseEnter: () => setPalIndex(i), onClick: () => runCommand(c),
              },
                h('span', null, markNeedle(c.label, palQuery)),
                h('span', { className: 'tk-paletteHint' }, c.hint),
              )),
              palItems.length === 0 ? h('div', { className: 'tk-paletteEmpty' }, '没有匹配的命令') : null,
            ),
            h('div', { className: 'tk-paletteFoot' }, palItems.length + ' 项 · ↑↓ 选择 · Enter 执行 · Esc 关闭'),
          ),
        ) : null,

      ))
    }

    /* Main sidebar panel entry. Rendered inside the host's panel row, so the
     * 16px currentColor glyph follows its active/hover color. */
    function SidebarIcon({ size = 16 } = {}) {
      return h('svg', {
        viewBox: '0 0 16 16', width: size, height: size, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M8 1.8 2.2 4.6 8 7.4l5.8-2.8L8 1.8Z' }),
        h('path', { d: 'M2.2 8 8 10.8 13.8 8' }),
        h('path', { d: 'M2.2 11.2 8 14 13.8 11.2' }),
      )
    }

    function apply(ctx) {
      focusPanel = () => {
        try { ctx.layout.selectPanel(PANEL_ID) } catch { /* layout owns the panel */ }
      }
      leavePanel = () => {
        try { ctx.layout.selectPanel(null) } catch { /* layout owns the panel */ }
      }
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main', key: PANEL_ID,
      }, () => h(PanelBoundary, null, h(TeamPage))))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: PANEL_ICON_ID, order: 52, label: () => BOT_LABEL,
      }, SidebarIcon))
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = 'dsh-teamkit'
    return module.exports
  },
})
