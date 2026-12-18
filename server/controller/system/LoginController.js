import {autowired, Result} from '#guoba.framework';
import {ApiController, Constant} from '#guoba.platform'

export class LoginController extends ApiController {

  loginService = autowired('loginService')
  loginSecurityService = autowired('loginSecurityService')

  constructor(guobaApp) {
    super('', guobaApp)
  }

  registerRouters() {
    this.get('/login/status', this.status)
    this.post('/login', this.login)
    this.post('/logout', this.logout)
    this.post('/login/captcha/request', this.captchaRequest)
    // 尚未配置账号时的初始化入口（配置完成后自动停用）
    this.post('/login/code/request', this.codeLoginRequest)
    this.post('/login/code/check', this.codeLoginCheck)
    this.get('/login/security', this.security)
    this.get('/login/security/masters', this.masters)
    this.put('/login/security/credentials', this.setCredentials)
    this.put('/login/security/security-master', this.setSecurityMaster)
    this.delete('/login/security/trusted-ips/:ip', this.revokeIp)
    this.delete('/login/security/trusted-ips', this.clearIps)
    this.post('/login/security/trusted-ips', this.addTrustedIp)
    this.delete('/login/security/trusted-devices/:id', this.revokeDevice)
    this.delete('/login/security/trusted-devices', this.clearDevices)
  }

  async status(req) {
    return Result.ok(this.loginSecurityService.getStatus(req))
  }

  async login(req) {
    try {
      const result = await this.loginSecurityService.login(req, req.body, this.loginService)
      if (result?.captchaRequired) {
        return Result.error(428, result, result.error, 428)
      }
      return Result.ok(result)
    } catch (error) {
      // 登录密码连错 3 次：凭证已被重置，回专用业务码让前端切到验证码登录
      if (error?.credentialsReset) {
        return new Result(Constant.CREDENTIALS_RESET_CODE, {credentialsReset: true}, error.message)
      }
      // 二级密码错误导致的面板冻结
      if (error?.frozen) {
        return new Result(Constant.FROZEN_CODE, {frozen: true}, error.message, 423)
      }
      throw error
    }
  }

  async captchaRequest(req) {
    const result = await this.loginSecurityService.requestCaptcha(req, this.loginService)
    return Result.ok(result, result.pushed ? '验证码已发送给主人' : '请在云崽后台控制台查看验证码')
  }

  async security() {
    return Result.ok(this.loginSecurityService.getSecurity())
  }

  /** 可选的安全通知接收人列表（都是真实主人） */
  async masters() {
    return Result.ok(await this.loginSecurityService.listMasters())
  }

  /** 设置安全通知接收人（冻结 / 重置通知、验证码、解冻指令都只认他） */
  async setSecurityMaster(req) {
    const {currentPassword, userId} = req.body ?? {}
    try {
      return Result.ok(
        await this.loginSecurityService.setSecurityMaster(currentPassword, userId, req),
        '安全通知接收人已保存',
      )
    } catch (error) {
      if (error?.credentialsReset) {
        return new Result(Constant.CREDENTIALS_RESET_CODE, {credentialsReset: true}, error.message)
      }
      throw error
    }
  }

  async setCredentials(req) {
    const {username, password, currentPassword} = req.body ?? {}
    try {
      return Result.ok(
        await this.loginSecurityService.setCredentials(username, password, currentPassword, req),
        '登录凭证已保存',
      )
    } catch (error) {
      if (error?.credentialsReset) {
        return new Result(Constant.CREDENTIALS_RESET_CODE, {credentialsReset: true}, error.message)
      }
      throw error
    }
  }

  async revokeIp(req) {
    return Result.ok(this.loginSecurityService.revokeIp(req.params.ip), '已撤销该IP')
  }

  async clearIps() {
    return Result.ok(this.loginSecurityService.clearIps(), '已清空可信IP')
  }

  async addTrustedIp(req) {
    const data = await this.loginSecurityService.addTrustedIpManually(req.body?.ip, req.body?.note)
    return Result.ok(data, '已添加可信 IP')
  }

  async revokeDevice(req) {
    const data = await this.loginSecurityService.revokeDevice(req.params.id)
    return Result.ok(data, '已撤销该设备')
  }

  async clearDevices() {
    const data = await this.loginSecurityService.clearDevices()
    return Result.ok(data, '已清空可信设备')
  }

  async logout(req) {
    let {token} = req.body
    this.loginService.logout(token)
    return Result.ok(null, '注销成功')
  }

  async codeLoginRequest() {
    if (this.loginSecurityService.configured) return Result.error('旧版验证码登录已停用，请使用用户名和密码')
    const code = await this.loginService.codeLoginRequest()
    if (code) {
      const pushed = await this.loginService.deliverLoginCode(code, '初始化')
      if (pushed) logger.mark('[Guoba] 初始化验证码已私聊发送给主人，请查看私聊消息')
      return Result.ok({pushed}, pushed ? '验证码已发送给主人' : '请在云崽后台控制台查看验证码')
    }
    return Result.error('code generate failed')
  }

  async codeLoginCheck(req) {
    if (this.loginSecurityService.configured) return Result.error('旧版验证码登录已停用，请使用用户名和密码')
    let {code} = req.body
    code = typeof code === 'string' ? code.trim() : code
    const token = await this.loginService.codeLoginCheck(code)
    if (token) {
      logger.mark('[Guoba] 初始化验证码登录成功，请在配置管理中设置用户名和密码')
      return Result.ok({token})
    }
    return Result.error('验证码错误或已失效')
  }

}
