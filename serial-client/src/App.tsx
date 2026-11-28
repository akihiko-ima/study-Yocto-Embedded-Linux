import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { Terminal } from '@xterm/xterm'
import { Download, Eraser, FileUp, Keyboard, Scaling } from 'lucide-react'
import { toast } from 'sonner'
import { ConnectionSidebar } from '@/components/connection-sidebar'
import { TerminalView } from '@/components/terminal-view'
import { TransferPanel } from '@/components/transfer-panel'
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
import { ZmodemTransfer, type TransferResult, type TransferState } from '@/lib/zmodem'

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

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  URL.revokeObjectURL(url)
}

function notifyTransferResult(result: TransferResult) {
  if (result.status === 'cancelled') {
    toast.info('ファイル転送をキャンセルしました')
  } else if (result.status === 'failed') {
    toast.error('ファイル転送に失敗しました', { description: result.message })
  } else {
    if (result.files.length) {
      toast.success(`${result.files.length} 件のファイルを${result.direction === 'send' ? '送信' : '受信'}しました`, {
        description: result.files.join(', '),
      })
    }
    if (result.skipped.length) {
      toast.warning('デバイスが受け取らなかったファイルがあります（同名のファイルが既にある可能性があります）', {
        description: result.skipped.join(', '),
      })
    }
  }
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

  const zmodemRef = useRef<ZmodemTransfer | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [transfer, setTransfer] = useState<TransferState | null>(null)
  const [now, setNow] = useState(0)
  const [dragging, setDragging] = useState(false)

  const serial = useSerial({
    onReceive: (data) => zmodemRef.current?.receive(data),
    onLost: (reason) => {
      zmodemRef.current?.connectionLost()
      notice(reason)
      toast.error(reason)
    },
    onReadError: (error) => toast.warning(`受信エラー: ${errorMessage(error)}`),
  })
  const { status, ports, activePort, write } = serial

  // 受信データは全て ZmodemTransfer を通し、転送以外のデータだけを端末とログに流す
  const baudRateRef = useRef(serialSettings.baudRate)
  useEffect(() => {
    const zmodem = new ZmodemTransfer({
      write,
      onData: (data) => {
        terminalRef.current?.write(data)
        const log = logRef.current
        if (log.size < MAX_LOG_BYTES) {
          log.chunks.push(data)
          log.size += data.length
        }
      },
      onState: (state) => {
        setTransfer(state)
        setNow(Date.now())
      },
      onFile: (name, chunks) => saveBlob(new Blob(chunks), name),
      onResult: (result) => {
        notifyTransferResult(result)
        terminalRef.current?.focus()
      },
      baudRate: () => baudRateRef.current,
    })
    zmodemRef.current = zmodem
    return () => {
      zmodem.connectionLost()
      zmodemRef.current = null
    }
  }, [write])

  const canSendFile =
    status === 'connected' && (transfer === null || transfer.phase === 'waiting-file')

  const handleSendFiles = (files: File[]) => {
    if (!files.length) return
    if (!canSendFile) {
      toast.error(status === 'connected' ? '別のファイルを転送中です' : '先にデバイスへ接続してください')
      return
    }
    zmodemRef.current?.send(files)
  }

  const handleDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    setDragging(true)
  }

  const handleDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
  }

  const handleDrop = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    setDragging(false)
    const items = [...e.dataTransfer.items]
    if (items.some((item) => item.webkitGetAsEntry()?.isDirectory)) {
      toast.error('フォルダは送信できません', { description: 'tar などで 1 つのファイルにまとめてください' })
      return
    }
    handleSendFiles([...e.dataTransfer.files])
  }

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
    if (status !== 'connected' || zmodemRef.current?.active) return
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
      // 転送中のキー入力は ZMODEM のデータを壊すので送らない
      if (status !== 'connected' || zmodemRef.current?.active) return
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
    baudRateRef.current = serialSettings.baudRate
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
    zmodemRef.current?.cancel()
    await serial.disconnect()
    zmodemRef.current?.connectionLost()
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
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
    saveBlob(blob, `serial-${stamp}.log`)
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
                    disabled={status !== 'connected' || transfer !== null}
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
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  handleSendFiles([...(e.target.files ?? [])])
                  // 同じファイルを続けて選んでも change が発火するようにする
                  e.target.value = ''
                }}
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={!canSendFile}
                    aria-label="ファイルを送信"
                  >
                    <FileUp />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">
                  ファイルを ZMODEM で送信（シェルのプロンプトで実行してください。カレントディレクトリに保存されます）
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
          <div
            className="relative min-h-0 flex-1 p-3"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {dragging && (
              <div className="pointer-events-none absolute inset-3 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-emerald-400 bg-background/80 text-sm font-medium">
                ドロップしてデバイスに送信
              </div>
            )}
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
          {transfer && (
            <TransferPanel
              state={transfer}
              now={now}
              onSelectFiles={() => fileInputRef.current?.click()}
              onCancel={() => zmodemRef.current?.cancel()}
            />
          )}
        </main>
      </div>
      <Toaster position="bottom-right" />
    </TooltipProvider>
  )
}
