SUMMARY = "mylab SG90 motor platform driver"
DESCRIPTION = "${SUMMARY}"
LICENSE = "GPL-2.0-only"
LIC_FILES_CHKSUM = "file://COPYING;md5=12f884d2ae1ff87c09e5b7ccc2c4ca7e"

inherit module

SRC_URI = "file://Makefile \
           file://mylab-motor.c \
           file://mylab-motor.h \
           file://COPYING \
          "

S = "${UNPACKDIR}"

# The inherit of module.bbclass will automatically name module packages with
# "kernel-module-" prefix as required by the oe-core build environment.

RPROVIDES:${PN} += "kernel-module-mylab-motor"

# アプリ（motorctl）が使うヘッダを /usr/include に置く
do_install:append() {
    install -d ${D}${includedir}
    install -m 0644 ${S}/mylab-motor.h ${D}${includedir}/
}
