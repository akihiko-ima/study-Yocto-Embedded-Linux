import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'

interface TerminalViewProps {
  terminalRef: RefObject<Terminal | null>
  onInput: (data: string) => void
  onResize?: (size: { cols: number; rows: number }) => void
}

// VS Code の統合ターミナル (Dark+) の配色
const TERMINAL_BG = '#1e1e1e'
const THEME = {
  background: TERMINAL_BG,
  foreground: '#cccccc',
  cursor: '#aeafad',
  cursorAccent: TERMINAL_BG,
  selectionBackground: '#264f78',
  black: '#000000',
  red: '#cd3131',
  green: '#0dbc79',
  yellow: '#e5e510',
  blue: '#2472c8',
  magenta: '#bc3fbc',
  cyan: '#11a8cd',
  white: '#e5e5e5',
  brightBlack: '#666666',
  brightRed: '#f14c4c',
  brightGreen: '#23d18b',
  brightYellow: '#f5f543',
  brightBlue: '#3b8eea',
  brightMagenta: '#d670d6',
  brightCyan: '#29b8db',
  brightWhite: '#e5e5e5',
}

export function TerminalView({ terminalRef, onInput, onResize }: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const onInputRef = useRef(onInput)
  const onResizeRef = useRef(onResize)
  useLayoutEffect(() => {
    onInputRef.current = onInput
    onResizeRef.current = onResize
  })

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const term = new Terminal({
      theme: THEME,
      fontFamily:
        '"JetBrains Mono", "Cascadia Mono", "Fira Code", "Noto Sans Mono CJK JP", ui-monospace, Menlo, Consolas, monospace',
      fontSize: 14,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 10000,
      convertEol: false,
      allowProposedApi: false,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(container)

    // Ctrl+Shift+C / Ctrl+Shift+V でコピー＆ペースト（Ctrl+C は ^C としてデバイスへ送る）
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true
      if (e.code === 'KeyC') {
        const sel = term.getSelection()
        if (sel) void navigator.clipboard.writeText(sel)
        return false
      }
      if (e.code === 'KeyV') {
        void navigator.clipboard.readText().then((text) => term.paste(text))
        return false
      }
      return true
    })

    const sub = term.onData((data) => onInputRef.current(data))
    const resizeSub = term.onResize((size) => onResizeRef.current?.(size))
    terminalRef.current = term

    const resize = () => {
      try {
        fit.fit()
      } catch {
        /* 非表示中は無視 */
      }
    }
    const observer = new ResizeObserver(() => requestAnimationFrame(resize))
    observer.observe(container)
    resize()
    onResizeRef.current?.({ cols: term.cols, rows: term.rows })
    term.focus()

    return () => {
      observer.disconnect()
      sub.dispose()
      resizeSub.dispose()
      term.dispose()
      terminalRef.current = null
    }
  }, [terminalRef])

  return <div ref={containerRef} className="size-full" />
}
