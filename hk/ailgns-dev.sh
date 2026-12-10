#!/bin/bash
# 🚀 让主站 ailgns.dev 也走香港中转机（站长 2026-11-28 定：大陆客户不用换网址，打开 ailgns.dev 就走香港 CN2 线路）
# 在香港机上用 root 跑。分几步，每步都先检查配置（nginx -t）再生效，出错不会动线上：
#   bash ailgns-dev.sh prep      ① 换新配置：源站改成 ailgnsotc.com（ailgns.dev 切过来后不能再转给自己，会死循环）、开 HTTP/2、
#                                   上传上限 4MB → 30MB（工单录屏每段 8MB）、加证书验证目录、去掉 Cloudflare 的 h3 提示头
#   bash ailgns-dev.sh cert      ② 申请 ailgns.dev 的证书（这时 ailgns.dev 还在 Cloudflare，网站把验证请求转到这台机器），拿到后加上 ailgns.dev 站点
#   bash ailgns-dev.sh status    看现在的状态
#   bash ailgns-dev.sh rollback  恢复第一次跑 prep 之前的配置
# ③ 最后一步在 Cloudflare 后台做：ailgns.dev 的记录改成 A 191.222.216.149、仅 DNS（灰云）。回退：改回原来的橙云记录。
set -euo pipefail
NG=/etc/nginx/sites-available/ailgns
SN=/etc/nginx/snippets
BAK=/etc/nginx/ailgns.before-ailgns-dev
ACME=/var/www/acme
CONFD=/etc/nginx/conf.d
ORIGIN=ailgnsotc.com   # 源站：同一个 Cloudflare Pages 项目的备用域名，一直留在 Cloudflare

say() { echo "[ailgns-dev] $*"; }
reload() { nginx -t && systemctl reload nginx && say "nginx 已重新加载"; }

write_snippets() {
  mkdir -p "$ACME/.well-known/acme-challenge" "$SN"
  # 回来的是网页（text/html）就记 1：/dist/ 下面这种不存（见 ailgns-locations.conf 的 location /dist/）
  echo 'map $upstream_http_content_type $ailgns_html { default 0; ~*text/html 1; }' > "$CONFD/ailgns-html.conf"
  # 带 Pragma: no-cache 的请求记 1（客户强制刷新，或页面发现拿错了文件、用 fetch(cache:"reload") 重下时浏览器会带上）：
  #   /dist/ 这时绕过香港缓存去源站拿，拿到的照样存回来——香港存错的那份也顺便修好（2026-12-02，见 location /dist/）
  echo 'map $http_pragma $ailgns_reload { default 0; ~*no-cache 1; }' > "$CONFD/ailgns-reload.conf"
  # 🚑 2026-11-30 晚：主站一阵一阵 502。原因：以前 proxy_pass 直接写源站域名，nginx 默认「一个请求超时就把这个源站地址记成挂了 10 秒」；
  #   晚上开奖时几个慢接口同时超时，几个地址全被记成挂了 → 这 10 秒里所有请求（网页、接口）直接 502（日志里是 no live upstreams）。
  #   改成单独一组 ailgns_origin，max_fails=0 = 不因为个别请求失败就把源站记成挂了；慢请求自己超时，不连累别人。
  cat > "$CONFD/ailgns-origin.conf" <<EOF
upstream ailgns_origin {
    server $ORIGIN:443 max_fails=0;
}
EOF
  # 长网址（域名页一次查几百个地址的成交量，网址十几 KB）：nginx 默认 8KB 就拒，开了 HTTP/2 以后还会把整条连接掐断、同一页别的请求一起失败
  # （2026-11-29 查出来的）。放宽到 64KB，比 Cloudflare 自己的上限还宽
  echo 'large_client_header_buffers 4 64k;' > "$CONFD/ailgns-headers.conf"
  cat > "$SN/ailgns-upstream.conf" <<EOF
# 转到源站（Cloudflare Pages）的公共设置
proxy_set_header Host $ORIGIN;
proxy_ssl_server_name on;
proxy_ssl_name $ORIGIN;
proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header X-Real-IP \$remote_addr;
proxy_set_header X-Forwarded-For \$remote_addr;
proxy_set_header X-HK-Proxy 1;
proxy_connect_timeout 5s;
# 连不上才换下一个源站地址重试；已经等到超时的不再重试（不然一个慢请求要等两三轮）
proxy_next_upstream error;
proxy_hide_header Alt-Svc;
EOF
  cat > "$SN/ailgns-locations.conf" <<EOF
# ailgnsotc.cc 和 ailgns.dev 共用的内容（两个域名一模一样）
client_max_body_size 30m;
gzip on; gzip_types text/plain text/css application/json application/javascript text/javascript image/svg+xml;

location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }

