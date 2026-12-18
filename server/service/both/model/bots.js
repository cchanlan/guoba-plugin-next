/**
 * 在线账号枚举 + 好友 / 群缓存的兜底加载。
 *
 * 沙盒与消息记录都要让用户选「用哪个号」，判据得一致，所以放在一处。
 */

import {botAppId} from './avatar.js'
import {isFakeAccount, isQQBot} from '../../../../utils/account.js'
import {pureId as pureOpenid} from './qqRedisStore.js'

/**
 * 拉到了、但列表确实是空的，隔多久再试。
 *
 * 真的一个好友都没有的账号（新号、只进群不加好友的号）会一直走到重试分支，别让它每次
 * 刷新页面都去请求一遍协议端。
 */
const RELOAD_TTL = 60 * 1000
/**
 * 请求失败时隔多久再试。
 *
 * 比上面短得多 —— 失败最常见的原因是协议端还在启动（QQ 刚拉起来，好友列表没就绪），
 * 这种过几秒就好了。要是也压 60 秒，用户盯着空列表刷新半天都没反应。
 */
const RETRY_TTL = 10 * 1000
/** `${uin}:${kind}` -> 下次允许尝试的时刻 */
const nextTry = new Map()
/** `${uin}:${kind}` -> 进行中的请求，多个页面同时刷新时共用一次 */
const pending = new Map()

/**
 * 缓存看起来是空的吗。
 *
 * 不能只判 `size === 0`：`pickFriend` 到某个号会把它写进 `fl`（见适配器的 `getFriendInfo`），
 * 而面板自己就会 pick 机器人账号，于是列表里常常只剩机器人自己一条 —— 实测 LLOneBot 上
 * 「好友数量 1」就是这么来的，那一条正是机器人本人。
 */
function looksEmpty(cache, uin) {
  if (!cache || typeof cache.size !== 'number') return true
  if (cache.size === 0) return true
  if (cache.size > 1) return false
  // fl 的 key 是 user_id（数字），gl 是 group_id，两种类型都试一下
  return cache.has(Number(uin)) || cache.has(String(uin))
}

/** 各家实现里，好友 / 群号可能叫的名字 */
const FRIEND_ID_KEYS = ['user_id', 'uin', 'qq', 'id']
const GROUP_ID_KEYS = ['group_id', 'gid', 'id']
/** 列表可能直接是数组，也可能包在这些字段下 */
const LIST_WRAP_KEYS = ['friends', 'groups', 'list', 'data']
/**
 * 逐个尝试的接口。
 *
 * `get_friends_with_category` 是 LLOneBot 的扩展，按好友分组返回
 * （`[{categoryName, buddyList: [...]}]`）。标准的 `get_friend_list` 在有些版本上会给个
 * 空数组，那就换它试试。
 */
const FRIEND_APIS = ['get_friend_list', 'get_friends_with_category']
const GROUP_APIS = ['get_group_list']
/** 兜底也失败时，只警告一次，别每次刷新都刷一行 */
const warned = new Set()

/** 把响应里的列表挖出来，顺带展平「按分组」那种结构 */
function pickList(res) {
  // sendApi 回来的是个 Proxy，data 里的字段直接取得到
  const raw = res?.data ?? res
  if (Array.isArray(raw)) {
    // 分组结构：每组一个 buddyList
    if (raw.some((it) => Array.isArray(it?.buddyList))) {
      return raw.flatMap((it) => (Array.isArray(it?.buddyList) ? it.buddyList : []))
    }
    return raw
  }
  return LIST_WRAP_KEYS.map((k) => raw?.[k]).find(Array.isArray) ?? []
}

/**
 * 一句话描述协议端到底回了什么。
 *
 * 「没有返回可用数据」这种话对排查毫无帮助 —— 得说清是抛错了、给了空数组、还是结构没认出来。
 */
function describe(res, arr) {
  const raw = res?.data ?? res
  if (Array.isArray(raw)) {
    return raw.length === arr.length ? `数组 ${raw.length} 项` : `数组 ${raw.length} 项 → 可用 ${arr.length}`
  }
  if (raw && typeof raw === 'object') {
    return `对象 {${Object.keys(raw).slice(0, 6).join(', ')}} → 可用 ${arr.length}`
  }
  return `${typeof raw} ${JSON.stringify(raw ?? null)?.slice(0, 40)}`
}

/**
 * 把列表合并进缓存。
 *
 * @return {{added: number, matched: number, ids: Array, sampleKeys: string[]}}
 *   `matched` 是认出号码的项数 —— **判成功要看它，不是 added**。协议端给的人本来就都在缓存里
 *   （机器人常常只加了主人一个好友）时 added 是 0，那也是「拿到了」，不是「取不到」。
 *   `sampleKeys` 只在认不出号码时填，用来告诉用户字段究竟叫什么。
 */
