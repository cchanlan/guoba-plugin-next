import {autowired, Pager, Result} from '#guoba.framework'
import {ApiController} from '#guoba.platform'
import {groupAvatarUrl, userAvatarUrl} from '../../service/both/model/avatar.js'
import {ensureContacts, listBots, listContacts, contactIdentity, contactIdRank} from '../../service/both/model/bots.js'
import {groupInfo, friendInfo} from '../../service/both/model/contactInfo.js'

/** QQ相关操作 */
export class OicqController extends ApiController {

  oicqService = autowired('oicqService')

  constructor(guobaApp) {
    super('/oicq', guobaApp)
  }

  registerRouters() {
    this.get('/pick/user', this.pickUser)
    this.get('/pick/group', this.pickGroup)

    // 群发是后台任务，起任务后靠轮询查进度，可中途叫停
    this.post('/broadcast', this.startBroadcast)
    this.get('/broadcast/:taskId', this.getBroadcast)
    this.post('/broadcast/:taskId/cancel', this.cancelBroadcast)
    // 均为不可逆操作，用 delete 语义并要求前端二次确认
    this.delete('/friend', this.deleteFriend)
    this.delete('/group', this.quitGroup)

    // 在线账号：好友 / 群列表按账号过滤，前端得先知道有哪些号可选
    this.get('/bots', async () => Result.ok(listBots()))

    // 列表里每项都带算好的 avatar（QQBot 的 openid 前端拼不出来）
    this.get('/friend/list', this.queryFriendList)
    this.get('/friend/count', async () => Result.ok(await this.oicqService.getFriendCount()))

    this.get('/group/list', this.queryGroupList)
  }

  /** 获取一个QQ用户信息 */
  async pickUser(req) {
    let {qq} = req.query
    if (!qq) {
      return Result.error(`参数 qq 不能为空`)
    }
    let user = await this.oicqService.pickUser(qq)
    return Result.ok(user)
  }

  /** 删除好友（不可逆） */
  async deleteFriend(req) {
    let {userId, botId} = req.body ?? {}
    let data = await this.oicqService.deleteFriend(userId, botId)
    return Result.ok(data, '已删除该好友')
  }

  /** 起一个群发任务，立刻返回任务信息，实际发送在后台进行 */
  async startBroadcast(req) {
    let {type, targets, msg, interval} = req.body ?? {}
    let task = this.oicqService.startBroadcast(type, targets, msg, interval)
    return Result.ok(task, `已开始群发，共 ${task.total} 个目标`)
  }

  /** 查询群发进度 */
  async getBroadcast(req) {
    return Result.ok(this.oicqService.getBroadcastTask(req.params.taskId))
  }

  /** 停止群发，已发出的收不回来，只是不再往下发 */
  async cancelBroadcast(req) {
    let task = this.oicqService.cancelBroadcast(req.params.taskId)
    return Result.ok(task, '已请求停止群发')
  }

  /** 退出群聊（不可逆） */
  async quitGroup(req) {
    let {groupId, isDismiss, botId} = req.body ?? {}
    let data = await this.oicqService.quitGroup(groupId, isDismiss, botId)
    return Result.ok(data, data.isDismiss ? '已解散该群' : '已退出该群')
  }

  /** 获取一个QQ群组信息 */
  async pickGroup(req) {
    let {groupId} = req.query
    if (!groupId) {
      return Result.error(`参数 groupId 不能为空`)
    }
    let group = await this.oicqService.pickGroup(groupId)
    return Result.ok(group)
  }