# 🎬 全自动官方视频教程（香港 CN2 直出，Range 分段秒播，不动 KV 配额）
location /tutorials/ {
    alias /var/www/ailgns-tutorials/;
    add_header Access-Control-Allow-Origin * always;
    add_header Accept-Ranges bytes always;
    location ~* \.json\$ {
        add_header Access-Control-Allow-Origin * always;
        add_header Cache-Control "no-cache, must-revalidate" always;
    }
    location ~* \.(mp4|jpg|jpeg|webp|png)\$ {
        add_header Access-Control-Allow-Origin * always;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
    }
}

# 🎁 局长 OTC 免费空投服务（香港机独立热钱包 + 秒发审核接口，不缓存）
location /api/airdrop/ {
    proxy_pass http://127.0.0.1:18768;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$remote_addr;
    proxy_read_timeout 60s;
    client_max_body_size 10m;
}

# 🖼 免费空投 4 张高清宣传海报（香港 CN2 直出）
location /airdrop-posters/ {
    alias /var/www/ailgns-airdrop-posters/;
    add_header Access-Control-Allow-Origin * always;
    add_header Cache-Control "public, max-age=86400" always;
}

# 测速用：发布页拿它量延迟
location = /hk/ping.txt {
    add_header Access-Control-Allow-Origin * always;
    add_header Cache-Control no-store always;
    return 200 "ok\n";
}

# 📊 本月流量用了多少（/usr/local/bin/ailgns-traffic-rec 每 5 分钟写一次，hk/traffic-setup.sh 装的；网站的站长提醒读它，到 70% / 85% 提醒）
location = /hk/usage.json {
    alias /var/www/ailgns-traffic/usage.json;
    default_type application/json;
    add_header Cache-Control no-store always;
}

# 麻将 / 掼蛋房间服务
location /mj/ {
    limit_req zone=mj burst=60 nodelay;
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_read_timeout 60s;
    client_max_body_size 8k;
}

# 链上节点中转：大陆直连香港，香港再去节点
location /rpc {
    if (\$request_method = OPTIONS) {
        add_header Access-Control-Allow-Origin * always;
        add_header Access-Control-Allow-Methods "POST, GET, OPTIONS" always;
        add_header Access-Control-Allow-Headers "Content-Type" always;
        add_header Access-Control-Max-Age 86400 always;
        return 204;
    }
    add_header Access-Control-Allow-Origin * always;
    proxy_pass https://rpc.anubispace.org/;
    proxy_set_header Host rpc.anubispace.org;
    proxy_ssl_server_name on;
    proxy_ssl_name rpc.anubispace.org;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_connect_timeout 5s;
    proxy_read_timeout 20s;
    proxy_hide_header Access-Control-Allow-Origin;
}

# 客服接口：按真实客户 IP 限流（每 IP 10 秒 8 次），再转到源站的香港专用入口
location = /api/chat {
    limit_req zone=chat burst=8 nodelay;
    proxy_pass https://ailgns_origin/api/chat-hk;
    include $SN/ailgns-upstream.conf;
    proxy_read_timeout 60s;
}

# 接口：GET 短缓存 + 后端出错时先给旧数据；POST 直通
location /api/ {
    proxy_pass https://ailgns_origin;
    include $SN/ailgns-upstream.conf;
    proxy_read_timeout 60s;
    proxy_cache ailgns;
    proxy_cache_key "\$scheme\$request_method\$host\$request_uri";
    proxy_cache_valid 200 5s;
    proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
    proxy_cache_background_update on;
    proxy_cache_lock on;
    proxy_no_cache \$ailgns_nocache;
    proxy_cache_bypass \$ailgns_nocache;
    add_header X-HK-Cache \$upstream_cache_status always;
}

