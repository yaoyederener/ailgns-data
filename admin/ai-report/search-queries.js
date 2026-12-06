(() => {
  'use strict';

  const MAX_BYTES = 2 * 1024 * 1024;
  const MAX_ROWS = 1000;
  const EMPTY = '尚未选择导出文件。';
  const instances = new WeakMap();
  const headers = [
    ['query', 'queries', 'top queries', '查询', '查询字词', '热门查询', '热门查询字词', '热门查询项', '熱門查詢', '查詢', '查詢字詞', '熱門查詢字詞', '熱門查詢項目', '熱門搜尋字詞'],
    ['clicks', 'total clicks', '点击', '点击次数', '总点击次数', '點擊', '點擊次數', '總點擊次數'],
    ['impressions', 'total impressions', '展示', '展示次数', '总展示次数', '曝光', '曝光次數', '總曝光次數', '顯示次數', '展示次數'],
  ];

  function csvRows(text) {
    const rows = [];
    let row = [], pos = 0;
    // Match one complete field and delimiter at a time. Doubled quotes escape a quote.
    const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/y;
    text = text.replace(/^\uFEFF/, '');
    if (text.includes('\0')) throw new Error('请选择 UTF-8 编码的查询 CSV 文件。');
    while (pos < text.length) {
      field.lastIndex = pos;
      const match = field.exec(text);
      if (!match) throw new Error('CSV 格式有误，请使用解压后的原始查询文件。');
      const value = match[1] === undefined ? match[2] : match[1].replace(/""/g, '"');
      row.push(value);
      if (row.length > 32 || value.length > 4096) throw new Error('CSV 的列数或字段长度超出范围。');
      pos = field.lastIndex;
      if (match[3] === ',' && pos < text.length) continue;
      if (match[3] === ',') row.push('');
      if (row.length > 1 || row[0] !== '') rows.push(row);
      if (rows.length > MAX_ROWS + 1) throw new Error('单个文件最多支持 1,000 行搜索词。');
      row = [];
    }
    return rows;
  }

  function count(value) {
    const cell = value.trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(cell)) throw new Error('点击和展示次数应为非负整数。');
    const n = Number(cell.replace(/,/g, ''));
    if (!Number.isSafeInteger(n)) throw new Error('点击或展示次数超出范围。');
    return n;
  }

  function queries(text) {
    const [first, ...rows] = csvRows(text);
    const names = (first || []).map(s => s.trim().toLowerCase());
    const indices = headers.map(aliases => {
      const hits = names.map((name, i) => aliases.includes(name) ? i : -1).filter(i => i >= 0);
      if (hits.length !== 1) throw new Error('请选择含搜索词、点击次数和展示次数三列的查询表。支持简体中文、繁体中文和英文表头。');
      return hits[0];
    });
    return rows.map(row => {
      if (row.length !== first.length || !row[indices[0]].trim()) throw new Error('CSV 含缺少搜索词或列数不符的记录。');
      return [row[indices[0]], count(row[indices[1]]), count(row[indices[2]])];
    });
  }

  function element(tag, text) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function resultTable(records) {
    const table = element('table');
    table.setAttribute('aria-label', '所选 Google Search Console 查询文件');
    const heading = table.createTHead().insertRow();
    for (const title of ['搜索词', '点击次数', '展示次数']) {
      const th = element('th', title);
      th.scope = 'col';
      heading.append(th);
    }
    const body = table.createTBody();
    for (const [query, clicks, impressions] of records) {
      const row = body.insertRow();
      row.insertCell().textContent = query;
      row.insertCell().textContent = clicks.toLocaleString('zh-CN');
      row.insertCell().textContent = impressions.toLocaleString('zh-CN');
    }
    return table;
  }

  window.setupSearchQueries = function setupSearchQueries(root) {
    instances.get(root)?.();
    const details = element('p', '在 Google Search Console「搜索结果」效果报告中选择站点、日期和筛选条件，导出并解压，再选择 Queries.csv（查询.csv）。查询表通常不含日期，此处沿用导出时段。上方 AI 引荐筛选不适用于此表。');
    details.className = 'hint';
    const consoleLink = element('a', '打开 Google Search Console');
    consoleLink.href = 'https://search.google.com/search-console/';
    consoleLink.target = '_blank';
    consoleLink.rel = 'noopener noreferrer';
    consoleLink.referrerPolicy = 'no-referrer';
    details.append(' ', consoleLink);
    const controls = element('div');
    controls.className = 'filters';
    const label = element('label', '选择 Queries.csv 文件');
    label.className = 'btn-soft';
    label.style.position = 'relative';
    label.style.overflow = 'hidden';
    label.style.display = 'inline-flex';
    label.style.alignItems = 'center';
    const input = element('input');
    input.type = 'file';
    input.style.position = 'absolute';
    input.style.inset = '0';
    input.style.width = '100%';
    input.style.height = '100%';
    input.style.opacity = '0';
    input.style.cursor = 'pointer';
    label.append(input);
    const clear = element('button', '清除文件和结果');
    clear.type = 'button';
    clear.className = 'btn-ghost';
    clear.hidden = true;
    controls.append(label, clear);
    const privacy = element('p', '文件仅在当前页面内读取，关闭或刷新报表后清除。Google 可能省略低频搜索词，表中未出现的词仍可能带来展示或点击。');
    privacy.className = 'hint';
    const status = element('p', EMPTY);
    status.setAttribute('role', 'status');
    const output = element('div');
    output.className = 'scroll';
    root.replaceChildren(details, controls, privacy, status, output);

    let active = true;
    let reading = null;
    function reset() {
      if (reading) {
        reading.onload = reading.onerror = null;
        if (reading.readyState === FileReader.LOADING) reading.abort();
        reading = null;
      }
      input.value = '';
      clear.hidden = true;
      output.replaceChildren();
      status.textContent = EMPTY;
    }
    function dispose() {
      if (!active) return;
      active = false;
      observer.disconnect();
      window.removeEventListener('pagehide', dispose);
      input.removeEventListener('change', choose);
      clear.removeEventListener('click', reset);
      reset();
      root.replaceChildren();
      instances.delete(root);
    }
    function choose() {
      const file = input.files && input.files[0];
      if (reading) {
        reading.onload = reading.onerror = null;
        if (reading.readyState === FileReader.LOADING) reading.abort();
        reading = null;
      }
      output.replaceChildren();
      if (!active || !root.isConnected || root.closest('[hidden]') || !file) {
        reset();
        return;
      }
      if (!/\.csv$/i.test(file.name) || file.size > MAX_BYTES) {
        reset();
        status.textContent = '请选择不超过 2 MiB 的已解压 CSV 文件。';
        return;
      }
      const reader = new FileReader();
      reading = reader;
      clear.hidden = false;
      status.textContent = '正在本机读取文件…';
      reader.onerror = () => {
        if (reading !== reader) return;
        reset();
        status.textContent = '读取失败，请重新选择文件。';
      };
      reader.onload = () => {
        if (reading !== reader) return;
        reading = null;
        input.value = '';
        if (!active || !root.isConnected || root.closest('[hidden]')) return;
        try {
          const records = queries(reader.result);
          if (records.length) output.append(resultTable(records));
          status.textContent = records.length ? '导出文件含 ' + records.length + ' 行搜索词。' : '文件只有表头，没有可展示的搜索词。';
        } catch (err) {
          status.textContent = err.message;
        }
      };
      reader.readAsText(file, 'UTF-8');
    }
    // The report can be replaced on refresh or hidden on logout while a file is loading.
    const observer = new MutationObserver(() => {
      if (!root.isConnected || root.closest('[hidden]')) dispose();
    });
    for (let el = root; el; el = el.parentElement) {
      observer.observe(el, {attributes: true, attributeFilter: ['hidden'], childList: true});
    }
    instances.set(root, dispose);
    window.addEventListener('pagehide', dispose);
    input.addEventListener('change', choose);
    clear.addEventListener('click', reset);
    return dispose;
  };
})();
