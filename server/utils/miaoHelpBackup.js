import fs from 'node:fs'
import lodash from 'lodash'
import GuobaError from '../../framework/src/components/GuobaError.js'

// V1 支持手写 JS 字面量（单引号、注释等），恢复时只提取数据，不执行备份文件。
function literal(node) {
  if (node?.type === 'Literal') {
    const {value} = node
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) {
      return value
    }
  }
  if (node?.type === 'UnaryExpression' && node.operator === '-' && Number.isFinite(node.argument.value)) {
    return -node.argument.value
  }
  if (node?.type === 'ArrayExpression') return node.elements.map(literal)
  if (node?.type === 'ObjectExpression') {
    const result = {}
    for (const prop of node.properties) {
      if (prop.type !== 'Property' || prop.computed || prop.kind !== 'init') throw new SyntaxError()
      const key = prop.key.type === 'Identifier' ? prop.key.name : prop.key.value
      if (key === '__proto__') throw new SyntaxError()
      result[key] = literal(prop.value)
    }
    return result
  }
  throw new SyntaxError()
}

export async function readMiaoHelpBackup(file) {
  const {parse} = await import('acorn')
  const source = fs.readFileSync(file, 'utf8')
  const data = {}
  try {
    const {body} = parse(source, {sourceType: 'module', ecmaVersion: 2022})
    for (const statement of body) {
      if (statement.type === 'EmptyStatement') continue
      const decl = statement.declaration
      if (statement.type !== 'ExportNamedDeclaration' || decl?.type !== 'VariableDeclaration') {
        throw new SyntaxError()
      }
      for (const {id, init} of decl.declarations) {
        if (!['helpCfg', 'helpList'].includes(id.name)) throw new SyntaxError()
        data[id.name] = literal(init)
      }
    }
  } catch {
    throw new GuobaError('无法解析旧版帮助备份，请检查 help-cfg.js 是否为静态配置')
  }
  if (Array.isArray(data.helpCfg) && data.helpList === undefined) {
    return {helpCfg: {}, helpList: data.helpCfg}
  }
  if ((data.helpCfg === undefined && data.helpList === undefined)
    || (data.helpCfg !== undefined && !lodash.isPlainObject(data.helpCfg))
    || (data.helpList !== undefined && !Array.isArray(data.helpList))) {
    throw new GuobaError('旧版帮助备份缺少有效的 helpCfg 或 helpList')
  }
  return data
}
