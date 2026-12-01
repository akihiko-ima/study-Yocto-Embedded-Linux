SUMMARY = "Device tree overlays for mylab"
inherit devicetree
COMPATIBLE_MACHINE = "^raspberrypi4-64$"
SRC_URI = "file://mylab-led.dts \
           file://mylab-bme280.dts \
           file://mylab-motor.dts \
          "