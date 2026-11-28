# recipes-apps/hello/hello_1.0.bb
SUMMARY = "Hello app for mylab"
LICENSE = "MIT"
LIC_FILES_CHKSUM = "file://${COMMON_LICENSE_DIR}/MIT;md5=0835ade698e0bcf8506ecda2f7b4f302"
SRC_URI = "file://hello.c"
S = "${UNPACKDIR}"

do_compile() {
    ${CC} ${CFLAGS} ${LDFLAGS} ${S}/hello.c -o ${B}/hello
}
do_install() {
    install -d ${D}${bindir}
    install -m 0755 ${B}/hello ${D}${bindir}
}