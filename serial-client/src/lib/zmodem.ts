import Zmodem, {
  type Detection,
  type Offer,
  type ReceiveSession,
  type SendSession,
  type Session,
} from 'zmodem.js'

/** 1 サブパケットのサイズ。小さいほどキャンセルや異常検出が速く効く */
const SUBPACKET_SIZE = 1024
const FILE_READ_SIZE = 64 * 1024
/** rz を起動してから応答があるまでの待ち時間 */
const RZ_START_TIMEOUT = 8_000
const IDLE_TIMEOUT = 20_000
/** ブラウザ側の送信バッファ（use-serial の bufferSize）と途中経路に溜まり得る量 */
const BUFFERED_BYTES = 80 * 1024
/** 受信中断後、この時間データが途切れたら送信側が止まったとみなす */
const DISCARD_QUIET = 300
const DISCARD_MAX = 5_000
/** ZMODEM の 16 進ヘッダの先頭: ** ZDLE B 0 */
const HEADER_START = [0x2a, 0x2a, 0x18, 0x42, 0x30]
const HEADER_HOLD = 50
const OVER_AND_OUT = Uint8Array.of(0x4f, 0x4f)
/** 終了通知の後、遅れて届く OO を待つ時間 */
const TRAILER_WINDOW = 1_000
/**
 * zmodem.js の中断シーケンスは CAN が 5 個しかなく、送信中の lsz は最初の 1 個を
 * 読み捨てるため中断に必要な 5 個に届かない。余分に先行して送る
 */
const EXTRA_CANCEL = new Uint8Array(8).fill(0x18)

export interface TransferState {
  direction: 'send' | 'receive'
  /** starting: rz の応答待ち / waiting-file: 手動で rz が実行されファイル選択待ち */
  phase: 'starting' | 'waiting-file' | 'transferring' | 'finishing'
  fileName: string
  fileIndex: number
  fileCount: number | null
  transferred: number
  total: number | null
  startedAt: number
}

export type TransferResult =
  | { status: 'done'; direction: 'send' | 'receive'; files: string[]; skipped: string[] }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string }

export interface ZmodemIO {
  write: (data: Uint8Array) => Promise<void>
  /** ZMODEM 以外の通常の受信データ */
  onData: (data: Uint8Array) => void
  onState: (state: TransferState | null) => void
  onFile: (name: string, chunks: Uint8Array<ArrayBuffer>[]) => void
  onResult: (result: TransferResult) => void
  baudRate: () => number
}

class Cancelled extends Error {}

type Timer = ReturnType<typeof setTimeout>

function toMessage(error: unknown): string {
  const type = (error as { type?: string } | null)?.type
  if (type === 'peer_aborted') return 'デバイス側が転送を中断しました'
  if (type === 'crc') return '受信データが壊れています（CRC エラー）'
  return error instanceof Error ? error.message : String(error)
}

/** パスを取り除いてダウンロード用のファイル名にする */
const baseName = (path: string) => path.split(/[/\\]/).pop() || 'download'

/** data の末尾が HEADER_START の途中で終わっているとき、その長さを返す */
function partialHeaderLength(data: Uint8Array): number {
  for (let n = Math.min(HEADER_START.length - 1, data.length); n > 0; n--) {
    if (HEADER_START.slice(0, n).every((b, i) => data[data.length - n + i] === b)) return n
  }
  return 0
}

/**
 * シリアル回線上の ZMODEM 転送 (zmodem.js のラッパー)。
 *
 * 受信データは全て receive() に通す。転送中でなければ onData にそのまま流れ、
 * rz / sz の開始を検出すると転送に切り替わる。
 *
 * zmodem.js は再送に対応していないため、データ化けを検出したら転送全体を失敗にする。
 * 壊れたファイルを成功扱いにすることはない。
 */
export class ZmodemTransfer {
  private readonly io: ZmodemIO
  private readonly sentry: InstanceType<typeof Zmodem.Sentry>
  private state: TransferState | null = null
  private session: Session | null = null
  private files: File[] = []
  private rejectRun: (error: unknown) => void = () => {}
  private lastWrite: Promise<void> = Promise.resolve()
  private timer: Timer | undefined
  private held = new Uint8Array(0)
  private holdTimer: Timer | undefined
  private discarding = false
  private discardTimer: Timer | undefined
  private discardUntil = 0
  private gotFinish = false
  private trailerLeft = 0
  private trailerUntil = 0

  constructor(io: ZmodemIO) {
    this.io = io
    this.sentry = new Zmodem.Sentry({
      to_terminal: (octets) => {
        if (octets.length) this.io.onData(Uint8Array.from(octets))
      },
      on_detect: (detection) => this.onDetect(detection),
      on_retract: () => {},
      sender: (octets) => {
        this.lastWrite = this.io.write(Uint8Array.from(octets))
        this.lastWrite.catch((error) => this.fail(error))
      },
    })
  }

  get active(): boolean {
    return this.state !== null
  }

