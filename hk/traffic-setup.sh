#!/bin/bash
# 📶 香港机「本月流量用了多少」记录器（2026-12-06 搬到大机器后加）。
# 在自己电脑的终端里跑一次就行（重复跑没事）：
#   ssh root@191.222.216.149 'bash -s' < hk/traffic-setup.sh
# 做三件事 —— 不碰网站转发、不碰机器人和游戏、不碰任何钥匙：
#   ① 放一个小程序，每 5 分钟读一次网卡的累计流量（进 + 出），算出这个计费月用了多少，写进一个小文件
#   ② 让 nginx 把这个小文件放在 https://ailgns.dev/hk/usage.json（里面只有几个数字）
#   ③ 自检
# 网站那边读这个文件：用到 70%、85% 各提醒站长一次（收件箱小铃铛 + 后台系统工单）。
# 撤掉：ssh root@191.222.216.149 'bash -s remove' < hk/traffic-setup.sh
QUOTA_GB=6000   # 每月额度
RESET_DAY=5     # 每月几号清零（跟 DMIT 的账单日走，按 UTC 算）

BIN=/usr/local/bin/ailgns-traffic-rec
CRON=/etc/cron.d/ailgns-traffic
D=/var/lib/ailgns-traffic
W=/var/www/ailgns-traffic
SN=/etc/nginx/snippets/ailgns-locations.conf
BAK=/root/ailgns-locations.conf.before-traffic
MARK="location = /hk/usage.json"
say() { printf '\n== %s\n' "$*"; }
die() { printf '\n❌ %s\n（把这段话发给技术人员。）\n' "$*"; exit 1; }
[ "$(id -u)" = 0 ] || die "要用 root 跑。什么都没动。"

if [ "$1" = remove ]; then
  say "撤掉流量记录"
  rm -f "$CRON" "$BIN"
  if [ -f "$SN" ] && grep -q "$MARK" "$SN"; then
    cp -p "$SN" "$SN.rm-tmp"
    # 删掉从说明那一行到这一段结束的大括号
    awk '/^# 📊 本月流量用了多少/{skip=1} skip&&/^}/{skip=0; next} !skip' "$SN.rm-tmp" > "$SN"
    if nginx -t >/dev/null 2>&1; then systemctl reload nginx; rm -f "$SN.rm-tmp"; echo "nginx 里那一段已去掉。"
    else cp -p "$SN.rm-tmp" "$SN"; rm -f "$SN.rm-tmp"; echo "❗nginx 那一段没去成，已保持原样（不影响使用）。"; fi
  fi
  rm -rf "$W"
  echo "✅ 已撤掉（已经记下的数字留在 $D，不占地方）。"
  exit 0
fi

say "1/3 放记录小程序"
command -v flock >/dev/null 2>&1 || die "机器上没有 flock。什么都没动。"
[ "$(systemctl is-active cron 2>/dev/null)" = active ] || die "定时服务 cron 没在跑。什么都没动。"
cat > "$BIN" <<'REC'
#!/bin/bash
# 每 5 分钟由 /etc/cron.d/ailgns-traffic 叫一次：读网卡的累计流量（进 + 出），算出这个计费月用了多少，
# 写成 /var/www/ailgns-traffic/usage.json。只读网卡计数、只写自己的两个小文件，别的都不碰。
QUOTA_GB=__Q__; RESET_DAY=__D__
D=/var/lib/ailgns-traffic; W=/var/www/ailgns-traffic
mkdir -p "$D" "$W"
exec 9>"$D/lock"; flock -n 9 || exit 0
IF=$(ip -o -4 route show default 2>/dev/null | awk '{for(i=1;i<NF;i++) if($i=="dev"){print $(i+1); exit}}')
[ -n "$IF" ] && [ -r "/sys/class/net/$IF/statistics/rx_bytes" ] || exit 0
RX=$(cat "/sys/class/net/$IF/statistics/rx_bytes"); TX=$(cat "/sys/class/net/$IF/statistics/tx_bytes")
case "$RX$TX" in *[!0-9]*|"") exit 0;; esac
NOW=$(date -u +%s); Y=$(date -u +%Y); M=$(date -u +%-m); DD=$(date -u +%-d)
# 还没到这个月的清零日：算上个月那一期
if [ "$DD" -lt "$RESET_DAY" ]; then M=$((M-1)); if [ "$M" -lt 1 ]; then M=12; Y=$((Y-1)); fi; fi
CYC=$(printf '%04d-%02d' "$Y" "$M")
START=$(date -u -d "$(printf '%04d-%02d-%02d' "$Y" "$M" "$RESET_DAY") 00:00:00" +%s)
NM=$((M+1)); NY=$Y; if [ "$NM" -gt 12 ]; then NM=1; NY=$((Y+1)); fi
RESET=$(date -u -d "$(printf '%04d-%02d-%02d' "$NY" "$NM" "$RESET_DAY") 00:00:00" +%s)
OC=""; USED=0; LRX=0; LTX=0
[ -s "$D/state" ] && read -r OC USED LRX LTX < "$D/state"
case "$USED$LRX$LTX" in *[!0-9]*|"") OC="";; esac
if [ -z "$OC" ]; then
  USED=$((RX+TX))                                   # 第一次：从开机到现在的都算进来
