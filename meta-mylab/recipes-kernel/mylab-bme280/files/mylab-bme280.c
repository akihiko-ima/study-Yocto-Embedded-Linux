// SPDX-License-Identifier: GPL-2.0-only
#include <linux/delay.h> /* fsleep */
#include <linux/i2c.h>	 /* i2c_driver、i2c_smbus_* */
#include <linux/mod_devicetable.h>
#include <linux/module.h>
#include <linux/mutex.h>
#include <linux/sysfs.h>
#include <linux/unaligned.h> /* get_unaligned_le16 / be24 */

#define REG_CALIB_T 0x88 /* 温度の補正係数 6 バイト */
#define REG_ID 0xD0
#define REG_STATUS 0xF3
#define REG_CTRL_MEAS 0xF4
#define REG_TEMP 0xFA /* 温度の生値 3 バイト */

#define CHIP_ID_BME280 0x60
#define STATUS_MEASURING BIT(3)
#define CTRL_FORCED_T 0x21 /* 温度 ×1、気圧なし、1 回だけ測定 */

struct mylab_bme280
{
	struct i2c_client *client;
	struct mutex lock; /* 測定開始から読み取りまでを守る */
	u16 t1;			   /* 補正係数。T1 だけ符号なし */
	s16 t2, t3;
};

static int mylab_bme280_read_calib(struct mylab_bme280 *bme)
{
	u8 buf[6];
	int ret;

	ret = i2c_smbus_read_i2c_block_data(bme->client, REG_CALIB_T,
										sizeof(buf), buf);
	if (ret < 0)
		return ret;
	if (ret != sizeof(buf)) /* 途中までしか読めなかった */
		return -EIO;

	bme->t1 = get_unaligned_le16(&buf[0]);
	bme->t2 = get_unaligned_le16(&buf[2]);
	bme->t3 = get_unaligned_le16(&buf[4]);
	return 0;
}

/* 1 回測定して、温度の生値（20 ビット）を返す。lock を取って呼ぶ */
static int mylab_bme280_measure(struct mylab_bme280 *bme, s32 *adc)
{
	u8 buf[3];
	int ret;

	ret = i2c_smbus_write_byte_data(bme->client, REG_CTRL_MEAS,
									CTRL_FORCED_T);
	if (ret < 0)
		return ret;

	fsleep(10000); /* 測定が終わるまで 10ms 眠って待つ */

	ret = i2c_smbus_read_byte_data(bme->client, REG_STATUS);
	if (ret < 0)
		return ret;
	if (ret & STATUS_MEASURING)
		return -EBUSY;

	ret = i2c_smbus_read_i2c_block_data(bme->client, REG_TEMP,
										sizeof(buf), buf);
	if (ret < 0)
		return ret;
	if (ret != sizeof(buf))
		return -EIO;

	*adc = get_unaligned_be24(buf) >> 4;
	return 0;
}

/* データシートの整数版補正式。0.01 ℃ 単位で返す */
static s32 mylab_bme280_comp_temp(struct mylab_bme280 *bme, s32 adc)
{
	s32 var1, var2;

	var1 = (((adc >> 3) - ((s32)bme->t1 << 1)) * bme->t2) >> 11;
	var2 = (((((adc >> 4) - bme->t1) * ((adc >> 4) - bme->t1)) >> 12) *
			bme->t3) >>
		   14;
	return ((var1 + var2) * 5 + 128) >> 8;
}

/* cat temperature で呼ばれる */
static ssize_t temperature_show(struct device *dev,
								struct device_attribute *attr, char *buf)
{
	struct mylab_bme280 *bme = dev_get_drvdata(dev);
	s32 adc;
	int ret;

	mutex_lock(&bme->lock);
	ret = mylab_bme280_measure(bme, &adc);
	mutex_unlock(&bme->lock);
	if (ret)
		return ret;

	/* 0.01 ℃ 単位 → ミリ℃ */
	return sysfs_emit(buf, "%d\n", mylab_bme280_comp_temp(bme, adc) * 10);
}
static DEVICE_ATTR_RO(temperature); /* 読み取り専用 */

static struct attribute *mylab_bme280_attrs[] = {
	&dev_attr_temperature.attr,
	NULL};
ATTRIBUTE_GROUPS(mylab_bme280);

static int mylab_bme280_probe(struct i2c_client *client)
{
	struct device *dev = &client->dev;
	struct mylab_bme280 *bme;
	int ret;

	/* 1. 本当に BME280 がつながっているか確かめる */
	ret = i2c_smbus_read_byte_data(client, REG_ID);
	if (ret < 0)
		return dev_err_probe(dev, ret, "failed to read chip id\n");
	if (ret != CHIP_ID_BME280)
		return dev_err_probe(dev, -ENODEV,
							 "unexpected chip id 0x%02x\n", ret);

	/* 2. デバイス 1 個分のデータを用意する */
	bme = devm_kzalloc(dev, sizeof(*bme), GFP_KERNEL);
	if (!bme)
		return -ENOMEM;
	bme->client = client;
	mutex_init(&bme->lock);

	/* 3. 補正係数は変わらないので、最初に 1 回だけ読む */
	ret = mylab_bme280_read_calib(bme);
	if (ret)
		return dev_err_probe(dev, ret, "failed to read calibration\n");

	i2c_set_clientdata(client, bme); /* show から使えるようにする */
	dev_info(dev, "probed\n");
	return 0;
}

static const struct of_device_id mylab_bme280_of_match[] = {
	{.compatible = "mylab,bme280"},
	{}};
MODULE_DEVICE_TABLE(of, mylab_bme280_of_match);

static struct i2c_driver mylab_bme280_driver = {
	.probe = mylab_bme280_probe,
	.driver = {
		.name = "mylab-bme280",
		.of_match_table = mylab_bme280_of_match,
		.dev_groups = mylab_bme280_groups,
	},
};
module_i2c_driver(mylab_bme280_driver);

MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("mylab BME280 driver");