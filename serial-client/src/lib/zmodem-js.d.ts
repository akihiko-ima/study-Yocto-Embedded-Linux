// zmodem.js には型定義が同梱されていないため、使用する範囲だけ宣言する
declare module 'zmodem.js' {
  export type Octets = number[] | Uint8Array

  export interface Header {
    NAME: string
  }

  export interface FileDetails {
    name: string
    size?: number | null
    mtime?: Date | number | null
    files_remaining?: number | null
    bytes_remaining?: number | null
  }

  export interface Transfer {
    send(data: Octets): void
    end(data?: Octets): Promise<void>
  }

  export interface Offer {
    get_details(): FileDetails
    accept(options?: { on_input?: (payload: number[]) => void }): Promise<unknown>
    on(event: 'complete', callback: () => void): this
  }

  export interface SessionBase {
    aborted(): boolean
    has_ended(): boolean
    abort(): void
    /** ヘッダまたはデータパケットを受信するたびに、ライブラリ内部の処理より先に呼ばれる */
    on(event: 'receive', callback: (item: Header | object) => void): this
    on(event: 'session_end', callback: () => void): this
  }

  export interface SendSession extends SessionBase {
    type: 'send'
    /** 相手がファイルをスキップした場合は undefined */
    send_offer(details: FileDetails): Promise<Transfer | undefined>
    close(): Promise<void>
  }

  export interface ReceiveSession extends SessionBase {
    type: 'receive'
    on(event: 'receive', callback: (item: Header | object) => void): this
    on(event: 'session_end', callback: () => void): this
    on(event: 'offer', callback: (offer: Offer) => void): this
    start(): Promise<unknown>
  }

  export type Session = SendSession | ReceiveSession

  export interface Detection {
    confirm(): Session
  }

  export interface SentryOptions {
    to_terminal: (octets: Octets) => void
    on_detect: (detection: Detection) => void
    on_retract: () => void
    sender: (octets: Octets) => void
  }

  const Zmodem: {
    Sentry: new (options: SentryOptions) => { consume(input: Uint8Array): void }
  }
  export default Zmodem
}
