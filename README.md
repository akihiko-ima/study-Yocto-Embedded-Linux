# Yocto × Raspberry Pi 組み込み Linux 学習

Yocto で自作した Linux イメージを Raspberry Pi で起動し、自作カーネルドライバで I2C センサーとサーボモーターを動かし、ターミナルから操作できるようにする学習用リポジトリ。

## ゴール

- Yocto でビルドした独自イメージが起動し、SSH でログインできる
- 自作ドライバで I2C センサー（BME280）の温度を読める
- 自作ドライバでサーボモーター（SG90）の角度を制御できる

## 構成

| 項目     | 内容                                                    |
| -------- | ------------------------------------------------------- |
| ボード   | Raspberry Pi 4 Model B（`MACHINE = "raspberrypi4-64"`） |
| Yocto    | 6.0 Wrynose（LTS）/ bitbake 2.18                        |
| BSP      | meta-raspberrypi（wrynose ブランチ）                    |
| 言語     | C（ドライバ・ツール）                                   |
| 主な部品 | BME280、SG90 サーボ、タクトスイッチ                     |

## ロードマップ

| Phase | テーマ                                   | 到達チェック                                                 |
| ----- | ---------------------------------------- | ------------------------------------------------------------ |
| 1     | Yocto ビルドと SSH 接続                  | 自作イメージで起動し `ssh root@<IP>` でログインできる        |
| 2     | 独自レイヤー・レシピ・イメージ           | 自作アプリ入りの `mylab-image` が起動する                    |
| 3     | カーネル・デバイスツリー・モジュール基礎 | 自作ドライバが DT から probe され、sysfs で LED を操作できる |
| 4     | I2C センサードライバ（BME280）           | 自作ドライバの IIO（`in_temp_input`）から温度が読める        |
| 5     | モーター制御ドライバ（SG90）             | `/dev/motor0` 経由でサーボの角度を変えられる                 |

## ディレクトリ

```bash
.
├── bitbake-setup-venv/             # bitbake-setup 用の Python 仮想環境（Git 管理外）
├── bitbake-builds/                 # bitbake-setup の作業ディレクトリ（local.conf 以外は Git 管理外）
│   ├── site.conf                   # DL_DIR / SSTATE_DIR などビルドホスト固有の設定
│   ├── .bitbake-setup-cache/       # bitbake-setup の設定・キャッシュ
│   ├── .bitbake-setup-downloads/   # ダウンロードしたソース（DL_DIR）
│   ├── .sstate-cache/              # ビルド結果のキャッシュ（SSTATE_DIR）
│   └── build-rpi/
│       ├── config/                 # bitbake-setup が使う構成情報
│       ├── layers/                 # 取得したレイヤー
│       │   ├── bitbake/
│       │   ├── openembedded-core/
│       │   ├── meta-yocto/
│       │   ├── meta-openembedded/
│       │   └── meta-raspberrypi/
│       └── build/                  # ビルドディレクトリ
│           ├── init-build-env      # ビルド環境の初期化スクリプト
│           ├── conf/local.conf     # ビルド設定（Git 管理）
│           └── tmp/                # ビルド成果物
├── meta-mylab/                     # 自作レイヤー（イメージ・アプリ・ドライバ）
└── serial-client/                  # ブラウザで動くシリアル通信クライアント（Web Serial Terminal）
```

## 1. セットアップ

