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
  };
  const ccLabel = (cc) => {
    if (!cc || cc === '未知') return '未知地区';
    const c = String(cc).toUpperCase();
    const hit = CC_INFO[c];
    return hit ? `${hit[0]} ${hit[1]}` : c;
  };
  const fmtDwell = (sec) => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s === 0) return '< 1秒';
    if (s < 60) return s + '秒';
    const m = Math.floor(s / 60), r = s % 60;
    return r ? `${m}分${r}秒` : `${m}分钟`;
  };
  const maskIp = (ip, masked) => {
    if (!ip) return '—';
    if (!masked) return ip;
    if (ip.includes(':')) return ip.split(':').slice(0, 3).join(':') + '::*';
    return ip.replace(/\.\d+\.\d+$/, '.*.*');
  };
  const fmtBJTime = (ms) => {
    if (!ms) return { main: '—', sub: '' };
    const d = new Date(ms + 8 * 3600e3);
    const iso = d.toISOString();
    const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    const rel = diff < 60 ? '刚刚'
      : diff < 3600 ? Math.floor(diff / 60) + ' 分钟前'
      : diff < 86400 ? Math.floor(diff / 3600) + ' 小时前'
      : Math.floor(diff / 86400) + ' 天前';
    return { main: iso.slice(5, 10) + ' ' + iso.slice(11, 19), sub: rel };
  };
  const bjDayOffset = (daysAgo) => new Date(Date.now() + (8 - 24 * daysAgo) * 3600e3).toISOString().slice(0, 10);

  function buildTable(host, cols, rows, emptyMsg) {
    host.replaceChildren();
    if (!rows.length) {
      host.append(el('div', 'empty', emptyMsg || '当前条件下暂无记录。'));
      return;
    }
    const tbl = document.createElement('table');
    const trH = tbl.createTHead().insertRow();
    cols.forEach((c) => {
      const th = el('th', (c.num ? 'num ' : '') + (c.sticky ? 'sticky-col' : ''), c.lb);
      trH.append(th);
    });
    const tb = tbl.createTBody();
    rows.forEach((r) => {
      const tr = tb.insertRow();
      const cells = Array.isArray(r) ? r : r.cells;
      if (!Array.isArray(r) && r.cls) tr.className = r.cls;
      if (!Array.isArray(r) && r.onClick) tr.addEventListener('click', r.onClick);
      cells.forEach((cell, i) => {
        const td = tr.insertCell();
        const col = cols[i] || {};
        td.className = (col.num ? 'num ' : '') + (col.sticky ? 'sticky-col' : '');
        if (cell instanceof Node) td.append(cell);
        else td.textContent = cell == null ? '—' : String(cell);
      });
    });
    host.append(tbl);
  }

  function renderRankList(host, items, fillCls, emptyMsg) {
    host.replaceChildren();
    if (!items.length) {
      host.append(el('div', 'empty', emptyMsg || '当前窗口暂无记录。'));
      return;
    }
    const maxV = Math.max(1, ...items.map((x) => Number(x.val) || 0));
    items.forEach((item) => {
      const row = el('div', 'rank-row');
      const name = el('div', 'rank-name', item.label);
      name.title = item.label;
      const track = el('div', 'rank-track');
      const fill = el('div', 'rank-fill ' + (item.fillCls || fillCls || ''));
      fill.style.width = Math.max(3, Math.round(((Number(item.val) || 0) / maxV) * 100)) + '%';
      track.append(fill);
      const num = el('div', 'rank-num');
      num.append(el('b', '', item.primary), document.createTextNode(item.secondary ? ' · ' + item.secondary : ''));
      row.append(name, track, num);
      host.append(row);
    });
  }

  // 全局状态
  let activeKey = '', pending = null, payload = null, clearGsc = null;
  let activeSite = 'all', activeView = 'traffic';
  let chTab = 'ai', intentTab = 'clicks';
  let kwPool = 'poolD', kwQ = '', kwSiteFlt = '';
  let healthTab = 'bots';
  let vfTab = 'videos';
  let labTab = 'shipped';
  let visitMode = 'ext', storyFilter = 'quality', storyQ = '';
  let fltCc = '', fltCat = '', fltQ = '', fltMask = false, utmFrom = 'debox';

  const isLocalPreview = (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
  const allowedOrigin = (location.origin === 'https://ailgns.dev' || isLocalPreview) && window.self === window.top;
  if (!allowedOrigin) {
    $('message').className = 'msg bad';
    $('message').textContent = '请在 https://ailgns.dev/admin/ai-report/ 单独打开本报表。';
    return;
  }

  // 主题切换（浅紫白 Porcelain 默认 / 夜间切换）
  function applyTheme(night) {
    document.documentElement.classList.toggle('night', !!night);
    $('theme-btn').textContent = night ? '浅色' : '夜间';
    try { localStorage.setItem('airpt_theme', night ? 'night' : 'light'); } catch (_) {}
  }
  try {
    if (localStorage.getItem('airpt_theme') === 'night') applyTheme(true);
  } catch (_) {}
  $('theme-btn').addEventListener('click', () => {
    applyTheme(!document.documentElement.classList.contains('night'));
  });

  const savedKey = () => {
    try { return (localStorage.getItem('fbKey') || '').trim(); } catch (_) { return ''; }
  };

  function lock(msg = '', bad = false) {
    if (pending) pending.abort();
    pending = null;
    activeKey = '';
    payload = null;
    if (clearGsc) { clearGsc(); clearGsc = null; }
    $('key').value = '';
    $('dash').hidden = true;
    $('live-pill').hidden = true;
    $('refresh').hidden = true;
    $('logout').hidden = true;
    $('login').hidden = false;
    $('saved').hidden = !savedKey();
    $('saved').disabled = $('key').disabled = $('open').disabled = false;
    $('message').className = 'msg' + (bad ? ' bad' : '');
    $('message').textContent = msg;
  }

  function getCc() {
    return (payload && payload.commandCenter) || null;
  }

  function getSiteData() {
    const cc = getCc();
    if (!cc || !cc.sites) return null;
    return cc.sites[activeSite] || cc.sites.all;
  }

  // ---------- Hero 5 联白瓷玻璃仪表带 + 单行安静诊断 ----------
  function renderHeroAndDiag() {
    const cc = getCc();
    const sd = getSiteData();
    if (!cc || !sd) return;
    const k = sd.kpi || {};
    const ds = cc.dataStatus || {};

    const strip = $('kpi-strip');
    strip.className = 'kpi-strip' + (activeView === 'traffic' ? '' : ' compact');
    strip.replaceChildren();

    const aiExtShare = k.extUniqueIps ? Math.round((k.aiUniqueIps / k.extUniqueIps) * 1000) / 10 : 0;
    const cells = [
      {
        primary: true,
        lb: 'AI 真实独立 IP',
        pill: k.extUniqueIps ? `占外部 IP ${aiExtShare}%` : `${fmt(k.aiSessions)} 会话`,
        pillCls: 'pri',
        val: fmt(k.aiUniqueIps),
        sub: activeView === 'traffic'
          ? `AI ${fmt(k.aiSessions)} 会话（占全站 ${fmt(k.totalSessions)} 的 ${k.aiSharePct}% · 外部 ${fmt(k.extUniqueIps)} IP）`
          : `${fmt(k.aiSessions)} 会话 · 占全站 ${k.aiSharePct}%`,
      },
      {
        lb: 'SEO 自然流量',
        pill: k.seoAvgPos ? `均排 #${k.seoAvgPos}` : (ds.gscConnected ? 'GSC 已同步' : '自然进站'),
        pillCls: k.seoClicks > 0 ? 'ok' : '',
        val: k.seoClicks > 0 ? fmt(k.seoClicks) : fmt(k.seoUniqueIps),
        sub: k.seoImpressions > 0
          ? `曝光 ${fmt(k.seoImpressions)} · CTR ${k.seoCtr}% · ${fmt(k.seoUniqueIps)} IP`
          : `搜索 ${fmt(k.seoSessions)} 会话 · ${fmt(k.seoUniqueIps)} IP`,
      },
      {
        lb: 'AI 实时查页',
        pill: `${fmt(k.aiCrawlTotal + k.seoCrawlTotal)} 总爬`,
        pillCls: k.aiUserFetches > 0 ? 'ok' : '',
        val: fmt(k.aiUserFetches),
        sub: `AI 爬虫 ${fmt(k.aiCrawlTotal)} · 引擎 ${fmt(k.seoCrawlTotal)}`,
      },
      {
        lb: activeSite === 'ailgns' || activeSite === 'all' ? '钱包与回流' : '导流主站点击',
        pill: activeSite === 'ailgns' || activeSite === 'all' ? `成交 ${fmt(k.convCnt)} 笔` : `均停 ${fmtDwell(k.avgDwell)}`,
        pillCls: k.outboundOrWallet > 0 ? 'ok' : 'gold',
        val: fmt(k.outboundOrWallet),
        sub: activeSite === 'ailgns' || activeSite === 'all'
          ? `均停 ${fmtDwell(k.avgDwell)} · 秒退 ${k.bounceRate || 0}%`
          : `跳转 ailgns.dev · 占比 ${k.totalSessions ? Math.round((k.outboundOrWallet / k.totalSessions) * 100) : 0}%`,
      },
      {
        lb: 'AI 引用率',
        pill: (cc.aiSov && cc.aiSov.promptsCount) ? `测 ${cc.aiSov.promptsCount} 题` : '待首跑',
        pillCls: k.aiSovPct >= 40 ? 'ok' : 'gold',
        val: (cc.aiSov && cc.aiSov.promptsCount) ? `${k.aiSovPct}%` : '—',
        subPrefix: (cc.aiSov && cc.aiSov.promptsCount) ? '去重命中 · ' : 'Agent 1 每日实测主流 AI 引用',
        subTime: (cc.aiSov && cc.aiSov.promptsCount) ? (cc.aiSov.probedAt || '').slice(5, 16) : '',
      },
    ];

    cells.forEach((c) => {
      const box = el('article', 'kpi-cell' + (c.primary ? ' primary' : ''));
      const lb = el('div', 'kpi-lb');
      lb.append(el('span', '', c.lb), el('span', 'kpi-pill ' + (c.pillCls || ''), c.pill));
      const valRow = el('div', 'kpi-val-row');
      valRow.append(el('div', 'kpi-val', c.val));
      const subEl = el('div', 'kpi-sub');
      if (c.subTime) {
        subEl.append(document.createTextNode(c.subPrefix || ''), el('time', '', c.subTime));
      } else {
        subEl.textContent = c.sub || c.subPrefix || '';
      }
      const mobPill = el('span', 'kpi-pill kpi-pill-mob ' + (c.pillCls || ''), c.pill);
      if (c.primary) {
        box.append(lb, valRow, subEl);
      } else {
        box.append(lb, valRow, mobPill, subEl);
      }
      strip.append(box);
    });

    // 单行安静诊断提示条
    const kr = cc.keywordRadar && cc.keywordRadar.summary ? cc.keywordRadar.summary : {};
    const bn = (payload.growth && payload.growth.bottleneck) || {};
    const totalErr = (sd.bots && ((sd.bots.err4xx || 0) + (sd.bots.err5xx || 0))) || 0;
    const dot = $('diag-dot');
    const txt = $('diag-txt');
    txt.replaceChildren();

    if (totalErr > 0) {
      dot.className = 'diag-dot bad';
      txt.append(el('b', '', '抓取异常提醒：'), document.createTextNode(`${sd.domain} 存在 ${fmt(totalErr)} 次 4xx/5xx 爬虫拦截，请先切到「健康」排查放行。`));
    } else if ((kr.poolBCount || 0) > 0) {
      dot.className = 'diag-dot warn';
      txt.append(el('b', '', '最高 ROI 机会：'), document.createTextNode(`发现 ${fmt(kr.poolBCount)} 个排名 4–20 冲刺词与 ${fmt(kr.uncoveredPotentialCount || kr.poolDCount)} 个未覆盖蓝海词，Agent 3 已排期自动优化。`));
    } else if (bn.headline) {
      dot.className = 'diag-dot ' + (bn.status === 'ok' ? '' : 'warn');
      txt.append(el('b', '', '当前焦点：'), document.createTextNode(bn.headline));
    } else {
      dot.className = 'diag-dot';
      txt.append(el('b', '', '三站增长闭环运行中：'), document.createTextNode(`当前已追踪 ${fmt(kr.totalTracked || 0)} 个词，其中 ${fmt(kr.uncoveredPotentialCount || kr.poolDCount || 0)} 个潜力蓝海词待自动攻占。`));
    }

    const satChip = $('st-sat');
    if (ds.pulseLive && ds.wikiLive) {
      satChip.className = 'status-chip on';
      satChip.textContent = '三站遥测在线';
    } else if (ds.pulseLive || ds.wikiLive) {
      satChip.className = 'status-chip wait';
      satChip.textContent = '双站同步中';
    } else {
      satChip.className = 'status-chip wait';
      satChip.textContent = '双站待首次汇总';
    }

    const gscChip = $('st-gsc');
    if (ds.gscConnected && ds.bingConnected) {
      gscChip.className = 'status-chip on';
      gscChip.textContent = 'GSC + Bing 已直连';
    } else if (ds.gscConnected || ds.bingConnected) {
      gscChip.className = 'status-chip on';
      gscChip.textContent = ds.gscConnected ? 'GSC 已直连' : 'Bing 已直连';
    } else {
      gscChip.className = 'status-chip wait';
      gscChip.textContent = 'GSC / Bing 待授权';
    }
  }

  // ---------- 视图 1：AI 与 SEO 流量 · 三站漏斗 ----------
  function renderTrafficView() {
    const cc = getCc();
    const sd = getSiteData();
    if (!cc || !sd) return;

    // 三站漏斗对比矩阵（自动标出转化率最低的断点单元格）
    const funnelList = cc.funnelComparison || [];
    let worstId = '', worstRatio = Infinity;
    funnelList.forEach((s) => {
      if ((s.crawlsAndImpr || 0) >= 20) {
        const r = ((s.aiUniqueIps || 0) + (s.seoUniqueIps || 0)) / Math.max(1, s.crawlsAndImpr);
        if (r < worstRatio) { worstRatio = r; worstId = s.id; }
      }
    });
    const rows = funnelList.map((s) => {
      const nameCell = el('div');
      nameCell.append(el('span', 'cell-main', s.domain), el('span', 'cell-sub', s.name));
      const isWorst = s.id === worstId && funnelList.length > 1;
      const ipNode = isWorst
        ? el('span', 'drop-hi', `${fmt(s.aiUniqueIps)} AI / ${fmt(s.seoUniqueIps)} SEO`)
        : `${fmt(s.aiUniqueIps)} AI / ${fmt(s.seoUniqueIps)} SEO`;
      return {
        cls: 'site-row' + (activeSite === s.id ? ' active' : ''),
        onClick: () => setSite(s.id),
        cells: [
          nameCell,
          fmt(s.crawlsAndImpr),
          fmt(s.aiFetches),
          ipNode,
          fmtDwell(s.avgDwell),
          s.id === 'ailgns' ? `${fmt(s.outboundOrWallet)} 钱包 / ${fmt(s.convCnt)} 成交` : `${fmt(s.outboundOrWallet)} 回流主站`,
          s.aiSovPct ? `${s.aiSovPct}%` : '—',
        ],
      };
    });
    buildTable($('matrix-tbl'), [
      { lb: '站点（点行切换）', sticky: true },
      { lb: '爬虫抓取 + 曝光', num: true },
      { lb: 'AI 实时查页', num: true },
      { lb: 'AI / SEO 独立 IP', num: true },
      { lb: '平均停留', num: true },
      { lb: '回流 / 成交', num: true },
      { lb: 'AI 引用 SOV', num: true },
    ], rows, '暂无三站对比数据。');

    // 左侧 7 栏：AI 引擎 / SEO 引擎 / 国家地区
    const chItems = [];
    if (chTab === 'ai') {
      (sd.byAiEngine || []).slice(0, 10).forEach((x) => {
        chItems.push({
          label: x.src,
          val: x.ips || x.n,
          primary: `${fmt(x.ips || 0)} IP`,
          secondary: `${fmt(x.n)} 会话`,
        });
      });
      $('ch-badge').textContent = `${fmt(sd.kpi.aiUniqueIps)} AI 独立 IP`;
    } else if (chTab === 'seo') {
      (sd.bySeoEngine || []).slice(0, 10).forEach((x) => {
        chItems.push({
          label: x.src,
          val: x.ips || x.n,
          primary: `${fmt(x.ips || 0)} IP`,
          secondary: `${fmt(x.n)} 会话`,
          fillCls: 'green',
        });
      });
      $('ch-badge').textContent = `${fmt(sd.kpi.seoUniqueIps)} SEO 独立 IP`;
    } else {
      (sd.byCountry || []).slice(0, 10).forEach((x) => {
        chItems.push({
          label: ccLabel(x.cc),
          val: x.ips || x.n,
          primary: `${fmt(x.ips || 0)} IP`,
          secondary: `${fmt(x.n)} 会话`,
          fillCls: 'gold',
        });
      });
      $('ch-badge').textContent = `覆盖 ${(sd.byCountry || []).length} 个地区`;
    }
    renderRankList($('ch-bars'), chItems, '', chTab === 'ai' ? '当前窗口暂无 AI 平台点击记录。' : '当前窗口暂无该渠道记录。');

    // 右侧 5 栏：业务意图点击 / 热门落地页
    const intentItems = [];
    if (intentTab === 'clicks' && (activeSite === 'all' || activeSite === 'ailgns')) {
      const list = (payload.aiBreakdown && payload.aiBreakdown.interestClicks && payload.aiBreakdown.interestClicks.length)
        ? payload.aiBreakdown.interestClicks
        : ((payload.live && payload.live.ext && payload.live.ext.interestClicks) || []);
      list.slice(0, 8).forEach((x) => {
        intentItems.push({
          label: x.label.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, ''),
          val: x.n,
          primary: `${fmt(x.n)} 次`,
          secondary: `${x.pct || 0}%`,
          fillCls: x.kind === 'action' ? 'green' : '',
        });
      });
      $('intent-badge').textContent = '主站外部新客意图';
    } else {
      (sd.topPages || []).slice(0, 8).forEach((p) => {
        intentItems.push({
          label: p.path,
          val: p.n,
          primary: `${fmt(p.n)} 次`,
          secondary: p.avgDwell ? fmtDwell(p.avgDwell) : '',
          fillCls: 'green',
        });
      });
      $('intent-badge').textContent = `${sd.domain} 热门入口`;
    }
    renderRankList($('intent-bars'), intentItems, '', '当前窗口暂无点击或落地页明细。');
  }

  // ---------- 视图 2：关键词四池作战室 · AI 引用率 SOV ----------
  function renderKeywordsView() {
    const cc = getCc();
    if (!cc) return;
    const kr = cc.keywordRadar || { summary: {}, poolA: [], poolB: [], poolC: [], poolD: [] };
    const s = kr.summary || {};

    const kpiHost = $('kw-kpis');
    kpiHost.replaceChildren();
    const cards = [
      { lb: '已追踪总词数', num: fmt(s.totalTracked || 0), cls: '', sub: 'GSC + Bing + 4语联想 + 客服', pool: 'poolA' },
      { lb: '排名 4–20 冲刺词', num: fmt(s.poolBCount || 0), cls: 'focus-gold', sub: '高曝光低点击 · 改写最快翻倍', pool: 'poolB' },
      { lb: 'AI 引用盲区词', num: fmt(s.poolCCount || 0), cls: '', sub: 'AI 未引用或答完零点击', pool: 'poolC' },
      { lb: '未覆盖潜力蓝海词', num: fmt(s.uncoveredPotentialCount || s.poolDCount || 0), cls: 'focus-pri', sub: `预估月曝光 +${fmt(s.estUpsideImpressions || 0)}`, pool: 'poolD' },
    ];
    cards.forEach((c) => {
      const box = el('article', 'kw-seg ' + c.cls + (kwPool === c.pool ? ' on' : ''));
      box.addEventListener('click', () => { kwPool = c.pool; renderKeywordsView(); });
      box.append(el('div', 'kw-seg-lb', c.lb), el('div', 'kw-seg-num', c.num), el('div', 'kw-seg-sub', c.sub));
      kpiHost.append(box);
    });

    $('kw-upside').textContent = `潜力词增量预估 +${fmt(s.estUpsideImpressions || 0)} 曝光/月`;
    renderKeywordTable();
    renderAiSov();
  }

  function syncPoolTabs() {
    document.querySelectorAll('#kw-pool-tabs .stab').forEach((b) => {
      b.classList.toggle('on', b.dataset.pool === kwPool);
    });
  }

  function renderKeywordTable() {
    const cc = getCc();
    if (!cc) return;
    const kr = cc.keywordRadar || {};
    const q = kwQ.trim().toLowerCase();
    const sf = kwSiteFlt || (activeSite === 'all' ? '' : (activeSite === 'ailgns' ? 'ailgns.dev' : (activeSite === 'anubispulse' ? 'anubispulse.com' : 'lgnswiki.org')));

    const matchRow = (r) => {
      const site = r.site || r.assignedSite || '';
      if (sf && site && site !== sf) return false;
      if (q) {
        const hay = `${r.kw || ''} ${site} ${r.lang || ''} ${r.intent || ''} ${r.action || ''} ${r.sample || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const siteBadge = (site) => {
      const cls = /anubispulse/.test(site) ? 'ok' : (/lgnswiki/.test(site) ? 'blue' : 'ai');
      return el('span', 'tag ' + cls, site || 'ailgns.dev');
    };

    if (kwPool === 'poolD') {
      const list = (kr.poolD || []).filter(matchRow);
      buildTable($('kw-tbl'), [
        { lb: '未覆盖潜力蓝海词' },
        { lb: '路由分配站点' },
        { lb: '语种' },
        { lb: '词源 / 需求分', num: true },
        { lb: '预估月曝光', num: true },
        { lb: '自动化状态' },
      ], list.map((r) => {
        const kwCell = el('div');
        kwCell.append(el('span', 'cell-main', r.kw));
        if (r.sample) kwCell.append(el('span', 'cell-sub', r.sample));
        return [
          kwCell,
          siteBadge(r.assignedSite || r.site),
          el('span', 'tag muted', (r.lang || 'zh').toUpperCase()),
          `${r.source || '全网联想'} · ${r.demandScore || 75}分`,
          fmt(r.estMonthly || 0),
          el('span', 'tag gold', r.status || '待 Agent 3 自动生产'),
        ];
      }), '暂无匹配的潜力蓝海词。');
    } else if (kwPool === 'poolB') {
      const list = (kr.poolB || []).filter(matchRow);
      buildTable($('kw-tbl'), [
        { lb: '排名 4–20 冲刺词' },
        { lb: '所属站点' },
        { lb: '当前排名', num: true },
        { lb: '曝光 / 点击', num: true },
        { lb: 'CTR', num: true },
        { lb: 'Agent 3 改写动作' },
      ], list.map((r) => {
        const kwCell = el('div');
        kwCell.append(el('span', 'cell-main', r.kw));
        if (r.page) kwCell.append(el('span', 'cell-sub mono', r.page));
        return [
          kwCell,
          siteBadge(r.site),
          `#${Number(r.pos || 0).toFixed(1)}`,
          `${fmt(r.impressions)} / ${fmt(r.clicks)}`,
          `${r.ctr || 0}%`,
          el('span', 'tag gold', r.action || '强化首屏直答与标题 CTR'),
        ];
      }), '接入 Google Search Console / Bing API 后将自动提取全部排名 4–20 高曝光冲刺词。');
    } else if (kwPool === 'poolC') {
      const list = (kr.poolC || []).filter(matchRow);
      buildTable($('kw-tbl'), [
        { lb: 'AI 引用盲区 / 高搜低点词' },
        { lb: '目标站点' },
        { lb: '涉及 AI 引擎' },
        { lb: 'AI 查页 / 进站', num: true },
        { lb: '引用现状' },
        { lb: '优化动作' },
      ], list.map((r) => [
        el('span', 'cell-main', r.kw),
        siteBadge(r.site || r.targetSite),
        r.engines || '主流 AI',
        `${fmt(r.aiFetches || r.crawls || 0)} / ${fmt(r.clicks || 0)}`,
        el('span', 'tag bad', r.citedBy || '未引用 / 零点击'),
        el('span', 'tag ai', r.action || '首屏加实时数据钩子 + 权威引用'),
      ]), '当前窗口暂无 AI 盲区告警词。');
    } else {
      const list = (kr.poolA || []).filter(matchRow);
      buildTable($('kw-tbl'), [
        { lb: '正在带客赢家词' },
        { lb: '所属站点' },
        { lb: '语种' },
        { lb: '点击 / AI 进站', num: true },
        { lb: '连钱包 / 排名', num: true },
        { lb: '放大策略' },
      ], list.map((r) => [
        el('span', 'cell-main', r.kw),
        siteBadge(r.site),
        el('span', 'tag muted', (r.lang || 'zh').toUpperCase()),
        `${fmt(r.clicks || r.aiVisits || 0)}`,
        r.pos ? `#${Number(r.pos).toFixed(1)}` : `${fmt(r.wallet || 0)} 钱包`,
        el('span', 'tag ok', r.action || '外发矩阵放大外链'),
      ]), '当前窗口暂无赢家词，静待自然搜索与 AI 点击积累。');
    }
  }

  function renderAiSov() {
    const cc = getCc();
    const sov = (cc && cc.aiSov) || { probedAt: '', promptsCount: 0, overallSovPct: 0, engines: [], details: [] };
    $('sov-badge').textContent = sov.promptsCount
      ? `总引用率 ${sov.overallSovPct || 0}% · 实测 ${sov.promptsCount} 题`
      : '等待 Agent 1 首次全网 AI 引用探针';

    const engHost = $('sov-engines');
    engHost.replaceChildren();
    const engines = (sov.engines && sov.engines.length) ? sov.engines : [
      { engine: 'DeepSeek', sovPct: 0, citedAny: 0, tested: 0 },
      { engine: 'Gemini', sovPct: 0, citedAny: 0, tested: 0 },
      { engine: 'ChatGPT', sovPct: 0, citedAny: 0, tested: 0 },
      { engine: 'Perplexity', sovPct: 0, citedAny: 0, tested: 0 },
    ];
    engines.forEach((e) => {
      const box = el('div', 'mini-card');
      const lb = el('div', 'mini-lb');
      lb.append(el('span', '', e.engine), el('span', 'kpi-pill ' + (e.sovPct >= 40 ? 'ok' : ''), e.tested ? `${e.citedAny}/${e.tested}` : '待测'));
      const num = el('div', 'mini-num ' + (e.sovPct >= 40 ? 'green' : 'pri'), e.tested ? `${e.sovPct}%` : '—');
      const track = el('div', 'rank-track');
      const fill = el('div', 'rank-fill ' + (e.sovPct >= 40 ? 'green' : ''));
      fill.style.width = `${Math.max(2, Math.min(100, Number(e.sovPct) || 0))}%`;
      track.append(fill);
      box.append(lb, num, track);
      engHost.append(box);
    });

    buildTable($('sov-tbl'), [
      { lb: '实测提问词（模拟真实用户）' },
      { lb: '语种' },
      { lb: '命中我方站点' },
      { lb: '未命中引擎（盲区）' },
      { lb: '后续自动动作' },
    ], (sov.details || []).slice(0, 30).map((d) => [
      el('span', 'cell-main', d.prompt),
      el('span', 'tag muted', (d.lang || 'zh').toUpperCase()),
      (d.citedSites && d.citedSites.length)
        ? el('span', 'tag ok', d.citedSites.join(' · '))
        : el('span', 'tag bad', '均未引用'),
      d.missedEngines && d.missedEngines.length ? d.missedEngines.join('、') : '全命中',
      el('span', 'tag ai', d.action || (d.citedSites && d.citedSites.length ? '巩固排名' : '已排入 Pool C 补写')),
    ]), '6-Agent 云端引擎首次巡检完成后，这里将显示 DeepSeek / Gemini 等主流 AI 的逐题引用实测。');
  }

  // ---------- 视图 3：三站收录与爬虫健康 ----------
  function renderHealthView() {
    const cc = getCc();
    const sd = getSiteData();
    if (!cc || !sd) return;
    const ih = cc.indexHealth || {};

    const cardHost = $('health-cards');
    cardHost.replaceChildren();
    ['ailgns', 'anubispulse', 'lgnswiki'].forEach((sid) => {
      const h = ih[sid] || {};
      const box = el('article', 'health-card');
      const top = el('div', 'hc-top');
      const errCnt = Number(h.errors || 0);
      top.append(
        el('span', 'hc-domain', h.domain || sid),
        el('span', 'tag ' + (errCnt > 0 ? 'bad' : 'ok'), errCnt > 0 ? `${errCnt} 次 4xx/5xx` : '0 拦截异常')
      );
      const grid = el('div', 'hc-grid');
      const kvs = [
        ['已发布四语页面', fmt(h.publishedPages || 0)],
        ['GSC / Bing 已收录', `${fmt(h.gscIndexed || 0)} / ${fmt(h.bingIndexed || 0)}`],
        ['边缘爬虫覆盖路径', fmt(h.botCrawledPaths || 0)],
        ['AI 实时替人取页', fmt(h.aiFetches || 0)],
      ];
      kvs.forEach(([k, v]) => {
        const kv = el('div', 'hc-kv');
        kv.append(el('span', '', k), el('b', '', v));
        grid.append(kv);
      });
      const foot = el('div', 'ag-foot');
      foot.append(
        el('span', 'tag muted', `IndexNow: ${h.indexNowStatus || '就绪'}`),
        el('span', 'tag ok', h.llmsFresh !== false ? 'llms.txt 实时同步' : '待刷新')
      );
      box.append(top, grid, foot);
      cardHost.append(box);
    });

    const bots = sd.bots || {};
    $('bot-summary-badge').textContent = `${sd.domain} · 爬虫总抓 ${fmt(bots.total || 0)} · AI 实时取页 ${fmt(bots.aiFetch || 0)}`;

    // 14 天趋势柱图
    const trendHost = $('bot-trend');
    trendHost.replaceChildren();
    const daily = (sd.daily || []).slice(-14);
    if (!daily.length) {
      trendHost.append(el('div', 'empty', '暂无趋势数据。'));
    } else {
      const maxBot = Math.max(1, ...daily.map((d) => d.bots || 0));
      const maxVis = Math.max(1, ...daily.map((d) => (d.ai || 0) + (d.seo || 0)));
      daily.forEach((d) => {
        const col = el('div', 'tr-col');
        const vis = (d.ai || 0) + (d.seo || 0);
        const bars = el('div', 'tr-bars');
        const b1 = el('div', 'tr-b bot');
        b1.style.height = Math.max(3, Math.round(((d.bots || 0) / maxBot) * 86)) + 'px';
        b1.title = `${d.day} 爬虫抓取 ${d.bots || 0}`;
        const b2 = el('div', 'tr-b vis');
        b2.style.height = Math.max(3, Math.round((vis / maxVis) * 86)) + 'px';
        b2.title = `${d.day} AI+SEO 访客 ${vis}`;
        bars.append(b1, b2);
        col.append(el('div', 'tr-n', `${d.bots || 0}/${vis}`), bars, el('div', 'tr-d', (d.day || '').slice(5)));
        trendHost.append(col);
      });
    }

    renderHealthTable();
  }

  function renderHealthTable() {
    const sd = getSiteData();
    if (!sd) return;
    const bots = sd.bots || {};

    if (healthTab === 'bots') {
      buildTable($('health-tbl'), [
        { lb: '爬虫 / AI 抓取引擎' },
        { lb: '类型' },
        { lb: '正常 2xx', num: true },
        { lb: '异常 4xx/5xx', num: true },
        { lb: '覆盖路径数', num: true },
      ], (bots.byBot || []).map((b) => {
        const catMap = { ai_fetch: ['AI 实时取页', 'ai'], ai_search: ['AI 搜索爬虫', 'blue'], ai_train: ['AI 训练爬虫', 'muted'], seo: ['搜索引擎蜘蛛', 'ok'] };
        const [lb, cls] = catMap[b.cat] || ['爬虫', 'muted'];
        return [
          el('span', 'cell-main', b.bot),
          el('span', 'tag ' + cls, lb),
          fmt(b.ok || 0),
          b.err ? el('span', 'tag bad', fmt(b.err)) : '0',
          fmt(b.paths || 0),
        ];
      }), '当前站点边缘中间件已就绪，等待首次爬虫来访记录。');
    } else if (healthTab === 'paths') {
      buildTable($('health-tbl'), [
        { lb: '被抓取页面路径' },
        { lb: '涉及爬虫引擎' },
        { lb: 'AI 实时取页', num: true },
        { lb: '总抓取次数', num: true },
      ], (bots.topCrawledPaths || []).map((p) => [
        el('span', 'mono', (p.site ? `[${p.site}] ` : '') + p.path),
        (p.bots || []).join(' · ') || '—',
        fmt(p.aiFetch || 0),
        fmt(p.total || 0),
      ]), '暂无路径抓取记录。');
    } else if (healthTab === 'fetches') {
      const list = bots.recentFetches || [];
      buildTable($('health-tbl'), [
        { lb: '时间 (BJ)' },
        { lb: 'AI 引擎' },
        { lb: '抓取页面' },
        { lb: '地区 / 状态', num: true },
      ], list.map((f) => {
        const tm = fmtBJTime(f.t);
        return [
          tm.main,
          el('span', 'tag ai', f.bot || 'AI-User'),
          el('span', 'mono', (f.site ? `[${f.site}] ` : '') + (f.path || '/')),
          `${ccLabel(f.cc)} · ${f.st || 200}`,
        ];
      }), '暂无实时 AI 用户取页记录。');
    } else {
      const unidx = (payload.indexedCoverage && payload.indexedCoverage.unindexedPriority) || [];
      buildTable($('health-tbl'), [
        { lb: '高价值未收录专题' },
        { lb: '页面路径' },
        { lb: '建议动作' },
      ], unidx.map((u) => [
        el('span', 'cell-main', u.topic),
        el('span', 'mono', u.path),
        el('span', 'tag gold', '由 Agent 5 推外链与 IndexNow'),
      ]), '主站优先专题均已被 AI 爬虫覆盖。');
    }
  }

  // ---------- Mac Mini 5-Agent 视频工厂效果反馈与 AI 优化 ----------
  function renderVideoFactory() {
    const cc = getCc();
    const vf = (cc && cc.videoFactory) || null;
    if (!vf || !$('vf-kpis')) return;

    const k = vf.kpi || {};
    $('vf-mode-tag').textContent = vf.connected
      ? `最近运行 ${(vf.lastRun || '').slice(5, 16)} · ¥0 成本`
      : '5-Agent 就绪 · 待首轮同步';
    if (vf.optimizerNote) {
      $('vf-sub').textContent = vf.optimizerNote;
    }

    const kpiHost = $('vf-kpis');
    kpiHost.replaceChildren();
    const vfCards = [
      { lb: '全自动已发成片', num: `${fmt(k.totalPublished || 0)} 条`, cls: 'focus-pri', sub: `已发 ${fmt(k.totalOkPosts || 0)} 个平台位 · 最近 ${vf.lastBatch || '—'}` },
      { lb: '7 日真实引流 (?from=mm_*)', num: fmt(k.clicks || 0), cls: k.clicks > 0 ? 'focus-gold' : '', sub: `${fmt(k.uniqueIps || 0)} 独立 IP · 均停 ${fmtDwell(k.avgDwell || 0)}` },
      { lb: '视频客连钱包 / 成交', num: `${fmt(k.walletCnt || 0)} / ${fmt(k.convCnt || 0)}`, cls: '', sub: k.clicks > 0 ? `连钱包率 ${k.walRatePct || 0}%` : '等待外部点击累积' },
      { lb: '生成成本 / 做一批删一批', num: '¥0', cls: '', sub: `累计释放缓存 ${(Number(k.totalFreedMb || 0)).toFixed(1)} MB` },
    ];
    vfCards.forEach((c) => {
      const box = el('article', 'kw-seg ' + c.cls);
      box.style.cursor = 'default';
      box.append(el('div', 'kw-seg-lb', c.lb), el('div', 'kw-seg-num', c.num), el('div', 'kw-seg-sub', c.sub));
      kpiHost.append(box);
    });

    const agHost = $('vf-agents');
    agHost.replaceChildren();
    (vf.agents || []).forEach((ag) => {
      const card = el('article', 'pipe-node');
      const top = el('div', 'pipe-hd');
      const isOk = ag.status === 'active' || ag.status === 'ok';
      top.append(el('span', 'pipe-step', ag.step || '01'), el('span', 'pipe-st' + (isOk ? '' : ' wait')));
      card.append(
        top,
        el('div', 'pipe-title', ag.name || ''),
        el('div', 'pipe-role', ag.role || ''),
        el('div', 'pipe-metric', ag.metric || '就绪')
      );
      agHost.append(card);
    });

    const hotHost = $('vf-hot-signals');
    hotHost.replaceChildren();
    (vf.hotSignals || []).slice(0, 4).forEach((h) => {
      hotHost.append(el('span', 'tag muted', `🔥 ${h.slice(0, 58)}${h.length > 58 ? '…' : ''}`));
    });

    const advHost = $('vf-advice');
    advHost.replaceChildren();
    (vf.advice || []).forEach((ad) => {
      const box = el('article', 'vf-advice-card');
      const hd = el('div', 'vf-advice-hd');
      const cls = ad.level === 'OK' ? 'ok' : (ad.level === 'P0' ? 'bad' : (ad.level === 'P1' ? 'gold' : 'ai'));
      hd.append(el('span', 'tag ' + cls, ad.tag || ad.level || 'AI 建议'));
      box.append(hd, el('div', 'vf-advice-title', ad.title || ''), el('div', 'vf-advice-act', ad.action || ''));
      advHost.append(box);
    });

    renderVideoFactoryTable();
  }

  function renderVideoFactoryTable() {
    const cc = getCc();
    const vf = (cc && cc.videoFactory) || null;
    if (!vf || !$('vf-tbl')) return;

    if (vfTab === 'videos') {
      buildTable($('vf-tbl'), [
        { lb: '序号 / 批次' },
        { lb: '语种 & 选题' },
        { lb: '视觉模板 / 女声' },
        { lb: '已发平台' },
        { lb: '真实引流 / 钱包', num: true },
        { lb: '缓存状态' },
      ], (vf.videos || []).slice(0, 30).map((v) => {
        const idBox = el('div');
        idBox.append(el('span', 'cell-main mono', `#${String(v.seq || 0).padStart(3, '0')}`), el('span', 'cell-sub mono', v.batch || ''));
        const topBox = el('div');
        topBox.append(el('span', 'cell-main', `[${(v.lang || '').toUpperCase()}] ${v.topicLabel || v.topic}`), el('span', 'cell-sub', v.hotEvent ? v.hotEvent.slice(0, 42) : (v.angleLabel || '')));
        const tplBox = el('div');
        tplBox.append(el('span', 'tag ai', v.templateLabel || v.template), el('span', 'cell-sub', v.voice || '女声'));
        const platTxt = (v.okPlatforms || []).length ? `${v.okPlatforms.length} 平台 (${v.okPlatforms.slice(0, 3).join(', ')})` : '—';
        return [
          idBox,
          topBox,
          tplBox,
          platTxt,
          `${fmt(v.clicks || 0)} 点击 / ${fmt(v.walletCnt || 0)} 钱包`,
          el('span', 'tag ' + (v.cleaned ? 'ok' : 'gold'), v.cleaned ? '已删缓存' : '待清理'),
        ];
      }), '等待 Mac Mini 5-Agent 视频工厂同步成片记录。');
    } else if (vfTab === 'topics') {
      buildTable($('vf-tbl'), [
        { lb: '业务选题' },
        { lb: '已发条数', num: true },
        { lb: '真实点击', num: true },
        { lb: '独立 IP', num: true },
        { lb: '均停 / 钱包', num: true },
        { lb: 'Agent 1 自动策略' },
      ], (vf.byTopic || []).map((r) => [
        el('span', 'cell-main', r.label),
        fmt(r.videos),
        fmt(r.clicks),
        fmt(r.uniqueIps),
        `${fmtDwell(r.avgDwell)} · ${fmt(r.walletCnt)} 钱包`,
        el('span', 'tag ' + (r.clicks > 0 ? 'ok' : 'muted'), r.clicks > 0 ? '80% 赢家加权池' : '20% 探索轮换'),
      ]), '暂无按选题统计数据。');
    } else if (vfTab === 'templates') {
      buildTable($('vf-tbl'), [
        { lb: '视觉模板风格' },
        { lb: '产出条数', num: true },
        { lb: '总点击 / 单片均值', num: true },
        { lb: '平均停留', num: true },
        { lb: '连钱包数', num: true },
      ], (vf.byTemplate || []).map((r) => [
        el('span', 'cell-main', r.label),
        fmt(r.videos),
        `${fmt(r.clicks)} (${r.perVideo}/条)`,
        fmtDwell(r.avgDwell),
        fmt(r.walletCnt),
      ]), '暂无视觉模板对比数据。');
    } else {
      buildTable($('vf-tbl'), [
        { lb: '分发平台 (?from=mm_*)' },
        { lb: '真实进站点击', num: true },
        { lb: '独立 IP', num: true },
        { lb: '平均停留', num: true },
        { lb: '连钱包 / 成交', num: true },
      ], (vf.byPlatform || []).map((r) => [
        el('span', 'cell-main', r.label),
        fmt(r.clicks),
        fmt(r.uniqueIps),
        fmtDwell(r.avgDwell),
        `${fmt(r.walletCnt)} / ${fmt(r.convCnt)}`,
      ]), '暂无平台点击归因（新发布视频已统一携带 ≤12 字符 ?from=mm_* 短标，产生外部点击后将实时显现）。');
    }
  }

  // ---------- 🧪 AI+加密自主造产品实验 · 6 大模型联席参谋报告 ----------
  function renderAiLab() {
    const cc = getCc();
    const lab = (cc && cc.aiLab) || null;
    if (!lab || !$('lab-kpis')) return;

    const k = lab.kpi || {};
    const tr = lab.treasury || {};
    $('lab-mode-tag').textContent = lab.connected
      ? `${lab.modelsOk || 0}/${lab.modelsTotal || 6} 大模型联席 · 均分 ${lab.avgScore || 0} · ${(lab.updatedAt || '').slice(5, 16)}`
      : '6 大模型联席待首轮同步';
    if (lab.consensusDirection) {
      $('lab-consensus').textContent = lab.consensusDirection;
    }

    const kpiHost = $('lab-kpis');
    kpiHost.replaceChildren();
    const cards = [
      { lb: '双站已上线 AI 微产品', num: `${fmt(k.shippedCount || 0)} 款`, cls: 'focus-pri', sub: `下轮候选池 ${fmt(k.backlogCount || 0)} 款 · 免审自动构建部署` },
      { lb: '6 大模型联席方案均分', num: lab.avgScore ? `${lab.avgScore} 分` : '—', cls: '', sub: `${lab.modelsOk || 0}/${lab.modelsTotal || 6} 旗舰模型已出独立报告` },
      { lb: '微产品引流 (?from=ap_/wk_)', num: fmt(k.clicks || 0), cls: k.clicks > 0 ? 'focus-gold' : '', sub: `${fmt(k.uniqueIps || 0)} 独立 IP · ${fmt(k.walletCnt || 0)} 钱包 · 均停 ${fmtDwell(k.avgDwell || 0)}` },
      { lb: '统一金库 0xedb9...1e6 余额', num: `${fmt(Math.round(tr.dai || 0))} DAI`, cls: '', sub: `Gas ${Number(tr.gasDai || 0).toFixed(1)} DAI · AiLGNS ${Number(tr.ailgns || 0).toFixed(2)}` },
    ];
    cards.forEach((c) => {
      const box = el('article', 'kw-seg ' + c.cls);
      box.style.cursor = 'default';
      box.append(el('div', 'kw-seg-lb', c.lb), el('div', 'kw-seg-num', c.num), el('div', 'kw-seg-sub', c.sub));
      kpiHost.append(box);
    });

    const vHost = $('lab-verdicts');
    vHost.replaceChildren();
    const verdicts = lab.verdicts || [];
    if (!verdicts.length) {
      vHost.append(el('div', 'empty', '6 大模型联席参谋报告同步后，每位旗舰模型的独立打分与战略纠偏建议将在此并排展示。'));
    } else {
      verdicts.forEach((v) => {
        const card = el('article', 'vf-advice-card');
        const hd = el('div', 'vf-advice-hd');
        const scCls = v.ok ? (Number(v.score) >= 75 ? 'ok' : 'gold') : 'bad';
        hd.append(
          el('span', 'cell-main', v.label || v.agent || 'Model'),
          el('span', 'tag ' + scCls, v.ok ? `${v.score || 0}分 · ${v.elapsedS || 0}s` : '超时/未回')
        );
        const roleEl = el('div', 'cell-sub', v.role || '');
        const pivEl = el('div', 'vf-advice-act', v.pivot || '—');
        card.append(hd, roleEl, pivEl);
        if (v.monetization) {
          card.append(el('div', 'cell-sub', `💰 变现建议：${String(v.monetization).slice(0, 110)}`));
        }
        vHost.append(card);
      });
    }

    renderAiLabTable();
  }

  function renderAiLabTable() {
    const cc = getCc();
    const lab = (cc && cc.aiLab) || null;
    if (!lab || !$('lab-tbl')) return;

    if (labTab === 'shipped') {
      buildTable($('lab-tbl'), [
        { lb: '已上线互动微产品' },
        { lb: '部署站点' },
        { lb: '联席推荐模型' },
        { lb: '归因标签 & 变现' },
        { lb: '真实引流 / 钱包', num: true },
      ], (lab.shippedProducts || []).map((p) => {
        const nameBox = el('div');
        const safeUrl = /^https?:\/\//i.test(String(p.url || '')) ? String(p.url) : '';
        if (safeUrl) {
          const a = el('a', 'cell-main', p.name || p.slug);
          a.href = safeUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          nameBox.append(a, el('span', 'cell-sub mono', safeUrl));
        } else {
          nameBox.append(el('span', 'cell-main', p.name || p.slug), el('span', 'cell-sub mono', p.slug || ''));
        }
        const sCls = /anubispulse/.test(p.site || '') ? 'ok' : 'blue';
        return [
          nameBox,
          el('span', 'tag ' + sCls, p.site || '—'),
          (p.sponsors || []).join(' + ') || '6-Model Council',
          `?from=${p.fromTag || '—'} · Pro ${p.proDai || 1} DAI → 0xedb9...1e6`,
          `${fmt(p.clicks || 0)} 点击 / ${fmt(p.walletCnt || 0)} 钱包`,
        ];
      }), '暂无已上线微产品记录。');
    } else if (labTab === 'backlog') {
      buildTable($('lab-tbl'), [
        { lb: '下轮 AI 待自动建造微产品' },
        { lb: '目标站点' },
        { lb: '提案大模型' },
        { lb: '病毒钩子与需求逻辑' },
      ], (lab.nextBacklog || []).map((b) => [
        el('span', 'cell-main', `${b.name} (${b.slug})`),
        el('span', 'tag ' + (/anubispulse/.test(b.site || '') ? 'ok' : 'blue'), b.site || 'anubispulse.com'),
        el('span', 'tag ai', b.proposedBy || 'Council'),
        b.hook || '—',
      ]), '候选池为空。');
    } else if (labTab === 'hotspots') {
      const rows = [
        ...(lab.aiHotspots || []).map((h) => ({ ...h, cat: '🤖 AI 热点' })),
        ...(lab.cryptoHotspots || []).map((h) => ({ ...h, cat: '₿ 加密热点' })),
      ];
      buildTable($('lab-tbl'), [
        { lb: '领域 / 来源' },
        { lb: '全球实时热点标题（供 AI 自主选题）' },
      ], rows.map((h) => {
        const titleCell = el('div');
        const safeHUrl = /^https?:\/\//i.test(String(h.url || '')) ? String(h.url) : '';
        if (safeHUrl) {
          const a = el('a', 'cell-main', h.title || '—');
          a.href = safeHUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          titleCell.append(a);
        } else {
          titleCell.append(el('span', 'cell-main', h.title || '—'));
        }
        return [
          el('span', 'tag ' + (h.cat.includes('AI') ? 'ai' : 'gold'), `${h.cat} · ${h.source || ''}`),
          titleCell,
        ];
      }), '等待拉取全球 AI+加密实时热点。');
    } else {
      const rules = [
        ...(lab.seoGuardrails || []).map((r) => ({ kind: 'SEO / AEO / GEO 霸屏铁律', text: r, cls: 'ok' })),
        ...(lab.riskControls || []).map((r) => ({ kind: '防降权 / 防注入风险兜底', text: r, cls: 'bad' })),
      ];
      buildTable($('lab-tbl'), [
        { lb: '分类' },
        { lb: '6 大模型联席制定的代码级执行准则' },
      ], rules.map((r) => [
        el('span', 'tag ' + r.cls, r.kind),
        r.text,
      ]), '暂无规则记录。');
    }
  }

  // ---------- 视图 4：6-Agent 自动化中台 · 外发草稿 ----------
  function renderAgentsView() {
    try { renderVideoFactory(); } catch (_) {}
    try { renderAiLab(); } catch (_) {}
    const cc = getCc();
    if (!cc) return;
    const ops = cc.agentOps || { mode: 'Option A · 全自动闭环', agents: [], recentActions: [], syndicationDrafts: [] };
    $('agent-mode-tag').textContent = ops.mode || 'Option A · 全自动闭环';

    const cardHost = $('agent-cards');
    cardHost.replaceChildren();
    const stageLabels = ['01 发现', '02 路由', '03 撰稿', '04 质检', '05 发布', '06 复盘'];
    (ops.agents || []).forEach((ag, idx) => {
      const card = el('article', 'pipe-node');
      const top = el('div', 'pipe-hd');
      const isOk = ag.status === 'active' || ag.status === 'ok';
      const st = el('span', 'pipe-st' + (isOk ? '' : (ag.status === 'error' ? ' err' : ' wait')));
      st.title = isOk ? '运行正常' : (ag.status === 'error' ? '异常待排查' : '待命');
      top.append(el('span', 'pipe-step', String(idx + 1).padStart(2, '0')), st);
      const shortTitle = (ag.name || stageLabels[idx] || '').replace(/^Agent\s*\d+\s*·\s*/i, '');
      card.append(
        top,
        el('div', 'pipe-title', shortTitle),
        el('div', 'pipe-role', ag.role || ''),
        el('div', 'pipe-metric', ag.metric || '待执行'),
        el('div', 'pipe-time', ag.lastRun ? ag.lastRun.slice(5, 16) : '待首跑')
      );
      cardHost.append(card);
    });

    buildTable($('agent-actions-tbl'), [
      { lb: '执行时间' },
      { lb: '目标站点' },
      { lb: '动作' },
      { lb: '页面与目标关键词' },
      { lb: '质检 / 相似度', num: true },
      { lb: 'IndexNow / ROI', num: true },
    ], (ops.recentActions || []).slice(0, 30).map((a) => {
      const titleBox = el('div');
      titleBox.append(el('span', 'cell-main', a.title || a.slug), el('span', 'cell-sub', `关键词：${a.targetKw || '—'}`));
      const sCls = /anubispulse/.test(a.site || '') ? 'ok' : (/lgnswiki/.test(a.site || '') ? 'blue' : 'ai');
      return [
        (a.at || '').slice(5, 16) || '—',
        el('span', 'tag ' + sCls, a.site || 'ailgns.dev'),
        el('span', 'tag ' + (a.actionType === 'rewrite' ? 'gold' : 'ok'), a.actionType === 'rewrite' ? '旧文改写' : '四语新发'),
        titleBox,
        `${a.qualityScore || 95}分 · 相似 ${Number(a.similarityMax || 0).toFixed(2)}`,
        `${a.indexNowStatus || 200} · ${a.roi7d || '追踪中'}`,
      ];
    }), '6-Agent 云端引擎上线完成首次自动发稿/改写后，每条产出与 7/14/30 天收录点击 ROI 将在此展示。');

    const drafts = ops.syndicationDrafts || [];
    $('drafts-cnt').textContent = `${drafts.length} 篇可一键外发`;
    const dHost = $('drafts-grid');
    dHost.replaceChildren();
    if (!drafts.length) {
      dHost.append(el('div', 'empty', 'Agent 5 完成首轮执行后，将自动生成知乎 / 今日头条 / Medium / X 站外引流草稿，支持一键复制发布。'));
    } else {
      drafts.slice(0, 8).forEach((dr) => {
        const card = el('article', 'draft-card');
        const top = el('div', 'draft-top');
        const btn = el('button', 'btn-soft', '复制草稿');
        btn.type = 'button';
        btn.addEventListener('click', () => {
          const fullText = `${dr.title}\n\n${dr.body}\n\n参考来源：${dr.targetUrl || 'https://ailgns.dev/'}`;
          navigator.clipboard.writeText(fullText).then(() => {
            btn.textContent = '已复制';
            setTimeout(() => { btn.textContent = '复制草稿'; }, 1600);
          }).catch(() => {});
        });
        top.append(el('span', 'tag blue', `${dr.platform || '知乎'} · ${(dr.lang || 'zh').toUpperCase()}`), btn);
        card.append(top, el('h3', 'draft-title', dr.title || '外发草稿'), el('p', 'draft-body', dr.body || ''), el('div', 'cell-sub mono', dr.targetUrl || ''));
        dHost.append(card);
      });
    }
  }

  // ---------- 底部折叠明细：IP 表 / 真机故事 / API 状态与 CSV 兜底 ----------
  function renderFoldedDetails() {
    if (!payload) return;
    renderVisitsTable();
    renderStories();

    const cc = getCc();
    const ds = (cc && cc.dataStatus) || {};
    const box = $('api-status-box');
    box.replaceChildren();
    const p = el('p', 'hint');
    p.textContent = `当前数据源状态：三站中台汇总 ${ds.hubSyncedAt || '待首轮推送'} · Google Search Console API ${ds.gscConnected ? '已自动直连' : '待授权（可先用下方 CSV 兜底导入）'} · Bing Webmaster API ${ds.bingConnected ? '已自动直连' : '待授权'}。`;
    box.append(p);
    $('gsc-fold-tag').textContent = (ds.gscConnected || ds.bingConnected) ? 'API 已接入 ▾' : '点击展开 ▾';

    const notesHost = $('notes');
    notesHost.replaceChildren();
    const notes = (payload.snapshot && payload.snapshot.notes) || [];
    notes.forEach((t) => notesHost.append(el('p', 'hint', '· ' + t)));

    if (typeof window.mountSearchQueries === 'function' && !clearGsc) {
      clearGsc = window.mountSearchQueries($('queryImport'), { now: payload.now });
    }
  }

  function renderVisitsTable() {
    const live = payload && payload.live;
    if (!live) return;
    const src = visitMode === 'ext' ? (live.ext || live) : live;
    const allSess = src.sessions || [];
    $('visits-cnt').textContent = `${fmt(allSess.length)} 条明细 ▾`;

    const ccSel = $('flt-cc');
    const prevCc = ccSel.value;
    const ccSet = [...new Set(allSess.map((x) => x.cc).filter(Boolean))].sort();
    ccSel.replaceChildren(new Option('全部国家', ''));
    ccSet.forEach((c) => ccSel.append(new Option(ccLabel(c), c)));
    if (ccSet.includes(prevCc)) ccSel.value = prevCc;

    const q = fltQ.trim().toLowerCase();
    const rows = allSess.filter((r) => {
      if (fltCc && r.cc !== fltCc) return false;
      if (fltCat === 'wallet' && !r.w) return false;
      if (fltCat && fltCat !== 'wallet' && r.cat !== fltCat) return false;
      if (q) {
        const hay = `${r.ip || ''} ${r.cc || ''} ${r.src || ''} ${r.kw || ''} ${r.entry || ''} ${r.isp || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).slice(0, 120);

    buildTable($('visit-tbl'), [
      { lb: '时间 (BJ)' },
      { lb: '真实 IP / 地区' },
      { lb: '来源渠道' },
      { lb: '关键词 / 意图' },
      { lb: '落地页' },
      { lb: '停留 / 钱包', num: true },
    ], rows.map((r) => {
      const tm = fmtBJTime(r.t);
      const ipBox = el('div');
      ipBox.append(el('span', 'cell-main mono', maskIp(r.ip, fltMask)), el('span', 'cell-sub', `${ccLabel(r.cc)}${r.dc ? ' · 机房/VPN' : ''}`));
      const tCls = r.cat === 'ai' ? 'ai' : (r.cat === 'search' ? 'blue' : (r.cat === 'guide' ? 'ok' : 'muted'));
      return [
        tm.main,
        ipBox,
        el('span', 'tag ' + tCls, r.src || '直接访问'),
        r.kw || '—',
        el('span', 'mono', r.entry || '/'),
        `${fmtDwell(r.dwell)}${r.w ? ' · 已连钱包' : ''}`,
      ];
    }), '当前筛选条件下暂无访客记录。');
  }

  function renderStories() {
    const ext = (payload && payload.extStories) || { stories: [] };
    const all = ext.stories || [];
    $('stories-cnt').textContent = `${fmt(all.length)} 份档案 ▾`;
    const q = storyQ.trim().toLowerCase();
    const list = all.filter((s) => {
      if (storyFilter === 'aisearch' && s.cat !== 'ai' && s.cat !== 'search') return false;
      if (storyFilter === 'overseas' && (!s.cc || s.cc === 'CN')) return false;
      if (storyFilter === 'quality' && s.cat !== 'ai' && s.cat !== 'search' && s.cc === 'CN') return false;
      if (q) {
        const hay = `${s.cc || ''} ${s.city || ''} ${s.isp || ''} ${s.src || ''} ${s.kw || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).slice(0, 24);

    const host = $('story-grid');
    host.replaceChildren();
    if (!list.length) {
      host.append(el('div', 'empty', '当前条件下暂无真机档案。'));
      return;
    }
    list.forEach((s) => {
      const card = el('article', 'story-card');
      const hd = el('div', 'st-hd');
      hd.append(el('span', 'st-loc', `${ccLabel(s.cc)} ${s.city || ''}`), el('span', 'tag ai', s.src || '外部'));
      const meta = el('div', 'st-meta');
      meta.textContent = `${s.day || ''} · ${s.isp || '运营商未知'} · 停留 ${fmtDwell(s.dwell)}`;
      const tl = el('div', 'st-tl');
      (s.steps || []).slice(0, 6).forEach((st) => {
        const row = el('div', 'st-step');
        row.append(el('span', 'st-t', st.t || ''), el('span', '', st.path || st.label || ''));
        tl.append(row);
      });
      card.append(hd, meta, tl);
      host.append(card);
    });
  }

  // ---------- 视图与站点切换 ----------
  function setSite(site) {
    activeSite = site;
    document.querySelectorAll('#site-switcher .site-btn').forEach((b) => {
      b.classList.toggle('on', b.dataset.site === activeSite);
    });
    renderAll();
  }

  function setView(view) {
    activeView = view;
    document.querySelectorAll('#view-tabs .vtab').forEach((b) => {
      b.classList.toggle('on', b.dataset.view === activeView);
    });
    ['traffic', 'keywords', 'health', 'agents'].forEach((v) => {
      $('view-' + v).hidden = (v !== activeView);
    });
    renderAll();
  }

  function renderAll() {
    if (!payload) return;
    renderHeroAndDiag();
    if (activeView === 'traffic') renderTrafficView();
    else if (activeView === 'keywords') renderKeywordsView();
    else if (activeView === 'health') renderHealthView();
    else if (activeView === 'agents') renderAgentsView();
    renderFoldedDetails();
  }

  // ---------- 网络请求 ----------
  async function loadReport(key, from, to) {
    if (pending) pending.abort();
    pending = new AbortController();
    $('progress').textContent = '加载中…';
    $('refresh').disabled = true;
    try {
      const res = await fetch('/api/ai-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, from, to }),
        signal: pending.signal,
      });
      if (res.status === 403) {
        lock('口令无效或已更换，请重新输入。', true);
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      payload = data;
      activeKey = key;
      try { localStorage.setItem('fbKey', key); } catch (_) {}
      $('login').hidden = true;
      $('dash').hidden = false;
      $('live-pill').hidden = false;
      $('refresh').hidden = false;
      $('logout').hidden = false;
      $('live-at').textContent = '在线 · ' + (data.now || '').slice(11, 16);
      if (data.range) {
        $('from').value = data.range.from;
        $('to').value = data.range.to;
      }
      renderAll();
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      $('message').className = 'msg bad';
      $('message').textContent = '报表加载失败：' + (e.message || e);
    } finally {
      $('progress').textContent = '';
      $('refresh').disabled = false;
      pending = null;
    }
  }

  function updateUtm() {
    const kw = ($('utm-kw').value || '').trim();
    let url = `https://ailgns.dev/?from=${encodeURIComponent(utmFrom)}`;
    if (kw) url += `&kw=${encodeURIComponent(kw)}`;
    $('utm-out').value = url;
  }

  // ---------- 事件绑定（严格 CSP，零内联 handler）----------
  $('auth').hidden = false;
  $('saved').hidden = !savedKey();
  $('saved').addEventListener('click', () => {
    const k = savedKey();
    if (k) loadReport(k, $('from').value || bjDayOffset(6), $('to').value || bjDayOffset(0));
  });
  $('auth').addEventListener('submit', (e) => {
    e.preventDefault();
    const k = $('key').value.trim();
    if (!k) return;
    $('open').disabled = true;
    loadReport(k, $('from').value || bjDayOffset(6), $('to').value || bjDayOffset(0)).finally(() => {
      $('open').disabled = false;
    });
  });

  $('refresh').addEventListener('click', () => {
    if (activeKey) loadReport(activeKey, $('from').value, $('to').value);
  });
  const doLogout = () => {
    try { localStorage.removeItem('fbKey'); } catch (_) {}
    lock('已退出登录。');
  };
  $('logout').addEventListener('click', doLogout);
  if ($('logout-foot')) $('logout-foot').addEventListener('click', doLogout);

  document.querySelectorAll('#site-switcher .site-btn').forEach((b) => {
    b.addEventListener('click', () => setSite(b.dataset.site));
  });
  document.querySelectorAll('#view-tabs .vtab').forEach((b) => {
    b.addEventListener('click', () => setView(b.dataset.view));
  });
  $('cta-opt').addEventListener('click', () => setView('keywords'));

  document.querySelectorAll('#quick-ranges .qbtn').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#quick-ranges .qbtn').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      const d = b.dataset.days;
      const to = d === 'yest' ? bjDayOffset(1) : bjDayOffset(0);
      const from = d === 'yest' ? bjDayOffset(1) : bjDayOffset(Math.max(0, Number(d) - 1));
      $('from').value = from;
      $('to').value = to;
      if (activeKey) loadReport(activeKey, from, to);
    });
  });
  $('from').addEventListener('change', () => { if (activeKey) loadReport(activeKey, $('from').value, $('to').value); });
  $('to').addEventListener('change', () => { if (activeKey) loadReport(activeKey, $('from').value, $('to').value); });

  document.querySelectorAll('#ch-tabs .stab').forEach((b) => {
    b.addEventListener('click', () => {
      chTab = b.dataset.ch;
      document.querySelectorAll('#ch-tabs .stab').forEach((x) => x.classList.toggle('on', x === b));
      renderTrafficView();
    });
  });
  document.querySelectorAll('#intent-tabs .stab').forEach((b) => {
    b.addEventListener('click', () => {
      intentTab = b.dataset.it;
      document.querySelectorAll('#intent-tabs .stab').forEach((x) => x.classList.toggle('on', x === b));
      renderTrafficView();
    });
  });
  document.querySelectorAll('#kw-pool-tabs .stab').forEach((b) => {
    b.addEventListener('click', () => {
      kwPool = b.dataset.pool;
      syncPoolTabs();
      renderKeywordTable();
    });
  });
  $('kw-q').addEventListener('input', (e) => { kwQ = e.target.value; renderKeywordTable(); });
  $('kw-site-flt').addEventListener('change', (e) => { kwSiteFlt = e.target.value; renderKeywordTable(); });

  document.querySelectorAll('#health-tabs .stab').forEach((b) => {
    b.addEventListener('click', () => {
      healthTab = b.dataset.ht;
      document.querySelectorAll('#health-tabs .stab').forEach((x) => x.classList.toggle('on', x === b));
      renderHealthTable();
    });
  });

  document.querySelectorAll('#vf-tabs .stab').forEach((b) => {
    b.addEventListener('click', () => {
      vfTab = b.dataset.vft;
      document.querySelectorAll('#vf-tabs .stab').forEach((x) => x.classList.toggle('on', x === b));
      renderVideoFactoryTable();
    });
  });

  document.querySelectorAll('#lab-tabs .stab').forEach((b) => {
    b.addEventListener('click', () => {
      labTab = b.dataset.lt;
      document.querySelectorAll('#lab-tabs .stab').forEach((x) => x.classList.toggle('on', x === b));
      renderAiLabTable();
    });
  });

  document.querySelectorAll('#utm-presets .stab').forEach((b) => {
    b.addEventListener('click', () => {
      utmFrom = b.dataset.from;
      document.querySelectorAll('#utm-presets .stab').forEach((x) => x.classList.toggle('on', x === b));
      updateUtm();
    });
  });
  $('utm-kw').addEventListener('input', updateUtm);
  $('utm-copy').addEventListener('click', () => {
    const val = $('utm-out').value;
    navigator.clipboard.writeText(val).then(() => {
      $('utm-copy').textContent = '已复制';
      setTimeout(() => { $('utm-copy').textContent = '一键复制'; }, 1500);
    }).catch(() => {});
  });

  document.querySelectorAll('#mode-tabs .stab').forEach((b) => {
    b.addEventListener('click', () => {
      visitMode = b.dataset.mode;
      document.querySelectorAll('#mode-tabs .stab').forEach((x) => x.classList.toggle('on', x === b));
      renderVisitsTable();
    });
  });
  $('flt-q').addEventListener('input', (e) => { fltQ = e.target.value; renderVisitsTable(); });
  $('flt-cat').addEventListener('change', (e) => { fltCat = e.target.value; renderVisitsTable(); });
  $('flt-cc').addEventListener('change', (e) => { fltCc = e.target.value; renderVisitsTable(); });
  $('flt-mask').addEventListener('change', (e) => { fltMask = e.target.checked; renderVisitsTable(); });
  $('flt-clear').addEventListener('click', () => {
    fltQ = ''; fltCat = ''; fltCc = ''; fltMask = false;
    $('flt-q').value = ''; $('flt-cat').value = ''; $('flt-cc').value = ''; $('flt-mask').checked = false;
    renderVisitsTable();
  });
  document.querySelectorAll('#story-tabs .stab').forEach((b) => {
    b.addEventListener('click', () => {
      storyFilter = b.dataset.sf;
      document.querySelectorAll('#story-tabs .stab').forEach((x) => x.classList.toggle('on', x === b));
      renderStories();
    });
  });
  $('st-q').addEventListener('input', (e) => { storyQ = e.target.value; renderStories(); });

  $('from').value = bjDayOffset(6);
  $('to').value = bjDayOffset(0);
  updateUtm();
})();
