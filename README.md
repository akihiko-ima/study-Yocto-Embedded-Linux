# Yocto × Raspberry Pi 組み込み Linux 学習

Yocto で自作した Linux イメージを Raspberry Pi で起動し、自作カーネルドライバで I2C センサーとモーターを動かし、ボタン・Web・Bluetooth から操作できるようにする学習用リポジトリ。

## ゴール

- Yocto でビルドした独自イメージが起動し、SSH でログインできる
- 自作ドライバで I2C センサー（BME280）の温度を読める
- 自作ドライバでサーボモーターと DC モーターを制御できる
- ボタン・ブラウザ・スマホ（BLE）からモーターを操作し、センサー値を見られる

## 構成

| 項目     | 内容                                                         |
| -------- | ------------------------------------------------------------ |
| ボード   | Raspberry Pi 4 Model B（`MACHINE = "raspberrypi4-64"`）      |
| Yocto    | 6.0 Wrynose（LTS）/ bitbake 2.18                             |
| BSP      | meta-raspberrypi（wrynose ブランチ）                         |
| 言語     | C（ドライバ・ツール）、Python（Web・BLE）                    |
| 主な部品 | BME280、SG90 サーボ、TB6612FNG + DC モーター、タクトスイッチ |

## ロードマップ

| Phase | テーマ                                   | 到達チェック                                                   |
| ----- | ---------------------------------------- | -------------------------------------------------------------- |
| 1     | Yocto ビルドと SSH 接続                  | 自作イメージで起動し `ssh root@<IP>` でログインできる          |
| 2     | 独自レイヤー・レシピ・イメージ           | 自作アプリ入りの `mylab-image` が起動する                      |
| 3     | カーネル・デバイスツリー・モジュール基礎 | 自作ドライバが DT から probe され、sysfs で LED を操作できる   |
| 4     | I2C センサードライバ（BME280）           | 自作ドライバの IIO（`in_temp_input`）から温度が読める          |
| 5     | モーター制御ドライバ                     | `/dev/motor0` 経由でサーボ角度・DC モーター速度を変えられる    |
| 6     | ボタン・Web・Bluetooth 制御              | 3 経路すべてからモーターを操作できる（制御は `motord` に集約） |
| 7     | 仕上げと総合課題（温度連動ファン）       | 電源を入れるだけで全機能が自動起動する                         |

## ディレクトリ

```bash
.
├── layers/        # 取得したレイヤー（Git 管理外）
│   ├── bitbake/
│   ├── openembedded-core/
│   ├── meta-openembedded/
│   └── meta-raspberrypi/
├── meta-mylab/    # 自作レイヤー（Phase 2〜）
├── serial-client/ # ブラウザで動くシリアル通信クライアント（Web Serial Terminal）
├── build-rpi/     # ビルドディレクトリ（conf/local.conf のみ Git 管理）
├── downloads/     # ダウンロードしたソース（DL_DIR、Git 管理外、ビルドディレクトリ間で共有）
├── sstate-cache/  # ビルド結果のキャッシュ（SSTATE_DIR、Git 管理外、ビルドディレクトリ間で共有）
└── ccache/        # コンパイル結果のキャッシュ（CCACHE_TOP_DIR、Git 管理外）
```

## 1. セットアップ

```sh
# レイヤー取得
git clone -b 2.18    https://git.openembedded.org/bitbake             layers/bitbake
git clone -b wrynose https://git.openembedded.org/openembedded-core   layers/openembedded-core
git clone -b wrynose https://git.openembedded.org/meta-openembedded   layers/meta-openembedded
git clone -b wrynose https://github.com/agherzan/meta-raspberrypi     layers/meta-raspberrypi
```

## 2. ビルド環境の初期化

```bash
export TEMPLATECONF="$PWD/layers/openembedded-core/meta/conf/templates/default"

source ./layers/openembedded-core/oe-init-build-env build-rpi
```

## 3. レイヤー追加

```bash
bitbake-layers add-layer ../layers/meta-openembedded/meta-oe
bitbake-layers add-layer ../layers/meta-openembedded/meta-python
bitbake-layers add-layer ../layers/meta-openembedded/meta-networking
bitbake-layers add-layer ../layers/meta-raspberrypi
```

## 4. レイヤーの確認

```bash
bitbake-layers show-layers
```

## 5. local.conf の編集

### 5.1 目的

ビルド対象のボード指定と、Phase 1 の到達チェック（自作イメージで起動し SSH でログインできる）と、
Phase 4 以降で使う I2C を、最初のビルドから使える状態にするため。

### 5.2 編集するファイル

`build-rpi/conf/local.conf`（`oe-init-build-env` を実行すると生成される）

- このリポジトリでは local.conf を Git で管理している。設定済みのファイル → [build-rpi/conf/local.conf](build-rpi/conf/local.conf)
- clone 直後で local.conf がすでにある場合、`oe-init-build-env` は上書きしない（テンプレートからは生成されない）

### 5.3 追記・変更した設定

ファイル末尾に追記する（`MACHINE`、`DL_DIR`、`SSTATE_DIR` だけはファイル内の既存の行を書き換える）。

