#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

#include <mylab-motor.h>            /* ドライバと共有する ioctl の番号 */

static int usage(void)
{
	fprintf(stderr, "usage: motorctl angle <0-180> | motorctl stop\n");
	return 2;
}

int main(int argc, char **argv)
{
	__u32 angle = 0;
	int is_angle, fd, ret;

	if (argc == 3 && strcmp(argv[1], "angle") == 0) {
		char *end;
		long v = strtol(argv[2], &end, 10);

		if (end == argv[2] || *end != '\0' || v < 0 || v > 180)
			return usage();
		angle = v;
		is_angle = 1;
	} else if (argc == 2 && strcmp(argv[1], "stop") == 0) {
		is_angle = 0;
	} else {
		return usage();
	}

	fd = open("/dev/motor0", O_RDWR);
	if (fd < 0) {
		perror("/dev/motor0");
		return 1;
	}

	if (is_angle)
		ret = ioctl(fd, MYLAB_MOTOR_SET_ANGLE, &angle);
	else
		ret = ioctl(fd, MYLAB_MOTOR_STOP);
	if (ret < 0)
		perror("ioctl");

	close(fd);
	return ret < 0 ? 1 : 0;
}
