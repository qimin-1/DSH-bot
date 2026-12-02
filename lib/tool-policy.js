/**
 * Authorization rules for model-called tools.
 *
 * Room bots (including a room chief) are workers inside one room. Imports and
 * deletions belong to the operator; only atlas crosses rooms, through its own
 * separately authorized supervisor tool. Keeping these decisions in pure
 * functions makes the boundary directly testable without a live DSH host.
 */

export function botActionDenied(caller, action, requestedRoom) {
  if (!caller) return ''
  if (action === 'import' || action === 'remove') {
    return '房间导入与删除只能由操作者在面板执行'
  }
  if (requestedRoom && String(requestedRoom) !== caller.room) {
    return '不能跨房间操作：你只能使用自己所在的房间 ' + caller.room
  }
  return ''
}
