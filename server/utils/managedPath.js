import fs from 'node:fs'
import path from 'node:path'
import GuobaError from '../../framework/src/components/GuobaError.js'

/** 插件、皮肤与备份均只管理根目录的一级子项。 */
export function managedPath(root, name) {
  if (typeof name !== 'string' || !name.trim() || /[\\/:\0]/.test(name) || /[. ]$/.test(name)) {
    throw new GuobaError('目录名称不合法')
  }
  const target = path.resolve(root, name)
  if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new GuobaError('此目录是链接，请在服务器确认并手动处理后重试')
  }
  return target
}