# Service Worker 脚本：香港不缓存（发了新版要尽快到客户手机上；Cloudflare 回的缓存头是 4 小时，这里改成 no-cache）
location = /sw.js {
    proxy_pass https://ailgns_origin;
    include $SN/ailgns-upstream.conf;
    proxy_read_timeout 30s;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "no-cache" always;
}

# Cloudflare 网站统计的上报：主站走香港后 Cloudflare 收不到（回 404，浏览器里报错），这里直接回空
location = /cdn-cgi/rum { access_log off; return 204; }

# 首页：香港本地缓存 30 秒；带参数的（/?v= /?fresh=）不走缓存，新版本马上能拿到
location = / {
    proxy_pass https://ailgns_origin;
    include $SN/ailgns-upstream.conf;
    proxy_read_timeout 30s;
    proxy_cache ailgns;
    proxy_cache_key "\$scheme\$request_method\$host\$request_uri";
    proxy_ignore_headers Cache-Control Expires;
    proxy_cache_valid 200 30s;
    proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
    proxy_cache_background_update on;
    proxy_cache_lock on;
    proxy_no_cache \$is_args;
    proxy_cache_bypass \$is_args;
    add_header X-HK-Cache \$upstream_cache_status always;
}

# 带版本号的脚本和样式：香港本地只存 2 分钟，不照源站头的「缓存一年」。
#   原因（2026-12-01）：发版那几秒，源站可能把旧文件当成新版本号发出来；照源站头存一年，客户就一直卡在上一版，只能手动清缓存。
#   只存 2 分钟，存错了也会自己好。香港的源站 ailgnsotc.com 在 Cloudflare 上也设了 /dist/ 不缓存（缓存规则），这条线上两层都不会长期存错。
# 回来的如果是网页（发版那几秒源站可能拿首页顶替还没上线的文件），
# 不存——否则这个地址在香港会一直是一份网页，浏览器拒绝执行（2026-11-10 在 Cloudflare 上出过一次同样的事）
location /dist/ {
    proxy_pass https://ailgns_origin;
    include $SN/ailgns-upstream.conf;
    proxy_read_timeout 30s;
    proxy_cache ailgns;
    proxy_cache_key "\$scheme\$request_method\$host\$request_uri";
    proxy_ignore_headers Cache-Control Expires;
    proxy_cache_valid 200 2m;
    proxy_cache_bypass \$ailgns_reload;
    proxy_no_cache \$ailgns_html;
    proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
    proxy_cache_background_update on;
    proxy_cache_lock on;
    add_header X-HK-Cache \$upstream_cache_status always;
}

# 网页和静态文件：香港本地缓存（源站头说存多久就存多久：js/css 1 天、/play/ 的脚本样式不存、网页本身 max-age=0 不存）。
#   回来的如果是网页却挂在别的路径上（发版那一两分钟里旧服务器拿首页顶替还没上线的新文件），不存——和 /dist/ 同一个道理（2026-12-02）
location / {
    proxy_pass https://ailgns_origin;
    include $SN/ailgns-upstream.conf;
    proxy_read_timeout 30s;
    proxy_cache ailgns;
    proxy_cache_key "\$scheme\$request_method\$host\$request_uri";
    proxy_cache_valid 200 301 302 2m;
    proxy_no_cache \$ailgns_html;
    proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
    proxy_cache_background_update on;
    proxy_cache_lock on;
    add_header X-HK-Cache \$upstream_cache_status always;
}

# AI 发现文件（2026-12-07，2026-12-08 补齐四语 llms + well-known）：不缓存。
# 香港中转机如果存旧版，AI 爬虫会读到旧 robots / 旧知识库。
# 这些文件都是 build.py 或 geo-factory 自动生成的，发版后必须立刻生效。
location ~ ^/(robots\.txt|llms\.txt|llms-zh\.txt|llms-en\.txt|llms-ko\.txt|llms-hi\.txt|llms-full\.txt|ai-index\.json|aeo-answers\.json|keywords\.json|schema-graph\.jsonld|ai\.txt|feed\.xml|sitemap\.xml|\.well-known/llms\.txt)$ {
    proxy_pass https://ailgns_origin;
    include $SN/ailgns-upstream.conf;
    proxy_read_timeout 30s;
    proxy_cache_bypass 1;
    proxy_no_cache 1;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    add_header X-HK-Cache "BYPASS" always;
}
EOF
}

