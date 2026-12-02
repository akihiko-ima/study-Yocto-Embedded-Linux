require recipes-core/images/core-image-base.bb
SUMMARY = "mylab learning image"

# イメージに含める言語
IMAGE_LINGUAS = "en-us ja-jp"

# ==========================================
# 開発・デバッグ機能
# ==========================================
IMAGE_FEATURES += " \
    tools-sdk \
    dev-pkgs \
    ssh-server-openssh \
"

# ==========================================
# 自作アプリ
# ==========================================
IMAGE_INSTALL:append = " \
    hello \
    mylab-hello \
    mylab-misc \
    mylab-led \
    mylab-bme280 \
    mylab-motor \
    motorctl \
"

# ==========================================
# Python開発環境
# ==========================================
IMAGE_INSTALL:append = " \
    python3 \
    python3-pip \
    python3-pytest \
    python3-smbus2 \
    python3-gpiod \
    python3-pyzmq \
    python3-rich \
"

# ==========================================
# Linux開発ツール
# ==========================================
IMAGE_INSTALL:append = " \
    git \
    vim \
    wget \
    htop \
    procps \
    sysstat \
    util-linux-taskset \
    tmux \
    strace \
    gdbserver \
    dtc \
    evtest \
"

# ==========================================
# C言語での ZeroMQ 開発 (ヘッダ zmq.h とライブラリ libzmq)
# ==========================================
IMAGE_INSTALL:append = " \
    zeromq \
    zeromq-dev \
"

# ==========================================
# GPIO / I2C 
# ==========================================
IMAGE_INSTALL:append = " \
    libgpiod \
    libgpiod-tools \
    i2c-tools \
"

# ==========================================
# ネットワーク / docker 関連
# ==========================================
IMAGE_INSTALL:append = " \
    docker-moby \
    docker-compose \
    iproute2 \
    iproute2-ss \
"

# ==========================================
# その他
# ==========================================
IMAGE_INSTALL:append = " lrzsz"


# ==========================================
# devicetree 
# ==========================================
# mylab-led オーバーレイをブートパーティションの overlays/ に配置する
IMAGE_BOOT_FILES:append = " \
    devicetree/mylab-led.dtbo;overlays/mylab-led.dtbo \
    devicetree/mylab-bme280.dtbo;overlays/mylab-bme280.dtbo \
    devicetree/mylab-motor.dtbo;overlays/mylab-motor.dtbo \
"

# wic イメージ作成前に .dtbo がデプロイ済みであることを保証する
do_image_wic[depends] += "mylab-overlays:do_deploy"
