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
    if (cat === 'social' || cat === 'campaign' || cat === 'referral') return 'social';
    return 'direct';
  }
  function bjDayOffset(daysAgo) {
    return new Date(Date.now() + (8 - 24 * daysAgo) * 3600e3).toISOString().slice(0, 10);
  }
  function buildTable(host, cols, rows, emptyMsg) {
    host.replaceChildren();
    if (!rows.length) {
      host.append(el('div', 'empty', emptyMsg || '当前条件下暂无记录。'));
      return;
    }
    const tbl = document.createElement('table');
    const trH = tbl.createTHead().insertRow();
    cols.forEach((c) => trH.append(el('th', c.num ? 'num' : '', c.lb)));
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
  let warTab = 'blueOcean', clickScope = 'ai', geoTab = 'country';
  let visitMode = 'ext', storyFilter = 'quality', storyQ = '', idxTab = 'indexed';
  let fltCc = '', fltCat = '', fltQ = '', fltMask = false, utmFrom = 'debox';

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

  // ---------- 第 1 屏：一句话最大卡点诊断 + 4 关获客漏斗 ----------
  function renderHeroAndFunnel(res) {
    const g = res.growth || {};
    const bn = g.bottleneck || {};
    const aiB = res.aiBreakdown || {};
    const dirCnt = (res.live && res.live.directFilteredCnt) || 0;

    const diag = $('hero-diag');
    diag.className = 'hero-diag' + (bn.status === 'ok' ? ' ok' : '');
    $('bn-badge').textContent = bn.badge || '增长体检已就绪';
    $('bn-head').textContent = bn.headline || '正在汇总最新 AI 获客与转化漏斗。';
    const fix = $('bn-fix');
    fix.replaceChildren(el('b', '', '👉 现在立刻先做：'), document.createTextNode(bn.fixNow || '按下方 3 件动作依次执行即可。'));

    const refBox = $('bn-ref');
    refBox.replaceChildren();
    if (aiB.siteUvTotal) {
      refBox.append(
        document.createTextNode('全站对照：UV '),
        el('b', '', fmt(aiB.siteUvTotal)),
        document.createTextNode(` · 打开 PV ${fmt(aiB.sitePvTotal)} · 已过滤老客直访 ${fmt(dirCnt)}`)
      );
    } else {
      refBox.append(document.createTextNode(`已自动过滤老客直访 ${fmt(dirCnt)} 次，专盯外部拉新`));
    }

    const statusText = { ok: '✅ 正常', warn: '🟡 待拉升', bad: '🔴 漏水卡点' };
    const jumpTarget = { 1: '#sec-warroom', 2: '#sec-intent-geo', 3: '#sec-intent-geo', 4: '#sec-actions' };
    const host = $('funnel-grid');
    host.replaceChildren();
    (g.stages || []).forEach((s) => {
      const card = el('article', 'f-card ' + (s.status || 'warn'));
      const hd = el('div', 'f-head');
      hd.append(
        el('span', 'f-step', `第 ${s.step} 关 · ${s.name}`),
        el('span', 'f-pill ' + (s.status || 'warn'), statusText[s.status] || '观察中')
      );
      card.append(
        hd,
        el('div', 'f-q', s.question),
        el('div', 'f-val', s.metric),
        el('span', 'f-rate', s.rate),
        el('div', 'f-sub', s.sub)
      );
      card.onclick = () => {
        const t = document.querySelector(jumpTarget[s.step] || '#sec-actions');
        if (t) t.scrollIntoView({ behavior: 'smooth' });
      };
      host.append(card);
    });
  }

  // ---------- 第 2 屏：本周必做的 3 件事 ----------
  function renderTopActions(res) {
    const list = (res.growth && res.growth.topActions) || [];
    $('act3-badge').textContent = `只看这 ${list.length} 件事 · 聚焦最高 ROI`;
    const host = $('act3-grid');
    host.replaceChildren();
    list.forEach((a) => {
      const card = el('article', 'act3-card ' + (a.level || 'P1'));
      const top = el('div', 'act3-top');
      top.append(
        el('span', 'act3-num', `第 ${a.num} 件 · ${a.level}`),
        el('span', 'act3-tag', a.tag)
      );
      const ul = el('ul', 'act3-list');
      (a.targets || []).forEach((t) => ul.append(el('li', '', t)));
      const how = el('p', 'act3-how');
      how.append(el('b', '', '👉 怎么做：'), document.createTextNode(a.how || ''));
      card.append(top, el('h3', 'act3-title', a.title), ul, how, el('div', 'act3-goal', '✨ 目标效果：' + (a.goal || '')));
      host.append(card);
    });
  }

  // ---------- 第 3 屏 · 作战卡 A：词库作战室（只列 3 组精简高价值词）----------
  function renderWarRoom(res) {
    const wr = (res.growth && res.growth.keywordWarRoom) || { winners: [], zeroClick: [], blueOcean: [] };
    const host = $('wr-tbl');

    if (warTab === 'blueOcean') {
      const list = wr.blueOcean || [];
      $('wr-badge').textContent = `${list.length} 个蓝海必抢词`;
      $('wr-sub').textContent = '来自网页客服 400 条 + DeBox 群机器人 100 条真实客户高频原话，以及已发布但 AI 还没抓到的新业务指南——补这批词来新客最快！';
      const rows = list.map((x, idx) => {
        const td = el('div');
        td.append(el('span', 'cell-main', x.topic));
        if (x.sample) td.append(el('span', 'cell-sub', '客户原话：“' + x.sample + '”'));
        else if (x.path) td.append(el('span', 'cell-sub mono', x.path));
        return [
          el('span', 'tag ' + (idx < 3 ? 'dc' : 'social'), idx < 3 ? '🔥 优先抢' : '🎯 蓝海词'),
          td,
          x.demand ? el('span', 'tag guide', `问了 ${fmt(x.demand)} 次`) : el('span', 'tag search', '新业务指南'),
          x.reason,
        ];
      });
      buildTable(host, [
        { lb: '优先级' },
        { lb: '客户狂问 / 必抢关键词' },
        { lb: '需求信号' },
        { lb: '为什么现在就该抢' },
      ], rows, '🎉 高频需求词均已被 AI 覆盖，可切到「正在真正带客的赢家词」继续放大铺量！');
      return;
    }

    if (warTab === 'zeroClick') {
      const list = wr.zeroClick || [];
      $('wr-badge').textContent = `${list.length} 个高搜低点词`;
      $('wr-sub').textContent = 'AI 已经把这些词的页面抓去回答用户了，但用户看完 AI 总结没点进网站——在这些页面首屏加上“实时价格/倒计时/查账本钩子”即可立竿见影提点击！';
      const rows = list.map((x) => {
        const td = el('div');
        td.append(el('span', 'cell-main', x.topic));
        if (x.samplePath) td.append(el('span', 'cell-sub mono', x.samplePath));
        const eng = el('div', 'eng-row');
        (x.engines || []).slice(0, 3).forEach((e) => eng.append(el('span', 'tag ai', e)));
        return [
          td,
          eng,
          x.userFetch ? el('span', 'tag guide', '⚡ ' + fmt(x.userFetch)) : '0',
          fmt(x.totalFetch),
          fmt(x.totalExt) + ' 人',
          el('span', 'tag dc', '加实时数据钩子'),
        ];
      });
      buildTable(host, [
        { lb: 'AI 抓了很多但没点进来的词' },
        { lb: '已抓取的 AI' },
        { lb: '真人实时查页', num: true },
        { lb: '总抓取', num: true },
        { lb: '实进站', num: true },
        { lb: '改法' },
      ], rows, '当前没有高搜低点词，可切到「蓝海必抢词」扩充收录。');
      return;
    }

    const list = wr.winners || [];
    $('wr-badge').textContent = `${list.length} 个赢家带客词`;
    $('wr-sub').textContent = '这些词已经真刀真枪把外部新客带进了 ailgns.dev——直接复制这些主题到外围双站、知乎、头条、X 放大 10 倍！';
    const rows = list.map((x) => {
      const td = el('div');
      td.append(el('span', 'cell-main', x.topic));
      if (x.samplePath) td.append(el('span', 'cell-sub mono', x.samplePath));
      const eng = el('div', 'eng-row');
      (x.engines || []).slice(0, 3).forEach((e) => eng.append(el('span', 'tag ai', e)));
      return [
        td,
        eng,
        el('span', 'cell-main', fmt(x.totalExt) + ' 人'),
        x.extVisits ? el('span', 'dw ' + dwellClass(x.avgDwell), fmtDwell(x.avgDwell)) : '—',
        x.extWallet ? el('span', 'tag wal', `🔗 ${x.extWallet} 钱包`) : '0',
      ];
    });
    buildTable(host, [
      { lb: '正在真正带客的关键词主题' },
      { lb: '引流来源' },
      { lb: '带来访客', num: true },
      { lb: '平均停留' },
      { lb: '连钱包转化' },
    ], rows, '所选时段暂未记录到外部带客词（可切「近 30 天」或检查下方一键短链归因）。');
  }

  // ---------- 第 3 屏 · 作战卡 B 左：进站客户最想点什么 ----------
  function renderClicks(res) {
    const pool = clickScope === 'ai'
      ? ((res.aiBreakdown && res.aiBreakdown.interestClicks) || [])
      : clickScope === 'ext'
      ? ((res.live && res.live.ext && res.live.ext.interestClicks) || [])
      : ((res.live && res.live.interestClicks) || []);
    const baseSess = clickScope === 'ai'
      ? ((res.aiBreakdown && res.aiBreakdown.aiSessions) || 0)
      : clickScope === 'ext'
      ? ((res.live && res.live.ext && res.live.ext.summary && res.live.ext.summary.total) || 0)
      : ((res.live && res.live.summary && res.live.summary.total) || 0);
    const lb = clickScope === 'ai' ? 'AI 客' : clickScope === 'ext' ? '外部客' : '全站';
    $('click-badge').textContent = `${lb} ${fmt(baseSess)} 会话`;

    const host = $('click-bars');
    host.replaceChildren();
    if (!pool.length) {
      host.append(el('div', 'empty', clickScope === 'ai'
        ? '当前时段纯 AI 客点击较少，点上方切「全部外部引流」或「全站含老客」马上看最热业务点击！'
        : '点击探针已运行，新访客进站点击栏目/按钮后这里实时排行。'));
      return;
    }
    const maxN = Math.max(1, pool[0].n);
    pool.slice(0, 8).forEach((c) => {
      const row = el('div', 'bar-row ' + (c.kind || 'route'));
      row.append(el('span', 'bar-name', c.label));
      const trk = el('div', 'bar-track');
      const fl = el('div', 'bar-fill');
      fl.style.width = Math.max(6, Math.round((c.n / maxN) * 100)) + '%';
      trk.append(fl);
      row.append(trk, el('span', 'bar-num', `${fmt(c.n)}次 (${c.pct}%)`));
      row.title = `${c.label}：${c.n} 位访客点击（${c.pct}%）· 均停 ${fmtDwell(c.avgDwell)} · 连钱包 ${c.w} 人`;
      host.append(row);
    });
  }

  // ---------- 第 3 屏 · 作战卡 B 右：国家 / AI 平台 / 三站矩阵 ----------
  function renderGeoAndMatrix(res) {
    const aiB = res.aiBreakdown || {};
    const host = $('geo-view');
    host.replaceChildren();
    $('ai-geo-badge').textContent = `AI 占全站 ${aiB.aiShareOfAllSessionsPct || 0}% · ${aiB.aiCountriesCnt || 0} 国`;

    if (geoTab === 'matrix') {
      const list = (res.growth && res.growth.matrix3) || [];
      const wrap = el('div', 'm3-list');
      list.forEach((m) => {
        const card = el('div', 'm3-card');
        const l = el('div', 'm3-l');
        l.append(el('b', '', m.site), el('small', '', m.role), el('small', '', '状态：' + m.status));
        const r = el('div', 'm3-r');
        r.append(el('b', '', `${fmt(m.n)} 次进站 · ${fmt(m.ips)} IP`), el('small', '', `🔗 连钱包 ${fmt(m.w)} 人`));
        card.append(l, r);
        wrap.append(card);
      });
      host.append(wrap);
      return;
    }

    if (geoTab === 'engine') {
      const list = aiB.byEngine || [];
      if (!list.length) {
        host.append(el('div', 'empty', aiB.snapAiRef
          ? `香港快照已捕获 ${fmt(aiB.snapAiRef)} 次 AI 引荐，正同步新一轮实时点击。`
          : '当前所选窗口暂未捕获纯 AI 平台点击（可切「近 30 天」或发带 ?from= 的短链实测）。'));
        return;
      }
      const wrap = el('div', 'bar-list');
      const maxE = Math.max(1, list[0].n);
      list.slice(0, 8).forEach((e) => {
        const row = el('div', 'bar-row');
        row.append(el('span', 'bar-name', e.src));
        const trk = el('div', 'bar-track');
        const fl = el('div', 'bar-fill');
        fl.style.width = Math.max(6, Math.round((e.n / maxE) * 100)) + '%';
        trk.append(fl);
        row.append(trk, el('span', 'bar-num', `${fmt(e.n)}次 · ${fmt(e.ips)}IP`));
        row.title = `${e.src}：${e.n} 次点击 · ${e.ips} 独立 IP · ${e.pv} PV · 连钱包 ${e.w}`;
        wrap.append(row);
      });
      host.append(wrap);
      return;
    }

    // 默认：纯 AI 带来访客的国家分布（如无纯 AI 客则补充展示外部国家分布并注明）
    const pureCcs = aiB.byCountry || [];
    const fallbackCcs = (res.live && res.live.ext && res.live.ext.countries) || [];
    const list = pureCcs.length ? pureCcs : fallbackCcs;
    if (!list.length) {
      host.append(el('div', 'empty', '当前时段暂无外部国家访问记录（可切「近 30 天」查看）。'));
      return;
    }
    if (!pureCcs.length) {
      host.append(el('p', 'hint', '当前窗口纯 AI 直引国家为空，已自动展示全部外部访客国家分布供参考：'));
    }
    const wrap = el('div', 'bar-list');
    const maxC = Math.max(1, list[0].n);
    const denom = list.reduce((a, x) => a + x.n, 0) || 1;
    list.slice(0, 8).forEach((c) => {
      const pct = c.pct != null ? c.pct : Math.round((c.n / denom) * 100);
      const row = el('div', 'bar-row');
      row.append(el('span', 'bar-name', ccLabel(c.cc)));
      const trk = el('div', 'bar-track');
      const fl = el('div', 'bar-fill');
      fl.style.width = Math.max(6, Math.round((c.n / maxC) * 100)) + '%';
      trk.append(fl);
      row.append(trk, el('span', 'bar-num', `${fmt(c.ips || c.n)}IP (${pct}%)`));
      row.title = `${ccLabel(c.cc)}：${c.n} 次点击 · ${c.ips || c.n} 独立 IP · ${c.pv || c.n} PV · 均停 ${fmtDwell(c.avgDwell)} · 连钱包 ${c.w || 0}`;
      wrap.append(row);
    });
    host.append(wrap);
  }

  // ---------- 第 3 屏 · 作战卡 C：推广归因短链生成器 ----------
  function updateUtmLink() {
    const kw = ($('utm-kw').value || '').trim();
    const base = 'https://ailgns.dev/?from=' + encodeURIComponent(utmFrom);
    $('utm-out').value = kw ? (base + '&kw=' + encodeURIComponent(kw)) : base;
  }

  // ---------- 第 4 屏（默认折叠抽屉）：逐人档案 / IP 明细 / 71 篇收录与爬虫 / GSC ----------
  function renderFoldStories(res) {
    const es = res.extStories || { stories: [] };
    const all = es.stories || [];
    const q = storyQ.trim().toLowerCase();
    const filtered = all.filter((s) => {
      if (storyFilter === 'quality' && (s.dc || s.src === 'DeBox社区')) return false;
      if (storyFilter === 'aisearch' && !['ai', 'search', 'guide'].includes(s.cat)) return false;
      if (storyFilter === 'overseas' && (s.dc || !s.cc || s.cc === 'CN')) return false;
      if (q) {
        const hay = `${s.ip} ${s.cn} ${s.cc} ${s.rg} ${s.ct} ${s.isp} ${s.src} ${s.kw} ${s.dev}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    $('stories-cnt').textContent = `共 ${fmt(all.length)} 位档案 · 展开 ▾`;
    const grid = $('story-grid');
    grid.replaceChildren();
    if (!filtered.length) {
      grid.append(el('div', 'empty', '当前筛选条件下暂无真机档案。'));
      return;
    }
    filtered.slice(0, 20).forEach((s) => {
      const card = el('article', 'story-card');
      const flag = (CC_INFO[String(s.cc || '').toUpperCase()] || ['🌍'])[0];
      const loc = [s.cn || (CC_INFO[s.cc] && CC_INFO[s.cc][1]) || s.cc || '未知国家', s.rg, s.ct].filter(Boolean).join(' · ');
      const hd = el('div', 'st-hd');
      hd.append(el('div', 'st-loc', `${flag} ${loc}`));
      const bd = el('div', 'st-badges');
      bd.append(el('span', 'tag ' + catTagClass(s.cat), s.src || '外部访问'));
      if (s.pwa) bd.append(el('span', 'tag wal', '📲 装App'));
      if (s.chat) bd.append(el('span', 'tag ai', '💬 问客服'));
      hd.append(bd);

      const meta = el('div', 'st-meta');
      meta.append(
        el('span', 'mono', 'IP ' + maskIp(s.ip, fltMask)),
        el('span', '', (s.isp || '未知网络') + ' · ' + (s.dev || '')),
        el('span', 'dw ' + dwellClass(s.dwell), '停 ' + fmtDwell(s.dwell))
      );
      const tl = el('div', 'st-tl');
      (s.timeline || []).slice(0, 6).forEach((st) => {
        const row = el('div', 'st-step');
        row.append(el('span', 'st-t', st.t || ''), el('span', '', (st.ic || '•') + ' ' + (st.txt || '')));
        tl.append(row);
      });
      card.append(hd, meta, tl);
      grid.append(card);
    });
  }

  function renderFoldVisits(res) {
    const view = (visitMode === 'ext' && res.live && res.live.ext) ? res.live.ext : res.live;
    const sessions = (view && view.sessions) || [];
    const ccList = (view && view.countries) || [];
    const ccSel = $('flt-cc');
    const prevCc = fltCc;
    ccSel.replaceChildren(new Option('全部国家', ''));
    ccList.forEach((c) => ccSel.append(new Option(`${ccLabel(c.cc)} (${c.n})`, c.cc)));
    ccSel.value = ccList.some((c) => c.cc === prevCc) ? prevCc : '';
    fltCc = ccSel.value;

    const kw = fltQ.trim().toLowerCase();
    const filtered = sessions.filter((r) => {
      if (fltCc && (r.cc || '未知') !== fltCc) return false;
      if (fltCat === 'ai' && r.cat !== 'ai') return false;
      if (fltCat === 'search' && r.cat !== 'search') return false;
      if (fltCat === 'guide' && r.cat !== 'guide') return false;
      if (fltCat === 'social' && !['social', 'campaign', 'referral'].includes(r.cat)) return false;
      if (fltCat === 'wallet' && !r.w) return false;
      if (kw && !`${r.ip} ${ccLabel(r.cc)} ${r.rg} ${r.ct} ${r.src} ${r.kw} ${r.entry} ${r.dev}`.toLowerCase().includes(kw)) return false;
      return true;
    });
    $('visits-cnt').textContent = `${fmt(sessions.length)} 条明细 · 展开 ▾`;

    const actLabels = res.actLabels || {};
    const rows = filtered.slice(0, 120).map((r) => {
      const tm = fmtBJTime(r.t);
      const tdT = el('div');
      tdT.append(el('span', 'cell-main mono', tm.main), el('span', 'cell-sub', tm.sub));
      const tdIp = el('div');
      tdIp.append(el('span', 'cell-main mono', maskIp(r.ip, fltMask)), el('span', 'cell-sub', [ccLabel(r.cc), r.ct || r.rg, r.dev].filter(Boolean).join(' · ')));
      const tdSrc = el('div');
      tdSrc.append(el('span', 'tag ' + catTagClass(r.cat), r.src || '直接访问'));
      if (r.kw) tdSrc.append(el('span', 'cell-sub', r.kw));
      const tdPg = el('div');
      const tr = r.last && r.last !== r.entry ? `${r.entry} → ${r.last}` : (r.entry || '/');
      tdPg.append(el('span', 'cell-main mono', tr));
      if (Array.isArray(r.acts) && r.acts.length) {
        const ac = el('div', 'act-chips');
        r.acts.slice(0, 4).forEach((code) => {
          const isConv = !code.startsWith('tab_');
          ac.append(el('span', 'act-chip' + (isConv ? ' conv' : ''), actLabels[code] || code));
        });
        tdPg.append(ac);
      }
      const tdRes = el('div');
      tdRes.append(el('span', 'dw ' + dwellClass(r.dwell), fmtDwell(r.dwell)));
      if (r.conv) tdRes.append(document.createTextNode(' '), el('span', 'tag ai', '💰 成交'));
      else if (r.w) tdRes.append(document.createTextNode(' '), el('span', 'tag wal', '🔗 钱包'));
      return [tdT, tdIp, tdSrc, tdPg, tdRes];
    });
    buildTable($('visit-tbl'), [
      { lb: '时间（北京）' },
      { lb: 'IP · 地区 · 设备' },
      { lb: '来源 & 识别词' },
      { lb: '浏览路径 & 感兴趣点击' },
      { lb: '停留 & 转化' },
    ], rows, '暂无符合筛选条件的访客记录。');
  }

  function renderFoldIndexAndBots(res) {
    const idxC = res.indexedCoverage || { indexedList: [], unindexedPriority: [], indexedGuideCount: 0, totalPublishedGuides: 71, indexedPct: 0 };
    const snap = res.snapshot;
    const from = res.range && res.range.from, to = res.range && res.range.to;
    const snapRows = (snap && Array.isArray(snap.rows)) ? snap.rows.filter((r) => (!from || r[0] >= from) && (!to || r[0] <= to)) : [];
    const snapDays = (snap && Array.isArray(snap.days)) ? snap.days.filter((d) => (!from || d >= from) && (!to || d <= to)) : [];

    const dayAgg = new Map(snapDays.map((d) => [d, { d, bot: 0, ref: 0 }]));
    const botAgg = new Map();
    let totalBot = 0, totalOk = 0;
    for (const [day, , name, cat, st, n] of snapRows) {
      if (!n) continue;
      const dm = dayAgg.get(day);
      if (cat === 'AI 引荐' || cat === '参数线索') { if (dm) dm.ref += n; }
      else {
        totalBot += n;
        if (dm) dm.bot += n;
        const ok = String(st).includes('2xx');
        const blk = /403|429|5xx/.test(String(st));
        if (ok) totalOk += n;
        const bo = botAgg.get(name) || { name, cat, total: 0, ok: 0, blk: 0 };
        bo.total += n; if (ok) bo.ok += n; if (blk) bo.blk += n;
        botAgg.set(name, bo);
      }
    }
    $('bot-badge').textContent = `${idxC.indexedGuideCount}/${idxC.totalPublishedGuides} 篇 · 展开 ▾`;
    $('bot-sub').textContent = snap ? `快照区间 ${snap.start} 至 ${snap.end}（2xx 成功率 ${totalBot ? Math.round((totalOk / totalBot) * 100) : 0}%）` : '等待香港主机快照同步。';

    const trHost = $('bot-trend');
    trHost.replaceChildren();
    const daysArr = [...dayAgg.values()].sort((a, b) => a.d.localeCompare(b.d)).slice(-14);
    const maxV = Math.max(1, ...daysArr.map((x) => Math.max(x.bot, x.ref)));
    daysArr.forEach((x) => {
      const col = el('div', 'tr-col');
      col.title = `${x.d}：AI 爬虫 ${x.bot} 次 · AI 引荐 ${x.ref} 次`;
      const bars = el('div', 'tr-bars');
      const b1 = el('div', 'tr-b bot'); b1.style.height = (x.bot ? Math.max(4, Math.round((x.bot / maxV) * 76)) : 2) + 'px';
      bars.append(b1);
      if (x.ref) { const b2 = el('div', 'tr-b ref'); b2.style.height = Math.max(4, Math.round((x.ref / maxV) * 76)) + 'px'; bars.append(b2); }
      col.append(el('span', 'tr-n', fmt(x.bot)), bars, el('span', 'tr-d', x.d.slice(5)));
      trHost.append(col);
    });

    const host = $('idx-tbl');
    if (idxTab === 'indexed') {
      const rows = (idxC.indexedList || []).map((x) => {
        const td = el('div');
        td.append(el('span', 'cell-main', x.topic), el('span', 'cell-sub mono', x.samplePath));
        const eng = el('div', 'eng-row');
        (x.engines || []).forEach((e) => eng.append(el('span', 'tag ai', e)));
        return [td, eng, x.userFetch ? el('span', 'tag guide', '⚡ ' + fmt(x.userFetch)) : '0', fmt(x.totalCrawls), fmt(x.humanClicks) + ' 人'];
      });
      buildTable(host, [
        { lb: '已被 AI 2xx 收录的关键词页' },
        { lb: '已收录引擎' },
        { lb: '实时查页', num: true },
        { lb: '总抓取', num: true },
        { lb: '进站', num: true },
      ], rows, '尚无 2xx 收录快照。');
    } else if (idxTab === 'unindexed') {
      const rows = (idxC.unindexedPriority || []).map((x, i) => [
        el('span', 'tag ' + (i < 5 ? 'dc' : 'social'), i < 5 ? '优先推录' : '待收录'),
        el('span', 'cell-main', x.topic),
        el('span', 'mono', x.path),
      ]);
      buildTable(host, [{ lb: '优先级' }, { lb: '已发布但待 AI 收录指南' }, { lb: '路径' }], rows, '🎉 71 篇专题指南已全部被 AI 收录！');
    } else {
      const rows = [...botAgg.values()].sort((a, b) => b.total - a.total).map((b) => [
        el('span', 'cell-main', b.name),
        el('span', 'tag search', b.cat),
        b.blk ? el('span', 'tag dc', `⚠️ 拦截 ${fmt(b.blk)}`) : el('span', 'tag ai', `✅ ${Math.round((b.ok / Math.max(1, b.total)) * 100)}%`),
        fmt(b.total),
      ]);
      buildTable(host, [{ lb: 'AI 爬虫' }, { lb: '用途' }, { lb: '健康度' }, { lb: '抓取次数', num: true }], rows, '当前区间暂无爬虫记录。');
    }
  }

  function renderNotes(res) {
    const host = $('notes');
    host.replaceChildren();
    [
      '本驾驶舱按「AI 看见你 → 客户点进来 → 进站留住 → 连钱包成交」4 关漏斗自动诊断当前最大卡点，每天先按第 2 屏的 3 件事落地即可，所有底层明细默认折叠在底部不打扰决策。',
      '「AI 引导查页」由四重实证还原：① ChatGPT-User / Claude-User / Perplexity-User 实时替真人查页；② AI 平台 Referer / utm_source / AI App UA；③ 静态 AEO 指南转入；④ 外围双站（anubispulse.com / lgnswiki.org）引流。',
      '「真实成交」已接入 OTC 成交/闪兑、LP 拼车入场、.ailgns 域名注册成功回传，同时统计连钱包、加 DeBox 二群、装桌面 App 意向动作。',
      ...((res.snapshot && res.snapshot.notes) || []),
    ].forEach((t) => {
      const p = el('p', 'hint', '• ' + t);
      host.append(p);
    });
  }

  function renderAll(res) {
    payload = res;
    $('live-pill').hidden = false;
    $('live-at').textContent = '更新于 ' + (res.now || '').slice(11, 16);
    $('hd-sub').textContent = `统计区间 ${res.range.from} 至 ${res.range.to}（共 ${res.range.days} 天 · 北京时间）`;
    $('from').value = res.range.from;
    $('to').value = res.range.to;
    renderHeroAndFunnel(res);
    renderTopActions(res);
    renderWarRoom(res);
    renderClicks(res);
    renderGeoAndMatrix(res);
    renderFoldStories(res);
    renderFoldVisits(res);
    renderFoldIndexAndBots(res);
    renderNotes(res);
    if (!clearGsc && typeof window.setupSearchQueries === 'function') {
      clearGsc = window.setupSearchQueries($('queryImport'));
    }
  }

  async function load(key, fromStr, toStr) {
    if (!key || pending) return;
    const req = new AbortController();
    pending = req;
    $('saved').disabled = $('key').disabled = $('open').disabled = $('refresh').disabled = true;
    $('message').className = 'msg';
    if (!$('dash').hidden) $('progress').textContent = '刷新中…';
    else $('message').textContent = '正在验证口令并生成增长诊断…';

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
        lock(resp.status === 401 || resp.status === 403 ? '口令无效，请核对工单后台口令。' : `加载失败（HTTP ${resp.status}）`, true);
        return;
      }
      const res = await resp.json();
      if (pending !== req) return;
      if (!res || !res.live) { lock('返回数据异常，请重试。', true); return; }
      activeKey = key;
      $('login').hidden = true;
      $('dash').hidden = false;
      $('refresh').disabled = false;
      $('progress').textContent = '已同步';
      renderAll(res);
    } catch (_) {
      if (pending === req) lock(req.signal.aborted ? '请求超时，请重试。' : '网络失败，请重试。', true);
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
    else lock('未找到已保存口令，请手动输入。', true);
  };
  $('refresh').onclick = () => { if (activeKey) load(activeKey, $('from').value, $('to').value); };
  $('logout').onclick = () => lock('已退出增长驾驶舱。');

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
    if ($('from').value && $('to').value && $('from').value <= $('to').value) load(activeKey, $('from').value, $('to').value);
  };
  $('from').onchange = $('to').onchange = onDateChange;

  document.querySelectorAll('#wr-tabs .ptab').forEach((bt) => {
    bt.onclick = () => {
      warTab = bt.dataset.wr || 'blueOcean';
      document.querySelectorAll('#wr-tabs .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      if (payload) renderWarRoom(payload);
    };
  });
  document.querySelectorAll('#click-scope-tabs .ptab').forEach((bt) => {
    bt.onclick = () => {
      clickScope = bt.dataset.cs || 'ai';
      document.querySelectorAll('#click-scope-tabs .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      if (payload) renderClicks(payload);
    };
  });
  document.querySelectorAll('#geo-tabs .ptab').forEach((bt) => {
    bt.onclick = () => {
      geoTab = bt.dataset.gt || 'country';
      document.querySelectorAll('#geo-tabs .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      if (payload) renderGeoAndMatrix(payload);
    };
  });
  document.querySelectorAll('#utm-presets .ptab').forEach((bt) => {
    bt.onclick = () => {
      utmFrom = bt.dataset.from || 'debox';
      document.querySelectorAll('#utm-presets .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      updateUtmLink();
    };
  });
  $('utm-kw').oninput = updateUtmLink;
  $('utm-copy').onclick = () => {
    const val = $('utm-out').value;
    const done = () => { $('utm-copy').textContent = '✅ 已复制！'; setTimeout(() => { $('utm-copy').textContent = '📋 一键复制'; }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(done).catch(() => { $('utm-out').select(); document.execCommand('copy'); done(); });
    } else {
      $('utm-out').select(); document.execCommand('copy'); done();
    }
  };
  document.querySelectorAll('#story-tabs .ptab').forEach((bt) => {
    bt.onclick = () => {
      storyFilter = bt.dataset.sf || 'quality';
      document.querySelectorAll('#story-tabs .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      if (payload) renderFoldStories(payload);
    };
  });
  $('st-q').oninput = () => { storyQ = $('st-q').value; if (payload) renderFoldStories(payload); };

  document.querySelectorAll('#mode-tabs .ptab').forEach((bt) => {
    bt.onclick = () => {
      visitMode = bt.dataset.mode || 'ext';
      document.querySelectorAll('#mode-tabs .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      if (payload) renderFoldVisits(payload);
    };
  });
  $('flt-q').oninput = () => { fltQ = $('flt-q').value; if (payload) renderFoldVisits(payload); };
  $('flt-cat').onchange = () => { fltCat = $('flt-cat').value; if (payload) renderFoldVisits(payload); };
  $('flt-cc').onchange = () => { fltCc = $('flt-cc').value; if (payload) renderFoldVisits(payload); };
  $('flt-mask').onchange = () => { fltMask = $('flt-mask').checked; if (payload) { renderFoldStories(payload); renderFoldVisits(payload); } };
  $('flt-clear').onclick = () => {
    fltCc = fltCat = fltQ = ''; $('flt-q').value = ''; $('flt-cat').value = ''; $('flt-cc').value = '';
    if (payload) renderFoldVisits(payload);
  };
  document.querySelectorAll('#idx-tabs .ptab').forEach((bt) => {
    bt.onclick = () => {
      idxTab = bt.dataset.it || 'indexed';
      document.querySelectorAll('#idx-tabs .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      if (payload) renderFoldIndexAndBots(payload);
    };
  });

  window.addEventListener('pagehide', () => lock());
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === 'fbKey') lock('工单后台登录状态已变更，请重新验证。');
  });

  updateUtmLink();
  lock();
  $('auth').hidden = false;
})();
