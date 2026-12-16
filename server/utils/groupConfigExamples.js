import fs from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import YAML from 'yaml'

function hasTarget(key, bot) {
  if (!bot) return false
  const parts = key.split(':')
  const groupId = parts.pop()
  const botId = parts.join(':')
  const account = botId ? (bot.bots?.[botId] ?? bot[botId]) : bot
  if (groupId === 'default') {
    return Boolean(account || String(bot.uin) === botId)
  }
  const groups = account?.gl
  return Boolean(groups?.has?.(groupId) || groups?.has?.(Number(groupId)))
}

/**
 * 宿主默认文件的非 default 项是安装示例，不应冒充用户添加的群配置。
 * 只过滤与模板完全相同、且不对应当前真实账号/群的示例；不改 YAML、不影响保存。
 */
export function filterGroupConfigExamples(data, examples, bot = globalThis.Bot) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      !examples || typeof examples !== 'object' || Array.isArray(examples)) return data
  return Object.fromEntries(Object.entries(data).filter(([key, value]) => {
    if (key === 'default' || !Object.hasOwn(examples, key)) return true
    try {
      return !isDeepStrictEqual(value, examples[key]) || hasTarget(key, bot)
    } catch {
      // 宿主的账号/群列表暂时不可读时，宁可保留，也不能误隐藏真实配置。
      return true
    }
  }))
}

export function groupConfigForDisplay(data, templatePath) {
  try {
    return filterGroupConfigExamples(data, YAML.parse(fs.readFileSync(templatePath, 'utf8')))
  } catch {
    // 部分宿主没有默认模板或模板暂时不可读，仍然正常展示原配置。
    return data
  }
}
