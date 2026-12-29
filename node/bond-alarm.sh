#!/bin/bash
# 债券「自动领」的整点闹钟（站长 2026-12-30）。在服务器上跑一次就装好；再跑一次 = 重装，不会装出两份。
# 它只做一件事：每个整点前后叫一声 https://ailgns.dev/api/bond-auto ，放不放、放哪几笔全由网站后台按时间和链上数据定。
# 没有私钥、没有口令、不碰节点和别的程序，用一个临时的普通账户跑。
# 卸载：bash bond-alarm.sh remove
set -euo pipefail
N=ailgns-bond-alarm
[ "$(id -u)" = 0 ] || { echo "请用 root 跑"; exit 1; }
if [ "${1:-}" = remove ]; then
  systemctl disable --now $N.timer 2>/dev/null || true
  rm -f /etc/systemd/system/$N.timer /etc/systemd/system/$N.service /usr/local/bin/$N
  systemctl daemon-reload; echo "闹钟已经卸掉"; exit 0
fi

cat > /usr/local/bin/$N <<'E'
#!/bin/bash
ring() { echo "$(date -u +%T) $(curl -sS -m 40 -X POST -H 'content-type: application/json' -d '{"act":"tick"}' https://ailgns.dev/api/bond-auto 2>&1 | head -c 400)"; }
[ "${1:-}" = once ] && { ring; exit 0; }
# 定时器在每小时 59 分 45 秒叫醒它
sleep 2; ring & sleep 4; ring &   # 整点前十来秒叫两次，断了一次还有另一次；后台自己等到整点再放
wait; sleep 12; ring              # 看结果、通知客户
sleep 60; ring                    # 再看一次
E
chmod 755 /usr/local/bin/$N

cat > /etc/systemd/system/$N.service <<E
[Unit]
Description=AiLGNS bond auto claim alarm
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/bin/$N
DynamicUser=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
NoNewPrivileges=yes
TimeoutStartSec=300
E
cat > /etc/systemd/system/$N.timer <<E
[Unit]
Description=AiLGNS bond auto claim alarm, every hour
[Timer]
OnCalendar=*-*-* *:59:45
AccuracySec=500ms
[Install]
WantedBy=timers.target
E
systemctl daemon-reload
systemctl enable $N.timer >/dev/null 2>&1
systemctl restart $N.timer

echo "服务器现在 $(date -u '+%F %T') UTC，对时：$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo 不知道)"
echo "先叫一声试试：$(/usr/local/bin/$N once)"
systemctl is-active --quiet $N.timer && echo "✅ 闹钟装好了，下一次：$(systemctl show $N.timer -p NextElapseUSecRealtime --value)" || { echo "❌ 闹钟没起来，把上面这几行发给技术人员"; exit 1; }
