(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  };
  const fmt = (n) => (Number(n) || 0).toLocaleString('zh-CN');

  // 完整国家/地区代码 → 国旗 + 中文名映射
  const CC_INFO = {
    CN: ['🇨🇳', '中国大陆'], HK: ['🇭🇰', '中国香港'], TW: ['🇹🇼', '中国台湾'], MO: ['🇲🇴', '中国澳门'],
    SG: ['🇸🇬', '新加坡'], MY: ['🇲🇾', '马来西亚'], US: ['🇺🇸', '美国'], CA: ['🇨🇦', '加拿大'],
    KR: ['🇰🇷', '韩国'], JP: ['🇯🇵', '日本'], GB: ['🇬🇧', '英国'], AU: ['🇦🇺', '澳大利亚'],
    DE: ['🇩🇪', '德国'], FR: ['🇫🇷', '法国'], NL: ['🇳🇱', '荷兰'], IN: ['🇮🇳', '印度'],
    VN: ['🇻🇳', '越南'], TH: ['🇹🇭', '泰国'], PH: ['🇵🇭', '菲律宾'], ID: ['🇮🇩', '印尼'],
    AE: ['🇦🇪', '阿联酋'], CH: ['🇨🇭', '瑞士'], RU: ['🇷🇺', '俄罗斯'], BR: ['🇧🇷', '巴西'],
    NZ: ['🇳🇿', '新西兰'], IT: ['🇮🇹', '意大利'], ES: ['🇪🇸', '西班牙'], SE: ['🇸🇪', '瑞典'],
    FI: ['🇫🇮', '芬兰'], IE: ['🇮🇪', '爱尔兰'], TR: ['🇹🇷', '土耳其'], NG: ['🇳🇬', '尼日利亚'],
  };
  function ccLabel(cc) {
    if (!cc || cc === '未知') return '🌐 未知地区';
    const c = String(cc).toUpperCase();
    const hit = CC_INFO[c];
    return hit ? `${hit[0]} ${hit[1]}` : `🌍 ${c}`;
  }
  function fmtDwell(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s === 0) return '< 1秒';
    if (s < 60) return s + '秒';
    const m = Math.floor(s / 60), r = s % 60;
    return r ? `${m}分${r}秒` : `${m}分钟`;
  }
  function dwellClass(sec) {
    const s = Number(sec) || 0;
    if (s < 10) return 'low';
    if (s < 30) return 'mid';
    if (s < 90) return 'good';
    return 'deep';
  }
  function maskIp(ip, masked) {
    if (!ip) return '—';
    if (!masked) return ip;
    if (ip.includes(':')) return ip.split(':').slice(0, 3).join(':') + '::*';
    return ip.replace(/\.\d+\.\d+$/, '.*.*');
  }
  function fmtBJTime(ms) {
    if (!ms) return { main: '—', sub: '' };
    const d = new Date(ms + 8 * 3600e3);
    const iso = d.toISOString();
    const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    const rel = diff < 60 ? '刚刚'
      : diff < 3600 ? Math.floor(diff / 60) + ' 分钟前'
      : diff < 86400 ? Math.floor(diff / 3600) + ' 小时前'
      : Math.floor(diff / 86400) + ' 天前';
    return { main: iso.slice(5, 10) + ' ' + iso.slice(11, 19), sub: rel };
  }
  function catTagClass(cat) {
    if (cat === 'ai') return 'ai';
    if (cat === 'search') return 'search';
    if (cat === 'guide') return 'guide';
    if (cat === 'social' || cat === 'campaign') return 'social';
    return 'direct';
  }
  function kwTypeBadge(kt) {
    if (kt === 'query') return ['真实搜索词', 'ai'];
    if (kt === 'ai_guide') return ['AI 识别主题', 'guide'];
    if (kt === 'campaign') return ['推广归因', 'social'];
    return ['落地页意图', 'direct'];
  }
  function bjDayOffset(daysAgo) {
    return new Date(Date.now() + (8 - 24 * daysAgo) * 3600e3).toISOString().slice(0, 10);
  }

  const SNAP_TOPICS = {
    'bridge': 'Polygon / BSC USDT 跨链到 Anubis 教程',
    'anubis-network': 'Anubis 网络 RPC / Chain ID 6714 配置',
    'post-airdrop': 'DeBox 发帖免费领 LGNS 空投教程',
    'how-to-buy-sell-ailgns': '怎么买卖 AiLGNS / LGNS（OTC 教程）',
    'anubis-wallet-balance': 'Anubis 链钱包余额查不到怎么解决',
    'lgns-ailgns-contracts': 'LGNS 与 AiLGNS 合约地址核对',
    'is-ailgns-otc-safe': 'AiLGNS OTC 安不安全 / 托管合约核验',
    'ailgns-names': '.ailgns 域名注册与绑定主名字',
    'official-links': 'AiLGNS 官方网址与防骗核对',
    'faq': 'AiLGNS / LGNS 常见问题解答',
    '': '站内 AEO 资料总览',
  };
  function snapPageTopic(path) {
    if (!path || path === '/') return '首页 · AiLGNS OTC 平台';
    const m = String(path).match(/^\/reference\/[^/]+\/([^/]*)\/?$/);
    if (m) return SNAP_TOPICS[m[1]] || m[1];
    return path;
  }

  // 安全表格构造器（纯 DOM API，杜绝 XSS）
  function buildTable(host, cols, rows, emptyMsg) {
    host.replaceChildren();
    if (!rows.length) {
      host.append(el('div', 'empty', emptyMsg || '当前筛选条件下暂无记录。'));
      return;
    }
    const tbl = document.createElement('table');
    const trH = tbl.createTHead().insertRow();
    cols.forEach((c) => {
      const th = el('th', c.num ? 'num' : '', c.lb);
      trH.append(th);
    });
    const tb = tbl.createTBody();
    rows.forEach((r) => {
      const tr = tb.insertRow();
      r.forEach((cell, i) => {
        const td = tr.insertCell();
        if (cols[i] && cols[i].num) td.className = 'num';
        if (cell instanceof Node) td.append(cell);
        else td.textContent = cell == null ? '—' : String(cell);
      });
    });
    host.append(tbl);
  }

  // 全局状态
  let activeKey = '', pending = null, payload = null, clearGsc = null;
  let fltSrc = '', fltCc = '', fltCat = '', fltQ = '', fltMask = false;

  // 允许在正式站或本机预览（正式接口后端仍严格校验 origin === https://ailgns.dev）
  const isLocalPreview = (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
  const allowedOrigin = (location.origin === 'https://ailgns.dev' || isLocalPreview) && window.self === window.top;
  if (!allowedOrigin) {
    $('message').className = 'msg bad';
    $('message').textContent = '请在 https://ailgns.dev/admin/ai-report/ 单独打开本报表。';
    return;
  }

  function savedKey() {
    try { return (localStorage.getItem('fbKey') || '').trim(); } catch (_) { return ''; }
  }

  function lock(msg = '', bad = false) {
    if (pending) pending.abort();
    pending = null;
    activeKey = '';
    payload = null;
    if (clearGsc) { clearGsc(); clearGsc = null; }
    $('key').value = '';
    $('dash').hidden = true;
    $('live-pill').hidden = true;
    $('login').hidden = false;
    $('saved').hidden = !savedKey();
    $('saved').disabled = $('key').disabled = $('open').disabled = false;
    $('message').className = 'msg' + (bad ? ' bad' : '');
    $('message').textContent = msg;
  }

  function snapRowsInRange(res) {
    const snap = res.snapshot;
    if (!snap || !Array.isArray(snap.rows)) return { rows: [], days: [], filtered: false };
    const from = res.range && res.range.from;
    const to = res.range && res.range.to;
    if (!from || !to) return { rows: snap.rows, days: snap.days || [], filtered: false };
    const days = (snap.days || []).filter((d) => d >= from && d <= to);
    const rows = snap.rows.filter((r) => r[0] >= from && r[0] <= to);
    if (days.length || rows.length) return { rows, days, filtered: true };
    return { rows: [], days: [], filtered: true, outOfWindow: true };
  }

  // ---------- 渲染 5 核心 KPI ----------
  function renderKpis(res) {
    const L = res.live.summary;
    const sn = snapRowsInRange(res);
    let botHits = 0, botOk = 0, snapAiRef = 0;
    for (const [, , , cat, st, n] of sn.rows) {
      if (cat === 'AI 引荐' || cat === '参数线索') snapAiRef += n;
      else {
        botHits += n;
        if (String(st).includes('2xx')) botOk += n;
      }
    }
    const aiSearchTotal = L.aiCnt + L.searchCnt + L.guideCnt;
    const aiPct = L.total ? Math.round((aiSearchTotal / L.total) * 100) : 0;
    const deepPct = L.total ? Math.round((L.deepCnt / L.total) * 100) : 0;
    const okPct = botHits ? Math.round((botOk / botHits) * 100) : 0;
    const p0Cnt = (res.advice || []).filter((a) => a.level === 'P0').length;
    const p1Cnt = (res.advice || []).filter((a) => a.level === 'P1').length;

    const cards = [
      {
        pri: true,
        lb: '真实访客（独立 IP）',
        val: fmt(L.uniqueIps),
        sub: `总访问 ${fmt(L.total)} 次 · 覆盖 ${L.countriesCnt} 个国家/地区`,
      },
      {
        lb: 'AI 与搜索识别来访',
        val: fmt(aiSearchTotal + (L.total === 0 ? snapAiRef : 0)),
        sub: L.total
          ? `AI ${fmt(L.aiCnt)} · 搜索 ${fmt(L.searchCnt)} · 指南 ${fmt(L.guideCnt)}（占 ${aiPct}%）`
          : `香港快照历史 AI 引荐 ${fmt(snapAiRef)} 次`,
      },
      {
        lb: '平均有效停留时长',
        val: L.total ? fmtDwell(L.avgDwell) : '—',
        sub: L.total
          ? `深度阅读(≥30s) ${deepPct}% · 人均 ${L.avgPv} 页 · 连钱包 ${fmt(L.walletCnt)}`
          : '等待新版探针实时回传前台停留',
      },
      {
        lb: 'AI 引擎爬虫收录',
        val: fmt(botHits),
        sub: botHits ? `2xx 成功率 ${okPct}% · 含 OpenAI / Claude / Perplexity` : '等待香港快照同步',
      },
      {
        act: '#sec-advice',
        lb: '待优化诊断建议',
        val: (res.advice || []).length + ' 项',
        sub: p0Cnt ? `🔴 紧急 P0：${p0Cnt} 项 · 🟡 高收益 P1：${p1Cnt} 项` : `🟡 高收益 P1：${p1Cnt} 项 · 点击直达查看`,
      },
    ];

    const host = $('kpis');
    host.replaceChildren();
    cards.forEach((c) => {
      const box = el('div', 'kpi' + (c.pri ? ' pri' : '') + (c.act ? ' kpi-act' : ''));
      box.append(el('div', 'kpi-lb', c.lb), el('div', 'kpi-val', c.val), el('div', 'kpi-sub', c.sub));
      if (c.act) box.onclick = () => { const t = document.querySelector(c.act); if (t) t.scrollIntoView({ behavior: 'smooth' }); };
      host.append(box);
    });
  }

  // ---------- 模块 1：国家分布 + 来源分布 + 访客明细表 ----------
  function renderVisits(res) {
    const live = res.live;
    const sessions = live.sessions || [];

    // 国家分布条形榜
    const geoHost = $('geo-bars');
    geoHost.replaceChildren();
    const ccList = live.countries || [];
    if (fltCc && !ccList.some((c) => c.cc === fltCc)) fltCc = '';
    const maxCc = ccList.length ? ccList[0].n : 1;
    if (!ccList.length) {
      geoHost.append(el('div', 'empty', '实时访客探针刚启动，等待首批访客进站后自动展示全球国家分布。'));
    } else {
      ccList.slice(0, 8).forEach((c) => {
        const row = el('div', 'bar-row' + (fltCc === c.cc ? ' on' : ''));
        const pct = live.summary.total ? Math.round((c.n / live.summary.total) * 100) : 0;
        row.append(el('span', 'bar-name', ccLabel(c.cc)));
        const trk = el('div', 'bar-track');
        const fl = el('div', 'bar-fill');
        fl.style.width = Math.max(4, Math.round((c.n / maxCc) * 100)) + '%';
        trk.append(fl);
        row.append(trk, el('span', 'bar-num', `${fmt(c.n)} (${pct}%)`));
        row.onclick = () => { fltCc = (fltCc === c.cc ? '' : c.cc); $('flt-cc').value = fltCc; renderVisits(res); };
        geoHost.append(row);
      });
    }

    // 国家下拉同步
    const ccSel = $('flt-cc');
    const prevCc = fltCc;
    ccSel.replaceChildren(new Option('全部国家/地区', ''));
    ccList.forEach((c) => ccSel.append(new Option(`${ccLabel(c.cc)} (${c.n})`, c.cc)));
    ccSel.value = prevCc;

    // 来源平台胶囊
    const srcHost = $('src-chips');
    srcHost.replaceChildren();
    const srcList = live.sources || [];
    if (fltSrc && !srcList.some((s) => s.src === fltSrc)) fltSrc = '';
    if (!srcList.length) {
      srcHost.append(el('div', 'empty', '暂无来源分布记录。'));
    } else {
      srcList.forEach((s) => {
        const bt = el('button', 'src-chip' + (fltSrc === s.src ? ' on' : ''));
        bt.type = 'button';
        bt.append(el('b', '', s.src), el('small', '', `${fmt(s.n)} · 均${fmtDwell(s.avgDwell)}`));
        bt.onclick = () => { fltSrc = (fltSrc === s.src ? '' : s.src); renderVisits(res); };
        srcHost.append(bt);
      });
    }

    // 筛选明细行
    const kw = fltQ.trim().toLowerCase();
    const filtered = sessions.filter((r) => {
      if (fltSrc && r.src !== fltSrc) return false;
      if (fltCc && (r.cc || '未知') !== fltCc) return false;
      if (fltCat === 'aisearch' && !['ai', 'search', 'guide'].includes(r.cat)) return false;
      if (fltCat === 'ai' && r.cat !== 'ai') return false;
      if (fltCat === 'search' && r.cat !== 'search') return false;
      if (fltCat === 'guide' && r.cat !== 'guide') return false;
      if (fltCat === 'wallet' && !r.w) return false;
      if (kw) {
        const hay = `${r.ip} ${ccLabel(r.cc)} ${r.rg} ${r.ct} ${r.isp} ${r.src} ${r.kw} ${r.entry} ${r.last} ${r.dev}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
    $('visits-cnt').textContent = `显示 ${fmt(filtered.length)} / ${fmt(sessions.length)} 条实时会话`;

    const rows = filtered.map((r) => {
      // 时间
      const tm = fmtBJTime(r.t);
      const tdTime = el('div');
      tdTime.append(el('span', 'cell-main mono', tm.main), el('span', 'cell-sub', tm.sub));

      // IP & 运营商 + 真人/VPN
      const tdIp = el('div');
      const ipLine = el('div');
      ipLine.style.display = 'flex'; ipLine.style.alignItems = 'center'; ipLine.style.gap = '5px'; ipLine.style.flexWrap = 'wrap';
      ipLine.append(el('span', 'cell-main mono', maskIp(r.ip, fltMask)));
      if (r.isp) ipLine.append(el('span', 'tag ' + (r.dc ? 'dc' : 'real'), r.dc ? 'VPN/机房' : '真人网'));
      tdIp.append(ipLine, el('span', 'cell-sub', [r.isp || '未知网络', r.dev || ''].filter(Boolean).join(' · ')));

      // 国家 / 省市
      const tdGeo = el('div');
      const place = [r.rg, r.ct].filter(Boolean).join(' ');
      tdGeo.append(el('span', 'cell-main', ccLabel(r.cc)), el('span', 'cell-sub', place || (r.lang ? '语言 ' + r.lang : '—')));

      // 来源平台
      const tdSrc = el('div');
      tdSrc.append(el('span', 'tag ' + catTagClass(r.cat), r.src || '直接访问'));
      if (r.ref && r.cat !== 'direct') {
        try { tdSrc.append(el('span', 'cell-sub', new URL(r.ref).hostname)); } catch (_) {}
      }

      // 识别关键词
      const tdKw = el('div');
      const [ktLb, ktCls] = kwTypeBadge(r.kt);
      tdKw.append(el('span', 'cell-main', r.kw || '—'), el('span', 'tag ' + ktCls, ktLb));

      // 落地页 → 轨迹
      const tdPg = el('div');
      const trail = r.last && r.last !== r.entry ? `${r.entry} → ${r.last}` : (r.entry || '/');
      const pgMeta = el('div');
      pgMeta.style.display = 'flex'; pgMeta.style.alignItems = 'center'; pgMeta.style.gap = '5px'; pgMeta.style.marginTop = '2px';
      pgMeta.append(el('span', 'cell-sub', `${r.pv || 1} 页` + (r.sc ? ` · 滚屏 ${r.sc}%` : '')));
      if (r.w) pgMeta.append(el('span', 'tag wal', '🔗 已连钱包'));
      tdPg.append(el('span', 'cell-main mono', trail), pgMeta);

      // 停留时长
      const tdDw = el('span', 'dw ' + dwellClass(r.dwell), fmtDwell(r.dwell));

      return [tdTime, tdIp, tdGeo, tdSrc, tdKw, tdPg, tdDw];
    });

    buildTable(
      $('visit-tbl'),
      [
        { lb: '访问时间（北京）' },
        { lb: '访客 IP · 运营商 · 设备' },
        { lb: '国家 / 省市' },
        { lb: '来源平台' },
        { lb: '识别关键词 / 意图' },
        { lb: '落地页 → 浏览轨迹' },
        { lb: '停留时长', num: true },
      ],
      rows,
      sessions.length
        ? '没有符合当前筛选条件的访问记录，可点「重置」查看全部。'
        : '实时访客探针刚随本次升级上线，访问任意主站页面 15 秒后点右上角「刷新」，即可立刻看到真实 IP、国家/城市、识别词和精确停留秒数！'
    );
  }

  // ---------- 模块 2：AI 识别关键词 + 站内 400 条真实客户高频问询 ----------
  function renderKeywords(res) {
    const merged = new Map();
    (res.live.keywords || []).forEach((k) => {
      merged.set(k.kw, { kw: k.kw, kt: k.kt, n: k.n, ai: k.ai, avgDwell: k.avgDwell, w: k.w });
    });
    // 同时融合香港中转机所选日期窗口内的 AI 引荐落地页对应的搜索主题
    const snKw = snapRowsInRange(res);
    for (const [, page, , cat, , n] of snKw.rows) {
      if (!n || (cat !== 'AI 引荐' && cat !== '参数线索')) continue;
      const topic = snapPageTopic(page);
      const cur = merged.get(topic) || { kw: topic, kt: 'ai_guide', n: 0, ai: 0, avgDwell: 0, w: 0 };
      cur.n += n;
      cur.ai += n;
      merged.set(topic, cur);
    }
    const kwList = [...merged.values()].sort((a, b) => b.ai - a.ai || b.n - a.n).slice(0, 35);
    $('kw-cnt').textContent = `${fmt(kwList.length)} 个识别词`;

    buildTable(
      $('kw-tbl'),
      [
        { lb: '识别关键词 / AI 落地主题' },
        { lb: '识别来源' },
        { lb: 'AI/搜索', num: true },
        { lb: '总次', num: true },
        { lb: '均停', num: true },
      ],
      kwList.map((k) => {
        const [lb, cls] = kwTypeBadge(k.kt);
        return [
          el('span', 'cell-main', k.kw),
          el('span', 'tag ' + cls, lb),
          fmt(k.ai),
          fmt(k.n),
          k.avgDwell ? fmtDwell(k.avgDwell) : '—',
        ];
      }),
      '暂无关键词识别记录。'
    );

    // 右表：站内 AI 客服 400 条真实提问自动聚类（上线第 1 秒即有全量真实数据！）
    const chat = res.chatInsights || { total: 0, humanCnt: 0, topics: [] };
    $('chat-cnt').textContent = `${fmt(chat.total)} 条真实提问 · 转人工 ${fmt(chat.humanCnt)}`;
    buildTable(
      $('chat-tbl'),
      [
        { lb: '客户高频搜索 / 咨询意图（含原话示例）' },
        { lb: '提问数', num: true },
        { lb: '转人工', num: true },
      ],
      (chat.topics || []).map((t) => {
        const box = el('div');
        box.append(el('span', 'cell-main', t.label));
        if (t.samples && t.samples.length) {
          const sl = el('div', 'sample-list');
          t.samples.forEach((q) => sl.append(el('span', 'sample-q', '“' + q + '”')));
          box.append(sl);
        }
        const hCell = t.human > 0 ? el('span', 'tag ' + (t.human >= 3 ? 'dc' : 'direct'), fmt(t.human) + ' 次') : el('span', 'cell-sub', '0');
        return [box, fmt(t.n), hCell];
      }),
      '暂无站内客户提问记录。'
    );
  }

  // ---------- 模块 3：停留时长分布 + 页面留存质量 ----------
  function renderDwell(res) {
    const L = res.live.summary;
    const bins = res.live.dwellBins || [];
    $('dwell-badge').textContent = L.total ? `平均 ${fmtDwell(L.avgDwell)} · 中位 ${fmtDwell(L.medDwell)}` : '等待采集';

    const host = $('dwell-bins');
    host.replaceChildren();
    const maxB = Math.max(1, ...bins.map((b) => b.n));
    bins.forEach((b) => {
      const pct = L.total ? Math.round((b.n / L.total) * 100) : 0;
      const row = el('div', 'bin-row');
      row.append(el('b', '', b.label));
      const bar = el('div', 'bin-bar');
      const fill = el('i', b.key);
      fill.style.width = (b.n ? Math.max(4, Math.round((b.n / maxB) * 100)) : 0) + '%';
      bar.append(fill);
      row.append(bar, el('span', 'bin-val', `${fmt(b.n)} (${pct}%)`));
      host.append(row);
    });

    // 补充香港快照中的翻页间隔对照（按所选日期窗口过滤）
    const eng = res.snapshot && res.snapshot.engagement;
    const fromD = res.range && res.range.from, toD = res.range && res.range.to;
    if (eng && Array.isArray(eng.rows) && eng.rows.length) {
      const sums = [0, 0, 0, 0];
      eng.rows.forEach((r) => {
        if (fromD && toD && (r[0] < fromD || r[0] > toD)) return;
        for (let i = 0; i < 4; i++) sums[i] += Number(r[4 + i]) || 0;
      });
      const tot = sums.reduce((a, b) => a + b, 0);
      $('hk-timing-note').textContent = tot
        ? `📎 香港快照补充参考（跨页翻页间隔）：所选时段共观测到 ${fmt(tot)} 次跨页跳转（1–10秒 ${sums[0]} 次 · 11–60秒 ${sums[1]} 次 · 1–5分钟 ${sums[2]} 次 · 5–30分钟 ${sums[3]} 次）。`
        : '';
    } else {
      $('hk-timing-note').textContent = '';
    }

    // 右表：页面留存质量榜
    buildTable(
      $('page-tbl'),
      [
        { lb: '落地页面' },
        { lb: '访问', num: true },
        { lb: '均停', num: true },
        { lb: '秒退率', num: true },
        { lb: '留存评级' },
      ],
      (res.live.pages || []).map((p) => {
        const grade = p.avgDwell >= 60 && p.bounceRate < 35
          ? el('span', 'tag ai', '🌟 高留存')
          : p.bounceRate >= 50 || p.avgDwell < 12
          ? el('span', 'tag dc', '⚠️ 需优化')
          : el('span', 'tag search', '✅ 良好');
        const pgBox = el('div');
        pgBox.append(el('span', 'cell-main mono', p.page));
        if (p.w) pgBox.append(el('span', 'cell-sub', `连钱包 ${p.w} 次 · 深度阅读 ${p.deepRate}%`));
        return [pgBox, fmt(p.n), el('span', 'dw ' + dwellClass(p.avgDwell), fmtDwell(p.avgDwell)), p.bounceRate + '%', grade];
      }),
      '实时页面留存数据采集中，产生访问后自动评级。'
    );
  }

  // ---------- 模块 4：智能待优化建议 ----------
  function renderAdvice(res) {
    const list = res.advice || [];
    $('adv-cnt').textContent = `${list.length} 条可落地建议`;
    const host = $('adv-grid');
    host.replaceChildren();
    if (!list.length) {
      host.append(el('div', 'empty', '当前所有核心指标表现健康，暂无紧急待优化项！'));
      return;
    }
    const lvText = { P0: 'P0 紧急优化', P1: 'P1 高收益', P2: 'P2 增长建议' };
    list.forEach((a) => {
      const card = el('article', 'adv-card ' + a.level);
      const top = el('div', 'adv-top');
      top.append(el('span', 'adv-lv ' + a.level, lvText[a.level] || a.level), el('span', 'adv-tag', a.tag || ''));
      const act = el('p', 'adv-act');
      act.append(el('b', '', '👉 落地改法：'), document.createTextNode(a.action || ''));
      card.append(
        top,
        el('h3', 'adv-title', a.title),
        el('div', 'adv-metric', a.metric),
        el('p', 'adv-body', a.problem),
        act,
        el('div', 'adv-imp', '✨ 预期收益：' + (a.impact || ''))
      );
      host.append(card);
    });
  }

  // ---------- 模块 5：AI 平台爬虫收录（融合香港中转机全量日志）----------
  function renderBots(res) {
    const snap = res.snapshot;
    const trendHost = $('bot-trend');
    trendHost.replaceChildren();
    if (!snap || !Array.isArray(snap.rows)) {
      $('bot-badge').textContent = '暂无快照';
      buildTable($('bot-tbl'), [{ lb: '状态' }], [], '香港中转机爬虫快照尚未同步。');
      return;
    }
    const sn = snapRowsInRange(res);
    $('bot-sub').textContent = `快照总覆盖 ${snap.start} 至 ${snap.end}（更新时间 ${snap.updated} · 北京时间）`;

    const dayAgg = new Map(sn.days.map((d) => [d, { d, bot: 0, ref: 0 }]));
    const botAgg = new Map();
    let totalBot = 0, totalOk = 0;

    for (const [day, , name, cat, st, n] of sn.rows) {
      if (!n) continue;
      const dm = dayAgg.get(day);
      if (cat === 'AI 引荐' || cat === '参数线索') {
        if (dm) dm.ref += n;
      } else {
        totalBot += n;
        if (dm) dm.bot += n;
        const ok2xx = String(st).includes('2xx');
        const verified = String(st).startsWith('已核验');
        const blocked = /403|429|5xx/.test(String(st));
        if (ok2xx) totalOk += n;
        const bo = botAgg.get(name) || { name, cat, total: 0, ok: 0, ver: 0, blk: 0 };
        bo.total += n;
        if (ok2xx) bo.ok += n;
        if (verified) bo.ver += n;
        if (blocked) bo.blk += n;
        botAgg.set(name, bo);
      }
    }
    $('bot-badge').textContent = `总抓取 ${fmt(totalBot)} · 2xx ${totalBot ? Math.round((totalOk / totalBot) * 100) : 0}%`;

    // 近 14 天趋势柱图
    const daysArr = [...dayAgg.values()].sort((a, b) => a.d.localeCompare(b.d)).slice(-14);
    const maxV = Math.max(1, ...daysArr.map((x) => Math.max(x.bot, x.ref)));
    daysArr.forEach((x) => {
      const col = el('div', 'tr-col');
      col.title = `${x.d}：AI 爬虫抓取 ${fmt(x.bot)} 次 · AI 引荐 ${fmt(x.ref)} 次`;
      const bars = el('div', 'tr-bars');
      const b1 = el('div', 'tr-b bot');
      b1.style.height = (x.bot ? Math.max(4, Math.round((x.bot / maxV) * 84)) : 2) + 'px';
      const b2 = el('div', 'tr-b ref');
      b2.style.height = (x.ref ? Math.max(4, Math.round((x.ref / maxV) * 84)) : 0) + 'px';
      bars.append(b1);
      if (x.ref) bars.append(b2);
      col.append(el('span', 'tr-n', x.bot ? fmt(x.bot) : '0'), bars, el('span', 'tr-d', x.d.slice(5)));
      trendHost.append(col);
    });

    const botRows = [...botAgg.values()].sort((a, b) => b.total - a.total).map((b) => {
      const rate = b.total ? Math.round((b.ok / b.total) * 100) : 0;
      const health = b.blk > 0
        ? el('span', 'tag dc', `⚠️ 拦截 ${fmt(b.blk)}`)
        : el('span', 'tag ai', `✅ 正常 ${rate}%`);
      const verTag = b.ver > 0
        ? el('span', 'tag guide', `已核验 ${fmt(b.ver)}`)
        : el('span', 'tag direct', '未核验');
      return [el('span', 'cell-main', b.name), el('span', 'tag search', b.cat), verTag, health, fmt(b.total)];
    });
    buildTable(
      $('bot-tbl'),
      [
        { lb: 'AI 爬虫名称' },
        { lb: '用途分类' },
        { lb: '官方 IP 核验' },
        { lb: '抓取健康度' },
        { lb: '抓取次数', num: true },
      ],
      botRows,
      '所选窗口暂无 AI 爬虫抓取记录。'
    );
  }

  function renderNotes(res) {
    const host = $('notes');
    host.replaceChildren();
    const list = (res.snapshot && res.snapshot.notes) || [
      '实时访客明细（IP、国家/省市、搜索词、真实前台停留秒数）自本次升级起实时采集并保留 35 天。',
      '站内 AI 客服高频提问词实时读取全站最近 400 条真实客户问询。',
    ];
    list.forEach((t) => {
      const p = el('p', '', '• ' + t);
      p.style.margin = '6px 0';
      host.append(p);
    });
  }

  function renderAll(res) {
    payload = res;
    $('live-pill').hidden = false;
    $('live-at').textContent = '更新于 ' + (res.now || '').slice(11, 16) + ' 北京时间';
    $('hd-sub').textContent = `统计区间 ${res.range.from} 至 ${res.range.to}（共 ${res.range.days} 天 · 北京时间）`;
    $('from').value = res.range.from;
    $('to').value = res.range.to;
    renderKpis(res);
    renderVisits(res);
    renderKeywords(res);
    renderDwell(res);
    renderAdvice(res);
    renderBots(res);
    renderNotes(res);
    if (!clearGsc && typeof window.setupSearchQueries === 'function') {
      clearGsc = window.setupSearchQueries($('queryImport'));
    }
  }

  // ---------- 拉取数据 ----------
  async function load(key, fromStr, toStr) {
    if (!key || pending) return;
    const req = new AbortController();
    pending = req;
    $('saved').disabled = $('key').disabled = $('open').disabled = $('refresh').disabled = true;
    $('message').className = 'msg';
    const isDash = !$('dash').hidden;
    if (isDash) $('progress').textContent = '正在刷新实时数据…';
    else $('message').textContent = '正在验证口令并加载全站数据…';

    const timer = setTimeout(() => req.abort(), 30000);
    try {
      const resp = await fetch('/api/ai-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, from: fromStr || '', to: toStr || '' }),
        cache: 'no-store', credentials: 'omit', mode: 'same-origin',
        referrerPolicy: 'strict-origin', signal: req.signal,
      });
      if (pending !== req) return;
      if (!resp.ok) {
        const msg = (resp.status === 401 || resp.status === 403)
          ? '口令无效，请核对工单后台口令。'
          : `报表加载失败（HTTP ${resp.status}），请稍后重试。`;
        lock(msg, true);
        return;
      }
      const res = await resp.json();
      if (pending !== req) return;
      if (!res || !res.live) { lock('返回数据格式异常，请稍后重试。', true); return; }
      activeKey = key;
      $('login').hidden = true;
      $('dash').hidden = false;
      $('refresh').disabled = false;
      $('progress').textContent = '已同步最新数据';
      renderAll(res);
    } catch (_) {
      if (pending === req) lock(req.signal.aborted ? '请求超时，请检查网络后重试。' : '网络请求失败，请重试。', true);
    } finally {
      clearTimeout(timer);
      if (pending === req) pending = null;
    }
  }

  // 事件绑定
  $('auth').onsubmit = (e) => {
    e.preventDefault();
    const k = $('key').value.trim();
    if (k) load(k, bjDayOffset(6), bjDayOffset(0));
    else { $('message').className = 'msg bad'; $('message').textContent = '请输入工单后台口令。'; $('key').focus(); }
  };
  $('saved').onclick = () => {
    const k = savedKey();
    if (k) load(k, bjDayOffset(6), bjDayOffset(0));
    else lock('未找到本机保存的口令，请手动输入。', true);
  };
  $('refresh').onclick = () => {
    if (activeKey) load(activeKey, $('from').value, $('to').value);
  };
  $('logout').onclick = () => lock('已退出站长报表。');

  document.querySelectorAll('#quick-ranges .qbtn').forEach((bt) => {
    bt.onclick = () => {
      if (!activeKey) return;
      document.querySelectorAll('#quick-ranges .qbtn').forEach((x) => x.classList.toggle('on', x === bt));
      const d = bt.dataset.days;
      let f, t = bjDayOffset(0);
      if (d === '1') f = t;
      else if (d === 'yest') { f = bjDayOffset(1); t = f; }
      else f = bjDayOffset(Number(d) - 1);
      load(activeKey, f, t);
    };
  });
  const onDateChange = () => {
    if (!activeKey) return;
    document.querySelectorAll('#quick-ranges .qbtn').forEach((x) => x.classList.remove('on'));
    if ($('from').value && $('to').value && $('from').value <= $('to').value) {
      load(activeKey, $('from').value, $('to').value);
    }
  };
  $('from').onchange = $('to').onchange = onDateChange;

  $('flt-q').oninput = () => { fltQ = $('flt-q').value; if (payload) renderVisits(payload); };
  $('flt-cat').onchange = () => { fltCat = $('flt-cat').value; if (payload) renderVisits(payload); };
  $('flt-cc').onchange = () => { fltCc = $('flt-cc').value; if (payload) renderVisits(payload); };
  $('flt-mask').onchange = () => { fltMask = $('flt-mask').checked; if (payload) renderVisits(payload); };
  $('flt-clear').onclick = () => {
    fltSrc = fltCc = fltCat = fltQ = '';
    $('flt-q').value = ''; $('flt-cat').value = ''; $('flt-cc').value = '';
    if (payload) renderVisits(payload);
  };

  window.addEventListener('pagehide', () => lock());
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === 'fbKey') lock('工单后台登录状态已变更，请重新验证。');
  });

  lock();
  $('auth').hidden = false;
})();
