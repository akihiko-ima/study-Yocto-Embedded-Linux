// SPDX-License-Identifier: GPL-2.0-only
#include <linux/fs.h>		  /* file_operations */
#include <linux/miscdevice.h> /* miscdevice */
#include <linux/module.h>	  /* MODULE_LICENSE など */
#include <linux/mutex.h>	  /* mutex */
#include <linux/uaccess.h>	  /* copy_from_user */

#define MYLAB_BUF_SIZE 256

static char mylab_buf[MYLAB_BUF_SIZE]; /* 文字列の本体 */
static size_t mylab_len;			   /* 文字列の長さ */
static DEFINE_MUTEX(mylab_lock);	   /* 同時アクセスを防ぐ鍵 */

/* cat /dev/mylab で呼ばれる：カーネル → ユーザー */
static ssize_t mylab_read(struct file *file, char __user *ubuf,
						  size_t count, loff_t *ppos)
{
	ssize_t ret;

	mutex_lock(&mylab_lock);
	ret = simple_read_from_buffer(ubuf, count, ppos, mylab_buf, mylab_len);
	mutex_unlock(&mylab_lock);
	return ret;
}

/* echo hi > /dev/mylab で呼ばれる：ユーザー → カーネル */
static ssize_t mylab_write(struct file *file, const char __user *ubuf,
						   size_t count, loff_t *ppos)
{
	ssize_t ret = count; /* 成功なら受け取ったバイト数を返す */

	if (count > MYLAB_BUF_SIZE) /* 大きすぎるデータは断る */
		return -EINVAL;

	mutex_lock(&mylab_lock);
	if (copy_from_user(mylab_buf, ubuf, count))
	{
		mylab_len = 0; /* コピー失敗 */
		ret = -EFAULT;
	}
	else
	{
		mylab_len = count; /* コピー成功：長さを記録 */
	}
	mutex_unlock(&mylab_lock);
	return ret;
}

static const struct file_operations mylab_fops = {
	.owner = THIS_MODULE,
	.read = mylab_read,	  /* read() が来たらこれ */
	.write = mylab_write, /* write() が来たらこれ */
};

static struct miscdevice mylab_miscdev = {
	.minor = MISC_DYNAMIC_MINOR, /* 番号は自動で割り当て */
	.name = "mylab",			 /* /dev/mylab の名前になる */
	.fops = &mylab_fops,
};

module_misc_device(mylab_miscdev); /* modprobe で登録、rmmod で解除 */

MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("mylab misc device");