- 公式の手順に乗っ取りビルド環境の初期化を進める。
  参考: [Yocto Project Quick Build](https://docs.yoctoproject.org/wrynose/brief-yoctoprojectqs/index.html)

分岐点は以下の通り

```bash
6. poky-wrynose          # Choose a configuration
1. poky                  # ローカルdownload: Poky - The Yocto Project testing distribution
2. machine/qemuarm64     # RPI4がないので、Arm arch.を選択. (ARMv8 system on QEMU)
2. distro/poky-altcfg    # Choose a DISTRO (Poky alternative with systemd as init manager)

directory name: "build-rpi"
```

### 分岐点の設定詳細

| 項目                             | 設定                                                    |
| -------------------------------- | ------------------------------------------------------- |
| Poky リリース                    | poky-wrynose                                            |
| リリースコードネーム             | wrynose                                                 |
| サポート終了予定                 | 2030-05-31                                              |
| デフォルトマシン                 | `qemuarm64`（ARMv8、QEMU）                              |
| デフォルトディストリビューション | `poky-altcfg`（systemd を init マネージャーとして使用） |
| 対象マシン                       | `raspberrypi4-64`                                       |

## 2. ビルド環境の初期化

```bash
source bitbake-builds/build-rpi/build/init-build-env
```

## 3. レイヤー追加

- 取得

```bash
git clone -b wrynose https://git.yoctoproject.org/meta-raspberrypi ../layers/meta-raspberrypi
git clone -b wrynose https://git.openembedded.org/meta-openembedded ../layers/meta-openembedded
git clone -b wrynose https://git.yoctoproject.org/meta-virtualization ../layers/meta-virtualization
```

- 追加

```bash
bitbake-layers add-layer ../layers/meta-raspberrypi
bitbake-layers add-layer ../layers/meta-openembedded/meta-oe
bitbake-layers add-layer ../layers/meta-openembedded/meta-python
bitbake-layers add-layer ../layers/meta-openembedded/meta-networking
bitbake-layers add-layer ../layers/meta-openembedded/meta-filesystems
bitbake-layers add-layer ../layers/meta-virtualization
bitbake-layers add-layer ../../../meta-mylab
```

#### 備考

- 自作レイヤーの追加

```bash
├── bitbake-builds/build-rpi/build/     ← ここでコマンドを実行する
```

```bash
bitbake-layers create-layer ../../../meta-mylab
bitbake-layers add-layer ../../../meta-mylab
bitbake-layers show-layers
```

- 確認

```bash
bitbake-layers show-layers
```

## 4. ビルドターゲットマシンの設定

```bash
bitbake-config-build enable-fragment machine/raspberrypi4-64
bitbake-config-build list-fragments
```

`machine/raspberrypi4-64` が有効になっていることを確認。

## 5. local.conf の編集

- 対象ファイル
  `/study-Yocto-Embedded-Linux/bitbake-builds/build-rpi/build/conf/local.conf`
  - > `このリポジトリでは local.conf を Git で管理している。設定済みのファイル`
  - > 注意: パスワードなしの root ログインは学習用の設定。ネットワークに公開する環境では使わない。

## 6. ビルド

- ビルドに必要なソースをダウンロードだけ実施

```bash
bitbake mylab-image --runall=fetch
```

- ビルド

```bash
bitbake mylab-image
```

### 6.1 `bitbakeコマンド`におけるエラー

AppArmor起因によるエラーが起きた場合は、以下のコマンドで回避する。

- エラーメッセージ
  `ERROR: User namespaces are not usable by BitBake, possibly due to AppArmor.`

- エラーの原因
  UbuntuのAppArmorがBitBakeによるUser Namespaceの使用を制限することによるもの

- 対策

```bash
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

注意： この操作はBitBakeだけでなく、仮想マシン全体のUser Namespaceに関するセキュリティ制限を緩和する。
　　　今回は専用のYoctoビルドVMであることを前提とした暫定対処。

- 成果物の出力パス
  ビルド後のイメージファイルや bmap ファイルの保存場所（例: bitbake-builds/build-rpi/build/tmp/deploy/images/raspberrypi4-64/）

## 7. SDカード書き込み

- 自動でマウントされている場合は、書き込む前にアンマウントする
  （既存のパーティションがある USB は、挿したときに自動でマウントされることがある）

```bash
sudo umount /dev/sdb1
sudo umount /dev/sdb2
```

- bmaptool で書き込み

```bash
sudo bmaptool copy ./bitbake-builds/build-rpi/build/tmp/deploy/images/raspberrypi4-64/mylab-image-raspberrypi4-64.rootfs.wic.bz2 /dev/sdb
```

- USB(sdカード)の取り外し

```bash
sudo eject /dev/sdb
```

### USB-UART接続(PC - rpi4)後に実施

- :warning: 文字化け対応(locale 設定)

```bash
echo 'LANG=en_US.UTF-8' > /etc/locale.conf
```

---

### :pushpin:備考. Wi-Fi 接続

Raspberry Pi にシリアルコンソール（または SSH）でログインして実行する。
`<SSID>` は接続先のアクセスポイント名に置き換える。

- 接続設定ファイルを作成（パスフレーズは実行後に標準入力で入力する）

```bash
wpa_passphrase "<SSID>" > /etc/wpa_supplicant.conf
chmod 600 /etc/wpa_supplicant.conf
```

- Wi-Fi に接続し、DHCP で IP アドレスを取得

```bash
wpa_supplicant -B -i wlan0 -c /etc/wpa_supplicant.conf
udhcpc -i wlan0
```

- IP アドレスの確認（`wlan0` に `inet` が付いていれば接続できている）

```bash
ip a
```

### :pushpin:シリアル通信クライアント

Raspberry Pi の UART コンソールにブラウザから接続するための Web シリアルターミナル。
Chrome / Edge から `localhost` または HTTPS で開いて使う。

- 開発ディレクトリ: `/study-Yocto-Embedded-Linux/serial-client`（このリポジトリの `serial-client/`）
- 詳細: [serial-client/README.md](serial-client/README.md)

#### 画面

接続中（Raspberry Pi の起動ログとシェル）

![serial-client 接続中の画面](serial-client/docs/serial-client-connected.png)

未接続（ポートと通信設定を選んで「接続」を押す）

![serial-client 未接続の画面](serial-client/docs/serial-client-disconnected.png)

#### 起動

```bash
cd /study-Yocto-Embedded-Linux/serial-client
npm install
npm run dev     # http://localhost:5173
npm run build   # dist/index.html（単一 HTML）を出力
```
