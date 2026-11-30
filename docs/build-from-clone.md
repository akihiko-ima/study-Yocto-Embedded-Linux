# clone からビルドまでの手順

このリポジトリを新しい PC に clone し、`mylab-image`（Raspberry Pi 4 用イメージ）をビルドするまでの手順。
自作レイヤー `meta-mylab` と `local.conf` は Git に含まれているので、作り直す必要はない。

> :warning: **`bitbake-setup init` は、Git 管理の `local.conf` をほぼ空のひな形に置き換える。**
> 必ず [手順 4](#4-localconf-を元に戻す) で元に戻すこと。

## 全体の流れ

| 手順 | 内容                              | 実行する場所                      |
| ---- | --------------------------------- | --------------------------------- |
| 1    | ホスト PC の準備                  | どこでもよい                      |
| 2    | clone                             | 任意の作業ディレクトリ            |
| 3    | bitbake-setup で Yocto 本体を取得 | リポジトリのルート                |
| 4    | `local.conf` を元に戻す           | リポジトリのルート                |
| 5    | ビルド環境に入る                  | リポジトリのルート                |
| 6    | レイヤーの取得と追加              | `bitbake-builds/build-rpi/build/` |
| 7    | ターゲットマシンの設定            | `bitbake-builds/build-rpi/build/` |
| 8    | ビルド                            | `bitbake-builds/build-rpi/build/` |

## 1. ホスト PC の準備

### 必要なスペック

| 項目         | 目安                                                                        |
| ------------ | --------------------------------------------------------------------------- |
| OS           | Ubuntu 26.04 LTS（動作確認済みの環境）                                      |
| ディスク空き | 40 GB 以上。余裕を見て 100 GB 程度を推奨                                    |
| メモリ       | Yocto 公式の最小値は 32 GB。このリポジトリは 16 GB クラスの PC でビルド済み |

- 公式のディスク要件は 140 GB だが、`local.conf` で `rm_work`（ビルド後に作業ファイルを削除）を有効にしているため、40 GB が目安になる。
- 実績では、ビルド後の `bitbake-builds/` は約 31 GB。

### パッケージのインストール

```bash
sudo apt-get update
sudo apt-get install build-essential chrpath cpio debianutils diffstat file gawk gcc git iputils-ping libacl1 libcrypt-dev locales python3 python3-git python3-jinja2 python3-pexpect python3-pip python3-subunit python3-venv socat texinfo unzip wget xz-utils zstd
```

`en_US.UTF-8` ロケールが必要。`locale -a` に `en_US.utf8` がなければ生成する。

```bash
sudo locale-gen en_US.UTF-8
```

### User Namespace の制限を解除（Ubuntu）

Ubuntu の AppArmor の制限により、そのままでは BitBake が次のエラーで止まる。

```text
ERROR: User namespaces are not usable by BitBake, possibly due to AppArmor.
```

以下で解除する。**PC を再起動すると元に戻る**ので、再起動後は再度実行する。

```bash
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

> 注意: BitBake だけでなくホスト全体のセキュリティ制限を緩める設定。ビルド専用の PC / VM で使うことを前提とする。

## 2. clone

```bash
git clone https://github.com/akihiko-ima/study-Yocto-Embedded-Linux.git
cd study-Yocto-Embedded-Linux
```

## 3. bitbake-setup で Yocto 本体を取得

リポジトリのルートで実行する。

```bash
python3 -m venv --clear ./bitbake-setup-venv
. ./bitbake-setup-venv/bin/activate
pip install bitbake-setup

bitbake-setup init --non-interactive --setup-dir-name build-rpi \
    poky-wrynose poky distro/poky-altcfg machine/qemuarm64
```

- `--setup-dir-name build-rpi` は変更しない。`.gitignore` と `local.conf` の配置がこの名前を前提にしている。
- `machine/qemuarm64` は仮の選択。選択肢に Raspberry Pi がないため、手順 7 で切り替える。
- 実行中に `local.conf` の内容が `-` 付きの差分として大量に表示されるが、エラーではない。

<details>
<summary>対話形式で実行する場合</summary>

`bitbake-setup init` だけを実行し、次のように選ぶ。番号は変わることがあるので、名前で選ぶ。

| 質問                 | 選択                                |
| -------------------- | ----------------------------------- |
| Configuration        | `poky-wrynose`                      |
| bitbake 構成         | `poky`                              |
| Target machine       | `machine/qemuarm64`                 |
| Target distribution  | `distro/poky-altcfg`                |
| Setup directory name | `build-rpi`（既定値のままにしない） |

`Proceed?` と `Continue?` には `y` と答える（既定は `N`）。

</details>

## 4. local.conf を元に戻す

`init` は既存の `conf/` を `conf-backup.<日時>/` に退避し、新しい `conf/` を作る。
そのため、Git 管理の `local.conf` を復元する。

```bash
git restore bitbake-builds/build-rpi/build/conf/local.conf
```

確認する。

```bash
git status --short                                                    # 何も表示されない
grep INIT_MANAGER bitbake-builds/build-rpi/build/conf/local.conf      # INIT_MANAGER = "systemd"
```

復元を忘れてもビルド自体は始まるが、UART・I2C の有効化、パスワードなし root ログイン、`rm_work` などの設定が入らない。

> 注意: パスワードなしの root ログインは学習用の設定。ネットワークに公開する環境では使わない。

## 5. ビルド環境に入る

```bash
source bitbake-builds/build-rpi/build/init-build-env
```

カレントディレクトリが `bitbake-builds/build-rpi/build/` に移る。**以降のコマンドはすべてここで実行する。**

ターミナルを開き直したときは、この手順からやり直す（手順 3、4、6、7 は初回だけでよい）。

## 6. レイヤーの取得と追加

```bash
git clone -b wrynose https://git.yoctoproject.org/meta-raspberrypi ../layers/meta-raspberrypi
git clone -b wrynose https://git.openembedded.org/meta-openembedded ../layers/meta-openembedded
git clone -b wrynose https://git.yoctoproject.org/meta-virtualization ../layers/meta-virtualization

bitbake-layers add-layer \
    ../layers/meta-raspberrypi \
    ../layers/meta-openembedded/meta-oe \
    ../layers/meta-openembedded/meta-python \
    ../layers/meta-openembedded/meta-networking \
    ../layers/meta-openembedded/meta-filesystems \
    ../layers/meta-virtualization \
    ../../../meta-mylab
```

`bitbake-layers create-layer` は不要（`meta-mylab` は clone に含まれている）。

確認する。

```bash
bitbake-layers show-layers
```

次の 8 レイヤーが表示されればよい。

```text
core / yoctobsp / yocto / raspberrypi / openembedded-layer / meta-python / networking-layer / meta-mylab
```

## 7. ターゲットマシンの設定

```bash
bitbake-config-build enable-fragment machine/raspberrypi4-64
```

`qemuarm64` は自動で置き換わる。確認する。

```bash
bitbake-getvar --value MACHINE    # raspberrypi4-64
bitbake-getvar --value DISTRO     # poky-altcfg
```

## 8. ビルド

先にソースのダウンロードだけを済ませておくと、通信エラーとビルドエラーを切り分けやすい。

```bash
bitbake mylab-image --runall=fetch
bitbake mylab-image
```

初回は数時間かかる。8 コア・メモリ 16 GB クラスの PC での実績は、大部分をビルドした回で約 4 時間。
2 回目以降はキャッシュ（`.sstate-cache/`）が効くため短くなる。
中断しても、同じコマンドを再実行すれば続きから進む。

### ビルドの開始・終了を Slack に通知する（任意）

リポジトリのルートで `.env` を作り、`SLACK_WEBHOOK_URL` に Slack の Incoming Webhook URL を設定する。

```bash
cp .env.example .env
```

`bitbake` の代わりに次のスクリプトを使うと、開始・正常終了・異常終了が、ホスト名と IPv4 アドレス付きで通知される。
手順 5 の `source` は不要（スクリプト内で実行する）。引数はそのまま `bitbake` に渡り、省略時は `mylab-image` をビルドする。

```bash
scripts/bitbake-build.sh mylab-image
```

### 成果物の確認

```bash
ls -lL tmp/deploy/images/raspberrypi4-64/mylab-image-raspberrypi4-64.rootfs.wic.*
```

| ファイル     | 内容                                        |
| ------------ | ------------------------------------------- |
| `*.wic.bz2`  | SD カードに書き込むイメージ（約 250 MB）    |
| `*.wic.bmap` | `bmaptool` が書き込みを高速化するための情報 |

SD カードへの書き込みは [README の「7. SDカード書き込み」](../README.md#7-sdカード書き込み) を参照。
`bmaptool` は `sudo apt install bmap-tools` でインストールする。

## 困ったとき

| 症状                                                | 対処                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `User namespaces are not usable by BitBake`         | 手順 1 の `sysctl` を再実行する（再起動で元に戻る）                                   |
| `bitbake: command not found`                        | 手順 5 の `source` を実行する                                                         |
| `git status` で `local.conf` が変更扱いになっている | 自分で編集した覚えがなければ、手順 4 の `git restore` を実行する                      |
| `Nothing PROVIDES 'mylab-image'`                    | 手順 6 で `meta-mylab` が追加されているか、`bitbake-layers show-layers` で確認する    |
| `Setup already initialized in: ...`                 | すでに `init` 済み。手順 4 に進む                                                     |
| メモリ不足でビルドが落ちる                          | `BB_NUMBER_THREADS=4 PARALLEL_MAKE="-j 4" bitbake mylab-image` のように並列数を下げる |

## 補足: 動作確認時のリビジョン

各レイヤーはブランチの最新を取得するため、clone した時期によって内容が変わる。
以前は通ったビルドが失敗する場合は、ビルド実績のある次のリビジョンと比較する。

| レイヤー          | ブランチ | コミット       |
| ----------------- | -------- | -------------- |
| bitbake           | 2.18     | `6e260eb6ab16` |
| openembedded-core | wrynose  | `85c7220a16f5` |
| meta-yocto        | wrynose  | `e941c69844c2` |
| meta-raspberrypi  | wrynose  | `809418d583e3` |
| meta-openembedded | wrynose  | `bb4179b4cd0f` |
