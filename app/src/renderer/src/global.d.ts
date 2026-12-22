export {}
declare global {
  interface Window {
    ts: {
      call: <T = any>(name: string, ...args: unknown[]) => Promise<T>
      saveText: (name: string, content: string) => Promise<string | null>
      importCsv: () => Promise<number>
      backupNow: () => Promise<string>
      closeQuick: () => Promise<void>
      setAutostart: (on: boolean) => Promise<boolean>
      getAutostart: () => Promise<boolean>
      onChanged: (cb: () => void) => () => void
      onNavigate: (cb: (p: string) => void) => () => void
      onFocus: (cb: () => void) => () => void
    }
  }
}
