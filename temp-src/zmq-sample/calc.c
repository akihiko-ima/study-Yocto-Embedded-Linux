/*
 * calc.c - 重い演算を1つのCPUコアに固定して続け、1秒ごとに途中結果を送る
 *
 * 演算: モンテカルロ法による円周率の計算
 *   1辺1の正方形にランダムな点を打ち、半径1の四分円に入った割合 x 4 = 円周率
 *   点の数が増えるほど 3.14159265... に近づく
 *
 * 通信: ZeroMQ の PUSH ソケット (ipc://)
 *
 * 使い方: calc [コア番号] [接続先]
 */
#define _GNU_SOURCE
#include <errno.h>
#include <inttypes.h>
#include <math.h>
#include <sched.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <zmq.h>

#define DEFAULT_CORE 3
#define DEFAULT_ENDPOINT "ipc:///run/zmq-sample/result.ipc"
#define BATCH 100000 /* この回数ごとに時計を確認する */

static volatile sig_atomic_t running = 1;

static void on_signal(int sig)
{
    (void)sig;
    running = 0;
}

/* このプロセスを指定したコアだけで動くようにする */
static int pin_to_core(int core)
{
    cpu_set_t set;
    CPU_ZERO(&set);
    CPU_SET(core, &set);
    return sched_setaffinity(0, sizeof(set), &set);
}

static double now(clockid_t clock)
{
    struct timespec ts;
    clock_gettime(clock, &ts);
    return (double)ts.tv_sec + (double)ts.tv_nsec / 1e9;
}

/* 高速な疑似乱数 (xorshift64*)。0以上1未満の値を返す */
static double random01(uint64_t *state)
{
    uint64_t x = *state;
    x ^= x >> 12;
    x ^= x << 25;
    x ^= x >> 27;
    *state = x;
    return (double)((x * UINT64_C(2685821657736338717)) >> 11) * 0x1.0p-53;
}

int main(int argc, char **argv)
{
    int core = DEFAULT_CORE;
    const char *endpoint = argc > 2 ? argv[2] : DEFAULT_ENDPOINT;

    if (argc > 1)
    {
        char *end;
        long value = strtol(argv[1], &end, 10);
        if (*argv[1] == '\0' || *end != '\0' || value < 0 || value >= CPU_SETSIZE)
        {
            fprintf(stderr, "コア番号が正しくありません: %s\n", argv[1]);
            return 1;
        }
        core = (int)value;
    }

    /* ファイルに出力するときも1行ずつ書き出す (tail -f ですぐ見えるように) */
    setvbuf(stdout, NULL, _IOLBF, 0);

    /* systemctl stop は SIGTERM、Ctrl+C は SIGINT を送ってくる */
    struct sigaction sa = {0};
    sa.sa_handler = on_signal;
    sigaction(SIGTERM, &sa, NULL);
    sigaction(SIGINT, &sa, NULL);

    /* ZeroMQ の準備。通信用スレッドはここで作られる。
     * 先に作っておくと、通信用スレッドは演算コアに固定されない */
    void *ctx = zmq_ctx_new();
    void *sock = ctx ? zmq_socket(ctx, ZMQ_PUSH) : NULL;
    if (!sock)
    {
        fprintf(stderr, "ZeroMQの準備に失敗: %s\n", zmq_strerror(zmq_errno()));
        return 1;
    }
    int hwm = 1000;   /* 受信側が止まっている間、約1000件までためておく */
    int linger = 500; /* 終了時、未送信データを最大500ms待つ */
    zmq_setsockopt(sock, ZMQ_SNDHWM, &hwm, sizeof(hwm));
    zmq_setsockopt(sock, ZMQ_LINGER, &linger, sizeof(linger));
    if (zmq_connect(sock, endpoint) != 0)
    {
        fprintf(stderr, "接続に失敗 %s: %s\n", endpoint, zmq_strerror(zmq_errno()));
        return 1;
    }

    /* ここから先の演算を1つのコアに固定する */
    if (pin_to_core(core) != 0)
    {
        perror("コアの固定に失敗");
        return 1;
    }
    printf("開始: core=%d endpoint=%s\n", core, endpoint);

    uint64_t rng = (uint64_t)time(NULL) * UINT64_C(0x9E3779B97F4A7C15) | 1;
    uint64_t total = 0, inside = 0, last_total = 0, seq = 0;
    double next = now(CLOCK_MONOTONIC) + 1.0;

    while (running)
    {
        // モンテカルロ法
        for (int i = 0; i < BATCH; i++)
        {
            double x = random01(&rng);
            double y = random01(&rng);
            if (x * x + y * y < 1.0)
                inside++;
        }
        total += BATCH;

        double t = now(CLOCK_MONOTONIC);
        if (t < next)
            continue; /* まだ1秒たっていないので演算を続ける */
        next += 1.0;  /* 「前回+1秒」にすると、ずれがたまらない */
        if (next <= t)
            next = t + 1.0; /* 大きく遅れたときは仕切り直す */

        double pi = 4.0 * (double)inside / (double)total;
        char msg[256];
        int len = snprintf(msg, sizeof(msg),
                           "{\"seq\":%" PRIu64 ",\"sent_at\":%.6f,\"core\":%d,"
                           "\"pi\":%.10f,\"diff\":%.10f,"
                           "\"total_samples\":%" PRIu64 ",\"samples_per_sec\":%" PRIu64 "}",
                           ++seq, now(CLOCK_REALTIME), sched_getcpu(),
                           pi, fabs(pi - M_PI), total, total - last_total);
        last_total = total;

        /* DONTWAIT: 送れないときも待たず、演算を止めない */
        if (zmq_send(sock, msg, (size_t)len, ZMQ_DONTWAIT) >= 0)
            printf("送信 %s\n", msg);
        else
            printf("送信できず破棄 seq=%" PRIu64 " (%s)\n",
                   seq, zmq_strerror(zmq_errno()));
    }

    printf("終了: 合計 %" PRIu64 " 点\n", total);
    zmq_close(sock);
    zmq_ctx_term(ctx);
    return 0;
}