  receive(data: Uint8Array): void {
    if (this.discarding) {
      this.scheduleDiscardEnd()
      return
    }
    if (this.session) {
      this.touch()
      this.consume(data)
      return
    }

    if (this.trailerLeft) {
      data = this.stripTrailer(data)
      if (!data.length) return
    }

    // zmodem.js はヘッダ先頭がチャンク境界で分断されると検出に失敗するので、続きが来るまで待つ
    clearTimeout(this.holdTimer)
    let input = data
    if (this.held.length) {
      input = new Uint8Array(this.held.length + data.length)
      input.set(this.held)
      input.set(data, this.held.length)
    }
    const keep = partialHeaderLength(input)
    this.held = input.slice(input.length - keep)
    if (keep) {
      this.holdTimer = setTimeout(() => {
        const rest = this.held
        this.held = new Uint8Array(0)
        this.consume(rest)
      }, HEADER_HOLD)
    }
    if (input.length > keep) this.consume(input.subarray(0, input.length - keep))
  }

  /** デバイスのシェルで rz を起動してファイルを送る。rz が既に待機中ならそのまま送る */
  send(files: File[]): void {
    if (!files.length) return
    if (this.state?.phase === 'waiting-file' && this.session?.type === 'send') {
      void this.runSend(this.session, files)
      return
    }
    if (this.state || this.discarding) return
    this.files = files
    this.setState({
      direction: 'send',
      phase: 'starting',
      fileName: files[0].name,
      fileIndex: 0,
      fileCount: files.length,
      transferred: 0,
      total: files[0].size,
      startedAt: Date.now(),
    })
    this.timer = setTimeout(
      () => this.fail(new Error('rz が応答しません。シェルのプロンプトで実行しているか確認してください')),
      RZ_START_TIMEOUT,
    )
    this.io.write(new TextEncoder().encode('rz\r')).catch((error) => this.fail(error))
  }

  cancel(): void {
    this.fail(new Cancelled())
  }

  /** ポートが閉じられたとき。デバイスへは何も送らずに状態を破棄する */
  connectionLost(): void {
    this.fail(new Error('接続が切れたため転送を中止しました'))
    this.endDiscard(false)
    clearTimeout(this.holdTimer)
    this.held = new Uint8Array(0)
  }

  private consume(data: Uint8Array): void {
    try {
      this.sentry.consume(data)
      if (this.gotFinish) {
        // lsz が最後に送る "OO" は端末設定の復元時に失われることがあり、zmodem.js は
        // それをエラーにする。ファイルは検証済みなので、ここで正常終了させる
        this.gotFinish = false
        this.trailerLeft = OVER_AND_OUT.length
        this.trailerUntil = Date.now() + TRAILER_WINDOW
        this.sentry.consume(OVER_AND_OUT)
      }
    } catch (error) {
      this.fail(error)
    }
  }

  /** 終了後に届いた "OO" を端末に表示しないように取り除く */
  private stripTrailer(data: Uint8Array): Uint8Array {
    if (Date.now() > this.trailerUntil) this.trailerLeft = 0
    let n = 0
    while (n < data.length && this.trailerLeft && data[n] === OVER_AND_OUT[0]) {
      n++
      this.trailerLeft--
    }
    if (n < data.length) this.trailerLeft = 0
    return data.subarray(n)
  }

  private setState(state: TransferState): void {
    this.state = state
    this.io.onState(state)
  }

  private patch(patch: Partial<TransferState>): void {
    if (this.state) this.setState({ ...this.state, ...patch })
  }

  /** 無通信タイムアウトを延長する。送信バッファが掃けるまでの時間は低速なほど長い */
  private touch(): void {
    clearTimeout(this.timer)
    if (!this.state || this.state.phase === 'waiting-file') return
    const drain = ((BUFFERED_BYTES * 10) / this.io.baudRate()) * 1000
    this.timer = setTimeout(
      () => this.fail(new Error('デバイスからの応答が途絶えました')),
      IDLE_TIMEOUT + drain,
    )
  }

  private onDetect(detection: Detection): void {
    const session = detection.confirm()
    this.session = session
    if (session.type === 'receive') {
      this.runReceive(session)
    } else if (this.files.length) {
      void this.runSend(session, this.files)
    } else {
      clearTimeout(this.timer)
      this.setState({
        direction: 'send',
        phase: 'waiting-file',
        fileName: '',
        fileIndex: 0,
        fileCount: null,
        transferred: 0,
        total: null,
        startedAt: Date.now(),
      })
    }
  }

