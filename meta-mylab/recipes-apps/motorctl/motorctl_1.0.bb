SUMMARY = "Command line tool for mylab-motor"
LICENSE = "MIT"
LIC_FILES_CHKSUM = "file://${COMMON_LICENSE_DIR}/MIT;md5=0835ade698e0bcf8506ecda2f7b4f302"

SRC_URI = "file://motorctl.c"
S = "${UNPACKDIR}"

# mylab-motor.h を使う
DEPENDS = "mylab-motor"
# 機種専用のレシピ（カーネルモジュール）に依存するので、これも機種専用にする
PACKAGE_ARCH = "${MACHINE_ARCH}"

do_compile() {
    ${CC} ${CFLAGS} ${LDFLAGS} ${S}/motorctl.c -o ${B}/motorctl
}

do_install() {
    install -d ${D}${bindir}
    install -m 0755 ${B}/motorctl ${D}${bindir}
}
