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
  function kwTypeBadge(kt) {
    if (kt === 'query') return ['真实搜索词', 'ai'];
    if (kt === 'ai_guide') return ['AI 识别主题', 'guide'];
    if (kt === 'campaign') return ['推广归因', 'social'];
    return ['落地页意图', 'direct'];
  }
  function bjDayOffset(daysAgo) {
    return new Date(Date.now() + (8 - 24 * daysAgo) * 3600e3).toISOString().slice(0, 10);
  }

  function buildTable(host, cols, rows, emptyMsg) {
    host.replaceChildren();
    if (!rows.length) {
      host.append(el('div', 'empty', emptyMsg || '当前筛选条件下暂无记录。'));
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

  // 全局状态：默认锁定 'ext'（仅看外部导入流量，屏蔽老客户直访）
  let activeKey = '', pending = null, payload = null, clearGsc = null;
  let viewMode = 'ext';
  let aiFilter = '';
  let storyFilter = 'quality', storyQ = '';
  let fltSrc = '', fltCc = '', fltCat = '', fltQ = '', fltMask = false;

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

  function curLive(res) {
    return (viewMode === 'ext' && res.live && res.live.ext) ? res.live.ext : res.live;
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

  // ---------- 顶部模式条状态 ----------
  function renderModeBar(res) {
    const extOn = viewMode === 'ext';
    $('mode-ext').classList.toggle('on', extOn);
    $('mode-all').classList.toggle('on', !extOn);
    const dirCnt = res.live.directFilteredCnt || res.live.summary.directCnt || 0;
    const extTot = (res.live.ext && res.live.ext.summary.total) || 0;
    const allTot = res.live.summary.total || 0;
    const dirPct = allTot ? Math.round((dirCnt / allTot) * 100) : 0;

    const note = $('mode-note');
    note.replaceChildren();
    if (extOn) {
      note.append(
        document.createTextNode('当前仅看外部导入流量：已自动过滤 '),
        el('b', '', `${fmt(dirCnt)} 条老客户直访`),
        document.createTextNode(allTot ? `（占全站 ${dirPct}%），专注分析 ${fmt(extTot)} 次外部获客` : '，专注分析 AI / 搜索 / AEO 指南 / 社媒新客')
      );
      $('visits-title').textContent = '📍 3. 外部导入实时访客明细表（已屏蔽老客直访 · 真实 IP · 国家 · 搜索词）';
      $('visits-sub').textContent = '仅展示 AI 平台、搜索引擎、AEO 指南、社媒与 ?from= 外链导入的新客及 14 天内外部回访，杜绝老客户直访干扰';
      $('dwell-title').textContent = '⏱ 4. 外部新客停留时长 & 落地页留存质量';
    } else {
      note.append(
        document.createTextNode('当前为全站总览：外部导入 '),
        el('b', '', `${fmt(extTot)} 次`),
        document.createTextNode(` + 老客/直接访问 ${fmt(dirCnt)} 次（共 ${fmt(allTot)} 次）`)
      );
      $('visits-title').textContent = '📍 3. 全站实时访客明细表（含老客户直访对比）';
      $('visits-sub').textContent = '包含全部外部拉新访客与直接打开网址的老客户，老客已标注灰色「老客直访」徽章便于区分';
      $('dwell-title').textContent = '⏱ 4. 全站停留时长 & 落地页留存质量（含老客）';
    }
  }

  // ---------- 渲染 5 核心 KPI（外部拉新优先）----------
  function renderKpis(res) {
    const view = curLive(res);
    const S = view.summary;
    const extOn = viewMode === 'ext';
    const aiS = res.aiSearch || { totalUserFetch: 0, totalSearchBot: 0, totalAiExt: 0, topics: [] };
    const dirCnt = res.live.directFilteredCnt || res.live.summary.directCnt || 0;
    const deepPct = S.total ? Math.round((S.deepCnt / S.total) * 100) : 0;
    const bouncePct = S.total ? Math.round((S.bounceCnt / S.total) * 100) : 0;
    const walPct = S.total ? Math.round((S.walletCnt / S.total) * 100) : 0;
    const p0Cnt = (res.advice || []).filter((a) => a.level === 'P0').length;
    const p1Cnt = (res.advice || []).filter((a) => a.level === 'P1').length;

    const sn = snapRowsInRange(res);
    let snapAiRef = 0;
    for (const [, , , cat, , n] of sn.rows) {
      if (cat === 'AI 引荐' || cat === '参数线索') snapAiRef += n;
    }

    const cards = [
      {
        pri: true,
        lb: extOn ? '外部导入新客（独立 IP）' : '全站独立访客（含老客）',
        val: fmt(S.uniqueIps),
        sub: extOn
          ? `外部来访 ${fmt(S.total)} 次 · 覆盖 ${S.countriesCnt} 国 · 已过滤 ${fmt(dirCnt)} 老客直访`
          : `总计 ${fmt(S.total)} 次（外部 ${fmt(res.live.ext.summary.total)} · 老客直访 ${fmt(dirCnt)}）`,
      },
      {
        act: '#sec-aisearch',
        lb: 'AI 实时替人查页（真人提问）',
        val: fmt(aiS.totalUserFetch),
        sub: `ChatGPT · Claude · Perplexity 实时搜 ${fmt(aiS.totalUserFetch)} · 索引 ${fmt(aiS.totalSearchBot)}`,
      },
      {
        lb: 'AI 与外部搜索直接引流',
        val: fmt(S.aiCnt + S.searchCnt + S.guideCnt + (S.total === 0 ? snapAiRef : 0)),
        sub: S.total
          ? `AI ${fmt(S.aiCnt)} · 搜索 ${fmt(S.searchCnt)} · 指南 ${fmt(S.guideCnt)} · 社媒 ${fmt(S.socialCnt)}`
          : `香港快照历史 AI 引荐 ${fmt(snapAiRef)} 次`,
      },
      {
        lb: extOn ? '外部新客停留 & 连钱包' : '全站平均停留 & 连钱包',
        val: S.total ? fmtDwell(S.avgDwell) : '—',
        sub: S.total
          ? `深读 ${deepPct}% · 秒退 ${bouncePct}% · 连钱包 ${fmt(S.walletCnt)} (${walPct}%)`
          : '等待首批外部新客进入实时回传',
      },
      {
        act: '#sec-advice',
        lb: 'AI 获客待优化建议',
        val: (res.advice || []).length + ' 项',
        sub: p0Cnt ? `🔴 紧急 P0：${p0Cnt} 项 · 🟡 高收益 P1：${p1Cnt} 项` : `🟡 高收益 P1：${p1Cnt} 项 · 点击直达`,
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

  // ---------- 模块 1：🧠 AI 到底搜索了什么？（全漏斗主题榜）----------
  function renderAiSearch(res) {
    const aiS = res.aiSearch || { topics: [], usedFullSnap: false };
    const list = aiS.topics || [];
    const filtered = list.filter((x) => {
      if (aiFilter === 'live') return x.userFetch > 0;
      if (aiFilter === 'ate') return x.diag && x.diag.code === 'ai_ate_click';
      if (aiFilter === 'hot') return x.diag && x.diag.code === 'hot_winner';
      if (aiFilter === 'bounce') return x.diag && x.diag.code === 'high_bounce';
      return true;
    });
    $('aisearch-cnt').textContent = `显示 ${fmt(filtered.length)} / ${fmt(list.length)} 个 AI 搜索主题`;
    if (aiS.usedFullSnap) {
      $('aisearch-sub').textContent = '所选窗口尚无新爬虫快照，已自动对齐最近完整快照中的 AI 实时查页与索引主题，并叠加所选区间实时外部新客。';
    } else {
      $('aisearch-sub').textContent = '打通「ChatGPT/Claude/Perplexity 实时替人查页 → 索引收录 → 外部进站新客 → 停留/连钱包」，精准优化 AI 来的客户。';
    }

    const rows = filtered.map((x) => {
      // 主题 + 语种 + 路径
      const tdTopic = el('div');
      const head = el('div');
      head.style.display = 'flex'; head.style.alignItems = 'center'; head.style.gap = '5px'; head.style.flexWrap = 'wrap';
      head.append(el('span', 'cell-main', x.topic));
      if (x.isQuery) head.append(el('span', 'tag ai', '真实搜索词'));
      (x.langs || []).forEach((lg) => head.append(el('span', 'tag lang', lg)));
      tdTopic.append(head);
      if (x.samplePath) tdTopic.append(el('span', 'cell-sub mono', x.samplePath));

      // 哪些 AI / 搜索引擎在搜
      const tdEng = el('div', 'eng-row');
      (x.engines || []).forEach((eg) => {
        const cls = /ChatGPT|Claude|Perplexity|豆包|DeepSeek|Gemini|Kimi/i.test(eg) ? 'ai'
          : /Google|百度|Bing|Naver|头条/i.test(eg) ? 'search'
          : /指南/i.test(eg) ? 'guide' : 'social';
        tdEng.append(el('span', 'tag ' + cls, eg));
      });
      if (!tdEng.childNodes.length) tdEng.append(el('span', 'cell-sub', '—'));

      // AI 实时替人查页
      const tdUser = x.userFetch > 0
        ? el('span', 'tag guide', '⚡ ' + fmt(x.userFetch))
        : el('span', 'cell-sub', '0');

      // AI 索引抓取
      const tdBot = fmt(x.searchBot);

      // 实际引来外部客 + 转化率
      const tdExt = el('div');
      tdExt.append(
        el('span', 'cell-main', fmt(x.totalExt) + ' 人'),
        el('span', 'cell-sub', x.totalFetch ? `转化 ${x.convRate}%` : '外部直接搜索')
      );

      // 外部均停 / 连钱包
      const tdPerf = el('div');
      if (x.extVisits > 0) {
        tdPerf.append(el('span', 'dw ' + dwellClass(x.avgDwell), fmtDwell(x.avgDwell)));
        const ps = el('span', 'cell-sub', `秒退 ${x.bounceRate}%` + (x.extWallet ? ` · 🔗${x.extWallet}钱包` : ''));
        ps.style.whiteSpace = 'nowrap';
        tdPerf.append(ps);
      } else {
        tdPerf.append(el('span', 'cell-sub', x.snapRef ? '快照历史引荐' : '尚无外部进站'));
      }

      // 诊断建议标签
      const tdDiag = el('span', 'tag ' + ((x.diag && x.diag.cls) || 'search'), (x.diag && x.diag.label) || '—');

      return [tdTopic, tdEng, tdUser, tdBot, tdExt, tdPerf, tdDiag];
    });

    buildTable(
      $('ai-search-tbl'),
      [
        { lb: 'AI 搜索的问题 / 关键词主题' },
        { lb: '哪些 AI / 搜索引擎在搜' },
        { lb: 'AI 实时查页', num: true },
        { lb: 'AI 索引抓取', num: true },
        { lb: '引来外部新客', num: true },
        { lb: '外部均停 / 转化' },
        { lb: '获客诊断标签' },
      ],
      rows,
      '当前筛选条件下暂无 AI 搜索主题记录，可点「全部 AI/搜索主题」查看完整列表。'
    );
  }

  // ---------- 模块 2：🧬 外部与海外真机逐人还原档案（同款 12-03 印度/台湾明细卡片）----------
  function renderStories(res) {
    const es = res.extStories || { stories: [], liveAiFetches: [], updated: '' };
    const strip = $('live-ai-strip');
    strip.replaceChildren();
    const fetches = es.liveAiFetches || [];
    if (fetches.length) {
      strip.hidden = false;
      strip.append(el('b', '', `⚡ 最近 AI 实时替人查页（${fetches.length} 次）：`));
      fetches.slice(0, 6).forEach((f) => {
        strip.append(el('span', 'la-chip', `${(f.bj || '').slice(5)} · ${f.bot} → ${f.path || '/'}`));
      });
    } else {
      strip.hidden = true;
    }

    if (es.updated) {
      $('stories-sub').textContent = `香港主机 ${es.host || '191.222.216.149'} 自动直采（最近同步 ${es.updated} 北京时间 · 共存档 ${fmt(es.totalStored || es.stories.length)} 位外部访客）`
        + (es.showingFallback ? ' · 所选区间暂无新访客，已展示最近档案' : '');
    }

    const all = es.stories || [];
    const q = storyQ.trim().toLowerCase();
    const filtered = all.filter((s) => {
      if (storyFilter === 'quality') {
        if (s.dc || s.src === 'DeBox社区') return false;
      } else if (storyFilter === 'aisearch') {
        if (!['ai', 'search', 'guide'].includes(s.cat)) return false;
      } else if (storyFilter === 'overseas') {
        if (s.dc || !s.cc || s.cc === 'CN') return false;
      } else if (storyFilter === 'star') {
        if (s.grade !== 'star' && !s.pwa && !s.chat) return false;
      }
      if (q) {
        const tlText = (s.timeline || []).map((x) => x.txt).join(' ');
        const hay = `${s.ip} ${s.cn} ${s.cc} ${s.rg} ${s.ct} ${s.isp} ${s.as} ${s.src} ${s.kw} ${s.dev} ${s.entry} ${tlText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $('stories-cnt').textContent = `显示 ${fmt(filtered.length)} / ${fmt(all.length)} 位访客档案`;
    const grid = $('story-grid');
    grid.replaceChildren();
    if (!filtered.length) {
      grid.append(el('div', 'empty', all.length
        ? '当前筛选条件下暂无匹配访客档案，可切换「全部（含 DeBox 社区与机房）」或清空搜索词。'
        : '香港主机外部访客采集器已就绪，首次同步后这里会自动呈现印度、台湾、韩国及全球 AI/搜索真机访客的逐人完整行为时间线。'));
      return;
    }

    const gradeMap = {
      star: ['🌟 超高质量转化', 'ai'],
      deep: ['🔥 深度浏览', 'guide'],
      dc: ['🖥️ 机房/代理 IP', 'dc'],
      quick: ['👀 浅看离开', 'direct'],
    };

    filtered.slice(0, 30).forEach((s) => {
      const card = el('article', 'story-card ' + (s.grade || 'quick'));
      const flag = (CC_INFO[String(s.cc || '').toUpperCase()] || ['🌍'])[0];
      const locParts = [s.cn || (CC_INFO[s.cc] && CC_INFO[s.cc][1]) || s.cc || '未知国家', s.rg, s.ct]
        .filter((v, i, arr) => v && (i === 0 || v !== arr[i - 1]));

      const hd = el('div', 'st-hd');
      hd.append(el('div', 'st-loc', `${flag} ${locParts.join(' · ')}`));
      const bd = el('div', 'st-badges');
      bd.append(el('span', 'tag ' + catTagClass(s.cat === 'overseas' ? 'guide' : s.cat), s.src || '外部访问'));
      const [gLb, gCls] = gradeMap[s.grade] || gradeMap.quick;
      bd.append(el('span', 'tag ' + gCls, gLb));
      if (s.pwa) bd.append(el('span', 'tag wal', '📲 装了桌面App'));
      if (s.chat) bd.append(el('span', 'tag ai', '💬 问了AI客服'));
      hd.append(bd);

      const meta = el('div', 'st-meta');
      meta.append(
        el('span', 'mono', 'IP ' + maskIp(s.ip, fltMask)),
        el('span', '', (s.dc ? '⚠️ ' : '📶 ') + (s.isp || '未知运营商') + (s.dc ? '（机房/代理）' : '（真人网）')),
        el('span', '', '📱 ' + (s.dev || '未知设备')),
        el('span', 'mono', '🕒 ' + (s.bj || '—')),
        el('span', 'dw ' + dwellClass(s.dwell), '停留 ' + fmtDwell(s.dwell))
      );

      const tl = el('div', 'st-tl');
      (s.timeline || []).forEach((st) => {
        const row = el('div', 'st-step' + (st.ic === '🤖' ? ' ai-pre' : ''));
        row.append(el('span', 'st-t', st.t || ''), el('span', 'st-ic', st.ic || '•'), el('span', '', st.txt || ''));
        tl.append(row);
      });

      card.append(hd, meta, tl);
      grid.append(card);
    });
  }

  // ---------- 模块 3：外部渠道对比 + 国家分布 + 访客明细表 ----------
  function renderVisits(res) {
    const view = curLive(res);
    const sessions = view.sessions || [];

    // 4 大外部渠道横向质量对比卡（始终展示外部 4 渠道，点击即可联动筛选）
    const chHost = $('ch-grid');
    chHost.replaceChildren();
    const chList = (res.live.ext && res.live.ext.channels) || [];
    chList.forEach((c) => {
      const card = el('div', 'ch-card' + (fltCat === c.key ? ' on' : ''));
      const top = el('div', 'ch-top');
      top.append(el('span', '', c.label), el('span', 'cell-sub', `${fmt(c.ips)} IP`));
      card.append(
        top,
        el('div', 'ch-num', fmt(c.n) + ' 次'),
        el('div', 'ch-sub', c.n ? `均停 ${fmtDwell(c.avgDwell)} · 秒退 ${c.bounceRate}% · 连钱包 ${c.walRate}%` : '等待外部流量')
      );
      card.onclick = () => {
        fltCat = (fltCat === c.key ? '' : c.key);
        $('flt-cat').value = fltCat;
        renderVisits(res);
      };
      chHost.append(card);
    });

    // 国家分布条形榜
    const geoHost = $('geo-bars');
    geoHost.replaceChildren();
    const ccList = view.countries || [];
    if (fltCc && !ccList.some((c) => c.cc === fltCc)) fltCc = '';
    const maxCc = ccList.length ? ccList[0].n : 1;
    if (!ccList.length) {
      geoHost.append(el('div', 'empty', viewMode === 'ext'
        ? '当前时段尚未捕获外部导入访客（老客户直访已自动隐藏，可点顶部切换「全站总览」查看老客）。'
        : '实时访客探针刚启动，等待首批访客进站后自动展示。'));
    } else {
      ccList.slice(0, 8).forEach((c) => {
        const row = el('div', 'bar-row' + (fltCc === c.cc ? ' on' : ''));
        const pct = view.summary.total ? Math.round((c.n / view.summary.total) * 100) : 0;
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

    const ccSel = $('flt-cc');
    const prevCc = fltCc;
    ccSel.replaceChildren(new Option('全部国家/地区', ''));
    ccList.forEach((c) => ccSel.append(new Option(`${ccLabel(c.cc)} (${c.n})`, c.cc)));
    ccSel.value = prevCc;

    // 来源平台胶囊
    const srcHost = $('src-chips');
    srcHost.replaceChildren();
    const srcList = view.sources || [];
    if (fltSrc && !srcList.some((s) => s.src === fltSrc)) fltSrc = '';
    if (!srcList.length) {
      srcHost.append(el('div', 'empty', '暂无外部来源平台记录。'));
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
      if (fltCat === 'ai' && r.cat !== 'ai') return false;
      if (fltCat === 'search' && r.cat !== 'search') return false;
      if (fltCat === 'guide' && r.cat !== 'guide') return false;
      if (fltCat === 'social' && !['social', 'campaign', 'referral'].includes(r.cat)) return false;
      if (fltCat === 'wallet' && !r.w) return false;
      if (kw) {
        const hay = `${r.ip} ${ccLabel(r.cc)} ${r.rg} ${r.ct} ${r.isp} ${r.src} ${r.kw} ${r.entry} ${r.last} ${r.dev}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
    const dirCnt = res.live.directFilteredCnt || 0;
    $('visits-cnt').textContent = viewMode === 'ext'
      ? `外部新客 ${fmt(filtered.length)} / ${fmt(sessions.length)}（已过滤 ${fmt(dirCnt)} 老客直访）`
      : `全站显示 ${fmt(filtered.length)} / ${fmt(sessions.length)} 条会话`;

    const rows = filtered.map((r) => {
      const tm = fmtBJTime(r.t);
      const tdTime = el('div');
      tdTime.append(el('span', 'cell-main mono', tm.main), el('span', 'cell-sub', tm.sub));

      const tdIp = el('div');
      const ipLine = el('div');
      ipLine.style.display = 'flex'; ipLine.style.alignItems = 'center'; ipLine.style.gap = '5px'; ipLine.style.flexWrap = 'wrap';
      ipLine.append(el('span', 'cell-main mono', maskIp(r.ip, fltMask)));
      if (r.isp) ipLine.append(el('span', 'tag ' + (r.dc ? 'dc' : 'real'), r.dc ? 'VPN/机房' : '真人网'));
      tdIp.append(ipLine, el('span', 'cell-sub', [r.isp || '未知网络', r.dev || ''].filter(Boolean).join(' · ')));

      const tdGeo = el('div');
      const place = [r.rg, r.ct].filter(Boolean).join(' ');
      tdGeo.append(el('span', 'cell-main', ccLabel(r.cc)), el('span', 'cell-sub', place || (r.lang ? '语言 ' + r.lang : '—')));

      const tdSrc = el('div');
      const srcLine = el('div');
      srcLine.style.display = 'flex'; srcLine.style.alignItems = 'center'; srcLine.style.gap = '4px'; srcLine.style.flexWrap = 'wrap';
      srcLine.append(el('span', 'tag ' + catTagClass(r.cat), r.src || '直接访问'));
      if (r.isNew) srcLine.append(el('span', 'tag new', '✨ 纯新客'));
      else if (r.ft) srcLine.append(el('span', 'tag guide', '🔁 外部回访'));
      else if (r.cat === 'direct') srcLine.append(el('span', 'tag direct', '老客直访'));
      tdSrc.append(srcLine);
      if (r.ref && r.cat !== 'direct') {
        try { tdSrc.append(el('span', 'cell-sub', new URL(r.ref).hostname)); } catch (_) {}
      }

      const tdKw = el('div');
      const [ktLb, ktCls] = kwTypeBadge(r.kt);
      tdKw.append(el('span', 'cell-main', r.kw || '—'), el('span', 'tag ' + ktCls, ktLb));

      const tdPg = el('div');
      const trail = r.last && r.last !== r.entry ? `${r.entry} → ${r.last}` : (r.entry || '/');
      const pgMeta = el('div');
      pgMeta.style.display = 'flex'; pgMeta.style.alignItems = 'center'; pgMeta.style.gap = '5px'; pgMeta.style.marginTop = '2px';
      pgMeta.append(el('span', 'cell-sub', `${r.pv || 1} 页` + (r.sc ? ` · 滚屏 ${r.sc}%` : '')));
      if (r.w) pgMeta.append(el('span', 'tag wal', '🔗 已连钱包'));
      tdPg.append(el('span', 'cell-main mono', trail), pgMeta);

      const tdDw = el('span', 'dw ' + dwellClass(r.dwell), fmtDwell(r.dwell));
      return [tdTime, tdIp, tdGeo, tdSrc, tdKw, tdPg, tdDw];
    });

    buildTable(
      $('visit-tbl'),
      [
        { lb: '访问时间（北京）' },
        { lb: '访客 IP · 运营商 · 设备' },
        { lb: '国家 / 省市' },
        { lb: '外部来源 · 新老客' },
        { lb: 'AI/搜索识别关键词' },
        { lb: '落地页 → 浏览轨迹' },
        { lb: '停留时长', num: true },
      ],
      rows,
      sessions.length
        ? '没有符合当前筛选条件的访客记录，可点「重置」查看全部。'
        : (viewMode === 'ext'
          ? `当前已自动过滤 ${fmt(dirCnt)} 条老客户直接访问，暂未捕获到新的外部导入访客。用 https://ailgns.dev/?from=doubao&kw=AiLGNS怎么买 或任意 /reference/ 指南进站测试 15 秒后刷新即可看到完整外部新客画像！`
          : '实时访客探针刚启动，等待访客进入主站后点右上角「刷新」即可查看。')
    );
  }

  // ---------- 模块 3：外部客停留质量 + 400 条客户高频提问 vs AI 蓝海缺口 ----------
  function renderDwellAndChat(res) {
    const view = curLive(res);
    const S = view.summary;
    const bins = view.dwellBins || [];
    $('dwell-badge').textContent = S.total ? `平均 ${fmtDwell(S.avgDwell)} · 中位 ${fmtDwell(S.medDwell)}` : '等待外部客';

    const host = $('dwell-bins');
    host.replaceChildren();
    const maxB = Math.max(1, ...bins.map((b) => b.n));
    bins.forEach((b) => {
      const pct = S.total ? Math.round((b.n / S.total) * 100) : 0;
      const row = el('div', 'bin-row');
      row.append(el('b', '', b.label));
      const bar = el('div', 'bin-bar');
      const fill = el('i', b.key);
      fill.style.width = (b.n ? Math.max(4, Math.round((b.n / maxB) * 100)) : 0) + '%';
      bar.append(fill);
      row.append(bar, el('span', 'bin-val', `${fmt(b.n)} (${pct}%)`));
      host.append(row);
    });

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
        ? `📎 香港快照 AI 引荐翻页间隔参考：共 ${fmt(tot)} 次跨页跳转（1–10秒 ${sums[0]} · 11–60秒 ${sums[1]} · 1–5分钟 ${sums[2]} · 5–30分钟 ${sums[3]}）。`
        : '';
    } else {
      $('hk-timing-note').textContent = '';
    }

    buildTable(
      $('page-tbl'),
      [
        { lb: '外部落地页' },
        { lb: '访客', num: true },
        { lb: '均停', num: true },
        { lb: '秒退率', num: true },
        { lb: '留存评级' },
      ],
      (view.pages || []).map((p) => {
        const grade = p.avgDwell >= 60 && p.bounceRate < 35
          ? el('span', 'tag ai', '🌟 高留存')
          : p.bounceRate >= 50 || p.avgDwell < 12
          ? el('span', 'tag dc', '⚠️ 需优化')
          : el('span', 'tag search', '✅ 良好');
        const pgBox = el('div');
        pgBox.append(el('span', 'cell-main mono', p.page));
        if (p.w) pgBox.append(el('span', 'cell-sub', `连钱包 ${p.w} · 深度阅读 ${p.deepRate}%`));
        return [pgBox, fmt(p.n), el('span', 'dw ' + dwellClass(p.avgDwell), fmtDwell(p.avgDwell)), p.bounceRate + '%', grade];
      }),
      viewMode === 'ext'
        ? '暂无外部新客落地页数据（已屏蔽老客直访）。'
        : '实时页面留存数据采集中。'
    );

    // 右表：站内 400 条高频需求 vs AI 搜索覆盖（标出蓝海必抢词）
    const chat = res.chatInsights || { total: 0, humanCnt: 0, topics: [] };
    const aiTopics = (res.aiSearch && res.aiSearch.topics) || [];
    const aiText = aiTopics.filter((x) => x.totalFetch > 0).map((x) => x.topic + ' ' + x.samplePath).join(' ').toLowerCase();
    $('chat-cnt').textContent = `${fmt(chat.total)} 条真实提问 · 转人工 ${fmt(chat.humanCnt)}`;

    buildTable(
      $('chat-tbl'),
      [
        { lb: '客户高频搜索 / 咨询意图（含原话）' },
        { lb: 'AI 覆盖状态' },
        { lb: '提问', num: true },
        { lb: '人工', num: true },
      ],
      (chat.topics || []).map((t) => {
        const box = el('div');
        box.append(el('span', 'cell-main', t.label));
        if (t.samples && t.samples.length) {
          const sl = el('div', 'sample-list');
          t.samples.forEach((q) => sl.append(el('span', 'sample-q', '“' + q + '”')));
          box.append(sl);
        }
        const slugHint = String(t.page || '').split('/').filter(Boolean).pop() || '';
        const covered = slugHint && aiText.includes(slugHint.toLowerCase());
        const covTag = t.id === 'other'
          ? el('span', 'tag direct', '长尾词')
          : covered
          ? el('span', 'tag ai', '✅ AI 已收录')
          : el('span', 'tag social', '🎯 蓝海必抢');
        const hCell = t.human > 0 ? el('span', 'tag ' + (t.human >= 3 ? 'dc' : 'direct'), fmt(t.human)) : el('span', 'cell-sub', '0');
        return [box, covTag, fmt(t.n), hCell];
      }),
      '暂无站内客户提问记录。'
    );
  }

  // ---------- 模块 4：智能待优化建议 ----------
  function renderAdvice(res) {
    const list = res.advice || [];
    $('adv-cnt').textContent = `${list.length} 条可落地建议`;
    const host = $('adv-grid');
    host.replaceChildren();
    if (!list.length) {
      host.append(el('div', 'empty', '当前外部获客与 AI 收录指标均表现健康！'));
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

  // ---------- 模块 5：AI 平台爬虫收录与趋势 ----------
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
    const list = [
      '「仅看外部导入流量（默认）」会自动过滤老客户直接打开网址/书签/钱包历史记录的 Direct 访问，只分析 AI 平台、搜索引擎、站内 AEO 指南进站、社媒外链 (?from=) 以及 14 天内由外部渠道拉来的回访新客。',
      '「AI 实时查页」对应 ChatGPT-User / Claude-User / Perplexity-User 等由外部真人此刻提问触发的即时取页，最直接反映外部用户正在向 AI 问什么问题。',
      ...((res.snapshot && res.snapshot.notes) || []),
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
    renderModeBar(res);
    renderKpis(res);
    renderAiSearch(res);
    renderStories(res);
    renderVisits(res);
    renderDwellAndChat(res);
    renderAdvice(res);
    renderBots(res);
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
    const isDash = !$('dash').hidden;
    if (isDash) $('progress').textContent = '正在刷新实时数据…';
    else $('message').textContent = '正在验证口令并加载外部获客数据…';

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
  $('refresh').onclick = () => { if (activeKey) load(activeKey, $('from').value, $('to').value); };
  $('logout').onclick = () => lock('已退出站长报表。');

  // 外部导入模式 vs 全站总览切换
  ['mode-ext', 'mode-all'].forEach((id) => {
    $(id).onclick = () => {
      const m = $(id).dataset.mode;
      if (m === viewMode || !payload) return;
      viewMode = m;
      fltSrc = fltCc = fltCat = '';
      $('flt-cat').value = ''; $('flt-cc').value = '';
      renderModeBar(payload);
      renderKpis(payload);
      renderVisits(payload);
      renderDwellAndChat(payload);
    };
  });

  // 逐人档案筛选胶囊 & 搜索
  document.querySelectorAll('#story-tabs .ptab').forEach((bt) => {
    bt.onclick = () => {
      storyFilter = bt.dataset.sf || 'quality';
      document.querySelectorAll('#story-tabs .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      if (payload) renderStories(payload);
    };
  });
  $('st-q').oninput = () => { storyQ = $('st-q').value; if (payload) renderStories(payload); };

  // AI 搜索漏斗筛选胶囊
  document.querySelectorAll('#ai-tabs .ptab').forEach((bt) => {
    bt.onclick = () => {
      aiFilter = bt.dataset.af || '';
      document.querySelectorAll('#ai-tabs .ptab').forEach((x) => x.classList.toggle('on', x === bt));
      if (payload) renderAiSearch(payload);
    };
  });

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
  $('flt-mask').onchange = () => { fltMask = $('flt-mask').checked; if (payload) { renderStories(payload); renderVisits(payload); } };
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
