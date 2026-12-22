import type {
  RecentCreditLedgerPage,
  ResponseData,
  SharedUserProfile,
} from '@erj/shared'
import request from './request'

export interface CaptchaData {
  captchaId: string
  captchaImage?: string
  captchaSvg?: string
}

export interface LoginParams {
  username: string
  password: string
  captcha: string
  captchaId: string
}

export interface LoginResult {
  token: string
  user: SharedUserProfile
}

export function getCaptcha() {
  return request.get<never, ResponseData<CaptchaData>>('/auth/captcha')
}

export function login(data: LoginParams) {
  return request.post<never, ResponseData<LoginResult>>('/auth/login', data)
}

export interface UserAccountResult {
  user: SharedUserProfile
  recentLedger?: RecentCreditLedgerPage
}

export function getCurrentUserAccount(params?: {
  ledgerPage?: number
  ledgerPageSize?: number
}) {
  return request.get<never, ResponseData<UserAccountResult>>('/user/account', {
    params,
  })
}
