import { setTimeout as sleep } from 'node:timers/promises'
import { once } from 'node:events'

export async function listen(app, port) {
  for (let attempt = 0; ; attempt++) {
    const server = app.listen(port)
    try {
      await once(server, 'listening')
      return server
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || attempt === 3) throw error
      // 每次使用相同监听设置，只等待原服务自行退出。
      logger.mark(`[Guoba] 端口 ${port} 已占用，第 ${attempt + 1} 次重试`)
      await sleep(1000)
    }
  }
}
