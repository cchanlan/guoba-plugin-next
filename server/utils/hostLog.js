import {hostName} from '../../adapter/yunzai/version.js'

// log4js 把 Mark 放在 Fatal 之后；JiuLi 的 Mark 低于 Warn，老版本还没有 Command。
// 看正在运行的 logger，不按版本号推断，也不把 commandLogger（日志分流器）当作等级。
export const isJiuLi = hostName === 'jiuli'
const canCommand = isJiuLi && typeof globalThis.logger?.command === 'function'
export const logOrder = isJiuLi
  ? ['trace', 'debug', 'info', ...(canCommand ? ['command'] : []), 'mark', 'warn', 'error', 'fatal']
  : ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'mark']

export const logOptions = [...logOrder, 'off'].map(value => ({
  label: value[0].toUpperCase() + value.slice(1), value,
}))