ssl_block() { # $1 = 域名，$2 / $3 = IPv4 / IPv6 那行 listen 后面多加的参数（第一个站点 IPv6 要带 ipv6only=on）
  cat <<EOF
server {
    listen 443 ssl$2;
    listen [::]:443 ssl$3;
    http2 on;
    server_name $1;
    ssl_certificate /etc/letsencrypt/live/$1/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$1/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
    include $SN/ailgns-locations.conf;
}
EOF
}

write_site() { # $1 = yes 时加上 ailgns.dev 站点
  {
    echo "# 由 ailgns-dev.sh 生成（$(date -u +%F)）。旧配置在 $BAK"
    ssl_block ailgnsotc.cc "" " ipv6only=on"
    [ "$1" = yes ] && ssl_block ailgns.dev "" ""
    cat <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name ailgnsotc.cc ailgns.dev;
    location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
    location / {
        if (\$host = ailgnsotc.cc) { return 301 https://\$host\$request_uri; }
        if (\$host = ailgns.dev) { return 301 https://\$host\$request_uri; }
        return 404;
    }
}
EOF
  } > "$NG.new"
}

apply_site() {
  cp "$NG" "$NG.prev"
  mv "$NG.new" "$NG"
  if ! nginx -t; then say "❌ 新配置没通过检查，已恢复原样"; cp "$NG.prev" "$NG"; nginx -t; exit 1; fi
  reload
}

case "${1:-status}" in
  prep)
    [ -e "$BAK" ] || cp "$NG" "$BAK"
    write_snippets
    if [ -e /etc/letsencrypt/live/ailgns.dev/fullchain.pem ]; then write_site yes; else write_site no; fi
    apply_site
    curl -s -o /dev/null -w "[ailgns-dev] 自检 ailgnsotc.cc 首页 %{http_code} %{http_version}\n" https://ailgnsotc.cc/
    ;;
  # 只刷新 snippets（含 GEO/AEO BYPASS 白名单），不改站点 server 块。日常补白名单用这个，比整份 prep 更安全。
  snippets)
    [ -e "$SN/ailgns-locations.conf" ] || { say "还没有 locations 片段，请先跑 prep"; exit 1; }
    write_snippets
    reload
    say "已刷新 GEO/AEO BYPASS 白名单（llms-zh/en/ko/hi/full + .well-known/llms.txt 等）"
    for p in /llms-en.txt /llms-ko.txt /llms-hi.txt /.well-known/llms.txt /llms-zh.txt /keywords.json; do
      code=$(curl -s -o /dev/null -w "%{http_code}" --resolve ailgns.dev:443:127.0.0.1 "https://ailgns.dev$p" || true)
      say "自检 $p -> HTTP ${code:-err}"
    done
    ;;
  cert)
    [ -e "$SN/ailgns-locations.conf" ] || { say "先跑 prep"; exit 1; }
    certbot certonly --webroot -w "$ACME" -d ailgns.dev --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring --deploy-hook "systemctl reload nginx"
    write_site yes
    apply_site
    curl -s -o /dev/null --resolve ailgns.dev:443:127.0.0.1 -w "[ailgns-dev] 自检 ailgns.dev（本机）%{http_code} %{http_version}\n" https://ailgns.dev/
    say "✅ 香港机这边准备好了。最后一步：Cloudflare 后台把 ailgns.dev 改成 A 191.222.216.149、仅 DNS（灰云）"
    ;;
  rollback)
    [ -e "$BAK" ] || { say "没有找到备份 $BAK"; exit 1; }
    cp "$NG" "$NG.prev"; cp "$BAK" "$NG"; reload; say "已恢复到第一次 prep 之前的配置（ailgns.dev 的 DNS 记得在 Cloudflare 改回橙云）"
    ;;
  status)
    nginx -t 2>&1 | tail -1
    ls /etc/letsencrypt/live/ 2>/dev/null | sed 's/^/[ailgns-dev] 证书：/'
    grep -h "server_name" "$NG" | sort -u | sed 's/^/[ailgns-dev] /'
    if [ -e "$SN/ailgns-locations.conf" ]; then
      grep -E "llms-en|well-known/llms|BYPASS" "$SN/ailgns-locations.conf" | head -5 | sed 's/^/[ailgns-dev] /'
    fi
    ;;
  *) echo "用法：bash $0 prep|snippets|cert|status|rollback"; exit 1 ;;
esac
