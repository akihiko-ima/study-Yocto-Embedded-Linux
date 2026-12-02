// SPDX-License-Identifier: GPL-2.0-only
#include <linux/fs.h>	   /* file_operations */
#include <linux/kstrtox.h> /* kstrtouint */
#include <linux/miscdevice.h>
#include <linux/mod_devicetable.h>
#include <linux/module.h>
#include <linux/mutex.h>
#include <linux/platform_device.h>
#include <linux/pwm.h> /* devm_pwm_get、pwm_apply_might_sleep */
#include <linux/sysfs.h>
#include <linux/time64.h>  /* NSEC_PER_USEC */
#include <linux/uaccess.h> /* get_user */

#include "mylab-motor.h" /* ioctl の番号 */

#define MAX_ANGLE 180
#define MIN_PULSE_US 500  /* 0 度のパルス幅 */
#define MAX_PULSE_US 2400 /* 180 度のパルス幅 */

struct mylab_motor
{
	struct miscdevice miscdev; /* /dev/motor0 */
	struct pwm_device *pwm;
	struct mutex lock;	/* pwm の設定と angle を守る */
	unsigned int angle; /* 最後に指示した角度 */
};

/* 角度をパルス幅に変えて PWM に設定する */
static int mylab_motor_set_angle(struct mylab_motor *motor, unsigned int angle)
{
	struct pwm_state state;
	unsigned int pulse_us;
	int ret;

	if (angle > MAX_ANGLE)
		return -EINVAL;

	pulse_us = MIN_PULSE_US +
			   angle * (MAX_PULSE_US - MIN_PULSE_US) / MAX_ANGLE;

	mutex_lock(&motor->lock);
	pwm_init_state(motor->pwm, &state); /* 周期はデバイスツリーの値 */
	state.duty_cycle = (u64)pulse_us * NSEC_PER_USEC;
	state.enabled = true;
	ret = pwm_apply_might_sleep(motor->pwm, &state);
	if (!ret)
		motor->angle = angle;
	mutex_unlock(&motor->lock);
	return ret;
}

static void mylab_motor_stop(struct mylab_motor *motor)
{
	mutex_lock(&motor->lock);
	pwm_disable(motor->pwm);
	mutex_unlock(&motor->lock);
}

static ssize_t angle_show(struct device *dev,
						  struct device_attribute *attr, char *buf)
{
	struct mylab_motor *motor = dev_get_drvdata(dev);

	return sysfs_emit(buf, "%u\n", motor->angle);
}

static ssize_t angle_store(struct device *dev, struct device_attribute *attr,
						   const char *buf, size_t count)
{
	struct mylab_motor *motor = dev_get_drvdata(dev);
	unsigned int angle;
	int ret;

	ret = kstrtouint(buf, 10, &angle); /* 負の数や文字はここで断る */
	if (ret)
		return ret;

	ret = mylab_motor_set_angle(motor, angle);
	return ret ? ret : count;
}
static DEVICE_ATTR_RW(angle);

static struct attribute *mylab_motor_attrs[] = {
	&dev_attr_angle.attr,
	NULL};
ATTRIBUTE_GROUPS(mylab_motor);

/* ioctl(fd, cmd, arg) で呼ばれる */
static long mylab_motor_ioctl(struct file *file, unsigned int cmd,
							  unsigned long arg)
{
	/* misc の open が private_data に miscdev を入れてくれている */
	struct mylab_motor *motor = container_of(file->private_data,
											 struct mylab_motor, miscdev);
	u32 angle;

	switch (cmd)
	{
	case MYLAB_MOTOR_SET_ANGLE:
		if (get_user(angle, (__u32 __user *)arg))
			return -EFAULT;
		return mylab_motor_set_angle(motor, angle);
	case MYLAB_MOTOR_STOP:
		mylab_motor_stop(motor);
		return 0;
	default:
		return -ENOTTY; /* 知らない命令に返す決まりの値 */
	}
}

static const struct file_operations mylab_motor_fops = {
	.owner = THIS_MODULE, /* 開いている間は rmmod させない */
	.unlocked_ioctl = mylab_motor_ioctl,
};

static int mylab_motor_probe(struct platform_device *pdev)
{
	struct device *dev = &pdev->dev;
	struct mylab_motor *motor;
	int ret;

	motor = devm_kzalloc(dev, sizeof(*motor), GFP_KERNEL);
	if (!motor)
		return -ENOMEM;
	mutex_init(&motor->lock);

	/* デバイスツリーの pwms を探す。まだ動かさない */
	motor->pwm = devm_pwm_get(dev, NULL);
	if (IS_ERR(motor->pwm))
		return dev_err_probe(dev, PTR_ERR(motor->pwm),
							 "failed to get pwm\n");

	platform_set_drvdata(pdev, motor);

	motor->miscdev.minor = MISC_DYNAMIC_MINOR;
	motor->miscdev.name = "motor0";
	motor->miscdev.fops = &mylab_motor_fops;
	motor->miscdev.parent = dev;
	ret = misc_register(&motor->miscdev); /* 準備が全部済んでから公開 */
	if (ret)
		return dev_err_probe(dev, ret, "failed to register motor0\n");

	dev_info(dev, "probed\n");
	return 0;
}

/* rmmod で呼ばれる */
static void mylab_motor_remove(struct platform_device *pdev)
{
	struct mylab_motor *motor = platform_get_drvdata(pdev);

	misc_deregister(&motor->miscdev); /* 先に入り口を閉じる */
	mylab_motor_stop(motor);
}

/* 再起動・電源断の直前に呼ばれる */
static void mylab_motor_shutdown(struct platform_device *pdev)
{
	mylab_motor_stop(platform_get_drvdata(pdev));
}

static const struct of_device_id mylab_motor_of_match[] = {
	{.compatible = "mylab,motor"},
	{}};
MODULE_DEVICE_TABLE(of, mylab_motor_of_match);

static struct platform_driver mylab_motor_driver = {
	.probe = mylab_motor_probe,
	.remove = mylab_motor_remove,
	.shutdown = mylab_motor_shutdown,
	.driver = {
		.name = "mylab-motor",
		.of_match_table = mylab_motor_of_match,
		.dev_groups = mylab_motor_groups,
		.suppress_bind_attrs = true, /* 使用中に sysfs から外させない */
	},
};
module_platform_driver(mylab_motor_driver);

MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("mylab SG90 servo driver");