function mergeInto(bot, isGroup, arr) {
  const cache = isGroup ? bot.gl : bot.fl
  if (!(cache instanceof Map)) return {added: 0, matched: 0, ids: [], sampleKeys: []}
  const idKeys = isGroup ? GROUP_ID_KEYS : FRIEND_ID_KEYS
  const idField = isGroup ? 'group_id' : 'user_id'
  let added = 0
  let matched = 0
  const ids = []
  const sampleKeys = []
  for (const it of arr) {
    if (!it || typeof it !== 'object') continue
    const found = idKeys.map((k) => it[k]).find((v) => v != null && v !== '')
    if (found == null) {
      if (!sampleKeys.length) sampleKeys.push(...Object.keys(it).slice(0, 8))
      continue
    }
    matched++
    // 缓存的 key 用数字，跟适配器和 lib/bot.js 的取法保持一致
    const key = Number(found) || found
    if (ids.length < 5) ids.push(key)
    if (!cache.has(key)) added++
    // 补齐标准字段名，前端和 lib/bot.js 都按它取
    cache.set(key, {...it, [idField]: key})
  }
  return {added, matched, ids, sampleKeys}
}

/**
 * 自己调 OneBot 的接口，把列表合并进缓存。
 *
 * 适配器那套（`plugins/adapter/OneBotv11.js` 的 `getFriendMap`）有两个前提：返回的一定是
 * 数组、每项的号码一定叫 `user_id`。任一条不成立就会拿到一个空 Map，而它是
 * `data.bot.fl = map` **整体替换** —— 连之前 `getFriendInfo` 写进去的条目都一起清掉，
 * 于是页面上就只剩机器人自己（面板 pick 过它，那是替换之后才写回去的）。
 *
 * 所以这里自己来一遍：接口逐个试、字段名多认几个、写入用**合并**而不是替换。
 *
 * @return {Promise<{added: number, matched: number, tried: string[]}|null>}
 *   null 表示这个账号压根没法调接口（比如 stdin 这种伪账号），跟「调了但是空」不是一回事
 */
async function loadViaApi(bot, isGroup) {
  if (typeof bot?.sendApi !== 'function') return null
  const tried = []
  for (const api of isGroup ? GROUP_APIS : FRIEND_APIS) {
    let arr = []
    let res
    try {
      res = await bot.sendApi(api)
      arr = pickList(res)
    } catch (err) {
      tried.push(`${api}: 抛错 ${err?.message ?? err}`)
      continue
    }
    if (!arr.length) {
      tried.push(`${api}: ${describe(res, arr)}`)
      continue
    }
    const {added, matched, ids, sampleKeys} = mergeInto(bot, isGroup, arr)
    if (matched) {
      // 把号码列出来 —— 「1 项」到底是主人还是机器人自己，只有这样才看得出来
      tried.push(`${api}: ${describe(res, arr)}，取到 ${matched} 个 [${ids.join(', ')}]（新增 ${added}）`)
      return {added, matched, ids, tried}
    }
    // 认不出号码：把实际的键名报出来，才知道该往 ID_KEYS 里补什么
    tried.push(`${api}: ${describe(res, arr)}，认不出号码字段，键有 {${sampleKeys.join(', ')}}`)
  }
  return {added: 0, matched: 0, ids: [], tried}
}

/**
 * 确保好友 / 群列表已经加载过。
 *
 * `Bot.getFriendMap()`（lib/bot.js）只是把各账号的 `bot.fl` 合并起来读，**不会主动请求**；
 * 真正去问协议端的是适配器挂在账号上的同名方法 `bot.getFriendMap()`，而适配器只在连接时
 * 调了一次，既没 await 也没 catch（见 plugins/adapter/OneBotv11.js 的 `data.bot.getFriendMap()`）。
 * 那一次要是失败了或还没跑完 —— QQ 刚启动、协议端还没就绪时很常见 —— `bot.fl` 就一直是
 * 初始化时那个空 Map，面板上于是「好友 0 个」「私聊列表只有机器人自己」。
 *
 * 两级兜底：先让适配器重新拉一遍（它会回填 `bot.fl` / `bot.gl`），还是空就自己调标准接口，
 * 见 {@link loadViaApi}。
 *
 * @param {'friend'|'group'} kind
 * @param {string} [botId] 只管这一个账号，缺省管所有在线账号
 */