```conf
# ボード指定（既存の MACHINE 行を書き換え）
MACHINE = "raspberrypi4-64"

# ダウンロードとビルド結果のキャッシュをビルドディレクトリの外に置く
# （既存のコメントアウト行 #DL_DIR / #SSTATE_DIR を書き換え）
DL_DIR ?= "${TOPDIR}/../downloads"
SSTATE_DIR ?= "${TOPDIR}/../sstate-cache"

# init を systemd にする（Phase 6〜7 の motord などをサービス化するため）
INIT_MANAGER = "systemd"

# SSH ログイン（学習用：root のパスワードなしログインを許可）
EXTRA_IMAGE_FEATURES += "ssh-server-openssh"
EXTRA_IMAGE_FEATURES += "allow-empty-password empty-root-password allow-root-login"

# シリアルコンソールと I2C を有効化
ENABLE_UART = "1"
ENABLE_I2C = "1"
KERNEL_MODULE_AUTOLOAD:rpi += "i2c-dev"

# イメージに追加するツール
IMAGE_INSTALL:append = " i2c-tools vim htop openssh cmake"

# meta-raspberrypi の一部パッケージが要求するライセンスフラグを許可
LICENSE_FLAGS_ACCEPTED = "synaptics-killswitch"

# ビルド後に作業ディレクトリを削除してディスク使用量を抑える
INHERIT += "rm_work"

# ccache でカーネル・ドライバの再ビルドを速くする（キャッシュはビルドディレクトリの外に置く）
# CCACHE_DIR はレシピごとに自動で決まるので、直接は設定しない
INHERIT += "ccache"
CCACHE_TOP_DIR = "${TOPDIR}/../ccache"
```

| 設定                                     | 目的                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------ |
| `MACHINE`                                | Raspberry Pi 4（64bit）向けにビルドする                                        |
| `DL_DIR` / `SSTATE_DIR`                  | ビルドディレクトリを作り直してもキャッシュを再利用する                         |
| `INIT_MANAGER`                           | systemd でサービスを自動起動する（Phase 6〜7）                                 |
| `EXTRA_IMAGE_FEATURES`（ssh 系）         | `ssh root@<IP>` でログインする（Phase 1）                                      |
| `ENABLE_UART`                            | SSH できないときにシリアルコンソールで調べる                                   |
| `ENABLE_I2C` / `KERNEL_MODULE_AUTOLOAD`  | I2C を有効にし `/dev/i2c-*` を使えるようにする（Phase 4）                      |
| `IMAGE_INSTALL:append`                   | `i2cdetect` などの確認・開発用ツールを入れる                                   |
| `LICENSE_FLAGS_ACCEPTED`                 | ライセンスフラグ付きパッケージでビルドが止まるのを防ぐ                         |
| `INHERIT += "rm_work"`                   | `tmp/` が肥大化するのを防ぐ                                                    |
| `INHERIT += "ccache"` / `CCACHE_TOP_DIR` | カーネル・ドライバを何度も再ビルドするとき（Phase 3〜5）にコンパイルを速くする |

> 注意: パスワードなしの root ログインは学習用の設定。ネットワークに公開する環境では使わない。

### 5.4 `bitbakeコマンド`におけるエラー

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

## 6. ビルド

- ビルドに必要なソースをダウンロードだけ実施

```bash
bitbake core-image-base --runall=fetch
```

- ビルド

```bash
bitbake core-image-base
```

- 成果物の出力パス
  ビルド後のイメージファイルや bmap ファイルの保存場所（例: build-rpi/tmp/deploy/images/raspberrypi4-64/）

## 7. SDカード書き込み

- 自動でマウントされている場合は、書き込む前にアンマウントする
  （既存のパーティションがある USB は、挿したときに自動でマウントされることがある）

```bash
sudo umount /dev/sdb1
sudo umount /dev/sdb2
```

- bmaptool で書き込み

```bash
sudo bmaptool copy ./build-rpi/tmp/deploy/images/raspberrypi4-64/core-image-base-raspberrypi4-64.rootfs.wic.bz2 /dev/sdb
```

- USB(sdカード)の取り外し

```bash
sudo eject /dev/sdb
```

## 8. Wi-Fi 接続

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

## 9. 補足

- locale設定

```bash
echo 'LANG=en_US.UTF-8' > /etc/locale.conf
```

## シリアル通信クライアント

Raspberry Pi の UART コンソールにブラウザから接続するための Web シリアルターミナル。
Chrome / Edge から `localhost` または HTTPS で開いて使う。

- 開発ディレクトリ: `/study-Yocto-Embedded-Linux/serial-client`（このリポジトリの `serial-client/`）
- 詳細: [serial-client/README.md](serial-client/README.md)

### 画面

接続中（Raspberry Pi の起動ログとシェル）

![serial-client 接続中の画面](serial-client/docs/serial-client-connected.png)

未接続（ポートと通信設定を選んで「接続」を押す）

![serial-client 未接続の画面](serial-client/docs/serial-client-disconnected.png)

### 起動

```bash
cd /study-Yocto-Embedded-Linux/serial-client
npm install
npm run dev     # http://localhost:5173
npm run build   # dist/index.html（単一 HTML）を出力
```
