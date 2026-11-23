// The glasses app's client for its own backend: the shared client in @headsup/core/app/api
// (device secret in host storage, a timeout on the native timer, get/post/put/del/upload/bytes).
import { connectApi as connect, type Api } from '@headsup/core/app/api'
import { browserStore, type KeyValueStore } from '@headsup/core/app/storage'
import { startNativeTimer, type StartTimer } from '@headsup/core/app/timers'
import { APP_NAME } from '../shared/brand'
import { API_URL } from './config'

export { ApiError, type Api } from '@headsup/core/app/api'

// Dev pages only (the Vite server): the simulator forgets host storage on every launch.
const DEV_BACKUP = import.meta.env.DEV ? browserStore() : null

export const connectApi = (store: KeyValueStore, fetcher: typeof fetch = fetch, base = API_URL, startTimer: StartTimer = startNativeTimer): Promise<Api> =>
  connect({ base, store, name: APP_NAME, fetcher, startTimer, backup: DEV_BACKUP, reRegister: true })
