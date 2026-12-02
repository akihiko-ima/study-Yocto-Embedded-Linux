/* SPDX-License-Identifier: GPL-2.0-only WITH Linux-syscall-note */
#ifndef MYLAB_MOTOR_H
#define MYLAB_MOTOR_H

#include <linux/ioctl.h>
#include <linux/types.h>

#define MYLAB_MOTOR_IOC_MAGIC 0xF5

/* 角度（0〜180）を設定する。引数は __u32 へのポインタ */
#define MYLAB_MOTOR_SET_ANGLE _IOW(MYLAB_MOTOR_IOC_MAGIC, 1, __u32)
/* PWM を止める。引数なし */
#define MYLAB_MOTOR_STOP _IO(MYLAB_MOTOR_IOC_MAGIC, 2)

#endif
