# sar の履歴を定期収集するための systemd タイマー (sysstat-collect.timer など) を入れる。
# オプション名は cron だが、systemd 構成では cron デーモンは使われない。
PACKAGECONFIG:append = " cron"
