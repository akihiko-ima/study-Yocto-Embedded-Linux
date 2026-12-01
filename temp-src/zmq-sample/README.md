# systemd + ZeroMQ (ipc) 勉強用プログラム

```mermaid
flowchart LR
    calc["<b>calc</b>（C、コア3に固定）<br/>円周率の計算を続ける"]
    receiver["<b>receiver.py</b>（Python）<br/>タイムスタンプを付けてCSVに保存"]

    calc -- "1秒ごと<br/>ipc:///run/zmq-sample/result.ipc" --> receiver
```

## ビルド

4つのファイルをラズパイの同じフォルダに置き、そこで実行します。

```bash
gcc -O2 -Wall -o calc calc.c -lzmq -lm
```

## 配置

```bash
mkdir -p /opt/zmq-sample /var/lib/zmq-sample
cp calc receiver.py /opt/zmq-sample/
cp zmq-calc.service zmq-receiver.service /etc/systemd/system/
```

`/var/lib/zmq-sample` がないと、ログファイルを開けずにサービスの起動が失敗します。

## サービス登録

```bash
systemctl daemon-reload                        # サービスファイルを読み込ませる
systemctl enable zmq-receiver zmq-calc         # OS起動時の自動起動を登録
systemctl start zmq-receiver zmq-calc          # 今すぐ起動
systemctl status zmq-receiver zmq-calc --no-pager
```

`active (running)` と出れば成功です。

## tail -f で観察

端末を分けて実行します。

```bash
tail -f /var/lib/zmq-sample/calc.log        # 送信の様子
tail -f /var/lib/zmq-sample/receiver.log    # 受信の様子
tail -f /var/lib/zmq-sample/results.csv     # 保存の様子
```

## 自動起動の確認

```bash
reboot
```

再起動後、何も起動せずに次を実行します。

```bash
tail -f /var/lib/zmq-sample/receiver.log
```

ログが増え続け、`seq` が 1 から数え直されていれば成功です。

## 実験

**異常終了させる**: `Restart=on-failure` により、約2秒後に自動で起動し直します。

```bash
systemctl kill -s SIGKILL zmq-calc
sleep 3
systemctl status zmq-calc --no-pager
```

## 直したとき、うまくいかないとき

```bash
# calc.c を直したとき (動作中は上書きできないので、先に止める)
gcc -O2 -Wall -o calc calc.c -lzmq -lm
systemctl stop zmq-calc
cp calc /opt/zmq-sample/
systemctl start zmq-calc

# .service を直したとき
cp zmq-calc.service zmq-receiver.service /etc/systemd/system/
systemctl daemon-reload
systemctl restart zmq-receiver zmq-calc

# 起動に失敗するとき
journalctl -u zmq-receiver -u zmq-calc -n 50 --no-pager
```

## 終わったら止める

```bash
systemctl disable --now zmq-calc zmq-receiver
```
