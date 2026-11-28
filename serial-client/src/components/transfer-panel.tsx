import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatBytes } from '@/lib/serial'
import type { TransferState } from '@/lib/zmodem'

interface TransferPanelProps {
  state: TransferState
  /** 経過時間の基準になる現在時刻 */
  now: number
  onSelectFiles: () => void
  onCancel: () => void
}

function formatSeconds(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  return s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`
}

export function TransferPanel({ state, now, onSelectFiles, onCancel }: TransferPanelProps) {
  const { direction, phase, fileName, fileIndex, fileCount, transferred, total, startedAt } = state
  const Icon = direction === 'send' ? ArrowUpFromLine : ArrowDownToLine
  const percent = total ? Math.min(100, (transferred / total) * 100) : 0
  const elapsed = (now - startedAt) / 1000
  const speed = elapsed > 0.5 ? transferred / elapsed : 0

  const title =
    phase === 'waiting-file'
      ? 'デバイスで rz が待機しています'
      : fileName || (direction === 'send' ? '送信を準備中' : '受信を準備中')

  const detail = {
    starting: 'rz を起動しています…',
    'waiting-file': '送信するファイルを選択してください',
    finishing: 'デバイス側の完了を待っています…',
    transferring: [
      total === null ? formatBytes(transferred) : `${formatBytes(transferred)} / ${formatBytes(total)}`,
      speed > 0 && `${formatBytes(Math.round(speed))}/秒`,
      speed > 0 && total !== null && `残り ${formatSeconds((total - transferred) / speed)}`,
    ]
      .filter(Boolean)
      .join(' · '),
  }[phase]

  return (
    <div className="shrink-0 border-t bg-card px-4 py-3" role="status" aria-label="ファイル転送">
      <div className="flex items-center gap-3">
        <Icon className="size-4 shrink-0 text-emerald-400" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 text-sm">
            <span className="truncate font-medium">{title}</span>
            {fileCount !== null && fileCount > 1 && (
              <span className="shrink-0 text-xs text-muted-foreground">
                {fileIndex + 1} / {fileCount}
              </span>
            )}
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">{detail}</div>
        </div>
        {phase === 'waiting-file' && (
          <Button size="sm" onClick={onSelectFiles}>
            ファイルを選択
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onCancel}>
          キャンセル
        </Button>
      </div>
      {phase !== 'waiting-file' && (
        <div
          className="mt-2 h-1 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={Math.round(percent)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-full bg-emerald-400" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  )
}
