export {}
export interface VoiceStatus { selected: string; busy: string | null; models: { name: string; mb: number; note: string; multi: boolean; installed: boolean }[] }
export interface SyncInfo { state: 'off' | 'connecting' | 'ok' | 'offline' | 'signin' | 'replaced' | 'error'; url?: string; email?: string; last?: string; pending: number; message?: string; refused?: number }
declare global {
  interface Window {
    ts: {
      /** only on the website: account functions */
      web?: {
        email: string; timezone: string
        signOut: (everywhere: boolean) => Promise<void>
        changePassword: (current: string, next: string) => Promise<void>
        setTimezone: (z: string) => Promise<void>
        importBackup: () => Promise<number | null>
        exportBackup: () => void
        onSwitch: (cb: (open: boolean) => void) => () => void
      }
      call: <T = any>(name: string, ...args: unknown[]) => Promise<T>
      saveText: (name: string, content: string) => Promise<string | null>
      /** the page as a PDF: a file on the desktop, the browser's print window on the website */
      savePdf: (name: string) => Promise<string | null>
      importCsv: () => Promise<number>
      testNotification: () => Promise<{ ok: boolean; error?: string }>
      backupNow: () => Promise<string>
      backupStatus: () => Promise<{ dir: string; last: string | null }>
      restoreBackup: () => Promise<string | null>
      closeQuick: () => Promise<void>
      closeSwitch: () => Promise<void>
      openSwitch: () => Promise<void>
      setAutostart: (on: boolean) => Promise<boolean>
      getAutostart: () => Promise<boolean>
      lockState: () => Promise<{ hasPin: boolean; locked: boolean; retryInMs: number }>
      unlock: (pin: string) => Promise<{ ok: boolean; error?: string; retryInMs?: number }>
      lockNow: () => Promise<boolean>
      setPin: (n: string, cur?: string) => Promise<{ ok: boolean; error?: string }>
      removePin: (cur: string) => Promise<{ ok: boolean; error?: string }>
      setLockAfter: (min: number) => Promise<boolean>
      voice: {
        status: () => Promise<VoiceStatus>
        install: (name: string) => Promise<VoiceStatus>
        remove: (name: string) => Promise<VoiceStatus>
        transcribe: (samples: Float32Array) => Promise<{ text: string; silent?: boolean; ms: number }>
        onProgress: (cb: (p: { name: string; pct: number; file: string }) => void) => () => void
      }
      /** only in the desktop app: the same data on the website */
      sync?: { status: () => Promise<SyncInfo>; connect: (url: string, email: string, password: string) => Promise<SyncInfo>; disconnect: () => Promise<SyncInfo>; now: () => Promise<SyncInfo>; onStatus: (cb: (s: SyncInfo) => void) => () => void }
      testReminder: () => Promise<boolean>
      applyHotkeys: () => Promise<{ quick: boolean; timer: boolean; switch: boolean }>
      onReminder: (cb: (due: { id: number; kind: string; label: string | null }[]) => void) => () => void
      onIdle: (cb: () => void) => () => void
      testIdle: (v: number | null) => Promise<boolean>
      onLockChanged: (cb: (l: boolean) => void) => () => void
      onChanged: (cb: () => void) => () => void
      onNavigate: (cb: (p: string) => void) => () => void
      onFocus: (cb: () => void) => () => void
    }
  }
}
