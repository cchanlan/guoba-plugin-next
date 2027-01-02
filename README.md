# Guoba-Plugin Next

> **交流群：972915804**

`Yunzai-Bot` 的后台管理面板插件。安装后可以在浏览器里管理云崽的配置、插件、日志、消息和文件。

这是基于 [guoba-yunzai/guoba-plugin](https://github.com/guoba-yunzai/guoba-plugin) 的二次开发版本，
不是上游的官方版本。上游原作者为 [@Zolay-Poi](https://gitee.com/zolay-poi)，本项目遵循原项目协议。

## 和上游有什么不同

简单来说：**上游主要负责“登录、改配置、管理插件”，这个版本在此基础上增加了更多日常管理功能。**

- **界面重新做过**：页面更适合手机使用，常用操作更集中，也支持明暗主题。
- **可以直接看日志**：支持实时查看、搜索和筛选日志，也可以通过 `#锅巴日志` 导出。
  - JiuLi：在「配置管理 → 基础配置 → 日志等级」选择 `Command` 并保存，只记录命中的指令和 Mark 及以上日志。运行日志可选「Command 以上」，指令行和日志图显示 `CMD`。筛选不会把之前记录为 Info 的消息改成 CMD。
  - 支持的 JiuLi 版本可设置日志风格、重复折叠、消息与规则预览、指令无响应提示、内存上限、插件加载并发数与热重载限制。群组配置可设「只响应主人」，其他配置可选自动同意谁的群邀请。
- **可以查看和发送消息**：支持会话列表、图片、语音、转发等常见消息；消息旁有 `+1` 按钮，可以快速复读。
- **增加沙盒**：可以在网页里模拟一条消息，查看插件会怎么回复，不会真的发到 QQ。
- **增加数据和文件管理**：可以浏览 Redis、SQLite 和云崽目录，也可以上传、下载、编辑文件及制作备份；回收站支持容量限制、到期自动清理与一键清空。
- **插件管理更完整**：能看到独立 Git 仓库插件、检查更新、批量操作，并在更新前查看冲突。
- **增加网页终端和扩展页面**：终端默认关闭；插件可以接入自己的管理页面，详情见 [自定义页面说明](./docs/custom-page.md)。
- **安全设置更完整**：支持新设备验证、可信设备管理、二级密码、登录冻结和安全审计。
- **增加首页状态和网页截图**：首页可以查看机器人运行状态；收到网址时可以按权限生成网页预览。

原版已有的配置管理、插件配置和 V2 迁移到 V3 等功能仍然保留。

群组配置会略过宿主自带且未修改的示例项，真实群组和自定义配置仍然保留。长群名超出宽度时会省略显示，删除按钮不会被挤出屏幕。

## 支持的框架

- 仅支持 **V3 版 Yunzai-Bot**，V2 只能使用迁移到 V3 的功能。
- 已适配 [Miao-Yunzai](https://github.com/yoimiya-kokomi/Miao-Yunzai)、[TRSS-Yunzai](https://github.com/TimeRainStarSky/Yunzai)、[JiuLi](https://gitee.com/fox-glaze/jiuli) 及常见 fork。
- TRSS 系会按宿主能力自动识别，不要求一定使用固定的框架名称；新安装默认使用独立端口，已有的共享端口配置继续生效。

安装后发送 `#锅巴帮助`，可以查看当前版本支持的指令。

## 安装

请在云崽根目录执行。下面三个地址任选一个即可，内容相同：

```bash
# GitHub
git clone --depth=1 https://github.com/cchanlan/guoba-plugin-next.git ./plugins/Guoba-Plugin/

# 国内网络也可以使用 GitCode 或 Gitee
# git clone --depth=1 https://gitcode.com/ccxhan/guoba-plugin-next.git ./plugins/Guoba-Plugin/
# git clone --depth=1 https://gitee.com/longhengmu/guoba-plugin-next.git ./plugins/Guoba-Plugin/
```

### 安装依赖

如果云崽使用 pnpm：

```bash
pnpm install --filter=guoba-plugin
```

如果云崽使用 npm 或 cnpm：

```bash
npm install express multer jsonwebtoken acorn@8
```

依赖安装完成后重启云崽，控制台会显示面板地址。

### 端口和访问范围

- 新安装默认关闭共享端口，第一次启动会随机生成一个 `20000-59999` 之间的独立端口，并写入锅巴插件目录下的 `config/application.yaml`；以后端口不会自动变化，可以修改 `server.port` 后重启生效。
- 旧用户升级保留原有端口和共享设置；旧配置未填写共享开关时，也沿用旧版行为。
- TRSS 系用户需要共享宿主端口时，可在锅巴插件配置中设置 `server.helloTRSS: true` 并重启。共享模式使用宿主端口，默认路径为 `/guoba`，此时锅巴的 `server.port` 不参与监听；改回 `false` 并重启后使用锅巴自己的端口。
- 默认只允许局域网访问，建议不要把面板端口直接暴露到公网。
- 确实需要外网访问时，可以发送 `#开启锅巴外网`；使用完成后发送 `#关闭锅巴外网`。
- 外网地址只私聊发送给安全通知接收人，不会直接发到群里。
- 在群聊或频道发送 `#锅巴登录` 或 `#锅巴登陆`，默认只私发面板地址给触发指令的主人，失败也不转给其他主人。没收到时请私聊发送 `#锅巴登录`，或查看后台日志。
- 在锅巴插件的「基础配置」中开启「允许群聊登录」后，主人触发指令时，面板地址会直接发到当前群聊或频道，所有成员都能看到。普通协议使用合并转发，官bot 合成一条文本。
- 端口被占用时，锅巴会等待重试，不会关闭已运行的实例。请先在旧实例的终端按 `Ctrl+C`；如果由 PM2 管理，先运行 `pm2 list` 找到旧实例，再执行 `pm2 stop <旧实例名称>`。需要多开时，为独立监听的锅巴在各自 `config/application.yaml` 中设置不同的 `server.port`。

### 机器人掉线时怎么登录？

云崽和锅巴仍在运行时，在登录页点击「获取令牌」或「获取验证码」。如果私聊失败或没有收到发送确认，请在云崽后台控制台搜索 `锅巴登录验证码`。使用 PM2 的用户可以运行 `pm2 logs <应用名> --lines 100`，把 `<应用名>` 换成实际名称。

验证码自申请起 5 分钟内有效。新设备登录仍需输入用户名和密码。私聊成功时后台不打印验证码。PM2 等进程管理器可能保存控制台原文，请限制日志访问权限，不要转发含验证码的日志。

## 更新

可以在面板的「插件管理」中更新，也可以发送：

```text
#锅巴更新
```

## 安全提醒

锅巴可以修改配置和文件，部分功能还可以执行命令，请务必注意：

- 不要把面板端口直接暴露到公网，优先只在内网使用，或配合反向代理和额外鉴权。
- 网页终端默认关闭；开启后等同于给面板使用服务器 Shell 的能力。
- 修改插件、安装插件、备份还原和修改面板配置需要二级密码确认。
- 不建议使用 `root` 用户运行云崽，面板权限与云崽进程权限相同。
- 插件安装/卸载、喵喵帮助备份和皮肤管理只操作对应目录中的直接子项。目录本身是软链接或 Windows 目录联接时会拒绝操作；请在服务器确认链接用途后手动处理，再回到面板重试。

## 致谢

- [guoba-yunzai/guoba-plugin](https://github.com/guoba-yunzai/guoba-plugin) —— 上游项目
- [Yunzai-Bot](https://github.com/yoimiya-kokomi/Yunzai-Bot)、[Miao-Yunzai](https://github.com/yoimiya-kokomi/Miao-Yunzai)、[TRSS-Yunzai](https://github.com/TimeRainStarSky/Yunzai) —— 宿主框架
- [Ant Design Vue](https://antdv.com/)、[Vue](https://vuejs.org/)、[Vite](https://vitejs.dev/)、[Monaco Editor](https://microsoft.github.io/monaco-editor/) —— 前端工具

## 开源协议

[GPL-3.0-or-later](LICENSE) © 2026 cchanlan

本项目基于上游项目二次开发，遵循 GPL-3.0-or-later 协议。
