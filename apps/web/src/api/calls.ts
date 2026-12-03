// 通话接口（对应 server/Chat.Server/Api/CallEndpoints.cs）。
import { http } from '../core/http'

/** 服务端下发的 ICE 服务器（TURN 使用短期凭证，见 protocol.md §3.1）。 */
export interface IceServerDto {
  urls: string[]
  username: string
  credential: string
}

export interface IceServersResponse {
  iceServers: IceServerDto[]
}

export const callsApi = {
  /** 取当前用户的 ICE 服务器（GET /api/calls/ice-servers）；未配置 TURN 时返回空数组。 */
  iceServers: () => http.get<IceServersResponse>('/calls/ice-servers'),
  /** 本会话当前是否允许发起通话（好友或双方聊过；GET /api/calls/can-call/{conversationId}）。 */
  canCall: (conversationId: string) =>
    http.get<{ allowed: boolean; reason?: string }>(`/calls/can-call/${conversationId}`),
}
