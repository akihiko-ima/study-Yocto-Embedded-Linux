#!/usr/bin/env bash
#
# bitbake を実行し、開始・正常終了・異常終了を Slack (Incoming Webhook) に通知する。
#
# 使い方:
#   scripts/bitbake-build.sh                               # mylab-image をビルド
#   scripts/bitbake-build.sh mylab-image --runall=fetch    # 引数はそのまま bitbake に渡る
#
# 通知先はリポジトリ直下の .env の SLACK_WEBHOOK_URL で指定する（.env.example を参照）。
# 通知に失敗してもビルドは止めない。終了コードは bitbake のものをそのまま返す。

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" || exit 1
init_env="$repo_root/bitbake-builds/build-rpi/build/init-build-env"
env_file="$repo_root/.env"

# init-build-env が位置パラメータを書き換えるため、先に退避する
bitbake_args=("$@")
[ ${#bitbake_args[@]} -eq 0 ] && bitbake_args=(mylab-image)

# shellcheck source=/dev/null
[ -f "$env_file" ] && . "$env_file"
webhook_url="${SLACK_WEBHOOK_URL:-}"
# bitbake など子プロセスには渡さない
unset SLACK_WEBHOOK_URL

if [ -z "$webhook_url" ]; then
    echo "警告: SLACK_WEBHOOK_URL が未設定のため通知しません ($env_file)" >&2
fi

# 外部への通信に使う IPv4 を返す。docker0 などの仮想 IF を避けるため経路から求める
# (ip route get は経路表を引くだけで、パケットは送信しない)
get_ipv4() {
    local ip
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
    [ -n "$ip" ] || ip="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -m1 -E '^[0-9]+(\.[0-9]+){3}$')"
    echo "${ip:-不明}"
}

# notify <ステータス> [追加の行...]
notify() {
    [ -n "$webhook_url" ] || return 0
    local message payload
    message="$(printf '%s\n' "$1" "マシン: $(hostname) ($ipv4)" "コマンド: bitbake ${bitbake_args[*]}" "${@:2}")"
    # JSON 文字列用にエスケープする（\ を最初に処理すること）
    message="${message//\\/\\\\}"
    message="${message//\"/\\\"}"
    message="${message//$'\n'/\\n}"
    payload="{\"text\": \"$message\"}"
    # URL は秘密情報なので、ps で見えないよう標準入力から渡す
    printf 'url = "%s"\n' "$webhook_url" |
        curl --config - --fail --silent --show-error --output /dev/null \
            --max-time 10 --retry 2 \
            -H 'Content-Type: application/json' --data "$payload" ||
        echo "警告: Slack 通知に失敗しました" >&2
}

ipv4="$(get_ipv4)"
SECONDS=0
notify ":hammer: ビルド開始"

# Ctrl+C や端末の切断でも、bitbake の終了を待ってから通知する
interrupted=0
trap 'interrupted=1' INT TERM HUP

# shellcheck source=/dev/null
if . "$init_env"; then
    bitbake "${bitbake_args[@]}"
    rc=$?
else
    echo "エラー: ビルド環境を初期化できません: $init_env" >&2
    rc=1
fi

# 終了通知の送信中は中断させない
trap '' INT TERM HUP

elapsed="所要時間: $(printf '%d時間%02d分%02d秒' $((SECONDS / 3600)) $((SECONDS % 3600 / 60)) $((SECONDS % 60)))"
if [ "$rc" -eq 0 ]; then
    notify ":white_check_mark: ビルド正常終了" "$elapsed"
elif [ "$interrupted" -eq 1 ]; then
    notify ":warning: ビルド異常終了（中断）" "終了コード: $rc" "$elapsed"
else
    notify ":x: ビルド異常終了" "終了コード: $rc" "$elapsed"
fi

exit "$rc"
