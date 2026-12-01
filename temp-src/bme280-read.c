#include <fcntl.h>
#include <linux/i2c-dev.h> /* I2C_SLAVE */
#include <stdint.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <unistd.h>

/* reg から len バイト読む：レジスタ番号を書いてから、続きを読む */
static int read_regs(int fd, uint8_t reg, uint8_t *buf, int len)
{
    if (write(fd, &reg, 1) != 1)
        return -1;
    return read(fd, buf, len) == len ? 0 : -1;
}

/* reg に 1 バイト書く：レジスタ番号と値を続けて送る */
static int write_reg(int fd, uint8_t reg, uint8_t val)
{
    uint8_t msg[2] = {reg, val};

    return write(fd, msg, 2) == 2 ? 0 : -1;
}

int main(void)
{
    uint8_t id, c[6], d[3];
    uint16_t t1;
    int16_t t2, t3;
    int32_t adc, var1, var2, t_fine, temp;
    int fd;

    fd = open("/dev/i2c-1", O_RDWR);
    if (fd < 0 || ioctl(fd, I2C_SLAVE, 0x76) < 0)
    {
        perror("/dev/i2c-1");
        return 1;
    }

    /* 1. 相手が BME280 か確かめる */
    if (read_regs(fd, 0xD0, &id, 1) < 0)
    {
        perror("read chip id");
        return 1;
    }
    printf("chip id = 0x%02x\n", id);

    /* 2. 温度の補正係数を読む（下位バイトが先。T1 だけ符号なし） */
    if (read_regs(fd, 0x88, c, 6) < 0)
    {
        perror("read calibration");
        return 1;
    }
    t1 = c[0] | c[1] << 8;
    t2 = c[2] | c[3] << 8;
    t3 = c[4] | c[5] << 8;
    printf("T1=%u T2=%d T3=%d\n", t1, t2, t3);

    /* 3. 1 回だけ測定させ、終わるまで待つ */
    if (write_reg(fd, 0xF4, 0x21) < 0)
    {
        perror("start measurement");
        return 1;
    }
    usleep(10000);

    /* 4. 生値を読む（上位バイトが先、20 ビット） */
    if (read_regs(fd, 0xFA, d, 3) < 0)
    {
        perror("read temperature");
        return 1;
    }
    adc = d[0] << 12 | d[1] << 4 | d[2] >> 4;

    /* 5. データシートの整数版補正式。結果は 0.01 ℃ 単位 */
    var1 = (((adc >> 3) - ((int32_t)t1 << 1)) * t2) >> 11;
    var2 = (((((adc >> 4) - t1) * ((adc >> 4) - t1)) >> 12) * t3) >> 14;
    t_fine = var1 + var2;
    temp = (t_fine * 5 + 128) >> 8;

    printf("raw=%d temp=%.2f C\n", adc, temp / 100.0);
    close(fd);
    return 0;
}