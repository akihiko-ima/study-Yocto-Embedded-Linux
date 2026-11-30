// SPDX-License-Identifier: GPL-2.0-only
#include <linux/device.h>		   /* DEVICE_ATTR_RW、devm_kzalloc */
#include <linux/gpio/consumer.h>   /* devm_gpiod_get、gpiod_set_value */
#include <linux/kstrtox.h>		   /* kstrtobool */
#include <linux/mod_devicetable.h> /* of_device_id */
#include <linux/module.h>
#include <linux/platform_device.h> /* platform_driver */
#include <linux/sysfs.h>		   /* sysfs_emit、ATTRIBUTE_GROUPS */

/* デバイス 1 個分のデータ */
struct mylab_led
{
	struct gpio_desc *gpio; /* LED をつないだ GPIO */
	bool on;				/* いま点いているか */
};

/* cat brightness で呼ばれる */
static ssize_t brightness_show(struct device *dev,
							   struct device_attribute *attr, char *buf)
{
	struct mylab_led *led = dev_get_drvdata(dev);

	return sysfs_emit(buf, "%d\n", led->on);
}

/* echo 1 > brightness で呼ばれる */
static ssize_t brightness_store(struct device *dev,
								struct device_attribute *attr,
								const char *buf, size_t count)
{
	struct mylab_led *led = dev_get_drvdata(dev);
	bool on;
	int ret;

	ret = kstrtobool(buf, &on); /* 文字列 "1" / "0" を真偽値にする */
	if (ret)
		return ret;

	led->on = on;
	gpiod_set_value(led->gpio, on); /* ここで LED が変わる */
	return count;
}
static DEVICE_ATTR_RW(brightness); /* dev_attr_brightness を作る */

static struct attribute *mylab_led_attrs[] = {
	&dev_attr_brightness.attr,
	NULL};
ATTRIBUTE_GROUPS(mylab_led); /* mylab_led_groups を作る */

/* デバイスツリーのノードとドライバが一致したときに呼ばれる */
static int mylab_led_probe(struct platform_device *pdev)
{
	struct device *dev = &pdev->dev;
	struct mylab_led *led;

	led = devm_kzalloc(dev, sizeof(*led), GFP_KERNEL);
	if (!led)
		return -ENOMEM;

	/* "led" → デバイスツリーの led-gpios を探す。最初は消灯 */
	led->gpio = devm_gpiod_get(dev, "led", GPIOD_OUT_LOW);
	if (IS_ERR(led->gpio))
		return dev_err_probe(dev, PTR_ERR(led->gpio),
							 "failed to get led gpio\n");

	platform_set_drvdata(pdev, led); /* show / store から使えるようにする */
	dev_info(dev, "probed\n");
	return 0;
}

static const struct of_device_id mylab_led_of_match[] = {
	{.compatible = "mylab,led"}, /* .dts の compatible と同じ文字列 */
	{}							 /* 終わりの印 */
};
MODULE_DEVICE_TABLE(of, mylab_led_of_match); /* 起動時の自動読み込みに必要 */

static struct platform_driver mylab_led_driver = {
	.probe = mylab_led_probe,
	.driver = {
		.name = "mylab-led",
		.of_match_table = mylab_led_of_match,
		.dev_groups = mylab_led_groups, /* brightness を作る・消す */
	},
};
module_platform_driver(mylab_led_driver); /* init / exit を作るマクロ */

MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("mylab LED platform driver");