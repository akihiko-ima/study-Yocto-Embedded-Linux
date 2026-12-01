#!/usr/bin/env python3
"""calc から ZeroMQ (ipc://) で演算結果を受け取り、タイムスタンプ付きでCSVに保存する。

使い方: receiver.py [CSVファイル] [待ち受け先]
"""

import csv
import json
import signal
import sys
from datetime import datetime
from pathlib import Path

import zmq

DEFAULT_CSV = "/var/lib/zmq-sample/results.csv"
DEFAULT_ENDPOINT = "ipc:///run/zmq-sample/result.ipc"

HEADER = [
    "received_at",
    "sent_at",
    "seq",
    "core",
    "pi",
    "diff",
    "total_samples",
    "samples_per_sec",
]

running = True


def on_signal(signum, frame):
    global running
    running = False


def log(text):
    # flush=True: tail -f ですぐ見えるように、ためずに書き出す
    print(text, flush=True)


def timestamp(dt):
    return dt.astimezone().isoformat(timespec="milliseconds")


def main():
    csv_path = Path(sys.argv[1] if len(sys.argv) > 1 else DEFAULT_CSV)
    endpoint = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_ENDPOINT

    signal.signal(signal.SIGTERM, on_signal)  # systemctl stop
    signal.signal(signal.SIGINT, on_signal)  # Ctrl+C

    ctx = zmq.Context()
    sock = ctx.socket(zmq.PULL)
    sock.bind(endpoint)

    # 追記モードなので、再起動しても前のデータは残る
    with csv_path.open("a", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        if f.tell() == 0:
            writer.writerow(HEADER)
            f.flush()
        log(f"待ち受け開始: {endpoint} -> {csv_path}")

        while running:
            # 最大500ms待つ。届かなければ running を確認してまた待つ
            if not sock.poll(500):
                continue
            raw = sock.recv()
            received = datetime.now()
            try:
                d = json.loads(raw)
                row = [
                    timestamp(received),
                    timestamp(datetime.fromtimestamp(d["sent_at"])),
                    d["seq"],
                    d["core"],
                    f"{d['pi']:.10f}",
                    f"{d['diff']:.10f}",
                    d["total_samples"],
                    d["samples_per_sec"],
                ]
            except (ValueError, KeyError, TypeError) as e:
                log(f"読めないデータを無視: {raw!r} ({e})")
                continue
            writer.writerow(row)
            f.flush()
            log(f"保存 {row[0]} seq={d['seq']} pi={row[4]} diff={row[5]}")

    sock.close()
    ctx.term()
    log("終了")


if __name__ == "__main__":
    main()