  async queryGroupList(req) {
    let {pageNo, pageSize, group_id, query_group_id, query_name, bot_id} = req.query
    pageNo = !pageNo ? 1 : Number.parseInt(pageNo)
    pageSize = !pageSize ? 10 : Number.parseInt(pageSize)

    // 缓存空着先补一次，否则协议端刚起来时列表是空的（见 ensureContacts）
    await ensureContacts('group', bot_id)
    // 指定账号时直接展开它自己的那份：全局 map 是多号合并去重的 `Map<群号, 信息>`，
    // 几个号都在同一个群时只剩最后那个号的条目，按账号滤就一无所获
    let groupList = bot_id
      ? listContacts('group').filter(([, it]) => String(it.bot_id) === String(bot_id))
      : Bot.getGroupMap?.() || Bot.getGroupList()
    let list = []
    let filter = (_) => true
    // 根据 group_id 模糊查询
    if (query_group_id || query_name) {
      filter = (item) => {
        let flag = true
        if (query_group_id) {
          flag = String(item.group_id).includes(query_group_id)
        }
        // 根据群名称或备注模糊筛选
        if (query_name && flag) {
          flag = String(item.group_name).includes(query_name)
        }
        return flag
      }
    }
    // 根据group_id过滤
    let groupId = group_id ? String(group_id).split(',') : null
    if (groupId && groupId.length > 0) {
      pageNo = 1
      pageSize = groupId.length
      filter = (item) => groupId.includes(String(item.group_id))
    }

    /**
     * 同一个群只留一条。
     *
     * QQBot 的群 id 有 `${selfId}:${groupOpenid}` 与裸 openid 两种写法，发出去是同一个群；
     * 按「账号 + 类型 + 纯 openid」收成一条，优先留本账号的复合 id。
     */
    const picked = new Map()
    for (let [, raw] of groupList) {
      const item = groupInfo(raw)
      if (!item) continue
      // Bot.getGroupMap() 是把所有账号合起来的，按选中的账号再滤一道。
      // bot_id 是宿主按数字 Uin 塞进去的，前端传回来是字符串，所以两边都转成字符串比
      if (bot_id && String(item.bot_id) !== String(bot_id)) continue
      const identity = contactIdentity(item.bot_id, 'group', item.group_id)
      const rank = contactIdRank(item.bot_id, item.group_id)
      const prev = picked.get(identity)
      if (!prev || rank > prev.rank) picked.set(identity, {item, rank})
    }
    for (let {item} of picked.values()) {
      if (filter(item)) {
        list.push(item)
      }
    }

    let page = new Pager(list, pageNo, pageSize).toJSON()
    // 头像地址在后端算：QQBot 是 openid，得配上账号的 appid 才拼得出来（见 model/avatar.js）
    page.records = page.records.map((item) => ({
      ...item,
      avatar: groupAvatarUrl(item.group_id, item.avatar),
    }))
    return Result.ok(page)
  }

  async queryFriendList(req) {
    let {pageNo, pageSize, user_id, query_qq, query_name, bot_id} = req.query
    pageNo = !pageNo ? 1 : Number.parseInt(pageNo)
    pageSize = !pageSize ? 10 : Number.parseInt(pageSize)

    await ensureContacts('friend', bot_id)
    // 同 queryGroupList：指定账号时用按账号展开的那份，别读合并去重的全局表
    let friendList = bot_id
      ? listContacts('friend').filter(([, it]) => String(it.bot_id) === String(bot_id))
      : Bot.getFriendMap?.() || Bot.getFriendList()
    let list = []
    let filter = (_) => true
    // 根据 qq 模糊查询
    if (query_qq || query_name) {
      filter = (item) => {
        let flag = true
        if (query_qq) {
          flag = String(item.user_id).includes(query_qq)
        }
        // 根据昵称或备注模糊筛选
        if (query_name && flag) {
          flag = String(item.nickname).includes(query_name) || String(item.remark).includes(query_name)
        }
        return flag
      }
    }
    // 根据user_id过滤
    let userId = user_id ? String(user_id).split(',') : null
    if (userId && userId.length > 0) {
      pageNo = 1
      pageSize = userId.length
      filter = (item) => userId.includes(String(item.user_id))
    }

    const picked = new Map()
    for (let [, raw] of friendList) {
      const item = friendInfo(raw)
      if (!item) continue
      // 同 queryGroupList：合并表按选中账号再滤一道
      if (bot_id && String(item.bot_id) !== String(bot_id)) continue
      const identity = contactIdentity(item.bot_id, 'friend', item.user_id)
      const rank = contactIdRank(item.bot_id, item.user_id)
      const prev = picked.get(identity)
      if (!prev || rank > prev.rank) picked.set(identity, {item, rank})
    }
    for (let {item} of picked.values()) {
      if (filter(item)) {
        list.push(item)
      }
    }

    let page = new Pager(list, pageNo, pageSize).toJSON()
    // 同上：好友表里 QQBot 存的是 openid，头像得靠 appid 拼
    page.records = page.records.map((item) => ({
      ...item,
      avatar: userAvatarUrl(item.user_id, item.bot_id, item.avatar),
    }))
    return Result.ok(page)
  }

}
