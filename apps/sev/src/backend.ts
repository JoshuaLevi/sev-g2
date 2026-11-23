// Everything the glasses and the phone page ask of the server, behind one interface, so DEMO
// can swap in made-up data without touching the flow.
import type { AccessView } from '@headsup/server/access'
import type { Cadence, Session, Status } from '../shared/incident'
import type { ChannelRow, Draft, MemberRow, NowView, PairCode, PostRequest, PostResult, ResolveRequest, ResolveResult, Settings, StatusView } from '../shared/types'
import type { Api } from './api'

export interface Heard {
  readonly text: string | null
  readonly nothingHeard: boolean
}

export interface SevBackend {
  readonly demo: boolean
  access(): Promise<AccessView>
  admit(code: string): Promise<AccessView>
  status(): Promise<StatusView>
  code(): Promise<PairCode>
  channels(): Promise<ChannelRow[]>
  start(channelId: string, notice: boolean): Promise<Session>
  now(): Promise<NowView>
  post(request: PostRequest): Promise<PostResult>
  react(ts: string): Promise<void>
  setStatus(status: Status): Promise<Session>
  setCadence(minutes: Cadence): Promise<Session>
  skip(cardId: string): Promise<Session>
  transcribe(wav: Uint8Array): Promise<Heard>
  draft(text: string, mode: 'update' | 'reply'): Promise<Draft>
  resolve(request: ResolveRequest): Promise<ResolveResult>
  end(): Promise<void>
  saveSettings(change: Partial<Settings>): Promise<Settings>
  members(channelId: string): Promise<MemberRow[]>
  disconnectSlack(): Promise<void>
  disconnectGoogle(): Promise<void>
  deleteData(): Promise<void>
}

export function httpBackend(api: Api): SevBackend {
  return {
    demo: false,
    access: () => api.get('/api/me/access'),
    admit: (code) => api.post('/api/me/access', { code }),
    status: () => api.get('/api/me/status'),
    code: () => api.post('/api/me/code'),
    channels: async () => (await api.get<{ channels: ChannelRow[] }>('/api/me/channels')).channels,
    start: async (channelId, notice) => (await api.post<{ session: Session }>('/api/me/session', { channelId, notice })).session,
    now: () => api.get('/api/me/now'),
    post: (request) => api.post('/api/me/post', request),
    react: async (ts) => void (await api.post('/api/me/react', { ts })),
    setStatus: async (status) => (await api.post<{ session: Session }>('/api/me/incident-status', { status })).session,
    setCadence: async (minutes) => (await api.post<{ session: Session }>('/api/me/cadence', { minutes })).session,
    skip: async (cardId) => (await api.post<{ session: Session }>('/api/me/skip', { cardId })).session,
    transcribe: (wav) => api.upload('/api/me/transcribe', wav, 'audio/wav'),
    draft: (text, mode) => api.post('/api/me/draft', { text, mode }),
    resolve: (request) => api.post('/api/me/resolve', request),
    end: async () => void (await api.post('/api/me/end')),
    saveSettings: async (change) => (await api.put<{ settings: Settings }>('/api/me/settings', change)).settings,
    members: async (channelId) => (await api.get<{ members: MemberRow[] }>(`/api/me/members?channel=${encodeURIComponent(channelId)}`)).members,
    disconnectSlack: async () => void (await api.post('/api/me/slack/disconnect')),
    disconnectGoogle: async () => void (await api.post('/api/me/google/disconnect')),
    deleteData: async () => void (await api.del('/api/me/data')),
  }
}