  private async runSend(session: SendSession, files: File[]): Promise<void> {
    // zmodem.js の Promise は中断時に解決も失敗もしないので、必ず failed と競争させる
    const failed = new Promise<never>((_, reject) => {
      this.rejectRun = reject
    })
    const guard = <T>(promise: Promise<T>) => Promise.race([promise, failed])

    // 各ファイルの最初の ZRPOS は開始位置の通知、2 回目以降は再送要求。
    // zmodem.js は再送要求を無視して送り続けるので、ここで失敗にする
    let positions = 0
    session.on('receive', (item) => {
      if ('NAME' in item && item.NAME === 'ZRPOS' && ++positions > 1) {
        throw new Error('送信データが途中で壊れ、デバイスから再送を要求されました')
      }
    })

    const sent: string[] = []
    const skipped: string[] = []
    try {
      let remaining = files.reduce((sum, f) => sum + f.size, 0)
      for (const [index, file] of files.entries()) {
        positions = 0
        this.setState({
          direction: 'send',
          phase: 'transferring',
          fileName: file.name,
          fileIndex: index,
          fileCount: files.length,
          transferred: 0,
          total: file.size,
          startedAt: Date.now(),
        })
        this.touch()
        const transfer = await guard(
          session.send_offer({
            name: file.name,
            size: file.size,
            mtime: new Date(Math.max(0, file.lastModified)),
            files_remaining: files.length - index,
            bytes_remaining: remaining,
          }),
        )
        remaining -= file.size
        if (!transfer) {
          skipped.push(file.name)
          continue
        }

        for (let offset = 0; offset < file.size; offset += FILE_READ_SIZE) {
          const block = new Uint8Array(
            await guard(file.slice(offset, offset + FILE_READ_SIZE).arrayBuffer()),
          )
          for (let i = 0; i < block.length; i += SUBPACKET_SIZE) {
            const chunk = block.subarray(i, i + SUBPACKET_SIZE)
            transfer.send(chunk)
            await guard(this.lastWrite)
            this.touch()
            this.patch({ transferred: offset + i + chunk.length })
          }
        }
        this.patch({ phase: 'finishing' })
        await guard(transfer.end())
        sent.push(file.name)
      }
      this.patch({ phase: 'finishing' })
      await guard(session.close())
      this.finish({ status: 'done', direction: 'send', files: sent, skipped })
    } catch (error) {
      this.fail(error)
    }
  }

  private runReceive(session: ReceiveSession): void {
    const received: string[] = []
    this.setState({
      direction: 'receive',
      phase: 'transferring',
      fileName: '',
      fileIndex: 0,
      fileCount: null,
      transferred: 0,
      total: null,
      startedAt: Date.now(),
    })
    this.touch()

    session.on('receive', (item) => {
      if ('NAME' in item && item.NAME === 'ZFIN') this.gotFinish = true
    })
    session.on('offer', (offer: Offer) => {
      const details = offer.get_details()
      const name = baseName(details.name)
      const chunks: Uint8Array<ArrayBuffer>[] = []
      let transferred = 0
      this.patch({
        fileName: name,
        fileIndex: received.length,
        fileCount: details.files_remaining ? received.length + details.files_remaining : null,
        transferred: 0,
        total: details.size ?? null,
        startedAt: Date.now(),
      })
      offer.on('complete', () => {
        received.push(name)
        this.io.onFile(name, chunks)
      })
      void offer.accept({
        on_input: (payload) => {
          chunks.push(Uint8Array.from(payload))
          transferred += payload.length
          this.patch({ transferred })
        },
      })
    })
    session.on('session_end', () => {
      if (session.aborted()) return
      this.finish({ status: 'done', direction: 'receive', files: received, skipped: [] })
    })
    void session.start()
  }

  private finish(result: TransferResult): void {
    clearTimeout(this.timer)
    this.state = null
    this.session = null
    this.files = []
    this.gotFinish = false
    this.rejectRun = () => {}
    this.io.onState(null)
    this.io.onResult(result)
  }

  private fail(error: unknown): void {
    if (!this.state) return
    const { session, rejectRun } = this
    // 先に状態を破棄して、abort や reject から再入しても二重に処理しないようにする
    this.finish(
      error instanceof Cancelled
        ? { status: 'cancelled' }
        : { status: 'failed', message: toMessage(error) },
    )
    rejectRun(error)
    if (session && !session.has_ended()) {
      // 送信側の sz が止まるまで、届き続けるバイナリを端末に流さない
      if (session.type === 'receive') {
        this.discarding = true
        this.discardUntil = Date.now() + DISCARD_MAX
        this.scheduleDiscardEnd()
      }
      this.io.write(EXTRA_CANCEL).catch(() => {})
      session.abort()
    }
  }

  private scheduleDiscardEnd(): void {
    clearTimeout(this.discardTimer)
    const wait = Math.min(DISCARD_QUIET, Math.max(0, this.discardUntil - Date.now()))
    this.discardTimer = setTimeout(() => this.endDiscard(true), wait)
  }

  private endDiscard(redrawPrompt: boolean): void {
    clearTimeout(this.discardTimer)
    if (!this.discarding) return
    this.discarding = false
    // 一緒に捨ててしまったプロンプトを出し直す
    if (redrawPrompt) this.io.write(new TextEncoder().encode('\r')).catch(() => {})
  }
}
