import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SerialSettings } from '@/lib/serial'

export type SerialStatus = 'disconnected' | 'connecting' | 'connected' | 'disconnecting'

export interface SerialSignals {
  dtr: boolean
  rts: boolean
}

interface UseSerialOptions {
  onReceive: (data: Uint8Array) => void
  /** ユーザー操作以外（デバイス抜去・致命的エラー）で切断されたとき */
  onLost?: (reason: string) => void
  /** パリティ/フレーミングエラー等の非致命的エラー */
  onReadError?: (error: unknown) => void
}

export const isSerialSupported = typeof navigator !== 'undefined' && 'serial' in navigator

export function useSerial({ onReceive, onLost, onReadError }: UseSerialOptions) {
  const [ports, setPorts] = useState<SerialPort[]>([])
  const [status, setStatus] = useState<SerialStatus>('disconnected')
  const [activePort, setActivePort] = useState<SerialPort | null>(null)
  const [signals, setSignalsState] = useState<SerialSignals>({ dtr: true, rts: true })
  const [stats, setStats] = useState({ rx: 0, tx: 0 })

  const portRef = useRef<SerialPort | null>(null)
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null)
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null)
  const readLoopRef = useRef<Promise<void> | null>(null)
  const keepReadingRef = useRef(false)
  const lostRef = useRef(false)
  const rxRef = useRef(0)
  const txRef = useRef(0)

  const callbacks = useRef({ onReceive, onLost, onReadError })
  useLayoutEffect(() => {
    callbacks.current = { onReceive, onLost, onReadError }
  })

  const refreshPorts = useCallback(async () => {
    if (!isSerialSupported) return
    setPorts(await navigator.serial.getPorts())
  }, [])

  /** ストリームとポートを解放する。ユーザー操作・異常切断の両方から呼ばれる */
  const teardown = useCallback(async () => {
    const port = portRef.current
    keepReadingRef.current = false
    await readerRef.current?.cancel().catch(() => {})
    await readLoopRef.current
    readLoopRef.current = null
    try {
      writerRef.current?.releaseLock()
    } catch {
      /* ignore */
    }
    writerRef.current = null
    await port?.close().catch(() => {})
    portRef.current = null
    setActivePort(null)
    setStatus('disconnected')
  }, [])

  const readLoop = useCallback(
    async (port: SerialPort) => {
      while (port.readable && keepReadingRef.current && !lostRef.current) {
        const reader = port.readable.getReader()
        readerRef.current = reader
        try {
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            if (value && value.length) {
              rxRef.current += value.length
              callbacks.current.onReceive(value)
            }
          }
        } catch (error) {
          // BreakError / FramingError / ParityError などは readable が残るので読み続ける
          if (port.readable) callbacks.current.onReadError?.(error)
        } finally {
          reader.releaseLock()
          readerRef.current = null
        }
      }
      // ユーザーが切断していないのにループが抜けた = デバイスが失われた
      if (keepReadingRef.current) {
        readLoopRef.current = null
        await teardown()
        callbacks.current.onLost?.('デバイスとの接続が失われました')
      }
    },
    [teardown],
  )

  const connect = useCallback(
    async (port: SerialPort, settings: SerialSettings) => {
      setStatus('connecting')
      try {
        await port.open({
          baudRate: settings.baudRate,
          dataBits: settings.dataBits,
          stopBits: settings.stopBits,
          parity: settings.parity,
          flowControl: settings.flowControl,
          bufferSize: 64 * 1024,
        })
      } catch (error) {
        setStatus('disconnected')
        throw error
      }
      portRef.current = port
      writerRef.current = port.writable?.getWriter() ?? null
      rxRef.current = 0
      txRef.current = 0
      setStats({ rx: 0, tx: 0 })
      setSignalsState({ dtr: true, rts: true })
      setActivePort(port)
      setStatus('connected')
      keepReadingRef.current = true
      lostRef.current = false
      readLoopRef.current = readLoop(port)
    },
    [readLoop],
  )

  const disconnect = useCallback(async () => {
    if (!portRef.current) return
    setStatus('disconnecting')
    await teardown()
  }, [teardown])

  const write = useCallback(async (data: Uint8Array) => {
    const writer = writerRef.current
    if (!writer) return
    await writer.write(data)
    txRef.current += data.length
  }, [])

  const setSignals = useCallback(async (next: Partial<SerialSignals>) => {
    const port = portRef.current
    if (!port) return
    await port.setSignals({
      ...(next.dtr !== undefined && { dataTerminalReady: next.dtr }),
      ...(next.rts !== undefined && { requestToSend: next.rts }),
    })
    setSignalsState((s) => ({ ...s, ...next }))
  }, [])

  const requestPort = useCallback(async () => {
    const port = await navigator.serial.requestPort()
    await refreshPorts()
    return port
  }, [refreshPorts])

  const forgetPort = useCallback(
    async (port: SerialPort) => {
      if (port === portRef.current) await disconnect()
      await port.forget()
      await refreshPorts()
    },
    [disconnect, refreshPorts],
  )

  // 許可済みポート一覧と抜き差しイベント
  useEffect(() => {
    if (!isSerialSupported) return
    const serial = navigator.serial
    let active = true
    serial.getPorts().then((p) => active && setPorts(p))
    const onConnect = () => void refreshPorts()
    const onDisconnect = (e: Event) => {
      void refreshPorts()
      if (e.target === portRef.current && keepReadingRef.current) {
        // 読み込みを止めて readLoop に異常切断として後始末させる
        lostRef.current = true
        void readerRef.current?.cancel().catch(() => {})
      }
    }
    serial.addEventListener('connect', onConnect)
    serial.addEventListener('disconnect', onDisconnect)
    return () => {
      active = false
      serial.removeEventListener('connect', onConnect)
      serial.removeEventListener('disconnect', onDisconnect)
    }
  }, [refreshPorts])

  // 転送量カウンタは高頻度更新を避けて定期的に反映
  useEffect(() => {
    if (status !== 'connected') return
    const id = setInterval(() => setStats({ rx: rxRef.current, tx: txRef.current }), 250)
    return () => {
      clearInterval(id)
      setStats({ rx: rxRef.current, tx: txRef.current })
    }
  }, [status])

  // アンマウント時に必ずポートを閉じる
  useEffect(() => () => void teardown(), [teardown])

  return {
    ports,
    status,
    activePort,
    signals,
    stats,
    connect,
    disconnect,
    write,
    setSignals,
    requestPort,
    forgetPort,
  }
}