export async function ensureContacts(kind = 'friend', botId = '') {
  const isGroup = kind === 'group'
  const wanted = String(botId ?? '').trim()
  /**
   * 自动兜底时跳过伪账号（stdin、官bot 沙盒、JiuLi 的 mock）。
   *
   * 它们的关系链天生是空的，去问协议端只会拿到一个空响应 —— 白跑一趟，还会把
   * 「取不到群列表（mock）」这种噪音写进日志。用户自己指定了账号就照做，不拦。
   */
  const uins = wanted
    ? [wanted]
    : listBots().filter((it) => !isFakeAccount(it.uin)).map((it) => it.uin)

  await Promise.all(uins.map(async (uin) => {
    // 这是尽力而为的兜底，本身出任何岔子都不该让「读列表」失败
    try {
      const bot = botOf(uin)
      if (!bot) return
      if (!looksEmpty(isGroup ? bot.gl : bot.fl, uin)) return

      const key = `${uin}:${kind}`
      if (pending.has(key)) return pending.get(key)
      if (Date.now() < (nextTry.get(key) ?? 0)) return

      // 账号级的那个才会真的请求协议端；全局 Bot 上的同名方法只读缓存
      const load = isGroup ? bot.getGroupMap : bot.getFriendMap
      const name = isGroup ? '群' : '好友'

      // 先占住，别让同一时刻涌进来的请求各发一遍（pending 要等下面 task 建好才生效）
      nextTry.set(key, Date.now() + RELOAD_TTL)
      const task = (async () => {
        try {
          /** 有任何一层是「抛错」而不是「干净地返回空」—— 多半是协议端还没就绪，值得早点重试 */
          let failed = false
          if (typeof load === 'function') {
            try {
              await load.call(bot)
            } catch (err) {
              // 适配器认死 user_id 字段、返回的不是数组就会在这儿炸，下面还有一层兜底
              failed = true
              logger?.debug?.(`[Guoba] 适配器拉取${name}列表失败（${uin}）：${err?.message ?? err}`)
            }
          }
          // 适配器那套拿到空数组还会把缓存整个替换掉，所以拉完得再看一眼
          if (!looksEmpty(isGroup ? bot.gl : bot.fl, uin)) return

          let result = null
          try {
            result = await loadViaApi(bot, isGroup)
          } catch (err) {
            failed = true
            logger?.debug?.(`[Guoba] 自行拉取${name}列表失败（${uin}）：${err?.message ?? err}`)
          }

          // null：这个账号压根没法调接口（stdin 这类伪账号，它的 fl 里天生就只有自己一条）。
          // 那不是「取不到」，不该拿它去警告用户 —— 但适配器那步要是抛过错，仍算失败
          if (!result) {
            if (failed) nextTry.set(key, Date.now() + RETRY_TTL)
            return
          }
          if (result.matched) {
            /**
             * 判成功看 matched 而不是 added。机器人常常只加了主人一个好友，协议端给的那个人
             * 早就在缓存里了 —— added 是 0，但列表确实是拿到了的，这时候警告纯属误报。
             */
            if (result.added) {
              // 带上号码：只取回一两个时，得看得出到底是主人还是机器人自己
              logger?.mark?.(`[Guoba] 适配器没拉到${name}列表，已自行取回 ${result.added} 个`
                + ` [${result.ids.join(', ')}]（${uin}）`)
            } else {
              logger?.debug?.(`[Guoba] ${name}列表已是协议端给的全部（${uin}）：${result.tried.join('；')}`)
            }
            return
          }
          // 报错过就早点再试；干净地返回了空（新号、只进群不加好友）就按长间隔来
          if (failed) nextTry.set(key, Date.now() + RETRY_TTL)
          if (!warned.has(key)) {
            // 只提醒一次：面板每次刷新都会走到这儿
            warned.add(key)
            // 把每个接口实际回了什么都列出来 —— 只说「没有可用数据」根本没法查
            logger?.warn?.(`[Guoba] 取不到${name}列表（${uin}）：${result.tried.join('；')}`)
          }
        } catch (err) {
          // 顺序要紧：先放开重试窗口再打日志。日志本身要是出了岔子（logger 还没就位之类），
          // 重试时机不能跟着一起丢 —— 那会让这个账号在整个长间隔里都不再尝试
          nextTry.set(key, Date.now() + RETRY_TTL)
          logger?.debug?.(`[Guoba] 重新拉取${name}列表失败（${uin}）：${err?.message ?? err}`)
        }
      })()
      pending.set(key, task)
      /**
       * 清理挂在 `.finally` 上，不能写进上面那个 try 的 finally 块里。
       *
       * async 函数体在遇到第一个 await 之前是**同步**跑的：`load` 要是同步抛错（参数校验之类），
       * try/catch/finally 会在 `pending.set` 之前就跑完，那句 delete 删的是还不存在的 key ——
       * 于是 key 永久留在 pending 里，这个账号再也不会重试。`.finally` 的回调走微任务，
       * 一定晚于同步的 set。
       */
      task.finally(() => pending.delete(key))
      return task
    } catch (err) {
      logger?.debug?.(`[Guoba] 兜底加载联系人出错（${uin}）：${err?.message ?? err}`)
    }
  }))
}