else
  if [ "$RX" -ge "$LRX" ]; then DR=$((RX-LRX)); else DR=$RX; fi   # 计数变小 = 机器重启过，从 0 重新数
  if [ "$TX" -ge "$LTX" ]; then DT=$((TX-LTX)); else DT=$TX; fi
  [ "$OC" = "$CYC" ] || USED=0                      # 换月：清零
  USED=$((USED+DR+DT))
fi
printf '%s %s %s %s\n' "$CYC" "$USED" "$RX" "$TX" > "$D/state.tmp" && mv "$D/state.tmp" "$D/state"
printf '{"cycle":"%s","start":%s,"reset":%s,"used":%s,"quota":%s,"at":%s}\n' "$CYC" "$START" "$RESET" "$USED" "$((QUOTA_GB*1000000000))" "$NOW" > "$W/usage.json.tmp" \
  && chmod 644 "$W/usage.json.tmp" && mv "$W/usage.json.tmp" "$W/usage.json"
REC
sed -i "s/__Q__/$QUOTA_GB/; s/__D__/$RESET_DAY/" "$BIN"
chmod 755 "$BIN"
"$BIN" || die "记录小程序跑不起来。网站转发没有动。"
[ -s "$W/usage.json" ] || die "记录小程序没写出文件（可能找不到网卡）。网站转发没有动。"
chmod 755 "$W"
printf 'SHELL=/bin/bash\nPATH=/usr/sbin:/usr/bin:/sbin:/bin\n*/5 * * * * root %s >/dev/null 2>&1\n' "$BIN" > "$CRON"
chmod 644 "$CRON"
echo "小程序放好了，每 5 分钟记一次。"

say "2/3 让 nginx 把这个小文件放出来"
[ -f "$SN" ] || die "找不到 $SN。记录已经在记，只是网站还读不到。"
if grep -q "$MARK" "$SN"; then
  echo "nginx 里已经有这一段，不重复加。"
else
  nginx -t >/dev/null 2>&1 || die "nginx 现在的配置本身就没通过检查，不敢往里加。记录已经在记，只是网站还读不到。"
  cp -p "$SN" "$BAK"
  cat >> "$SN" <<'EOF'

# 📊 本月流量用了多少（/usr/local/bin/ailgns-traffic-rec 每 5 分钟写一次；网站的站长提醒读它，到 70% / 85% 提醒）
location = /hk/usage.json {
    alias /var/www/ailgns-traffic/usage.json;
    default_type application/json;
    add_header Cache-Control no-store always;
}
EOF
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx; echo "加好了，已生效（原来的配置备份在 $BAK）。"
  else cp -p "$BAK" "$SN"; nginx -t >/dev/null 2>&1 && R=已恢复原样 || R="❗恢复后检查仍不过，马上找技术人员"; die "新加的那一段没通过 nginx 检查，$R。网站转发不受影响。"; fi
fi

say "3/3 自检"
sleep 1
J=$(curl -s --max-time 8 --resolve ailgns.dev:443:127.0.0.1 https://ailgns.dev/hk/usage.json)
case "$J" in '{"cycle"'*) ;; *) die "从网址上读不到（读到的是：$(printf '%s' "$J" | cut -c1-80)）。网站转发不受影响。";; esac
echo "网址读得到：$J"
U=$(printf '%s' "$J" | sed -n 's/.*"used":\([0-9]*\).*/\1/p'); Q=$(printf '%s' "$J" | sed -n 's/.*"quota":\([0-9]*\).*/\1/p'); R=$(printf '%s' "$J" | sed -n 's/.*"reset":\([0-9]*\).*/\1/p')
echo "这个月已用 $((U/1000000000)) GB / $((Q/1000000000)) GB（$((U*100/Q))%），下次清零：$(TZ=Asia/Shanghai date -d "@$R" '+%m-%d %H:%M') 北京时间。"
echo "首页：$(curl -s -o /dev/null --max-time 15 -w '%{http_code}' --resolve ailgns.dev:443:127.0.0.1 https://ailgns.dev/)　测速文件：$(curl -s --max-time 8 --resolve ailgns.dev:443:127.0.0.1 https://ailgns.dev/hk/ping.txt)"
echo
echo "✅ 装好了。说明：这个月的数是从机器上次开机算起的，会比 DMIT 后台少一点点（装机那一会儿的没算进去），以后每个月都是完整的。"
