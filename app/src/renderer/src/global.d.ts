export {}
declare global {
  interface Window {
    ts: {
      call: <T = any>(name: string, ...args: unknown[]) => Promise<T>
      saveText: (name: string, content: string) => Promise<string | null>
      importCsv: () => Promise<number>
      testNotification: () => Promise<{ ok: boolean; error?: string }>
      backupNow: () => Promise<string>
      closeQuick: () => Promise<void>
      setAutostart: (on: boolean) => Promise<boolean>
      getAutostart: () => Promise<boolean>
      lockState: () => Promise<{ hasPin: boolean; locked: boolean; retryInMs: number }>
      unlock: (pin: string) => Promise<{ ok: boolean; error?: string; retryInMs?: number }>
      lockNow: () => Promise<boolean>
      setPin: (n: string, cur?: string) => Promise<{ ok: boolean; error?: string }>
      removePin: (cur: string) => Promise<{ ok: boolean; error?: string }>
      setLockAfter: (min: number) => Promise<boolean>
      onLockChanged: (cb: (l: boolean) => void) => () => void
      onChanged: (cb: () => void) => () => void
      onNavigate: (cb: (p: string) => void) => () => void
      onFocus: (cb: () => void) => () => void
    }
  }
}