/**
 * 可用账号列表。
 *
 * 判据与 StatusService 一致：`Bot.bots` 上挂着 logger、_events 这类非账号属性，
 * 甚至有插件往上塞自己的东西，只有带 adapter 的才是真账号。
 *
 * 顺序上把 stdin、官bot 沙盒这类伪账号排到最后，原因见下面的 sort。
 */
export function listBots() {
  const uins = []
  const push = (v) => {
    const uin = String(v ?? '').trim()
    if (uin && !uins.includes(uin)) uins.push(uin)
  }

  if (Array.isArray(Bot?.uin)) Bot.uin.forEach(push)
  else if (Bot?.uin) push(Bot.uin)

  for (const [key, value] of Object.entries(Bot?.bots ?? {})) {
    if (value && typeof value === 'object' && value.adapter) push(key)
  }

  const list = uins.map((uin) => {
    // V3 单账号下没有 Bot.bots，Bot 自己就是那个账号，昵称只能从它身上取
    const bot = botOf(uin)
    return {
      uin,
      nickname: typeof bot?.nickname === 'string' ? bot.nickname : '',
      adapter: typeof bot?.adapter?.name === 'string' ? bot.adapter.name : '',
      /**
       * QQBot 的 appid，前端拼 openid 头像要用。
       * 不等于 uin —— 有的 fork 用机器人 QQ 号当 self_id，appid 只在 Bot 实例上。
       */
      appId: botAppId(uin),
    }
  })

  /**
   * 伪账号沉到最后。
   *
   * 面板有好几处是拿列表第一项当「当前账号」（顶栏的昵称头像、沙盒的默认 selfId），
   * 而 stdin 往往正好排在最前 —— 它不用登录，注册得比任何真账号都早。
   * 不整个滤掉：沙盒和消息记录里它仍然是个能选的目标。
   * V8 的 sort 是稳定的，真账号之间的原有顺序不会被打乱。
   */
  return list.sort((a, b) => Number(isFakeAccount(a.uin)) - Number(isFakeAccount(b.uin)))
}

/**
 * 「机器人本体」是哪个账号 —— 顶栏的昵称和头像用它。
 *
 * 只认真账号：stdin 的昵称就是「标准输入」，拿它当本体的话，用户在面板上看到的
 * 就是这四个字和一个「标」字头像。真账号一个都没上线时返回 undefined，由调用方兜底 ——
 * 别退回 `Bot.nickname`，TRSS 的 Proxy 会把它重定向到随机一个在线账号
 * （lib/bot.js 里 uin.toJSON 的随机 + 60 秒缓存），只有 stdin 在线时又绕回「标准输入」。
 */
export function mainBot() {
  return listBots().find((it) => !isFakeAccount(it.uin))
}

/**
 * 账号对应的 bot 实例。
 *
 * V3 单账号下没有 `Bot.bots`，Bot 自己就是那个账号（判据同 {@link listBots}）。
 */
export function botOf(uin) {
  const botId = String(uin ?? '').trim()
  if (!botId) return null
  return Bot?.bots?.[botId] ?? (Bot?.[botId]?.adapter ? Bot[botId] : null) ?? (String(Bot?.uin) === botId ? Bot : null)
}

/**
 * 会话身份：同一个会话在列表里只算一条。
 *
 * QQBot 的群 / 好友 id 是 `${selfId}:${openid}` 复合形式，协议端偶尔还会给裸 openid；
 * 两种写法发出去是同一个群 / 同一个人，按纯 openid 收成一条。
 * 其余适配器仍按原 id 区分 —— OneBot 系同一个群在两个号下是两条独立会话，不能合。
 */
export function contactIdentity(botId, kind, id) {
  const owner = String(botId ?? '').trim()
  const type = kind === 'friend' ? 'friend' : 'group'
  const sid = String(id ?? '').trim()
  const key = sid && isQQBot(botOf(owner)) ? pureOpenid(sid) : sid
  return `${owner}:${type}:${key}`
}

