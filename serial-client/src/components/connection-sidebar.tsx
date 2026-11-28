import { useState } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Cable,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  PlugZap,
  Plus,
  Trash2,
  Usb,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { SerialSignals, SerialStatus } from '@/hooks/use-serial'
import {
  BAUD_RATES,
  describePort,
  formatBytes,
  type NewlineMode,
  type SerialSettings,
  type TerminalSettings,
} from '@/lib/serial'
import { cn } from '@/lib/utils'

interface ConnectionSidebarProps {
  supported: boolean
  ports: SerialPort[]
  selectedPort: SerialPort | null
  onSelectPort: (port: SerialPort) => void
  onRequestPort: () => void
  onForgetPort: (port: SerialPort) => void
  serialSettings: SerialSettings
  onSerialSettingsChange: (s: SerialSettings) => void
  terminalSettings: TerminalSettings
  onTerminalSettingsChange: (s: TerminalSettings) => void
  status: SerialStatus
  onConnect: () => void
  onDisconnect: () => void
  signals: SerialSignals
  onSignalsChange: (s: Partial<SerialSignals>) => void
  stats: { rx: number; tx: number }
  collapsed: boolean
  onToggleCollapsed: () => void
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  )
}

function RailButton({
  label,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* disabled なボタンでもツールチップが出るよう span で包む */}
        <span tabIndex={-1}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            className={cn('size-9 text-muted-foreground', className)}
            {...props}
          />
        </span>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

export function ConnectionSidebar(props: ConnectionSidebarProps) {
  const {
    supported,
    ports,
    selectedPort,
    serialSettings: s,
    terminalSettings: t,
    status,
    signals,
    stats,
  } = props
  const busy = status === 'connecting' || status === 'disconnecting'
  const connected = status === 'connected'
  const locked = status !== 'disconnected'
  const [customBaud, setCustomBaud] = useState(
    () => !(BAUD_RATES as readonly number[]).includes(s.baudRate),
  )

  const update = (patch: Partial<SerialSettings>) =>
    props.onSerialSettingsChange({ ...s, ...patch })

  const canConnect = supported && !!selectedPort && !busy && s.baudRate >= 1

  if (props.collapsed) {
    return (
      <aside className="flex w-14 shrink-0 flex-col items-center border-r bg-sidebar">
        <div className="flex h-14 w-full items-center justify-center border-b">
          <RailButton label="サイドバーを開く" onClick={props.onToggleCollapsed}>
            <PanelLeftOpen />
          </RailButton>
        </div>
        <div className="flex flex-1 flex-col items-center gap-2 py-3">
          <RailButton
            label="ポートを追加…"
            disabled={!supported || locked}
            onClick={props.onRequestPort}
          >
            <Plus />
          </RailButton>
        </div>
        <div className="flex w-full flex-col items-center gap-2 border-t py-3">
          {connected || status === 'disconnecting' ? (
            <RailButton
              label="切断"
              disabled={busy}
              onClick={props.onDisconnect}
              className="bg-destructive/15 text-destructive hover:bg-destructive/25 hover:text-destructive"
            >
              {busy ? <Loader2 className="animate-spin" /> : <Plug />}
            </RailButton>
          ) : (
            <RailButton
              label={selectedPort ? '接続' : 'ポートを選択してください'}
              disabled={!canConnect}
              onClick={props.onConnect}
              className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400 hover:text-emerald-950"
            >
              {busy ? <Loader2 className="animate-spin" /> : <PlugZap />}
            </RailButton>
          )}
        </div>
      </aside>
    )
  }

  return (
    <aside className="flex w-80 shrink-0 flex-col border-r bg-sidebar">
      {/* ヘッダー */}
      <div className="flex h-14 items-center gap-2.5 border-b pr-3 pl-5">
        <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
          <Cable className="size-4" />
        </div>
        <div className="leading-tight">
          <p className="text-sm font-semibold">Web Serial Terminal</p>
          <p className="text-[11px] text-muted-foreground">UART console in your browser</p>
        </div>
        <div className="ml-auto">
          <RailButton label="サイドバーを閉じる" onClick={props.onToggleCollapsed}>
            <PanelLeftClose />
          </RailButton>
        </div>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
        {!supported && (
          <div className="flex gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <p>
              このブラウザは Web Serial API に対応していません。Chrome / Edge などの Chromium
              系ブラウザで、HTTPS または localhost から開いてください。
            </p>
          </div>
        )}

        {/* ポート */}
        <Section title="ポート">
          <div className="flex gap-2">
            <Select
              disabled={!supported || locked || ports.length === 0}
              value={selectedPort ? String(ports.indexOf(selectedPort)) : ''}
              onValueChange={(v) => props.onSelectPort(ports[Number(v)])}
            >
              <SelectTrigger className="h-auto min-h-10 w-full min-w-0 py-1.5">
                <SelectValue placeholder="許可済みのポートがありません" />
              </SelectTrigger>
              <SelectContent position="popper">
                {ports.map((port, i) => {
                  const { name, detail } = describePort(port)
                  return (
                    <SelectItem key={i} value={String(i)}>
                      <Usb className="text-muted-foreground" />
                      <div className="flex flex-col items-start text-left leading-tight">
                        <span className="truncate">{name}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {detail}
                        </span>
                      </div>
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
            {selectedPort && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-10 shrink-0 text-muted-foreground hover:text-destructive"
                    disabled={locked}
                    onClick={() => props.onForgetPort(selectedPort)}
                    aria-label="ポートの許可を取り消す"
                  >
                    <Trash2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>このポートの許可を取り消す</TooltipContent>
              </Tooltip>
            )}
          </div>
          <Button
            variant="outline"
            className="w-full border-dashed"
            disabled={!supported || locked}
            onClick={props.onRequestPort}
          >
            <Plus />
            ポートを追加…
          </Button>
        </Section>

        <Separator />

        {/* 通信設定 */}
        <Section title="通信設定">
          <Field label="ボーレート">
            <Select
              disabled={locked}
              value={customBaud ? 'custom' : String(s.baudRate)}
              onValueChange={(v) => {
                if (v === 'custom') return setCustomBaud(true)
                setCustomBaud(false)
                update({ baudRate: Number(v) })
              }}
            >
              <SelectTrigger className="w-full font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" className="max-h-72">
                {BAUD_RATES.map((b) => (
                  <SelectItem key={b} value={String(b)} className="font-mono">
                    {b.toLocaleString('en-US')}
                  </SelectItem>
                ))}
                <SelectItem value="custom">カスタム…</SelectItem>
              </SelectContent>
            </Select>
            {customBaud && (
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                className="font-mono"
                disabled={locked}
                value={s.baudRate}
                onChange={(e) => update({ baudRate: Math.max(1, Number(e.target.value) || 0) })}
              />
            )}
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="データビット">
              <Select
                disabled={locked}
                value={String(s.dataBits)}
                onValueChange={(v) => update({ dataBits: Number(v) as 7 | 8 })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="8">8</SelectItem>
                  <SelectItem value="7">7</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="ストップビット">
              <Select
                disabled={locked}
                value={String(s.stopBits)}
                onValueChange={(v) => update({ stopBits: Number(v) as 1 | 2 })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="1">1</SelectItem>
                  <SelectItem value="2">2</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="パリティ">
              <Select
                disabled={locked}
                value={s.parity}
                onValueChange={(v) => update({ parity: v as ParityType })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="none">なし</SelectItem>
                  <SelectItem value="even">偶数</SelectItem>
                  <SelectItem value="odd">奇数</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="フロー制御">
              <Select
                disabled={locked}
                value={s.flowControl}
                onValueChange={(v) => update({ flowControl: v as FlowControlType })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="none">なし</SelectItem>
                  <SelectItem value="hardware">RTS/CTS</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </Section>

        <Separator />

        {/* 端末設定 */}
        <Section title="端末">
          <Field label="Enter キーで送信">
            <Select
              value={t.newline}
              onValueChange={(v) =>
                props.onTerminalSettingsChange({ ...t, newline: v as NewlineMode })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="cr">CR (\r)</SelectItem>
                <SelectItem value="lf">LF (\n)</SelectItem>
                <SelectItem value="crlf">CR+LF (\r\n)</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <label className="flex items-center justify-between gap-3">
            <span className="text-sm">ローカルエコー</span>
            <Switch
              checked={t.localEcho}
              onCheckedChange={(v) => props.onTerminalSettingsChange({ ...t, localEcho: v })}
            />
          </label>
        </Section>

        {connected && (
          <>
            <Separator />
            <Section title="制御信号">
              <div className="grid grid-cols-2 gap-3">
                {(['dtr', 'rts'] as const).map((key) => (
                  <label
                    key={key}
                    className="flex items-center justify-between rounded-lg border px-3 py-2"
                  >
                    <span className="font-mono text-xs">{key.toUpperCase()}</span>
                    <Switch
                      checked={signals[key]}
                      onCheckedChange={(v) => props.onSignalsChange({ [key]: v })}
                    />
                  </label>
                ))}
              </div>
            </Section>
          </>
        )}
      </div>

      {/* フッター：接続ボタンと統計 */}
      <div className="space-y-3 border-t p-5">
        <div className="grid grid-cols-2 gap-2 font-mono text-xs">
          <div className="flex items-center gap-1.5 rounded-md bg-muted/50 px-2.5 py-1.5">
            <ArrowDownToLine className="size-3.5 text-emerald-400" />
            <span className="text-muted-foreground">RX</span>
            <span className="ml-auto tabular-nums">{formatBytes(stats.rx)}</span>
          </div>
          <div className="flex items-center gap-1.5 rounded-md bg-muted/50 px-2.5 py-1.5">
            <ArrowUpFromLine className="size-3.5 text-sky-400" />
            <span className="text-muted-foreground">TX</span>
            <span className="ml-auto tabular-nums">{formatBytes(stats.tx)}</span>
          </div>
        </div>
        {connected || status === 'disconnecting' ? (
          <Button
            variant="destructive"
            className="h-10 w-full"
            disabled={busy}
            onClick={props.onDisconnect}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Plug />}
            切断
          </Button>
        ) : (
          <Button
            className={cn(
              'h-10 w-full bg-emerald-500 text-emerald-950 hover:bg-emerald-400',
              'disabled:bg-muted disabled:text-muted-foreground',
            )}
            disabled={!canConnect}
            onClick={props.onConnect}
          >
            {busy ? <Loader2 className="animate-spin" /> : <PlugZap />}
            接続
          </Button>
        )}
      </div>
    </aside>
  )
}
