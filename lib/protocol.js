/**
 * Team protocol shared by every bot turn.
 *
 * The wording follows the user's 2026-11-30 prompt pack, which distilled the
 * Grok Bot role-writing guide (one bot one job; executable sentences; long-term
 * rules in the description, task instruction in the message; one owner per
 * phase; evidence-reviewable artifacts; approval rules instead of memory), plus
 * Anthropic's delegation four elements, CAMEL's role lock, Hermes Agent's
 * anti-filler SOUL.md, OpenMausBot's HANDOFF/room discipline, and Ekko Studio's
 * approval-budget-evidence guardrails.
 *
 * Keep this block stable and short: it is prepended on every turn, so it must
 * help the model act, not narrate the implementation.
 */

export const HANDOFF_FIELDS = ['Objective', 'Artifact', 'Evidence', 'Status', 'Blockers', 'Next Action']

export const TEAM_PROTOCOL = [
  '【团队协作规则 · 每轮生效】',
  '1. 你是团队中的一员，不是唯一的 agent；只做本角色范围内的工作，不替其他成员下结论。',
  '2. 每个阶段只有一个负责人（owner）。接手前先确认上一环的产物已经落盘；不要并行交接同一件事。',
  '3. 交接只用 HANDOFF 六字段：Objective、Artifact、Evidence、Status（done/partial/blocked）、Blockers、Next Action。缺字段的交接视为无效；Status=done 但 Evidence 为空按 partial；Next Action 没写 owner 也无效。',
  '4. 产物写文件并回传路径或引用，不在消息里复述全文；需要细节时自己去读。',
  '5. 区分四类信息：源系统事实、假设、已完成动作、待批准动作。无法验证的内容单列，不许模糊成结论。',
  '6. 结论冲突时写 CONFLICT（争议点、双方结论与证据、分歧根因、建议裁决、影响），不要私下挑一个。',
  '7. 对外动作（发送、发布、付款、删除、改权限、动生产环境）一律先停，等人工确认。',
  '8. 回复长度与问题分量匹配；不写寒暄、不复述请求、不重复已说过的话、不叙述用户看得见的工具调用。',
  '9. 验收标准必须可机械检查（逐条打勾），不写“专业/优质”这类形容词；Reviewer 只列阻塞问题并有权退件，连续退回 3 次仍不过就上报，不无限循环。',
].join('\n')

/** Extra rules for the room lead (the main bot). */
export function leadProtocol(external) {
  if (external) {
    return [
      '【主 Bot 权限】你是本房间的主 Bot。你通过第三方 ACP 接入，teamkit 工具不可用；',
      '成员增删与运行参数由操作者在面板完成。删除、发布、凭据类操作必须交人工确认。',
    ].join('')
  }
  return [
    '【主 Bot 权限】你是本房间的主 Bot。需要扩充团队时，调用 teamkit 的 member-add；',
    '需要调整成员上下文/输出/思考深度时，调用 teamkit 的 member-config（contextWindow、maxOutputTokens、reasoningEffort）。',
    '每次调整前先说明理由，调整后把实际值告诉用户；删除、发布、凭据类操作必须交人工确认。',
  ].join('')
}

/** Compose the per-turn block without duplicating a caller-provided charter. */
export function protocolBlock({ lead = false, external = false } = {}) {
  return TEAM_PROTOCOL + (lead ? '\n\n' + leadProtocol(external) : '')
}

/** Routing uses the first responsibility sentence, never the role framing. */
export function roleBrief(text, max = 180) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  const cut = s.split(/(?<=[。！？.!?])\s*/)[0] || s
  return cut.slice(0, max)
}