/**
 * 同一个会话的几种 id 写法里该留哪个。
 *
 * QQBot-Plugin 的黑名单、群成员等接口认 `${selfId}:${openid}` 整串，所以本账号的复合 id
 * 优先；裸 openid 次之（发送只取最后一段，仍然发得出去）；别的账号前缀垫底。
 */
export function contactIdRank(botId, id) {
  const owner = String(botId ?? '').trim()
  const sid = String(id ?? '').trim()
  const i = sid.lastIndexOf(':')
  if (i === -1) return 1
  return sid.slice(0, i) === owner ? 2 : 0
}

/**
 * 同一个会话在缓存里的全部 id 写法（本账号的复合 id、裸 openid 等）。
 *
 * 置顶 / 备注 / 拉黑都按会话 key 存，重复条目被收掉之后，用户之前可能在旧写法上设过 ——
 * 显示时要把这些别名一起看，设置时也要一起写，不然会出现「取消置顶取消不掉」。
 */
export function contactAliases(botId, kind, id) {
  const owner = String(botId ?? '').trim()
  const sid = String(id ?? '').trim()
  const out = new Set()
  if (!sid) return []
  out.add(sid)
  if (!isQQBot(botOf(owner))) return [...out]
  const pure = pureOpenid(sid)
  const cache = kind === 'friend' ? botOf(owner)?.fl : botOf(owner)?.gl
  if (!(cache instanceof Map)) return [...out]
  for (const key of cache.keys()) {
    const candidate = String(key)
    if (pureOpenid(candidate) === pure) out.add(candidate)
  }
  // 排序只为输出稳定：本账号复合 id、裸 id、别的账号前缀
  return [...out].sort((a, b) => contactIdRank(owner, b) - contactIdRank(owner, a))
}

/**
 * 把协议端给的 id 归到缓存里现有的那份写法，缓存里没有就原样返回。
 *
 * 消息事件带的 group_id 可能是裸 openid，而 `bot.gl` 里存的是复合 id；不归到同一份的话，
 * 实时消息会落进另一个会话 key，列表上看着是两条、点开一条却没有新消息。
 */
export function canonicalContactId(botId, kind, id) {
  const owner = String(botId ?? '').trim()
  const sid = String(id ?? '').trim()
  if (!sid || !isQQBot(botOf(owner))) return sid
  const pure = pureOpenid(sid)
  if (!pure) return sid
  const cache = kind === 'friend' ? botOf(owner)?.fl : botOf(owner)?.gl
  if (!(cache instanceof Map)) return sid
  let best = sid
  let bestRank = contactIdRank(owner, sid)
  for (const key of cache.keys()) {
    const candidate = String(key)
    if (pureOpenid(candidate) !== pure) continue
    const rank = contactIdRank(owner, candidate)
    if (rank > bestRank) {
      best = candidate
      bestRank = rank
    }
  }
  return best
}

/**
 * 按账号展开的好友 / 群条目，`[id, 信息]` 数组，信息里补好 `bot_id`。
 *
 * 不能用 `Bot.getGroupMap()` / `getFriendMap()`：它们是 `Map<号码, 信息>`，几个账号都在
 * 同一个群（或加了同一个人）时号码一样只能留一条，后遍历到的账号把前一个顶掉 ——
 * 表现就是那个群只在其中一个号下面出现，其余号里直接没有。
 *
 * 这里按账号各读各的 `bot.gl` / `bot.fl`，同一个号码有多少个账号就有多少条。
 *
 * @param kind 'group' | 'friend'
 */
export function listContacts(kind = 'group') {
  const isGroup = kind !== 'friend'
  const out = []
  for (const {uin} of listBots()) {
    const cache = isGroup ? botOf(uin)?.gl : botOf(uin)?.fl
    if (!(cache instanceof Map)) continue
    for (const [id, info] of cache) {
      if (!info || typeof info !== 'object') continue
      // 缓存条目本身不带 bot_id，补上之后形状跟 getGroupMap 拼出来的那份一致
      out.push([id, {...info, bot_id: uin}])
    }
  }
  return out
}

/** 这个账号自己的好友 / 群表里有没有这一条 */
export function hasContact(botId, kind, id) {
  const cache = kind === 'friend' ? botOf(botId)?.fl : botOf(botId)?.gl
  if (!(cache instanceof Map)) {
    // 拿不到账号实例时退回全局表：宁可判成「是」，也别把本号真实的临时会话漏记
    const global = kind === 'friend' ? Bot.getFriendMap?.() : Bot.getGroupMap?.()
    if (!(global instanceof Map)) return false
    const sid = Number(id) || id
    return global.has(sid) || global.has(String(sid))
  }
  const sid = Number(id) || id
  return cache.has(sid) || cache.has(String(sid))
}
