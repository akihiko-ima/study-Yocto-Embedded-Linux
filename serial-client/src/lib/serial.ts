export const BAUD_RATES = [
  300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800,
  921600, 1000000, 1500000, 2000000, 3000000,
] as const

export type NewlineMode = 'cr' | 'lf' | 'crlf'

export const NEWLINE_SEQUENCES: Record<NewlineMode, string> = {
  cr: '\r',
  lf: '\n',
  crlf: '\r\n',
}

export interface SerialSettings {
  baudRate: number
  dataBits: 7 | 8
  stopBits: 1 | 2
  parity: ParityType
  flowControl: FlowControlType
}

export interface TerminalSettings {
  newline: NewlineMode
  localEcho: boolean
}

export const DEFAULT_SERIAL_SETTINGS: SerialSettings = {
  baudRate: 115200,
  dataBits: 8,
  stopBits: 1,
  parity: 'none',
  flowControl: 'none',
}

export const DEFAULT_TERMINAL_SETTINGS: TerminalSettings = {
  newline: 'cr',
  localEcho: false,
}

/** 115200 8N1 のような短い表記 */
export function formatSettings(s: SerialSettings): string {
  const parity = { none: 'N', even: 'E', odd: 'O' }[s.parity]
  return `${s.baudRate} ${s.dataBits}${parity}${s.stopBits}`
}

const USB_VENDORS: Record<number, string> = {
  0x0403: 'FTDI',
  0x10c4: 'Silicon Labs CP210x',
  0x1a86: 'WCH CH34x',
  0x067b: 'Prolific PL2303',
  0x2341: 'Arduino',
  0x2a03: 'Arduino',
  0x303a: 'Espressif',
  0x0483: 'STMicroelectronics',
  0x1366: 'SEGGER J-Link',
  0x0d28: 'ARM DAPLink',
  0x239a: 'Adafruit',
  0x2e8a: 'Raspberry Pi',
  0x1915: 'Nordic Semiconductor',
  0x0451: 'Texas Instruments',
}

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0')

export function describePort(port: SerialPort): { name: string; detail: string } {
  const { usbVendorId, usbProductId } = port.getInfo()
  if (usbVendorId === undefined) {
    return { name: 'シリアルポート', detail: 'ネイティブ / Bluetooth' }
  }
  return {
    name: USB_VENDORS[usbVendorId] ?? 'USB シリアル',
    detail: `${hex4(usbVendorId)}:${hex4(usbProductId ?? 0)}`,
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

export function loadJSON<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback
  } catch {
    return fallback
  }
}

// CSI (ESC [ ... 終端文字) / OSC (ESC ] ... BEL|ST) / その他の 2 バイト ESC シーケンス
// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g
// 改行・タブ以外の制御文字
// eslint-disable-next-line no-control-regex
const CONTROL_PATTERN = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g

/**
 * 受信した生バイト列を、Windows でもそのまま読めるテキストに変換する。
 * - UTF-8 としてデコード（不正なバイトは U+FFFD）
 * - ANSI エスケープシーケンス（色・カーソル移動）と制御文字を除去
 * - 改行を CRLF に統一
 */
export function bytesToLogText(chunks: Uint8Array[]): string {
  const decoder = new TextDecoder('utf-8')
  let text = ''
  for (const chunk of chunks) text += decoder.decode(chunk, { stream: true })
  text += decoder.decode()
  return text
    .replace(ANSI_PATTERN, '')
    .replace(/\r*\n/g, '\n') // CRLF / CRCRLF → LF
    .replace(/\r/g, '\n') // 単独 CR → LF
    .replace(CONTROL_PATTERN, '')
    .replace(/\n/g, '\r\n')
}
