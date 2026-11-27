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

```
.
├── layers/        # 取得したレイヤー（Git 管理外）
│   ├── bitbake/
│   ├── openembedded-core/
│   ├── meta-yocto/
│   ├── meta-openembedded/
│   └── meta-raspberrypi/
├── meta-mylab/    # 自作レイヤー（Phase 2〜）
└── build-rpi/     # ビルドディレクトリ（conf/local.conf のみ Git 管理）
```

## セットアップ

```sh
# レイヤー取得
git clone -b 2.18    https://git.openembedded.org/bitbake            layers/bitbake
git clone -b wrynose https://git.openembedded.org/openembedded-core  layers/openembedded-core
git clone -b wrynose https://git.yoctoproject.org/meta-yocto         layers/meta-yocto
git clone -b wrynose https://git.openembedded.org/meta-openembedded  layers/meta-openembedded
git clone -b wrynose https://github.com/agherzan/meta-raspberrypi    layers/meta-raspberrypi

# ビルド環境の初期化
TEMPLATECONF=$PWD/layers/meta-yocto/meta-poky/conf/templates/default \
  source ./layers/openembedded-core/oe-init-build-env build-rpi

# レイヤー追加
bitbake-layers add-layer ../layers/meta-openembedded/meta-oe
bitbake-layers add-layer ../layers/meta-openembedded/meta-python
bitbake-layers add-layer ../layers/meta-openembedded/meta-networking
bitbake-layers add-layer ../layers/meta-raspberrypi
bitbake core-image-base --runall=fetch
```

## ビルドと書き込み（/dev/sdX は lsblk で必ず確認）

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

## SDカード書き込み

- すでに書き込みデータがある場合

```bash
sudo umount /dev/sdb1
sudo umount /dev/sdb2
```

- bmaptool で書き込み

```bash
sudo bmaptool copy ./build-rpi/tmp/deploy/images/raspberrypi4-64/core-image-base-raspberrypi4-64.rootfs.wic.bz2 /dev/sdb
```
