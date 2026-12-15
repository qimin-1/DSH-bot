/**
 * dsh-teamkit - browser half.
 *
 * A team workspace, not a log viewer: a hero header, room cards, member cards,
 * a conversation (user bubble / bot bubble / system row) and a kanban board
 * over the native Agent Teams task list. Styling rides DSH semantic tokens
 * only, so light and dark follow the app without a local palette.
 */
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
.tk-runTime{margin-left:auto;flex:none;font-size:10px;line-height:15px;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code)}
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
  opacity:.5;animation:tk-streamCaret 1s steps(1) infinite}
@keyframes tk-streamCaret{50%{opacity:0}}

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
.tk-thinkScroll{display:block;max-height:96px;overflow-y:auto;overscroll-behavior:contain;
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
      return checked(await r.json())
    }
    async function postJSON(url, body) {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      return checked(await r.json())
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
    /* Avatar ink is white, so the gradient stops are darkened towards black:
       the raw warn/success tokens measured 2.15–2.33:1 behind white initials.
       58% of the state colour over black keeps the per-name hue and clears
       4.5:1 in both themes. */
    const avatarStop = (token) => 'color-mix(in srgb, var(' + token + ') 58%, #000)'
    const AVATARS = [
      'linear-gradient(135deg, ' + avatarStop('--dsw-alias-state-business-primary') + ', ' + avatarStop('--dsw-alias-state-done-primary') + ')',
      'linear-gradient(135deg, ' + avatarStop('--dsw-alias-state-success-primary') + ', ' + avatarStop('--dsw-alias-state-business-primary') + ')',
      'linear-gradient(135deg, ' + avatarStop('--dsw-alias-state-warn-primary') + ', ' + avatarStop('--dsw-alias-state-business-primary') + ')',
    ]
    /** Deterministic gradient per name, so a bot keeps the same color everywhere. */
    function avatarStyle(name) {
      return { background: AVATARS[hashName(name) % AVATARS.length] }
    }
    function initial(name) {
      const s = String(name || '?').trim()
      return s ? s.slice(0, 1).toUpperCase() : '?'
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
    function mentionedBot(bots, text) {
      const s = String(text || '')
      const list = (Array.isArray(bots) ? bots : []).slice().sort((a, b) => String(b.label || b.name || '').length - String(a.label || a.name || '').length)
      for (const b of list) {
        for (const token of [b.label, b.name]) {
          if (token && s.includes('@' + token)) return b.name
        }
      }
      return ''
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

    /** A deliberately small Markdown subset rendered as React nodes. */
    function mdInline(text, key, hl, onOpenArtifact) {
      const s = String(text == null ? '' : text)
      const out = []
      // Web links, plus local artifact paths. The team protocol tells a bot to
      // write deliverables to files and post the path, so a path must be
      // clickable: absolute, ./relative, or wrapped in <...> when it has spaces.
      const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\((?:<?)(?:https?:\/\/|\/|\.\/)[^\s)>]+(?:>?)\))/g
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
            if (isWeb) {
              out.push(h('a', {
                key: key + 'a' + (n++), className: 'tk-link', href,
                target: '_blank', rel: 'noreferrer noopener',
              }, mm[1], h('span', { className: 'tk4-ext', 'aria-hidden': 'true' }, '↗')))
            } else {
              // A local deliverable: an in-panel pill. A file:// href would be
              // blocked by the browser and would leave the panel anyway.
              out.push(h('button', {
                key: key + 'f' + (n++), type: 'button', className: 'tk2-artifact',
                title: href, 'data-path': href,
                onClick: () => { if (typeof onOpenArtifact === 'function') onOpenArtifact(href) },
              }, h('span', { className: 'tk2-artifactIcon', 'aria-hidden': 'true' }, '📄'), mm[1]))
            }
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

    function mdBlocks(src, key, hl, onOpenArtifact) {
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
            quoted.map((t, n) => h('p', { key: n, className: 'tk-mdP' }, mdInline(t, k() + 'q' + n, hl, onOpenArtifact)))))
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
              h('thead', null, h('tr', null, head.map((c, n) => h('th', { key: n }, mdInline(c, k() + 'th' + n, hl, onOpenArtifact))))),
              h('tbody', null, rows.map((row, r) => h('tr', { key: r },
                head.map((_, c) => h('td', { key: c }, mdInline(row[c] || '', k() + 'td' + r + '-' + c, hl, onOpenArtifact)))))))))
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
              mdInline(it.text, k() + 'i' + n, hl, onOpenArtifact)))))
          continue
        }
        if (heading(line)) {
          const hm = line.match(/^(#{1,3})\s+(.*)$/)
          out.push(h('div', { key: k(), className: 'tk-mdH', style: { fontSize: hm[1].length >= 3 ? '12.5px' : '13.5px' } }, mdInline(hm[2], k(), hl, onOpenArtifact)))
          i++
          continue
        }
        if (bullet(line)) {
          const items = []
          while (i < lines.length && bullet(lines[i])) { items.push(lines[i].replace(/^\s*[-*+]\s+/, '')); i++ }
          out.push(h('ul', { key: k(), className: 'tk-mdList' },
            items.map((t, n) => h('li', { key: n }, mdInline(t, k() + 'i' + n, hl, onOpenArtifact)))))
          continue
        }
        if (numbered(line)) {
          const items = []
          while (i < lines.length && numbered(lines[i])) { items.push(lines[i].replace(/^\s*\d+[.)]\s+/, '')); i++ }
          out.push(h('ol', { key: k(), className: 'tk-mdList' },
            items.map((t, n) => h('li', { key: n }, mdInline(t, k() + 'i' + n, hl, onOpenArtifact)))))
          continue
        }
        const para = []
        while (i < lines.length && lines[i].trim() && !fence(lines[i]) && !heading(lines[i]) && !bullet(lines[i]) && !numbered(lines[i])) {
          para.push(lines[i])
          i++
        }
        const kids = []
        para.forEach((t, n) => {
          if (n) kids.push(h('br', { key: 'br' + n }))
          kids.push(...mdInline(t, k() + 'l' + n, hl, onOpenArtifact))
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
        className: on ? 'is-on' : undefined, onClick,
      }, icon(name))
      return h('span', { className: 'tk2-msgToolbar' },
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

    function TargetPicker({ bots, lead, value, onChange, disabled, labelOf }) {
      const L = labelOf || ((x) => String(x || ''))
      const GLOBAL = '__all__'
      const nameOf = (v) => (v === GLOBAL ? '全局' : L(v))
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
          value ? h('span', { className: 'tk-avatarSm', style: value === GLOBAL ? undefined : avatarStyle(value) }, value === GLOBAL ? icon('users') : initial(L(value))) : icon('spark'),
          h('span', null, value ? nameOf(value) : '自动路由'),
          h('span', { className: 'tk-caret', 'aria-hidden': 'true' }, '▼'),
        ),
        open ? h('div', { className: 'tk-targetMenu', role: 'listbox', 'aria-label': '发送对象' },
          (bots || []).length > 8 ? h('div', { className: 'tk2-field', style: { margin: '2px 2px 5px' } },
            icon('search'),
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
          }, icon('users'), h('span', null, '全局')),
          list.map((b) => h('button', {
            key: b.name, type: 'button', role: 'option',
            'aria-selected': value === b.name ? 'true' : 'false',
            className: 'tk-targetOpt', onClick: () => pick(b.name),
          },
            h('span', { className: 'tk-avatarSm', style: avatarStyle(b.name) }, initial(L(b.name))),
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
      if (ev.kind === 'import') return '导入模板 · ' + (d.bots || 0) + ' 位成员'
      if (ev.kind === 'room-update') {
        return '房间设置已更新' + (d.title ? ' · ' + d.title : '')
          + (d.responder ? ' · ' + ({ auto: '智能路由', lead: '主 Bot', mentions: '仅 @', everyone: '全员' }[d.responder] || d.responder) : '')
          + (Number.isInteger(d.relayDepth) ? ' · 接力 ' + d.relayDepth + ' 跳' : '')
      }
      if (ev.kind === 'room-duplicate') return '复制房间 · ' + (d.name || '')
      if (ev.kind === 'remove') return '房间已移除'
      if (ev.kind === 'task-create') return '新建任务 · ' + (d.subject || d.id || '')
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
      if (ev.kind === 'dispatch') return '同时投递给 ' + L(d.bot || '?')
      if (ev.kind === 'relay-queued') return L(d.from || '?') + ' → ' + L(d.to || '?') + ' · 接力第 ' + (d.hop || 0) + '/' + (d.depth || 0) + ' 跳'
      if (ev.kind === 'relay') return L(d.relay && d.relay.from || '?') + ' 把话交给 ' + L(d.bot || '?') + ' · 第 ' + (d.relay && d.relay.hop || 0) + '/' + (d.relay && d.relay.depth || 0) + ' 跳'
      if (ev.kind === 'skip') return '没有回复 · 房间只响应 @'
      if (ev.kind === 'chain-error') return '接力失败 · ' + (d.error || '')
      if (ev.kind === 'send') return '投递给 ' + L(d.bot || '?') + (d.queued ? ' · 已投递' : ' · 已生成')
      if (ev.kind === 'reply') return L(d.bot || '?') + ' 回复 · ' + String(d.text || '').slice(0, 60)
      if (ev.kind === 'approval-auto') return '自动放行 · ' + L(d.bot || '?') + ' · ' + (d.kind || '') + ' · ' + (d.title || '')
      if (ev.kind === 'approval-error') return '审批回传失败 · ' + L(d.bot || '?') + ' · ' + (d.error || '')
      return ev.kind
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
      const decisions = new Map()
      for (const ev of events) {
        if (ev && ev.kind === 'approval-decided' && ev.detail && ev.detail.id) decisions.set(String(ev.detail.id), ev.detail)
      }
      const out = []
      for (const ev of events) {
        const d = ev.detail || {}
        if (ev.kind === 'route-debug') continue
        // The queued relay is diagnostics; the actual `relay` row below names
        // the same handoff without repeating it in the transcript.
        if (ev.kind === 'relay-queued') continue
        // Pre-0.3 events carry no message/reply text; do not render empty bubbles.
        if (ev.kind === 'spawn') continue
        if (ev.kind === 'work-run') continue
        if (ev.kind === 'archive') continue
        if (ev.kind === 'send' && !d.message) continue
        const key = String(ev.ts) + ':' + ev.kind + ':' + (d.id || d.bot || d.childId || '')
        if (ev.kind === 'route') {
          out.push({
            type: 'route', key,
            text: d.fallback ? '兜底到 ' + L(d.name || 'lead') + ' · ' + (d.reason || 'low-confidence')
              : '路由到 ' + L(d.name) + ' · ' + Math.round((Number(d.confidence) || 0) * 100) + '%',
            fallback: !!d.fallback,
          })
        } else if (ev.kind === 'send') {
          out.push({
            type: 'user', key, bot: d.bot, who: L(d.bot), text: d.message || '', queued: !!d.queued, ts: ev.ts,
            quote: d.quote && d.quote.text ? { bot: d.quote.bot || '', who: d.quote.bot ? L(d.quote.bot) : '我', text: d.quote.text } : null,
          })
        } else if (ev.kind === 'reply') {
          out.push({ type: 'bot', key, bot: d.bot, who: L(d.bot), text: d.text || '', ts: ev.ts, interim: !!d.interim })
        } else if (ev.kind === 'approval-requested') {
          out.push(approvalEntry(ev, L, decisions))
        } else if (ev.kind === 'approval-decided') {
          // Rendered through the card of the request it answers.
          continue
        } else {
          out.push({ type: 'system', key, ts: ev.ts, text: systemText(ev, L), error: ev.kind === 'routine-error' || ev.kind === 'resume-failed' || ev.kind === 'send-failed' })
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
      const text = row ? (row.thought || row.preview || '') : ''
      const secs = Math.max(0, Math.round((clock - (Number(since) || clock)) / 1000))
      return h('div', { className: 'tk-msg tk-msgBot tk-liveBot', 'data-live-bot': bot, role: 'status', 'aria-label': name + ' · 处理中' },
        h('span', { className: 'tk-msgAvatar', style: avatarStyle(bot), 'data-working': stage === 'error' ? 'false' : 'true' }, initial(name)),
        h('div', { className: 'tk-msgBody' },
          h('div', { className: 'tk-msgMeta tk-liveMeta' },
            h('span', { className: 'tk-liveNameWrap' },
              h('span', { className: 'tk-msgWho' }, name),
              stage === 'error' ? null
                : h(React.Fragment, null,
                  // Keep the cloud mounted while the workbench is up so its
                  // typewriter does not restart the whole thought afterwards.
                  h('span', { style: isTool ? { display: 'none' } : undefined },
                    h(ThoughtCloud, { text, active: !isTool })),
                  isTool ? h(ToolScene, { label: row && row.currentLabel }) : null)),
            h('span', { title: '本轮已进行' }, '· ' + secs + 's')),
          h('div', { className: 'tk-liveWaiting', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
          row && row.preview
            ? h('div', { style: row.stage === 'reply' ? undefined : { display: 'none' } },
              h(LiveText, { as: 'div', className: 'tk-livePreview', text: row.preview, active: row.stage === 'reply' })) : null))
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
        if (arrivedRef.current) { place(geometry.end.x, geometry.end.y, -Math.PI / 5); return undefined }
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
        const tick = () => {
          // RAF supplies performance.now(); pending/work rows carry Unix epoch
          // milliseconds. Mixing those clocks made the first frame freeze.
          const now = Date.now()
          let x = geometry.end.x
          let y = geometry.end.y
          let angle = -Math.PI / 5
          if (!arrivedRef.current) {
            const spent = Math.max(0, now - startedAt)
            if (spent < approachMs && approachEl) {
              const pt = pointAlong(approachEl, spent / approachMs)
              if (pt) { x = pt.x; y = pt.y; angle = pt.a }
            } else if (orbitEl) {
              const a = (((spent - approachMs) % 2100) / 2100) * Math.PI * 2
              x = geometry.cx + Math.cos(a) * geometry.rx
              y = geometry.cy + Math.sin(a) * geometry.ry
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
            if (t >= 1) { place(geometry.end.x, geometry.end.y, -Math.PI / 5); return undefined }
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
        if (((ev.kind === 'reply' && d.interim !== true) || ev.kind === 'send-failed' || ev.kind === 'send-paused')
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
        if (answered.has(name)) return false
        const w = byName.get(name)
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
          const stage = w && !w.endedAt ? w.stage : (w ? w.stage : 'queued')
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
      const lapsed = m.status === 'pending' && Number(now) - Number(m.ts) > APPROVAL_WAIT_MS
      const state = gone ? 'gone' : (lapsed ? 'expired' : m.status)
      const decide = (decision) => {
        if (busy || !onDecide) return
        setBusy(decision)
        Promise.resolve()
          .then(() => onDecide(m.id, decision))
          .then((ok) => { if (!ok) setGone(true) }, () => setGone(true))
          .then(() => setBusy(''))
      }
      const label = busy ? '提交中'
        : state === 'pending' ? '待审批'
          : state === 'approved' ? (m.decision === 'allow-session' ? '本会话允许' : '已批准')
            : state === 'denied' ? '已拒绝'
              : state === 'expired' ? '已过期' : '已失效'
      return h('div', {
        className: 'tk-approval is-' + state, 'data-key': m.key, 'data-approval': m.id,
        'data-state': state, 'data-fresh': fresh ? 'true' : undefined,
        role: 'group', 'aria-label': (m.who || m.bot || '') + ' · ' + label,
      },
        h('div', { className: 'tk-approvalHead' },
          h('span', { className: 'tk-msgAvatar', style: avatarStyle(m.bot) }, initial(m.who || m.bot)),
          h('span', { className: 'tk-approvalWho' }, m.who || m.bot),
          m.kind ? h('span', { className: 'tk-approvalKind' }, APPROVAL_KIND[m.kind] || m.kind) : null,
          h('span', { className: 'tk-approvalState' }, label),
          h('span', { className: 'tk-approvalTime', title: absTime(m.ts) }, timeText(m.ts))),
        h('div', { className: 'tk-approvalTitle' }, m.title || '（无标题）'),
        m.command ? h('pre', { className: 'tk-approvalCode' }, h('code', null, m.command)) : null,
        m.path ? h('div', { className: 'tk-approvalPath' }, m.path) : null,
        m.detail ? h('div', { className: 'tk-approvalDetail' }, m.detail) : null,
        state === 'pending' && onDecide ? h('div', { className: 'tk-approvalActions' },
          h('button', { type: 'button', className: 'tk-approvalBtn is-ok', disabled: !!busy, onClick: () => decide('approve') }, '批准'),
          h('button', { type: 'button', className: 'tk-approvalBtn', disabled: !!busy, onClick: () => decide('allow-session') }, '本会话允许'),
          h('button', { type: 'button', className: 'tk-approvalBtn is-no', disabled: !!busy, onClick: () => decide('deny') }, '拒绝')) : null)
    }

    function Conversation({ entries, total, q, scrollRef, onScroll, onResend, onReply, onPin, onTask, onHandoff, onLink, onEdit, onFindText, pins, reactions, onReact, focusKey, jumpText, failedKeys, now, pending, work, events, scrollPct, timeMode, loading, jump, unread, onJump, hasMore, loadingOlder, onLoadEarlier, labelOf, onStart, roomKey, onOpenArtifact, onApproval }) {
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
        if (hit) scrollToKey(hit.key)
      }, [jumpText, entries, scrollToKey])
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
          ? h('div', { className: 'tk-empty', key: 'empty' },
            h('span', { className: 'tk-emptyOrb' }, icon('spark')),
            h('span', { className: 'tk-emptyTitle' }, '让团队开始工作'),
            h('span', { className: 'tk-emptyHint' }, '在下方输入任务。路由会挑一位成员处理，这里会记住每一次投递和回复。'),
            onStart ? h('button', { type: 'button', className: 'tk2-toolBtn primary', onClick: onStart }, icon('bolt'), '用示例开始') : null)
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
            const sending = !failed && m.key === lastUserKey && !!pending
            body.push(h('div', { className: 'tk-msg tk-msgUser', key: m.key, 'data-key': m.key, 'data-fresh': freshKeys.has(m.key) ? 'true' : undefined },
              h('div', { className: 'tk-msgMeta' },
                h('span', { className: 'tk-msgWho' }, '你'),
                failed
                  ? h('button', { type: 'button', className: 'tk2-delivery failed', title: '上次投递失败，点击重试', onClick: onResend ? () => onResend(m) : undefined },
                    icon('alert'), '失败 · 重试')
                  : sending
                    ? h('span', { className: 'tk2-delivery' }, h('span', { className: 'tk-spin' }), '发送中')
                    : h('span', { className: 'tk2-delivery sent' }, icon('checkCircle'), m.queued ? '已投递' : '已生成'),
                h('span', { title: absTime(m.ts) }, '· ' + timeText(m.ts)),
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
                  h('span', { className: 'tk-msgAvatar', style: avatarStyle(m.quote.bot || 'me') }, initial(m.quote.who || '我')),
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
              h('div', { className: 'tk-bubbleBot' + (long && !open ? ' is-collapsed' : '') }, mdBlocks(m.text, m.key, hl, onOpenArtifact)),
              long ? h('button', {
                type: 'button', className: 'tk2-expandBtn',
                onClick: () => toggleExpand(m.key),
              }, icon(open ? 'up' : 'down'), open ? '收起长消息' : '展开全文（约 ' + String(m.text.length) + ' 字）') : null)
            body.push(h('div', { className: 'tk-msg tk-msgBot' + (grouped ? ' tk2-msgGrouped' : ''), key: m.key, 'data-key': m.key, 'data-bot': m.bot, 'data-fresh': freshKeys.has(m.key) ? 'true' : undefined },
              h('span', { className: 'tk-msgAvatar', style: avatarStyle(m.bot) }, initial(m.who || m.bot)),
              h('div', { className: 'tk-msgBody' },
                h('div', { className: 'tk-msgMeta' },
                  h('span', { className: 'tk-msgWho' }, m.who || m.bot),
                  h('span', { title: absTime(m.ts) }, '· ' + timeText(m.ts)),
                  h(MessageActions, {
                    text: m.text, onReply: onReply ? () => onReply(m) : null,
                    onPin: pinBtn, pinned: pinnedSet.has(m.key), onTask: taskBtn, onHandoff: handoffBtn,
                    onLink: onLink ? () => onLink(m) : null,
                  }),
                ),
                long ? h('div', { className: 'tk2-longWrap' }, content) : content,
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
          h('span', { className: 'tk-msgAvatar', style: avatarStyle(w.bot) }, initial(who)),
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
        ),
        h('div', { className: 'tk-taskActions', onClick: stop, onKeyDown: stop },
          t.status === 'pending'
            ? h('button', {
              type: 'button', className: 'tk-taskAction primary', disabled: blocked,
              title: blocked ? '依赖未完成，暂时不能认领' : '认领任务',
              onClick: (e) => act(e, 'claim'),
            }, '认领')
            : null,
          (t.status === 'in_progress' || (t.status === 'pending' && !blocked))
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
            blocked ? h('div', { className: 'tk-cardHint' }, '还有依赖未完成，暂时不能认领。') : null,
          ),
          h('div', { className: 'tk-sheetFoot' },
            t.status === 'pending' ? action('claim', '认领', true, blocked, blocked ? '依赖未完成，暂时不能认领' : '认领任务') : null,
            t.status === 'in_progress' ? action('complete', '完成', true) : null,
            t.status === 'pending' && !blocked ? action('complete', '完成') : null,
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
              q ? (loading ? '搜索中…' : '共 ' + total + ' 条命中' + (hits.length < total ? '，显示前 ' + hits.length + ' 条' : '')) : '输入至少 1 个字符；只搜索用户消息和 Bot 回复。'),
            err ? h('div', { className: 'tk-alert', role: 'alert', style: { width: '100%', margin: 0 } }, err) : null,
            hits.length ? h('div', { className: 'tk2-searchHits', role: 'list', style: { position: 'static', maxHeight: '58vh' } },
              hits.map((hit) => h('div', { key: hit.key, className: 'tk2-hit', role: 'listitem' },
                h('div', { className: 'tk2-hitTop' },
                  h('span', null, hit.kind === 'send' ? '你发出的消息' : '回复'),
                  hit.kind === 'send' ? null : h('span', null, hit.bot || ''),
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
            h('span', { className: 'tk-memberAvatar', style: avatarStyle(bot.name) }, initial(label || bot.name)),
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
                  h('span', { className: 'tk-cardHint' }, models && models.ok ? '目录来自本机 DSH' : '目录未加载时可手填')),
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
                ),
                h('div', { className: 'tk-runNote' },
                  '默认 1,000,000 上下文 / 110,000 输出 / 中度思考；输出与思考深度直接传给 DSH，模型不支持时按最接近档回落。'
                  + (bot.contextUsed ? ' 本会话已用约 ' + Math.round(Number(bot.contextUsed) / 1000) + 'k tokens。' : '')),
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
        return list.filter((b) => {
          if (existing.has(b.name)) return false
          if (cat && b.category !== cat) return false
          if (!needle) return true
          return (b.label + ' ' + b.name + ' ' + b.persona).toLowerCase().includes(needle)
        }).slice(0, 60)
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
            h('div', { className: 'tk-cardHint' }, '从内置 135 个角色里选；加进来后点头像可以单独设置模型，或切换成第三方 ACP / 本地 CLI。主 Bot 也可以在工作时用 member-add 自己加人。'),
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
                visible.map((b) => {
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
                visible.length === 0 ? h('div', { className: 'tk-cardHint', style: { gridColumn: '1 / -1' } }, '没有可添加的角色（可能都已在房间里）。') : null),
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
     * One room's deliverables: list the workspace, preview a file in place.
     *
     * The team protocol tells bots to write files and post the path, so the
     * panel has to be able to open that path. The server already refuses any
     * path outside the room's workspace; this component only renders what it
     * returns and never constructs a file:// URL.
     */
    function ArtifactSheet({ room, initialPath, onClose }) {
      const [list, setList] = useState({ loading: true, error: '', files: [], root: '' })
      const [open, setOpen] = useState(initialPath ? { loading: true, error: '', data: null } : null)
      useEffect(() => {
        let alive = true
        void (async () => {
          try {
            const data = await getJSON(API + '/workspace/files?room=' + encodeURIComponent(room.name))
            if (!alive) return
            if (!data.ok) throw new Error(data.error || '读取失败')
            setList({ loading: false, error: '', files: Array.isArray(data.files) ? data.files : [], root: String(data.root || '') })
          } catch (e) {
            if (alive) setList({ loading: false, error: e.message, files: [], root: '' })
          }
        })()
        return () => { alive = false }
      }, [room.name])
      const loadFile = async (relative) => {
        setOpen({ loading: true, error: '', data: null })
        try {
          const data = await getJSON(API + '/workspace/file?room=' + encodeURIComponent(room.name)
            + '&path=' + encodeURIComponent(relative))
          if (!data.ok) throw new Error(data.error || '读取失败')
          setOpen({ loading: false, error: '', data })
        } catch (e) {
          setOpen({ loading: false, error: e.message, data: null })
        }
      }
      useEffect(() => { if (initialPath) void loadFile(initialPath) }, [initialPath, room.name])
      const data = open && open.data
      const niceSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB'
        : (n >= 1024 ? Math.round(n / 1024) + ' KB' : String(n) + ' B'))
      const preview = () => {
        if (!data) return null
        if (data.kind === 'binary') return h('div', { className: 'tk-cardHint' }, '二进制文件，无法在面板预览')
        if (data.kind === 'html') {
          // A generated page rendered inside the panel. `sandbox` with no
          // allow-same-origin keeps its scripts from touching this origin.
          return h('iframe', {
            className: 'tk2-artifactFrame', sandbox: 'allow-scripts',
            title: data.path, srcDoc: String(data.text || ''),
          })
        }
        if (data.kind === 'markdown') {
          return h('div', { className: 'tk2-artifactMd' }, mdBlocks(String(data.text || ''), 'artifact'))
        }
        if (data.kind === 'json') {
          let pretty = String(data.text || '')
          try { pretty = JSON.stringify(JSON.parse(pretty), null, 2) } catch { /* show as-is */ }
          return h('pre', { className: 'tk2-artifactPre' }, pretty)
        }
        return h('pre', { className: 'tk2-artifactPre' }, String(data.text || ''))
      }
      return h(React.Fragment, null,
        h('div', { className: 'tk-sheetMask', onClick: onClose }),
        h('aside', {
          className: 'tk-sheet tk-botSheet tk2-artifactSheet', role: 'dialog', 'aria-modal': 'true',
          'aria-label': '产物',
        },
          h('div', { className: 'tk-sheetHead' },
            h('button', {
              type: 'button', className: 'tk-iconBtn tk-sheetBack', 'aria-label': '返回上一层', title: '返回上一层',
              onClick: () => { if (open) setOpen(null); else onClose() },
            }, icon('chevronLeft')),
            h('span', { className: 'tk-sheetTitle' }, open ? String((data && data.path) || '读取中…') : '产物'),
            open && data ? h('a', {
              className: 'tk2-artifactDl', href: API + '/workspace/file?room=' + encodeURIComponent(room.name)
                + '&path=' + encodeURIComponent(data.path) + '&download=1',
              download: true, onClick: (e) => e.stopPropagation(),
            }, '下载') : null,
          ),
          h('div', { className: 'tk-sheetBody' },
            open ? h(React.Fragment, null,
              open.loading ? h('div', { className: 'tk-cardHint' }, '读取中…') : null,
              open.error ? h('div', { className: 'tk-formErr' }, open.error) : null,
              data ? h('div', { className: 'tk2-artifactMeta' },
                h('span', null, niceSize(Number(data.size) || 0)),
                h('span', null, data.truncated ? '仅显示前 512 KB' : '完整'),
                h('span', null, relTime(data.mtime, Date.now())),
              ) : null,
              preview()) : h(React.Fragment, null,
              list.loading ? h('div', { className: 'tk-cardHint' }, '读取中…') : null,
              list.error ? h('div', { className: 'tk-formErr' }, list.error) : null,
              !list.loading && !list.error && !list.files.length
                ? h('div', { className: 'tk-cardHint' }, '这个房间还没有产物') : null,
              list.files.map((f) => h('button', {
                key: f.path, type: 'button', className: 'tk2-artifactRow',
                onClick: () => void loadFile(f.path),
              },
                h('span', { className: 'tk2-artifactIcon', 'aria-hidden': 'true' }, '📄'),
                h('span', { className: 'tk2-artifactName' }, f.path),
                h('span', { className: 'tk2-artifactSize' }, niceSize(Number(f.size) || 0))))),
          )))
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
    function SuperOverview({ room, labelOf, now, onSelect }) {
      const [rooms, setRooms] = useState([])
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
            const [s, rs] = await Promise.all([
              getJSON(API + '/superbot'),
              getJSON(API + '/rooms'),
            ])
            if (!alive.current || ticket !== seq.current) return
            for (const r of [s, rs]) if (!r.ok) throw new Error(r.error || '读取房间快照失败')
            const rows = Array.isArray(rs.rooms) ? rs.rooms : []
            const withTasks = await Promise.all(rows.map(async (row) => {
              try {
                const t = await getJSON(API + '/tasks?room=' + encodeURIComponent(row.name))
                return { ...row, tasks: t.ok && Array.isArray(t.tasks) ? t.tasks : null }
              } catch { return { ...row, tasks: null } }
            }))
            if (!alive.current || ticket !== seq.current) return
            setInfo(s)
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
      const [tab, setTab] = useState('feed')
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
      const [target, setTarget] = useState('')
      const [mention, setMention] = useState(null)
      const [mentionIndex, setMentionIndex] = useState(0)
      const [replyTo, setReplyTo] = useState(null)
      const [sending, setSending] = useState(false)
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
      const [contextOpen, setContextOpen] = useState(true)
      const [zenMode, setZenMode] = useState(() => {
        try { return localStorage.getItem('teamkit:zenMode') === '1' } catch { return false }
      })
      const [roomsCollapsed, setRoomsCollapsed] = useState(false)
      // Phones move the room tabs into a left drawer; it starts collapsed so
      // the chat gets the vertical space the old top strip consumed.
      const [roomDrawer, setRoomDrawer] = useState(false)
      const [shortcuts, setShortcuts] = useState(false)
      const [pending, setPending] = useState(null)
      const [work, setWork] = useState([])
      // Approvals waiting for the operator, in every room: a room with one is
      // marked in the rail, and the card of each is in its transcript.
      const [approvals, setApprovals] = useState([])
      const waitingApprovals = (name) => approvals.reduce((n, a) => n + (a && a.room === name ? 1 : 0), 0)
      const decideApproval = useCallback(async (id, decision) => {
        try {
          const r = await postJSON(API + '/approval', { id, decision })
          if (!r.ok) return false
          // The decided card updates from its decision event; the rail mark
          // goes at once.
          setApprovals((list) => list.filter((a) => !(a && a.id === id)))
          return true
        } catch { return false }
      }, [])
      const [workMeta, setWorkMeta] = useState(null)
      const [scrollPct, setScrollPct] = useState(1)
      const [retryIn, setRetryIn] = useState(0)
      const [eventsLoading, setEventsLoading] = useState(false)
      const [editing, setEditing] = useState(null)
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
        try { return localStorage.getItem('teamkit:timeMode') === 'abs' ? 'abs' : 'rel' } catch { return 'rel' }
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
      // The artifact browser: `path` opens one file, null shows the list.
      const [artifact, setArtifact] = useState(null)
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
      const busyRef = useRef(false)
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
      const superRoom = room && room.super === true
      /** The supervisor row is an ordinary room; only its overview column is special. */
      const roomTitle = room ? (room.super === true ? '总 Bot' : (room.title || room.name)) : 'dsh-Bot'
      const sheetBot = room && botSheet ? (room.bots || []).find((b) => b.name === botSheet) || null : null
      const shownRooms = useMemo(() => {
        const needle = roomQ.trim().toLowerCase()
        const list = needle ? rooms.filter((r) => String(r.name || '').toLowerCase().includes(needle)) : rooms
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
        if (!ql) return entries
        return entries.filter((e) => String(e.text || '').toLowerCase().includes(ql) || String(e.bot || '').toLowerCase().includes(ql))
      }, [entries, ql])
      const lastBot = useMemo(() => {
        for (let i = entries.length - 1; i >= 0; i--) if (entries[i].type === 'bot') return entries[i]
        return null
      }, [entries])
      const searchHit = shown.length ? shown[Math.max(0, Math.min(shown.length - 1, searchIndex))] : null
      const focusChatSearch = useCallback(() => {
        // The desktop copy lives in the left function panel; the narrow copy
        // stays above the transcript. Focus whichever copy is actually laid out.
        const ctxInput = ctxSearchRef.current
        const target = ctxInput && ctxInput.offsetParent ? ctxInput : searchRef.current
        if (target) { target.focus(); target.select() }
      }, [])
      const renderSearchTools = (inputRef, variant) => h('div', { className: 'tk2-chatTools ' + (variant || '') },
        h('div', { className: 'tk2-searchWrap' },
          h('div', { className: 'tk-searchBox' },
            icon('search'),
            h('input', {
              ref: inputRef, className: 'tk-searchInput', value: q, type: 'search',
              placeholder: '搜索对话（Ctrl+F）', 'aria-label': '搜索对话',
              onChange: (e) => setQ(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Escape') { setQ(''); e.currentTarget.blur() }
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
        let lastSend = null
        for (const ev of events) {
          const d = ev.detail || {}
          if (ev.kind === 'send') lastSend = { key: String(ev.ts) + ':send:' + (d.bot || ''), bot: d.bot || '' }
          else if (ev.kind === 'send-failed' && lastSend && lastSend.bot === (d.bot || '')) out.add(lastSend.key)
          else if (ev.kind === 'reply' && d.interim !== true && lastSend && lastSend.bot === (d.bot || '')) lastSend = null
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
              h('span', null, '均 ', h('b', null, fmtElapsed(mTotals.routeAvgMs || 0)))) : null))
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
      const reactTo = useCallback((key, emoji) => {
        setReactions((cur) => {
          const next = { ...cur }
          const row = { ...(next[key] || {}) }
          if (row[emoji]) delete row[emoji]
          else row[emoji] = true
          if (Object.keys(row).length) next[key] = row
          else delete next[key]
          try { localStorage.setItem('teamkit:reactions', JSON.stringify(next)) } catch { /* private mode */ }
          return next
        })
      }, [])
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
      }, [palette, botSheet, inspect, memberOpen, libOpen, showImport, roomSettings, searchAllOpen, runsOpen, playOpen, shortcuts, editingRoom, detail])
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
      }, [])

      const cancelEdit = useCallback(() => {
        setEditing(null)
        setMsg('')
        if (taRef.current) taRef.current.style.height = 'auto'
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
          rec.interimResults = true
          rec.continuous = false
          rec.onresult = (ev) => {
            let text = ''
            for (let i = ev.resultIndex; i < ev.results.length; i++) text += ev.results[i][0].transcript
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
        const list = Array.from(files || []).filter((f) => f && f.size > 0)
        if (!list.length) return
        for (const file of list.slice(0, 8)) {
          if (file.size > ATTACH_MAX) { toast('文件超过 20 MB：' + (file.name || '粘贴的图片'), 'err'); continue }
          const reader = new FileReader()
          const mediaType = String(file.type || '')
          const name = String(file.name || ('粘贴图片-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png'))
          reader.onload = () => {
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
         fetched when the picker opens (one request per open, not per key) and
         cached for the current room. */
      const wsFilesRoom = React.useRef('')
      useEffect(() => {
        if (!mention || !room || !room.name) return
        if (wsFilesRoom.current === room.name) return
        wsFilesRoom.current = room.name
        let dead = false
        getJSON(API + '/workspace/files?room=' + encodeURIComponent(room.name))
          .then((r) => { if (!dead && r.ok) setWsFiles(Array.isArray(r.files) ? r.files : []) })
          .catch(() => {})
        return () => { dead = true }
      }, [mention, room])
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
        const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now())
        try {
          // includeSuper=1 lets the operator panel render the global supervisor
          // as the first, ordinary room row; other callers keep the hidden room.
          const [r, s, solo] = await Promise.all([
            getJSON(API + '/rooms?includeSuper=1'),
            getJSON(API + '/status'),
            getJSON(API + '/standalone'),
          ])
          const roomsOnly = Array.isArray(r.rooms) ? r.rooms : []
          const soloBots = Array.isArray(solo && solo.bots) ? solo.bots : []
          const list = soloBots.concat(roomsOnly)
          const ordered = list.slice().sort((a, b) => (b.super === true ? 1 : 0) - (a.super === true ? 1 : 0))
          setRooms(ordered)
          setStatus(s)
          setBootError('')
          setConnError('')
          setSel((cur) => (ordered.some((x) => x.name === cur) ? cur : (ordered[0] ? ordered[0].name : '')))
        } catch (e) {
          setErr(e.message)
          setBootError(e.message)
          setConnError(e.message)
        } finally {
          setBooting(false)
          setApiLatency(Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)))
        }
      }, [])

      const loadEvents = useCallback(async (name, opts) => {
        if (!name) { setEvents([]); setCursor(0); setEventsLoading(false); return }
        const reset = !!(opts && opts.reset)
        if (reset) setEventsLoading(true)
        try {
          const r = await getJSON(API + '/events?room=' + encodeURIComponent(name) + '&limit=' + FEED_PAGE + '&offset=0')
          if (selRef.current !== name) return
          const list = Array.isArray(r.events) ? r.events : []
          // A supervisor mutation lands as an audit event beside the chat, so
          // the room rail must pick up the new room/member without a manual
          // refresh. Track the newest audit key to refresh once per event.
          const audit = list.filter((ev) => ev.kind === 'supervisor-room-create' || ev.kind === 'supervisor-bot-create' || ev.kind === 'supervisor-member-add').at(-1)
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
          setEvents((prev) => ((opts && opts.reset) ? list : mergeEvents(prev, list)))
        } catch { /* the footer seams report connectivity; polling stays quiet */ } finally {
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
          setTasks(Array.isArray(r.tasks) ? r.tasks : [])
        } catch (e) {
          if (selRef.current === name) setErr(e.message)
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
      useEffect(() => {
        if (room && room.standalone === true && tab !== 'feed') setTab('feed')
      }, [room, tab])
      useEffect(() => { loadInsights(sel) }, [sel, loadInsights])
      useEffect(() => {
        if (!sel) return undefined
        const id = setInterval(() => { if (!document.hidden) loadInsights(sel) }, 30000)
        return () => clearInterval(id)
      }, [sel, loadInsights])
      useEffect(() => {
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
        tick()
        // While a turn runs the transcript needs to land as it finishes, not
        // on the idle five-second cadence. Idle rooms stay at POLL_MS.
        const id = setInterval(tick, (pending || liveWork) ? 1500 : POLL_MS)
        return () => { alive = false; clearInterval(id) }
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
        setEditing(null)
        setEditingRoom(false)
        setBotSheet('')
        setMemberOpen(false)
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
        if (!sel || draftForRef.current !== sel) return undefined
        const t = setTimeout(() => {
          try {
            if (msg) localStorage.setItem('teamkit:draft:' + sel, msg)
            else localStorage.removeItem('teamkit:draft:' + sel)
          } catch { /* private mode */ }
        }, 300)
        return () => clearTimeout(t)
      }, [msg, sel])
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
      // One push channel per open room. `/work` and the transcript used to be
      // polled (300 ms / 1.5 s) with no visibility check, so several tabs each
      // re-rendered the whole panel several times a second, and a long reply
      // still jumped because only a tail was carried. The stream replaces both
      // while it is attached; the poll below stays as the fallback.
      // Shared between the stream effect and the poll fallback: the poll stays
      // quiet while a live stream is attached.
      const streamOkRef = useRef(false)
      useEffect(() => {
        if (!sel || typeof EventSource === 'undefined') return undefined
        let alive = true
        let source = null
        let retry = null
        let schedule = null
        const open = () => {
          if (!alive) return
          try {
            source = new EventSource(API + '/stream?room=' + encodeURIComponent(sel))
          } catch { if (schedule) schedule(); return }
          source.onopen = () => { if (alive) streamOkRef.current = true }
          source.onmessage = (msg) => {
            if (!alive || selRef.current !== sel) return
            let frame = null
            try { frame = JSON.parse(msg.data) } catch { return }
            if (!frame || typeof frame !== 'object') return
            if (frame.type === 'work') {
              setWork(Array.isArray(frame.rows) ? frame.rows : [])
              return
            }
            if (frame.type !== 'event') return
            const event = frame.event
            if (!event || !event.kind) return
            setEvents((prev) => mergeEvents(prev, [event]))
            // A settling record is the moment the transcript catches up: the
            // pushed record carries its text, but paging state and unread
            // counts are computed from a full page.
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
            if (schedule) schedule()
          }
        }
        // A dropped stream must not become a tight reconnect loop against a
        // restarting host; back off and let the poll cover the gap meanwhile.
        schedule = () => {
          if (!alive) return
          clearTimeout(retry)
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
        if (!sel || (!pending && !work.length)) { if (!sel) { setWork([]); setWorkMeta(null) } return undefined }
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
        const id = setInterval(pull, liveWork ? 300 : 2400)
        return () => { alive = false; clearInterval(id) }
      }, [sel, pending, work.length, liveWork])
      useEffect(() => {
        // Unread counts only rows newer than the previous newest timestamp, so
        // loading older pages (which do not change the tail) never inflates it.
        const newest = events.length ? Number(events[events.length - 1].ts) || 0 : 0
        const prev = prevNewestRef.current
        prevNewestRef.current = newest
        if (stickRef.current) { setUnread(0); setAtBottom(true); return }
        if (!prev || newest <= prev) return
        const grew = events.filter((ev) => (Number(ev.ts) || 0) > prev).length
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
          .filter((ev) => (Number(ev.ts) || 0) > prev && ((ev.kind === 'reply' && (!ev.detail || ev.detail.interim !== true)) || ev.kind === 'send-failed'))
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
          if (((ev.kind === 'reply' && d.interim !== true) || ev.kind === 'send-failed' || ev.kind === 'send-paused')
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
        if (hit) { setPending(null); return undefined }
        const t = setTimeout(() => setPending(null), turnTimeoutMs)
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
            setMemberOpen(false)
            setLibOpen(false)
            setSoloOpen(false)
          }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [])

      const sendText = async (text, botName, reply) => {
        const body = String(text || '').trim()
        // An attachment alone is a valid turn ("look at this"): the bot gets the
        // file and an empty instruction would fail the text check, so name it.
        const staged = attachments.slice()
        const fallbackText = staged.length ? '请查看附件' : ''
        const outgoing = body || fallbackText
        if (!room || !outgoing || busyRef.current) return false
        const origin = room.name
        const global = botName === '__all__'
        if (outgoing.length > MESSAGE_MAX) { setErr('消息超过 ' + MESSAGE_MAX + ' 字，删减后再发'); return false }
        busyRef.current = true
        setSending(true)
        setErr('')
        // The live presence rows need the real target list right away: the
        // composer knows it before the request returns, and the response only
        // fills in the route placeholder afterwards.
        const initialTargets = global
          ? (room.bots || []).map((b) => String(b.name || '')).filter(Boolean)
          : (botName ? [String(botName)] : ['__route__'])
        const pendingId = 'send-' + Date.now() + '-' + (++sendSeqRef.current)
        setPending({ id: pendingId, bot: global ? '全员' : (botName || '路由'), targets: initialTargets, since: Date.now() })
        const quote = reply && reply.text ? { bot: reply.bot || '', text: String(reply.text).slice(0, 1000) } : null
        try {
          const r = await postJSON(API + '/send', {
            room: origin, ...(global ? { all: true } : (botName ? { bot: botName } : {})),
            message: outgoing, detached: true, ...(quote ? { replyTo: quote } : {}),
            ...(staged.length ? {
              attachments: staged.map((a) => ({ name: a.name, mediaType: a.mediaType, data: a.data })),
            } : {}),
          })
          // The user switched rooms while the detached send was in flight. Its
          // result belongs to the old room; do not reopen pending/typing or
          // clear the new room's draft with it.
          if (selRef.current !== origin) return true
          if (!r.ok) { setErr(r.error || '发送失败'); setPending(null); return false }
          if (r.skipped === 'mentions-only') {
            setPending(null)
            toast('这个房间只响应被 @ 的成员；请点名或 @everyone', 'err')
            return false
          }
          if (quote) setReplyTo(null)
          // A detached delivery returns before the turn starts. Keep the
          // pending indicator, but fill in the resolved targets (the router may
          // have picked different members than the placeholder) without
          // resetting the original send time.
          if (r.bot) {
            const resolved = Array.isArray(r.bots) && r.bots.length ? r.bots : [r.bot]
            setPending((cur) => (cur ? { ...cur, bot: r.bot, targets: resolved } : cur))
          } else if (!r.queued) setPending(null)
          if (text === msg) {
            setMsg('')
            try { localStorage.removeItem('teamkit:draft:' + origin) } catch { /* private mode */ }
          }
          // Attachments belong to the message that just left; a failed send
          // returns before this line, so nothing is dropped on error.
          if (staged.length) setAttachments([])
          if (taRef.current && text === msg) taRef.current.style.height = 'auto'
          stickRef.current = true
          setSendDone(true)
          setTimeout(() => setSendDone(false), 650)
          await loadEvents(origin)
          // A resumed turn answers asynchronously; look again shortly after.
          if (r.queued) for (const ms of [600, 1500, 3000, 7000, 12000]) setTimeout(() => { loadEvents(origin) }, ms)
          if (tab === 'tasks') await loadTasks(origin)
          return true
        } catch (e) {
          if (selRef.current === origin) { setErr(e.message); setPending(null) }
          return false
        }
        finally { busyRef.current = false; setSending(false) }
      }

      const doSend = () => {
        const wasEditing = !!editing
        const outgoing = msg
        // The draft may be only an attachment; sendText derives the fallback
        // line and clears the staged files after the POST succeeds.
        const attachCount = attachments.length
        sendText(outgoing, mentionedBot(room && room.bots, outgoing) || target, replyTo).then((ok) => {
          if (!attachCount && !wasEditing) return
          if (!ok) return
          if (wasEditing) {
            setEditing(null)
            toast('已重新发送编辑后的消息（原消息保留）')
          } else {
            toast('已发送，附件 ' + attachCount + ' 个')
          }
        })
      }

      const resend = (entry) => {
        if (busyRef.current) return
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
            bot: mine ? '' : (entry.bot || ''), who: mine ? '我' : (entry.who || ''), ts: entry.ts || Date.now(),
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
        const mine = entry.type === 'user'
        setReplyTo({
          key: entry.key,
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
      const slashToken = msg.trim().match(/^\/([a-zA-Z]*)$/)
      const slashItems = slashToken
        ? SLASH.filter((c) => c.cmd.slice(1).startsWith(slashToken[1].toLowerCase()))
        : []
      const runSlash = (c) => {
        const rest = msg.trim().replace(/^\/\S*\s*/, '')
        setMsg('')
        setSlashIndex(0)
        try { c.run(rest) } catch { /* command stays optional */ }
        if (taRef.current) taRef.current.focus()
      }
      const QUICK = [
        { id: 'summary', label: '总结进展', icon: 'chart', text: '请用三行总结当前房间进展：已完成、进行中、待决策。只陈述事实，未验证的标未验证。' },
        { id: 'split', label: '建议分工', icon: 'users', text: '请查看任务板与当前上下文，给出下一步分工建议：谁负责什么、依赖是什么、验收标准是什么；只建议，不自动执行。' },
        { id: 'task', label: '建任务', icon: 'task', action: () => { setTab('tasks'); setTimeout(() => { if (taskRef.current) taskRef.current.focus() }, 80) } },
        { id: 'facts', label: '查基础信息', icon: 'info', action: () => setLibOpen(true) },
        { id: 'handoff', label: '交接', icon: 'handoff', action: () => { if (lastBot) handoffEntry(lastBot); else toast('还没有可交接的回复', 'err') } },
      ]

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

      const renderRoomTab = (r) => h('button', {        key: r.id, type: 'button', role: 'tab',
        className: 'tk-roomTab' + (r.super === true ? ' tk-roomTabSuper' : '') + (r.standalone === true ? ' tk-roomTabSolo' : ''),
        'aria-current': r.name === sel ? 'true' : undefined,
        title: r.title || r.name,
        onMouseEnter: () => setRoomPreview(r.name),
        onFocus: () => setRoomPreview(r.name),
        onClick: () => {
          setSel(r.name); setTarget(''); setConfirmRemove(false); setErr('')
          if (r.standalone === true) setTab('feed')
          setRoomDrawer(false)
        },
      },
        h('span', { className: 'tk-roomTabAvatar', style: r.super === true ? undefined : avatarStyle(r.name) }, r.super === true ? icon('shield') : initial(r.standalone === true ? (r.title || r.name) : r.name)),
        h('span', { className: 'tk-roomTabBody' },
          h('span', { className: 'tk-roomTabName' }, r.super === true ? '总 Bot' : (r.title || r.name)),
          h('span', { className: 'tk-roomTabSub' }, r.super === true
            ? ((r.bots || []).length + ' 位')
            : (r.standalone === true
              ? '独立 Bot'
              : ((r.bots || []).length + ' 位 · ' + (labelIn(r, r.lead) || '主 Bot')))),
        ),
        (r.standalone === true || r.super === true) ? null : h('span', {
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

      return h('div', { className: 'tk-root' + (touchInput ? ' tk-touch' : '') + (contextOpen ? '' : ' is-contextHidden') + (zenMode ? ' tk5-zen' : '') + (forceReduce ? ' tk-reduce' : ''), 'data-density': density, 'data-input': touchInput ? 'touch' : 'point', 'data-view': tab },
        h('style', null, CSS),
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
              h('div', { className: 'tk-railTitle' }, 'dsh-Bot'),
              h('div', { className: 'tk-railMeta' },
                h(AnimatedNumber, { value: roomCount }), ' 个房间 · ',
                h(AnimatedNumber, { value: memberTotal }), ' 位成员')),
            h('button', {
              type: 'button', className: 'tk-iconBtn', title: '创建房间', 'aria-label': '创建房间',
              onClick: () => openImportPanel(),
            }, icon('plus'))),
          h('div', { className: 'tk-railSearch' },
            icon('search'),
            h('input', {
              value: roomQ, type: 'search', placeholder: '筛选房间', 'aria-label': '筛选房间',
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
            h('div', { className: 'tk-railSection' },
              h('span', null, '独立 Bot'),
              h('button', {
                type: 'button', className: 'tk-railSectionAdd', title: '新建独立 Bot', 'aria-label': '新建独立 Bot',
                onClick: openSoloSheet,
              }, icon('plus'))),
            shownRooms.filter((r) => r.standalone === true).map((r) => renderRoomTab(r)),
            h('div', { className: 'tk-railSection' }, h('span', null, '房间')),
            shownRooms.filter((r) => r.super !== true && r.standalone !== true).map((r) => renderRoomTab(r)),
            rooms.filter((r) => r.super !== true).length === 0
              ? h('button', { type: 'button', className: 'tk-btn', onClick: openImportPanel }, icon('plus'), '创建房间')
              : null,
            rooms.filter((r) => r.super !== true).length > 0 && shownRooms.filter((r) => r.super !== true).length === 0
              ? h('div', { className: 'tk-railEmpty' }, '没有匹配的房间') : null,
          ),
          h('div', { className: 'tk-railFoot' },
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
          h('button', {
            type: 'button', className: 'tk-mobileBack', title: '返回会话', 'aria-label': '返回会话',
            onClick: () => leavePanel(),
          }, icon('chevronLeft')),
          h('div', { className: 'tk-topBrand' },
            h('div', { className: 'tk-topTitle' }, roomTitle),
            h('div', { className: 'tk-topSub' }, room
              ? (room.standalone === true
                ? '独立 Bot'
                : ((superRoom ? '' : room.goal) || String((room.bots || []).length + ' 位成员'
                  + (roomAcp ? ' · ' + roomAcp + ' ACP' : '') + (roomCli ? ' · ' + roomCli + ' CLI' : ''))))
              : '选择一个房间开始')),
          h('div', { className: 'tk-seg tk-topViews', role: 'tablist', 'aria-label': '房间视图' },
            h('button', { type: 'button', role: 'tab', className: 'tk-segBtn', 'aria-selected': tab === 'feed' ? 'true' : 'false', onClick: () => setTab('feed') }, '动态'),
            room && room.standalone === true ? null : h(React.Fragment, null,
              h('button', { type: 'button', role: 'tab', className: 'tk-segBtn', 'aria-selected': tab === 'tasks' ? 'true' : 'false', onClick: () => setTab('tasks') },
                '任务板', openCount > 0 ? h('span', { className: 'tk-tabBadge' }, String(openCount)) : null),
              h('button', { type: 'button', role: 'tab', className: 'tk-segBtn tk5-overviewTab', 'aria-selected': tab === 'overview' ? 'true' : 'false', onClick: () => setTab('overview') },
                icon('users'), '团队')),
            h('button', {
              type: 'button', className: 'tk2-toolBtn tk-searchAllTop', title: '全库搜索', 'aria-label': '全库搜索',
              onClick: () => setSearchAllOpen(true),
            }, icon('layers')),
            h('button', {
              type: 'button', className: 'tk2-toolBtn tk2-artifactBtn', title: '产物', 'aria-label': '产物',
              onClick: () => setArtifact({ path: '' }),
            }, '📄'),
          ),
          h('div', { className: 'tk-topActions' },
            h('div', { className: 'tk2-statusCluster' },
              h('span', { className: 'tk2-badge ' + (activeBots.size ? 'live' : 'ok'), title: activeBots.size ? '正在处理消息的成员' : '本房间已注册成员' },
                h('span', { className: 'tk-dot ' + (activeBots.size ? 'queue' : 'ok') }),
                activeBots.size ? activeBots.size + ' 位在跑' : ((room && room.bots) || []).length + ' 位在线'),
              taskCount.pending ? h('span', { className: 'tk2-badge warn', title: '待认领任务数' }, icon('task'), '队列 ' + taskCount.pending) : null,
              h('span', { className: 'tk2-badge tk-latency', title: '最近一次房间/状态请求往返' }, icon('activity'), apiLatency + 'ms')),
            h('button', {
              type: 'button', className: 'tk2-toolBtn tk5-focusBtn', title: zenMode ? '退出专注模式（Ctrl+Shift+J）' : '专注模式：收起团队仪表（Ctrl+Shift+J）',
              'aria-label': zenMode ? '退出专注模式' : '专注模式', 'aria-pressed': zenMode ? 'true' : 'false',
              onClick: toggleZenMode,
            }, icon(zenMode ? 'minimize' : 'maximize')),
            room && room.standalone === true ? null : h('button', {
              type: 'button', className: 'tk2-toolBtn tk-contextToggle', title: contextOpen ? '收起房间概览' : '展开房间概览',
              'aria-label': contextOpen ? '收起房间概览' : '展开房间概览', 'aria-pressed': contextOpen ? 'true' : 'false',
              onClick: () => setContextOpen((v) => !v),
            }, icon('panelRight')),
            h('button', {
              type: 'button', className: 'tk-iconBtn tk-railOpen', title: '房间列表', 'aria-label': '房间列表',
              onClick: () => setRoomDrawer(true),
            }, icon('menu')),
            room && room.standalone === true ? null : h('button', {
              type: 'button', className: 'tk2-toolBtn', title: '房间设置', 'aria-label': '房间设置',
              'aria-haspopup': 'dialog', onClick: openRoomSettings,
            }, icon('gear')),
          ),
        ),

        liveWork ? h('div', { className: 'tk4-liveRail', role: 'status', 'aria-label': '正在工作的成员' },
          h('span', { className: 'tk4-liveDot', 'aria-hidden': 'true' }),
          liveBotRows.slice(0, 6).map((w) => h('span', {
            key: w.bot, className: 'tk4-liveChip',
            title: (labelOf(w.bot) || w.bot) + ' · ' + (w.currentLabel || WORK_STAGE[w.stage] || '处理中'),
          },
            h('span', { className: 'tk4-liveChipAvatar', style: avatarStyle(w.bot) }, initial(labelOf(w.bot))),
            h('span', { className: 'tk4-liveChipName' }, labelOf(w.bot)),
            h('span', { className: 'tk4-liveChipStage' },
              w.stage === 'tool' ? (w.currentLabel || '调用工具') : (WORK_STAGE[w.stage] || '处理中')),
            h('span', { className: 'tk4-liveChipTime' }, fmtElapsed(w.elapsedMs)))),
          liveBotRows.length > 6 ? h('span', { className: 'tk4-liveChip tk4-liveMore' }, '+' + (liveBotRows.length - 6)) : null,
          workMeta && workMeta.queue > 0
            ? h('span', { className: 'tk4-queueChip' }, icon('clock'), '排队 ' + workMeta.queue)
            : null) : null,

        h('button', {
          type: 'button', className: 'tk-roomBackdrop' + (roomDrawer ? ' is-open' : ''),
          'aria-label': '关闭房间列表', tabIndex: roomDrawer ? 0 : -1,
          onClick: () => setRoomDrawer(false),
        }),
        h('aside', {
          id: 'tkRoomDrawer', className: 'tk-roomDrawer' + (roomDrawer ? ' is-open' : ''),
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
              value: roomQ, type: 'search', placeholder: '筛选房间', 'aria-label': '筛选房间',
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
          ? h('div', { className: 'tk4-boot', 'aria-label': '正在加载 Bot' },
            h('div', { className: 'tk4-bootCard' },
              h('span', { className: 'tk4-bootOrb', 'aria-hidden': 'true' }, h('b', null, 'dsh-Bot'), h('i')),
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
            room ? h(React.Fragment, null,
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
                  // A built-in role carries a Chinese one-liner in summaryZh.
                  // `brief` is the English executable persona's first sentence,
                  // so testing it for Chinese characters labelled every one of
                  // the 135 built-in roles 自定义角色.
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
                    }, h('span', { className: 'tk-memberAvatar', style: avatarStyle(b.name) }, initial(labelOf(b.name)))),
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
                      h('span', { className: 'tk-pickedAvatar', style: avatarStyle(mainBot.name) }, '主'),
                      h('span', { className: 'tk-pickedName' }, '主 Bot'),
                      h(ModelFields, {
                        models, compact: true, listKey: 'create-' + mainBot.name,
                        provider: (botModels[mainBot.name] || {}).provider || globalModel.provider,
                        model: (botModels[mainBot.name] || {}).model || globalModel.model,
                        onChange: (next) => setBotModels((cur) => ({ ...cur, [mainBot.name]: next })),
                      })) : null,
                    pickedBots.map((b) => h('div', { className: 'tk-pickedRow', key: b.name },
                      h('span', { className: 'tk-pickedAvatar', style: avatarStyle(b.name) }, initial(b.label)),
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
                    h('span', { className: 'tk-mainBotAvatar', style: avatarStyle((catalog && catalog.mainBot ? catalog.mainBot.name : FALLBACK_MAIN_BOT.name)) }, '主'),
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
                      h('span', { className: 'tk-pickedAvatar', style: avatarStyle(mainBot.name) }, '主'),
                      h('span', { className: 'tk-pickedName' }, '主 Bot（自动）'),
                      h(ModelFields, {
                        models, compact: true, listKey: 'pick-' + mainBot.name,
                        provider: (botModels[mainBot.name] || {}).provider || globalModel.provider,
                        model: (botModels[mainBot.name] || {}).model || globalModel.model,
                        onChange: (next) => setBotModels((cur) => ({ ...cur, [mainBot.name]: next })),
                      })),
                    pickedBots.map((b) => h('div', { className: 'tk-pickedRow', key: b.name },
                      h('span', { className: 'tk-pickedAvatar', style: avatarStyle(b.name) }, initial(b.label)),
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
                  h('div', { className: 'tk-convoBar' }, renderSearchTools(searchRef, 'is-feed')),
                  h(Conversation, {
                    entries: shown, total: entries.length, q,
                    roomKey: sel,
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
                    onFindText: (text) => {
                      setJumpText('')
                      requestAnimationFrame(() => setJumpText(text))
                    },
                    onOpenArtifact: (p) => setArtifact({ path: String(p || '') }),
                    onApproval: decideApproval,
                    onStart: () => {
                      setMsg('请先查看当前房间和任务板，用一句话说明你能接手什么，然后等待我的具体指令。')
                      if (taRef.current) taRef.current.focus()
                    },
                    pins, reactions, onReact: reactTo,
                    focusKey, jumpText, failedKeys,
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
                    /* 0.37.6: quick actions sit above the input card, not inside
                       it, so the field reads as a field and the chips are a
                       separate sideways-scrolling toolbar. */
                    h('div', { className: 'tk2-composerTop' },
                        !msg && !replyTo ? (room.standalone === true ? QUICK.filter((c) => c.id === 'facts') : QUICK).map((c) => h('button', {
                          key: c.id, type: 'button', className: 'tk2-quickChip', title: c.text || c.label,
                          onClick: () => { if (c.action) c.action(); else setMsg(c.text || '') },
                        }, icon(c.icon), c.label)) : null,
                        msg ? h('span', { className: 'tk2-badge' }, h('span', { className: 'tk-dot ok' }), '草稿已保存') : null,
                        h('div', { className: 'tk2-composerTools' },
                          h('button', {
                            type: 'button', className: 'tk2-miniBtn tk2-tip', title: '命令菜单', 'aria-label': '命令菜单', 'data-tip': '输入 / 调出命令',
                            onClick: () => { setMsg('/'); if (taRef.current) taRef.current.focus() },
                          }, icon('terminal')),
                          h('button', {
                            type: 'button', className: 'tk2-miniBtn tk2-tip', title: '收起输入框高度', 'aria-label': '收起输入框高度', 'data-tip': '复位高度',
                            onClick: () => { setComposerMin(52); if (taRef.current) { taRef.current.style.height = '52px'; taRef.current.focus() } },
                          }, icon('minimize'))),
                      ),
                    h('div', { className: 'tk-composerCard' },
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
                          onClick: () => runSlash(c),
                        }, icon('terminal'), h('code', null, c.cmd), h('span', null, c.label), h('span', null, c.hint)))) : null,
                      target ? h('div', { className: 'tk2-targetRibbon' },
                        h('span', null, target === '__all__' ? '全局' : ('发送给 ' + labelOf(target))),
                        h('span', null, target === '__all__' ? '' : '· 输入 @ 可临时改派'),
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
                              h('span', { className: 'tk-avatarSm', style: avatarStyle(b.name) }, initial(b.label || b.name)),
                              h('span', { className: 'tk-mentionName' }, b.label || b.name),
                              h('span', { className: 'tk-mentionSlug' }, b.name)),
                        ))) : null,
                      replyTo ? h('div', { className: 'tk-replyStrip' },
                        h('span', { className: 'tk-replyBar', 'aria-hidden': 'true' }),
                        h('div', { className: 'tk-replyMain' },
                          h('span', { className: 'tk-replyWho' }, '回复 ' + (replyTo.who || '消息')),
                          h('span', { className: 'tk-replyText' }, quoteSnippet(replyTo.text, 90))),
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
                        placeholder: room.standalone === true
                          ? '给 ' + labelOf(((room.bots || [])[0] || {}).name || '') + ' 发消息…'
                          : '交给 ' + (target === '__all__' ? '全员' : (target ? labelOf(target) : '路由')) + ' 的工作… 输入 @ 点名，/ 调命令',
                        'aria-label': '消息',
                        onChange: onMsgInput,
                        onClick: syncMention,
                        onBlur: () => setTimeout(() => setMention(null), 120),
                        onKeyUp: (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) syncMention() },
                        onKeyDown: (e) => {
                          if (e.nativeEvent.isComposing) return
                          if (slashItems.length) {
                            if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex((i) => (i + 1) % slashItems.length); return }
                            if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex((i) => (i - 1 + slashItems.length) % slashItems.length); return }
                            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); runSlash(slashItems[Math.min(slashIndex, slashItems.length - 1)]); return }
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
                        room.standalone === true && (room.bots || [])[0]
                          ? h('div', {
                            className: 'tk-targetBtn tk-targetStatic',
                            'aria-label': '发送对象：' + labelOf(room.bots[0].name),
                          },
                            h('span', { className: 'tk-avatarSm', style: avatarStyle(room.bots[0].name) }, initial(labelOf(room.bots[0].name))),
                            h('span', null, labelOf(room.bots[0].name)))
                          : h(TargetPicker, {
                            bots: room.bots || [], lead: room.lead,
                            value: target, onChange: setTarget, disabled: sending, labelOf,
                          }),
                        msg.length ? h('span', {
                          className: 'tk2-charRing' + (msg.length > MESSAGE_MAX ? ' over' : ''),
                          style: { '--pct': String(Math.min(100, Math.round((msg.length / MESSAGE_MAX) * 100))) },
                          title: msg.length + ' / ' + MESSAGE_MAX + ' 字',
                        }, h('span', null, Math.min(99, Math.round((msg.length / MESSAGE_MAX) * 100)) + '%')) : null,
                        h('span', { className: 'tk-kbdHint' }, (room.standalone === true ? '' : '@ 点名 · ') + '/ 命令 · '
                          + (sendKey === 'mod'
                            ? (isMac ? '⌘' : 'Ctrl') + '+Enter 发送 · Enter 换行'
                            : 'Enter 发送 · Shift+Enter 换行')),
                        h('button', {
                          type: 'button', className: 'tk4-micBtn', title: '添加图片或文件', 'aria-label': '添加图片或文件',
                          onClick: () => { if (fileRef.current) fileRef.current.click() },
                        }, icon('paperclip')),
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
                        }, icon(voiceOn ? 'pause' : 'mic')) : null,
                        h('button', {
                          type: 'button',
                          className: 'tk-send' + (sending ? ' is-sending' : '') + (sendDone ? ' is-done' : '')
                            + (msg.trim() && !sending ? ' is-charging' : ''),
                          style: { '--charge': String(Math.min(100, Math.round(msg.trim().length / 500 * 100))) },
                          disabled: sending || (!msg.trim() && !attachments.length) || msg.length > MESSAGE_MAX, onClick: doSend,
                          'aria-label': sending ? '发送中' : '发送', title: sending ? '发送中' : '发送',
                        }, sendDone ? h('span', { className: 'tkx-ripple', 'aria-hidden': 'true' }) : null,
                          sending ? h('span', { className: 'tk-spin' }) : icon(sendDone ? 'check' : 'send')),
                      ),
                    ),
                  ),
                  ),
                  (room && room.standalone !== true && (contextOpen || tab === 'overview')) ? h('aside', { className: 'tk-context', 'aria-label': '房间概览' },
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
                      ? h(SuperOverview, { room, labelOf, now: nowTs, onSelect: (name) => { setSel(name); setTarget('') } })
                      : h(React.Fragment, null,
                    h('section', { className: 'tk-card' },
                      h('div', { className: 'tk2-cardHead' },
                        h('span', { className: 'tk2-cardIcon' }, icon('users')),
                        h('div', { className: 'tk-cardTitle' }, '房间'),
                        h('span', { className: 'tk2-badge ' + (activeBots.size ? 'live' : 'ok') }, activeBots.size ? activeBots.size + ' 在跑' : '空闲')),
                      h('div', { className: 'tk-kv' },
                        h('span', { className: 'tk-kvKey' }, '主 Bot'),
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
                          }, initial(labelOf(b.name))))),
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
                    ),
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
                  h('button', { type: 'button', className: 'tk-settingsAction', onClick: toggleReduce }, icon('activity'), '减少动效：' + (forceReduce ? '开' : '关')),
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
                  h('span', null, status && status.version ? 'Bot v' + status.version : 'Bot 版本未上报'),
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
        artifact && room ? h(ArtifactSheet, {
          room, initialPath: artifact.path, onClose: () => setArtifact(null),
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

      )
    }

    /* This row renders in the sidebar menu, outside .tk-root, so it carries its
     * own inline styles instead of depending on the panel stylesheet. Text only:
     * a bare SVG there has no intrinsic size and filled the whole menu. */
    function MoreRow({ onDismiss }) {
      return h('button', {
        type: 'button', role: 'menuitem',
        style: {
          display: 'flex', alignItems: 'center', gap: 8, width: '100%', height: 32,
          padding: '0 8px', border: 0, borderRadius: 'var(--dsw-radius-sm)', background: 'transparent',
          color: 'var(--dsw-alias-label-primary)', fontFamily: 'inherit', fontSize: 13, lineHeight: '20px',
          cursor: 'pointer', textAlign: 'left',
        },
        onMouseEnter: (e) => { e.currentTarget.style.background = 'var(--dsw-alias-interactive-bg-hover)' },
        onMouseLeave: (e) => { e.currentTarget.style.background = 'transparent' },
        onClick: () => {
          try { onDismiss && onDismiss() } catch { /* ignore */ }
          focusPanel()
        },
      },
        h('span', { style: { flex: 1, minWidth: 0 } }, 'dsh-Bot'),
        h('span', { style: { marginLeft: 'auto', color: 'var(--dsw-alias-label-secondary)', fontSize: 11, lineHeight: '16px' } }, '团队协作'),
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
      ctx.slots.inject('sidebar.panellist.actions', () => ctx.slots.register({
        name: 'sidebar.panellist.actions', id: 'dsh-teamkit.open', order: 52, label: () => 'dsh-Bot',
      }, MoreRow))
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = 'dsh-teamkit'
    return module.exports
  },
})