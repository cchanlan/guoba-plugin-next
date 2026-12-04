/** 接口只返回联系人资料，不展开适配器缓存中的 bot / guild / member 等运行时对象。 */
const GROUP_FIELDS = [
  'group_id', 'group_name', 'bot_id', 'avatar', 'member_count', 'max_member_count',
  'owner_id', 'role', 'admin_flag', 'group_create_time', 'group_level', 'group_memo',
  'last_join_time', 'last_sent_time', 'shutup_time_whole', 'shutup_time_me', 'update_time',
  'guild_id', 'channel_id',
]
const FRIEND_FIELDS = [
  'user_id', 'nickname', 'remark', 'bot_id', 'avatar', 'sex', 'age', 'area',
  'country', 'province', 'city', 'level', 'qid', 'signature',
  'class_id', 'class_name', 'category_id', 'category_name', 'friend_group_id', 'friend_group_name',
]

function contactInfo(info, fields) {
  if (info == null) return info
  const out = {}
  for (const field of fields) {
    // 部分适配器字段是 getter，资料不完整时允许该字段缺省。
    let value
    try { value = info[field] } catch { continue }
    if (typeof value === 'bigint') out[field] = String(value)
    else if (value === null || typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && Number.isFinite(value))) out[field] = value
  }
  return out
}

export const groupInfo = info => contactInfo(info, GROUP_FIELDS)
export const friendInfo = info => contactInfo(info, FRIEND_FIELDS)

/** QQ 号兼容数字索引；频道等长 ID 保留字符串，避免 Number 转换丢失精度。 */
export function contactId(value) {
  const number = Number(value)
  return Number.isSafeInteger(number) && number !== 0 ? number : String(value)
}
