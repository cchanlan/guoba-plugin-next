import fs from 'node:fs'
import path from 'node:path'
import YAML from 'yaml'
import {GuobaError} from '#guoba.framework'
import {_paths} from '#guoba.platform'
import {isJiuLi} from '../../../../utils/hostLog.js'

// 旧安装的用户 YAML 可能比运行中的框架少好几项。只用宿主模板声明的能力，
// 不按锅巴版本猜默认值，也不把 JiuLi 专有字段带进其他 TRSS 分支。
function defaults(name) {
  if (!isJiuLi) return {}
  try {
    return YAML.parse(fs.readFileSync(path.join(_paths.root, 'config/default_config', `${name}.yaml`), 'utf8')) ?? {}
  } catch {
    return {}
  }
}

const bot = defaults('bot')
const perf = defaults('jiuli').perf ?? {}
const number = (field, label, bottomHelpMessage, min = 0) => ({
  field, label, bottomHelpMessage, component: 'InputNumber', componentProps: {min, precision: 0},
})
const toggle = (field, label, bottomHelpMessage) => ({field, label, bottomHelpMessage, component: 'Switch'})
const botFields = [
  {
    field: 'log_style', label: '日志风格', component: 'Select',
    componentProps: {options: [{label: '原版箭头', value: 'default'}, {label: '彩色徽章', value: 'badge'}]},
  },
  number('log_dedupe', '重复日志折叠', '单位为秒，填 0 不折叠。日志文件保留每一条记录。'),
  toggle('log_msg', '记录消息内容', '关闭后只记录插件执行情况。'),
  number('log_msg_length', '消息预览长度', '每条消息最多显示的字符数。'),
  number('log_rule_length', '命中规则长度', '最多显示的规则字符数，填 0 不截断。'),
  toggle('no_handler_tip', '指令无响应提示', '命中规则但没有插件响应时，发送一条提示。'),
  {field: 'no_handler_tip_prefix', label: '提示指令前缀', component: 'Input',
    bottomHelpMessage: '多个前缀用英文逗号分隔，填 * 不限制前缀。'},
  number('max_old_space_size', 'V8 老生代上限', '单位为 MB，填 0 自动分配。修改后需重启机器人。'),
  toggle('reload_restart_on_error', '重载失败自动重启', '热重载遇到模块初始化错误时，自动重启机器人。'),
].filter(({field}) => Object.hasOwn(bot, field))

export const botExtras = botFields.map(schema => ({...schema, defaultValue: bot[schema.field]}))
export const groupExtras = defaults('group').default?.onlyReplyMaster === undefined ? [] : [{
  field: 'onlyReplyMaster', label: '只响应主人', component: 'Select',
  componentProps: {allowClear: false, placeholder: '沿用默认设置', options: [
    {label: '所有人', value: 0}, {label: '仅主人', value: 1},
  ]},
  bottomHelpMessage: '开启后忽略非主人的消息，不发送权限提示。',
}]
export const inviteExtras = defaults('other').autoGroup === undefined ? [] : [{
  field: 'autoGroup', label: '自动同意群邀请', component: 'RadioGroup',
  componentProps: {options: [{label: '仅主人', value: 0}, {label: '所有人', value: 1}]},
  defaultValue: 0,
}]

// 新内核默认 auto，旧内核只认正整数；手动并发数不受自动模式的 8 路上限限制。
const auto = perf.load_concurrency === 'auto'
const perfFields = [
  auto ? {
    field: 'load_concurrency', label: '插件加载并发数', component: 'Input', required: true,
    bottomHelpMessage: '填 auto 按 CPU 自动选择 1～8，或填正整数。填 1 串行加载。',
    rules: [{pattern: '^(auto|[1-9][0-9]*)$', message: '请填写 auto 或正整数'}],
  } : number('load_concurrency', '插件加载并发数', '填 1 串行加载。', 1),
  number('reload_limit', '单插件重载上限', '同一插件反复触发自身重载时暂停监听，填 0 不限制。'),
  number('reload_window', '重载统计时长', '统计单个插件重载次数的时间范围，单位为秒。', 1),
  number('reload_global_limit', '重载告警阈值', '每分钟重载次数超过此值时告警，填 0 关闭。'),
].filter(({field}) => Object.hasOwn(perf, field))

export const perfFile = '/config/config/jiuli.yaml'
export const perfCards = !perfFields.length || !fs.existsSync(path.join(_paths.root, perfFile)) ? [] : [{
  key: 'system.jiuli', title: 'JiuLi 插件加载', desc: '加载并发数在下次启动时生效',
  schemas: perfFields.map(schema => ({...schema, field: `perf.${schema.field}`, defaultValue: perf[schema.field]})),
}]

// 锅巴表单会回传整份数据。只读写本卡片的性能项，避免连带写回兼容模式等无关配置。
export function perfData(action, data, current) {
  const selected = {}
  for (const {field, componentProps} of perfFields) {
    const value = data?.perf?.[field]
    if (value == null) continue
    if (action === 'set' && current?.perf?.[field] === undefined && value === perf[field]) continue
    if (action === 'get' || (auto && field === 'load_concurrency' && value === 'auto')) {
      selected[field] = value
      continue
    }
    if (typeof value !== 'number' && typeof value !== 'string') throw new GuobaError('插件加载设置格式不正确')
    const n = Number(value)
    if (!/^[0-9]+$/.test(String(value)) || !Number.isSafeInteger(n) || n < (componentProps?.min ?? 1)) {
      throw new GuobaError(field === 'load_concurrency' && auto ? '插件加载并发数请填写 auto 或正整数' : '请检查插件加载和重载设置中的数字')
    }
    selected[field] = n
  }
  return action === 'set' && !Object.keys(selected).length ? {} : {perf: selected}
}
