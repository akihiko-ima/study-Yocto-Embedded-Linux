import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Terminal } from '@xterm/xterm'
import { Download, Eraser, Keyboard, Scaling } from 'lucide-react'
import { toast } from 'sonner'
import { ConnectionSidebar } from '@/components/connection-sidebar'
import { TerminalView } from '@/components/terminal-view'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { isSerialSupported, useSerial, type SerialStatus } from '@/hooks/use-serial'
import {
  DEFAULT_SERIAL_SETTINGS,
  DEFAULT_TERMINAL_SETTINGS,
  NEWLINE_SEQUENCES,
  bytesToLogText,
  describePort,
  formatSettings,
  loadJSON,
  type SerialSettings,
  type TerminalSettings,
} from '@/lib/serial'
import { cn } from '@/lib/utils'

const DIM = '\x1b[2m'
const RESET = '\x1b[0m'
const MAX_LOG_BYTES = 16 * 1024 * 1024

const STATUS_STYLE: Record<SerialStatus, { label: string; dot: string; text: string }> = {
  connected: { label: '接続中', dot: 'bg-emerald-400', text: 'text-emerald-400' },
  connecting: { label: '接続処理中', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-400' },
  disconnecting: { label: '切断処理中', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-400' },
  disconnected: { label: '未接続', dot: 'bg-zinc-500', text: 'text-muted-foreground' },
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function App() {
  const terminalRef = useRef<Terminal | null>(null)
  const logRef = useRef<{ chunks: Uint8Array[]; size: number }>({ chunks: [], size: 0 })
  const encoder = useMemo(() => new TextEncoder(), [])

  const [serialSettings, setSerialSettings] = useState<SerialSettings>(() =>
    loadJSON('serial.settings', DEFAULT_SERIAL_SETTINGS),
  )
  const [terminalSettings, setTerminalSettings] = useState<TerminalSettings>(() =>
    loadJSON('terminal.settings', DEFAULT_TERMINAL_SETTINGS),
  )
  const [selectedPort, setSelectedPort] = useState<SerialPort | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('sidebar.collapsed') === '1',
  )
  const toggleSidebar = () =>
    setSidebarCollapsed((c) => {
      localStorage.setItem('sidebar.collapsed', c ? '0' : '1')
      return !c
    })

  useEffect(() => {
    localStorage.setItem('serial.settings', JSON.stringify(serialSettings))
  }, [serialSettings])
  useEffect(() => {
    localStorage.setItem('terminal.settings', JSON.stringify(terminalSettings))
  }, [terminalSettings])

  const notice = useCallback((text: string) => {
    terminalRef.current?.write(`\r\n${DIM}── ${text} ──${RESET}\r\n`)
  }, [])

  const serial = useSerial({
    onReceive: (data) => {
      terminalRef.current?.write(data)
      const log = logRef.current
      if (log.size < MAX_LOG_BYTES) {
        log.chunks.push(data)
        log.size += data.length
      }
    },
    onLost: (reason) => {
      notice(reason)
      toast.error(reason)
    },
    onReadError: (error) => toast.warning(`受信エラー: ${errorMessage(error)}`),
  })
  const { status, ports, activePort } = serial

  // 選択中のポートが一覧から消えたら先頭にフォールバック
  const currentPort =
    activePort ?? (selectedPort && ports.includes(selectedPort) ? selectedPort : (ports[0] ?? null))

  // 起動メッセージ
  useEffect(() => {
    const term = terminalRef.current
    if (!term) return
    term.writeln(`${DIM}Web Serial Terminal — 左のサイドバーでポートを選択して接続してください。${RESET}`)
    term.writeln(`${DIM}Ctrl+Shift+C でコピー / Ctrl+Shift+V で貼り付け${RESET}`)
  }, [])

  // シリアルには端末サイズを伝える仕組みが無いので、stty で明示的に通知する
  const [termSize, setTermSize] = useState({ cols: 80, rows: 24 })
  const [sentSize, setSentSize] = useState<{ cols: number; rows: number } | null>(null)
  const sizeOutOfSync =
    status === 'connected' &&
    (sentSize?.cols !== termSize.cols || sentSize?.rows !== termSize.rows)

  const handleSendSize = () => {
    if (status !== 'connected') return
    const { cols, rows } = termSize
    serial
      .write(encoder.encode(`stty rows ${rows} cols ${cols}\r`))
      .then(() => {
        setSentSize({ cols, rows })
        toast.success(`端末サイズ ${cols}×${rows} をデバイスに通知しました`)
      })
      .catch((e) => toast.error(`送信エラー: ${errorMessage(e)}`))
    terminalRef.current?.focus()
  }

  const handleInput = useCallback(
    (data: string) => {
      if (status !== 'connected') return
      const out = data.replace(/\r/g, NEWLINE_SEQUENCES[terminalSettings.newline])
      if (terminalSettings.localEcho) {
        terminalRef.current?.write(data.replace(/\r/g, '\r\n'))
      }
      serial.write(encoder.encode(out)).catch((e) => toast.error(`送信エラー: ${errorMessage(e)}`))
    },
    [status, terminalSettings, serial, encoder],
  )

  const handleConnect = async () => {
    if (!currentPort) return
    try {
      await serial.connect(currentPort, serialSettings)
      setSentSize(null)
      notice(`${describePort(currentPort).name} に接続しました (${formatSettings(serialSettings)})`)
      terminalRef.current?.focus()
    } catch (e) {
      toast.error('接続できませんでした', { description: errorMessage(e) })
    }
  }

  const handleDisconnect = async () => {
    await serial.disconnect()
    notice('切断しました')
  }

  const handleRequestPort = async () => {
    try {
      const port = await serial.requestPort()
      setSelectedPort(port)
    } catch (e) {
      // ユーザーがダイアログをキャンセルした場合は NotFoundError
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) {
        toast.error('ポートを取得できませんでした', { description: errorMessage(e) })
      }
    }
  }

  const handleForgetPort = async (port: SerialPort) => {
    try {
      await serial.forgetPort(port)
      setSelectedPort(null)
      toast.success('ポートの許可を取り消しました')
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const handleClear = () => {
    terminalRef.current?.clear()
    terminalRef.current?.reset()
    logRef.current = { chunks: [], size: 0 }
    terminalRef.current?.focus()
  }

  const handleDownload = () => {
    const { chunks, size } = logRef.current
    if (size === 0) {
      toast.info('保存する受信データがありません')
      return
    }
    // UTF-8 BOM を付けて、メモ帳や Excel など Windows のアプリでも文字化けしないようにする
    const blob = new Blob(['\uFEFF', bytesToLogText(chunks)], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
    const a = Object.assign(document.createElement('a'), { href: url, download: `serial-${stamp}.log` })
    a.click()
    URL.revokeObjectURL(url)
  }

  const style = STATUS_STYLE[status]
  const portInfo = currentPort ? describePort(currentPort) : null

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-dvh overflow-hidden bg-background text-foreground">
        <ConnectionSidebar
          supported={isSerialSupported}
          ports={ports}
          selectedPort={currentPort}
          onSelectPort={setSelectedPort}
          onRequestPort={handleRequestPort}
          onForgetPort={handleForgetPort}
          serialSettings={serialSettings}
          onSerialSettingsChange={setSerialSettings}
          terminalSettings={terminalSettings}
          onTerminalSettingsChange={setTerminalSettings}
          status={status}
          onConnect={handleConnect}
          onDisconnect={handleDisconnect}
          signals={serial.signals}
          onSignalsChange={(s) =>
            serial.setSignals(s).catch((e) => toast.error(`信号の設定に失敗: ${errorMessage(e)}`))
          }
          stats={serial.stats}
          collapsed={sidebarCollapsed}
          onToggleCollapsed={toggleSidebar}
        />

        <main className="flex min-w-0 flex-1 flex-col">
          {/* ツールバー */}
          <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
            <div className="flex items-center gap-2">
              <span className={cn('size-2 rounded-full', style.dot)} />
              <span className={cn('text-sm font-medium', style.text)}>{style.label}</span>
            </div>
            {status === 'connected' && portInfo && (
              <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                <span className="text-border">/</span>
                <span className="truncate text-foreground">{portInfo.name}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                  {formatSettings(serialSettings)}
                </span>
              </div>
            )}
            <div className="ml-auto flex items-center gap-1">
              <span className="mr-2 hidden items-center gap-1.5 text-xs text-muted-foreground lg:flex">
                <Keyboard className="size-3.5" />
                Enter → {terminalSettings.newline.toUpperCase()}
                {terminalSettings.localEcho && ' · Echo'}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleSendSize}
                    disabled={status !== 'connected'}
                    className={cn(
                      'font-mono text-xs text-muted-foreground',
                      sizeOutOfSync && 'text-amber-400 hover:text-amber-300',
                    )}
                  >
                    <Scaling />
                    {termSize.cols}×{termSize.rows}
                    {sizeOutOfSync && <span className="size-1.5 rounded-full bg-amber-400" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">
                  {sizeOutOfSync
                    ? 'デバイスが認識している端末サイズと異なります。クリックで stty rows/cols を送信します（シェルのプロンプトで実行してください）'
                    : 'クリックで stty rows/cols をデバイスに送信'}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" onClick={handleClear} aria-label="クリア">
                    <Eraser />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>画面とログをクリア</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" onClick={handleDownload} aria-label="ログを保存">
                    <Download />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>受信ログを保存</TooltipContent>
              </Tooltip>
            </div>
          </header>

          {/* ターミナル */}
          <div className="min-h-0 flex-1 p-3">
            <div
              className={cn(
                'size-full overflow-hidden rounded-xl border bg-[#1e1e1e] py-2 pl-3 shadow-2xl transition-colors',
                status === 'connected' && 'border-emerald-500/30',
              )}
              onClick={() => terminalRef.current?.focus()}
            >
              <TerminalView terminalRef={terminalRef} onInput={handleInput} onResize={setTermSize} />
            </div>
          </div>
        </main>
      </div>
      <Toaster position="bottom-right" />
    </TooltipProvider>
  )
}
