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
"

# ==========================================
# Python開発環境
# ==========================================
IMAGE_INSTALL:append = " \
    python3 \
    python3-pip \
    python3-smbus2 \
    python3-spidev \
    python3-gpiod \
"

# ==========================================
# Linux開発ツール
# ==========================================
IMAGE_INSTALL:append = " \
    vim \
    wget \
    htop \
    strace \
    gdbserver \
"

# ==========================================
# GPIO / I2C / SPI
# ==========================================
IMAGE_INSTALL:append = " \
    libgpiod \
    libgpiod-tools \
    i2c-tools \
    spitools \
"

# ==========================================
# ネットワーク関連
# ==========================================
IMAGE_INSTALL:append = " \
    iproute2 \
"

# ==========================================
# その他
# ==========================================
IMAGE_INSTALL:append = " lrzsz"
