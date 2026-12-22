import path from 'path'
import {readProxySettings, normalizeProxySettings} from './server/utils/githubProxy.js'
import lodash from 'lodash'
import { _paths, cfg } from '#guoba.platform'

// 支持锅巴
export function supportGuoba () {
  return {
    // 插件信息，将会显示在前端页面
    // 如果你的插件没有在插件库里，那么需要填上补充信息
    // 如果存在的话，那么填不填就无所谓了，填了就以你的信息为准
    pluginInfo: {
      // name 为插件唯一标识，尽量不要与其他插件重复
      name: 'guoba-plugin',
      // title 为显示名称
      title: 'Guoba-Plugin',
      // 插件描述
      description: '主要提供后台管理界面',
      // 作者可以为字符串也可以为数组，当有多个作者时建议使用数组
      author: [
        '@zolay-poi',
        '@Guoba-Yunzai'
      ],
      // 作者主页地址。若author为数组，则authorLink也需要为数组，且需要与author一一对应
      authorLink: [
        'https://github.com/zolay-poi',
        'https://github.com/guoba-yunzai'
      ],
      // 仓库地址
      link: 'https://github.com/cchanlan/guoba-plugin-next',
      isV3: true,
      isV2: false,
      // 是否显示在左侧菜单，可选值：auto、true、false
      // 当为 auto 时，如果配置项大于等于 3 个，则显示在左侧菜单
      showInMenu: 'auto',
      // 显示图标，此为个性化配置
      // 图标可在 https://icon-sets.iconify.design 这里进行搜索
      icon: 'mdi:stove',
      // 图标颜色，例：#FF0000 或 rgb(255, 0, 0)
      iconColor: '#d19f56',
      // 如果想要显示成图片，也可以填写图标路径（绝对路径）
      iconPath: path.join(_paths.pluginRoot, 'resources/images/icon.png')
    },
    // 配置项信息
    configInfo: {
      // 配置项 schemas
      schemas: [
        {
          label: '基础配置',
          // 第一个分组标记开始，无需标记结束
          component: 'SOFT_GROUP_BEGIN'
        },
        {
          field: 'base.loginInGroup',
          label: '允许群聊登录',
          bottomHelpMessage: '允许在群聊里使用`#锅巴登录`，有一定风险，酌情开启',
          // 【组件类型】，可参考
          // https://doc.vvbin.cn/components/introduction.html
          // https://3x.antdv.com/components/overview-cn/
          component: 'Switch'
        },
        {
          field: 'base.onlyCustomAddress',
          label: '仅发送自定义地址',
          bottomHelpMessage: '`#锅巴登录`仅发送自定义地址,不发送内网外网地址',
          component: 'Switch'
        },
        {
          label: 'GitHub 反代',
          component: 'SOFT_GROUP_BEGIN'
        },
        {
          field: 'base.githubProxy',
          label: '安装与还原线路',
          component: 'GGithubProxy',
          block: true,
        },
        {
          field: 'base.gitInstallWhitelist',
          label: 'Git安装白名单',
          helpMessage: '只允许从白名单中的域名安装插件',
          bottomHelpMessage: '每行一个域名，例如：github.com',
          component: 'InputTextArea',
          componentProps: {
            placeholder: '每行一个域名，例如：\ngithub.com\ngitee.com',
          }
        },
        // {
        //   field: 'base.city',
        //   label: '天气城市',
        //   helpMessage: '修改后需要刷新页面才能生效',
        //   bottomHelpMessage: '配置首页天气显示的城市',
        //   component: 'Input',
        //   required: true,
        //   componentProps: {
        //     placeholder: '请输入天气城市',
        //   },
        // },
        // {
        //   field: 'base.checkUpdate',
        //   label: '检查更新',
        //   helpMessage: '启动时和每天凌晨4点自动检查更新，并发送消息提醒（每个版本只提醒一次）',
        //   bottomHelpMessage: '是否自动检查更新，并发送消息提醒',
        //   component: 'Switch',
        // },
        {label:'文件管理',component:'SOFT_GROUP_BEGIN'},
        {field:'fileManager.recycleBin.enabled',label:'启用文件回收站',component:'Switch',bottomHelpMessage:'文件管理删除先移入回收站；关闭后为永久删除。已有回收内容仍可恢复。'},
        {field:'fileManager.recycleBin.maxMiB',label:'回收站容量（MiB）',component:'InputNumber',componentProps:{min:1,max:102400},bottomHelpMessage:'满时拒绝移入，不静默永久删除；可在回收站手动清理。'},
        {field:'fileManager.recycleBin.autoPurgeEnabled',label:'自动清理到期回收',component:'Switch',bottomHelpMessage:'开启后每 6 小时检查一次，并会在移入新文件前顺带清理；异常记录不会被自动删除。'},
        {field:'fileManager.recycleBin.retentionDays',label:'自动清理期限（天）',component:'InputNumber',componentProps:{min:1,max:3650},bottomHelpMessage:'超过这个天数的回收内容会被彻底删除；仅在「自动清理到期回收」开启时生效，默认 30 天。'},
        {field:'fileManager.resumableUploads.maxMiB',label:'断点暂存预算（MiB）',component:'InputNumber',componentProps:{min:512,max:65536},bottomHelpMessage:'按每文件3倍预留。断点绑定当前登录会话，可在文件管理或备份管理的「上传断点」清理。'},
        {
          label: '服务器配置',
          // 第二个分组标记开始
          component: 'SOFT_GROUP_BEGIN'
        },
        {
          field: 'server.host',
          label: '服务器地址',
          bottomHelpMessage: 'auto 为自动获取本机IP地址，仅用于“#锅巴登录”和控制台中',
          component: 'Input',
          required: true,
          componentProps: {
            placeholder: '请输入服务器地址'
          }
        },
        {
          field: 'server.port',
          label: '监听端口号',
          helpMessage: '修改后需要重启才能生效',
          bottomHelpMessage: '如果不想要端口号，请输入 80',
          component: 'InputNumber',
          required: true,
          componentProps: {
            min: 1,
            max: 65535,
            placeholder: '请输入监听端口号'
          }
        },
        {
          field: 'server.splicePort',
          label: '拼接端口号',
          bottomHelpMessage: '是否需要在服务器地址后拼接端口号',
          component: 'Switch'
        },
        // {
        //   field: 'server.showAllIp',
        //   label: '显示所有IP',
        //   bottomHelpMessage: '当host为auto时，是否在使用"#锅巴登录"时显示所有IP地址',
        //   component: 'Switch',
        // },
        {
          field: 'server.ICPNo',
          label: 'ICP备案号',
          helpMessage: '如果要将网站放到公网上使用「域名」访问，则需要填写备案号，否则可能会面临被禁止访问的风险！',
          bottomHelpMessage: '填写你的域名ICP备案号，会显示在页面底部',
          component: 'Input',
          componentProps: {
            placeholder: '请输入ICP备案号',
            // 是否去除首尾空格，默认为 true，传 false 则保留首尾空格
            trimValue: false
          }
        },
        {
          label: '网页截图',
          // 第三个分组标记开始
          component: 'SOFT_GROUP_BEGIN'
        },
        {
          field: 'webShot.enable',
          label: '启用网页截图',
          helpMessage: '开启后，群里发一个网址就会自动截图预览',
          bottomHelpMessage: '默认关闭：开启后服务器会去访问群友发的任意网址，请自行斟酌',
          component: 'Switch'
        },
        {
          field: 'webShot.masterOnly',
          label: '仅主人可用',
          helpMessage: '开启后，群友发的链接会被直接忽略，不回任何提示',
          bottomHelpMessage: '建议保持开启：个别页面会把服务器的网络信息印在图上，只有自己用风险小得多',
          component: 'Switch'
        },
        {
          field: 'webShot.loadTimeout',
          label: '加载超时（秒）',
          bottomHelpMessage: '页面最长等这么久，超时就算截图失败',
          component: 'InputNumber',
          componentProps: {
            min: 5,
            max: 120,
            placeholder: '默认 25 秒'
          }
        },
        {
          field: 'webShot.extraWait',
          label: '额外等待（秒）',
          bottomHelpMessage: '页面加载完后再等一会儿，等图片和动效出来。截出来发白就调大一点',
          component: 'InputNumber',
          componentProps: {
            min: 0,
            max: 30,
            placeholder: '默认 2 秒'
          }
        },
        {
          field: 'webShot.autoScroll',
          label: '滚动整页',
          bottomHelpMessage: '滚一遍页面把懒加载的图片都触发出来。长页面会慢几秒，关掉更快',
          component: 'Switch'
        },
        {
          field: 'webShot.maxHeight',
          label: '长图上限（像素）',
          helpMessage: '页面比这个高度还长时，只截前面这一段',
          bottomHelpMessage: '防止超长页面截出巨图发不出去。0 表示不限高',
          component: 'InputNumber',
          componentProps: {
            min: 0,
            max: 16000,
            placeholder: '默认 12000'
          }
        },
        {
          field: 'webShot.proxy',
          label: '代理地址',
          bottomHelpMessage: '访问 GitHub 这类外网站要用，留空则永远直连。例：http://127.0.0.1:7890',
          component: 'Input',
          componentProps: {
            placeholder: '留空不使用代理'
          }
        },
        {
          field: 'webShot.proxyFirst',
          label: '优先走代理',
          bottomHelpMessage: '关闭时先直连、失败再走代理（国内站更快，推荐关闭）',
          component: 'Switch'
        },
        {
          field: 'webShot.blockPrivate',
          label: '拦截内网地址',
          helpMessage: '建议保持开启，否则群友可以用链接探测你的内网',
          bottomHelpMessage: '连页面跳转和 iframe 一起拦。查 IP 的网站也不给截，免得把服务器 IP 发到群里',
          component: 'Switch'
        },
        {
          field: 'webShot.skipUnworthy',
          label: '跳过没内容的页面',
          helpMessage: '只发能看到页面内容的图',
          bottomHelpMessage: '要过人机验证的、要登录才能看的、打不开报错的、整页空白的，都不发图也不回话',
          component: 'Switch'
        },
        {
          field: 'webShot.blacklist',
          label: '网址黑名单',
          bottomHelpMessage: '这些域名不截图，每行一个，子域名一起生效。例：example.com',
          component: 'InputTextArea',
          componentProps: {
            placeholder: '每行一个域名，例如：\nexample.com\nbad-site.net'
          }
        }
      ],
      // 获取配置数据方法（用于前端填充显示数据）
      getConfigData () {
        let config = lodash.omit(cfg.merged, ['jwt', 'auth'])
        lodash.set(config, 'base.githubProxy', readProxySettings(cfg.config.reader.jsonData))
        let host = lodash.get(config, 'server.host')
        if (Array.isArray(host)) {
          lodash.set(config, 'server.host', host[0])
        }
        let whitelist = lodash.get(config, 'base.gitInstallWhitelist')
        if (Array.isArray(whitelist)) {
          lodash.set(config, 'base.gitInstallWhitelist', whitelist.join('\n'))
        }
        // 网址黑名单同样是「一行一个」的文本框
        let shotBlacklist = lodash.get(config, 'webShot.blacklist')
        if (Array.isArray(shotBlacklist)) {
          lodash.set(config, 'webShot.blacklist', shotBlacklist.join('\n'))
        }
        return config
      },
      // 设置配置的方法（前端点确定后调用的方法）
      setConfigData (data, { Result }) {
        let config = {}
        for (let [keyPath, value] of Object.entries(data)) {
          // 特殊处理 server.host
          if (keyPath === 'server.host') {
            let host = cfg.get('server.host')
            if (Array.isArray(host)) {
              host[0] = value
              value = host
            }
          }
          if (
            (keyPath === 'base.gitInstallWhitelist' || keyPath === 'webShot.blacklist') &&
            typeof value === 'string'
          ) {
            value = value.split('\n').map(s => s.trim()).filter(Boolean)
          }
          if (keyPath === 'base.githubProxy') {
            try { value = normalizeProxySettings(value) }
            catch (err) { return Result.error(err.message) }
          }
          lodash.set(config, keyPath, value)
        }
        config = lodash.merge({}, cfg.merged, config)
        if (!Object.hasOwn(data, 'base.githubProxy') && cfg.config.reader.jsonData.base?.githubProxy) {
          config.base.githubProxy = readProxySettings(cfg.config.reader.jsonData)
        }
        if (Object.hasOwn(data, 'base.githubProxy')) {
          config.base.githubProxy = normalizeProxySettings(data['base.githubProxy'])
          delete config.base.githubReverseProxy
          delete config.base.githubProxyUrl
          if (config.backup) delete config.backup.githubProxies
        }
        // 登录凭证只能通过专用安全接口修改，拒绝通用配置表单覆盖。
        config.auth = cfg.merged.auth
        config.jwt = cfg.merged.jwt
        cfg.config.reader.setData(config)
        return Result.ok({}, '保存成功~')
      }
    }
  }
}
