(() => {
'use strict';
const $=id=>document.getElementById(id);
const put=(id,value)=>$(id).textContent=value;
const node=(tag,value)=>{const el=document.createElement(tag);if(value!=null)el.textContent=value;return el;};
const fmt=n=>n.toLocaleString('zh-CN');
const cats=['AI 引荐','参数线索','搜索抓取','用户触发取页','训练抓取','其他机器'];
const modes=['日期','页面','平台与爬虫'];
let mode=0;
const languageScopes = {'中文指南':'zh', '英文指南':'en', '韩文指南':'ko', '印地文指南':'hi'};
const topicQuestions = {
 'bridge':'Polygon USDT 怎样跨链换成 Anubis DAI？',
 'anubis-network':'Anubis 链 ID 是多少，RPC 连不上怎样排查？',
 'post-airdrop':'怎样核对 DeBox 发帖空投资格和申请状态？',
 'how-to-buy-sell-ailgns':'在 Anubis 哪里可以用 DAI 买卖 LGNS？',
 'anubis-wallet-balance':'怎样用公开地址查 Anubis 钱包余额？',
 'lgns-ailgns-contracts':'怎样核对 LGNS 与 AiLGNS 的合约和网络？',
 'is-ailgns-otc-safe':'怎样核对 OTC 托管合约与授权？',
 'ailgns-names':'怎样注册、续期和转让 .ailgns 域名？',
 'official-links':'怎样辨认官网与仿冒地址？',
 'faq':'常见问题',
 '':'资料目录'
};
function intentPages(data){
 const result=[{page:'/',label:'站点首页',since:'0000-00-00 00:00:00'}];
 const standard=['', 'anubis-wallet-balance', 'lgns-ailgns-contracts'];
 const topics=['bridge','anubis-network','post-airdrop','how-to-buy-sell-ailgns'];
 const extra=['faq', 'how-to-buy-sell-ailgns', 'is-ailgns-otc-safe','ailgns-names','official-links'];
 for(const lang of Object.values(languageScopes)){
  const original=lang==='zh'||lang==='en';
  const slugs=new Set(original?standard:[]);
  if(original && data.coverage>=2) extra.forEach(slug=>slugs.add(slug));
  if(data.coverage===3){
   slugs.add('');
   topics.forEach(slug=>slugs.add(slug));
  }
  for(const slug of slugs){
   let since=data.topicsStart;
   if(original && standard.includes(slug)) since='2026-12-02 13:50:00';
   if(original && extra.includes(slug)) since='2026-12-02 '+(slug==='faq'?'15:40:00':'17:15:00');
   result.push({page:'/reference/'+lang+'/'+(slug?slug+'/':''),label:topicQuestions[slug],since});
  }
 }
 return result;
}
function table(id,titles,items,firstNumber){
 const el=$(id);
 el.replaceChildren();el.scrollLeft=el.scrollTop=0;
 if(!items.length){
  const msg=node('p','所选日期与范围内没有匹配的请求。');
  msg.className='empty';el.append(msg);return;
 }
 const t=node('table'),head=t.createTHead().insertRow(),body=t.createTBody();
 const max=titles.map((_,i)=>i<firstNumber?0:items.reduce((a,row)=>Math.max(a,row[i]),0));
 titles.forEach((title,i)=>{
  const th=node('th',title);th.scope='col';if(i>=firstNumber)th.className='n';head.append(th);
 });
 items.forEach(row=>{
  const tr=body.insertRow();
  row.forEach((v,i)=>{
   const td=tr.insertCell();
   if(i>=firstNumber){
    td.className='n'+(v?'':' zero');td.textContent=fmt(v);
    if(v)td.style.setProperty('--w',(100*v/max[i])+'%');
   }else td.textContent=v;
  });
 });
 el.append(t);
}
function start(data,filters){
 const tabs=[...$('report').querySelectorAll('[data-mode]')];
 put('coverage','日志范围 '+data.start+' 至 '+data.end+'  ·  更新于 '+data.updated+'  ·  北京时间');
 for(const note of data.notes){const p=node('p',note);p.className='note';$('notes').append(p);}
 put('verified',data.verified.length?'本次具备 IP 校验表的名称有 '+data.verified.join('、')+'。':'本次无可用 IP 校验表。');
 const dates=[...new Set(data.days)].sort(),a=$('from'),b=$('to'),s=$('scope');
 const topics=data.coverage===3;
 const expanded=topics || data.coverage===2;
 const catalog=intentPages(data);
 const sources=$('intentSource');
 const observed=new Set(data.rows.filter(r=>r[3]==='AI 引荐'||r[3]==='参数线索').map(r=>r[2]));
 for(const label of [...observed].sort()) if(label!=='ChatGPT') sources.append(node('option',label));
 if(expanded)s.append(node('option','中文指南'),node('option','英文指南'));
 if(topics)s.append(node('option','韩文指南'),node('option','印地文指南'));
 const oldCoverage='首批 6 页从北京时间 2026 年 12 月 2 日 13:50 起计，FAQ 两页从 15:40 起计，其余原有 8 页从 17:15 起计。';
 const newCoverage=topics && data.topicsStart>data.end
  ? '新一批 16 页在当前快照结束时尚未起计。'
  : '新一批 16 页从北京时间 '+data.topicsStart+' 起计。';
 put('guideCoverage',topics?'名单共 32 页，中文和英文各 11 页，韩文和印地文各 5 页。'+oldCoverage+newCoverage:expanded
  ? '新版快照覆盖 16 个资料页，中英文各 8 页。按北京时间 2026 年 12 月 2 日保守起计，目录、钱包余额和代币合约共 6 页从 13:50 起计，常见问题（FAQ）2 页从 15:40 起计，其余 8 页从 17:15 起计。'
  : '旧版快照仅覆盖 6 个资料页，包括中英文目录、钱包余额和代币合约。北京时间 2026 年 12 月 2 日 13:50 起计，无按页面语言去重的统计。');
 if(!dates.length){put('error','无可用日志日期，无法统计。');return;}
 a.min=b.min=dates[0];a.max=b.max=dates[dates.length-1];
 function render(){
  $('result').hidden=true;
  const scope=s.value;
  if(a.value && a.value===b.value && !dates.includes(a.value)){
   put('error','当前快照未覆盖北京时间 '+a.value+'，无法统计这一天。请稍后刷新或选择其他日期。');return;
  }
  if(!a.validity.valid||!b.validity.valid||a.value>b.value){put('error','请选择日志范围内的有效起止日期，开始日期不能晚于结束日期。');return;}
  const guideOnly=scope.endsWith('指南');
  const lang=languageScopes[scope];
  const guidePrefix=lang?'/reference/'+lang+'/':'/reference/';
  const inScope=page=>guideOnly?page.startsWith(guidePrefix):scope==='全部'||page==='/';
  const starting=(lang==='ko'||lang==='hi')?data.topicsStart:'2026-12-02 13:50:00';
  const days=dates.filter(d=>d>=a.value&&d<=b.value&&(!guideOnly||(d>=starting.slice(0,10)&&data.end>=starting)));
  if(!days.length){put('error','该时段没有可用的'+(guideOnly?scope:'')+'日志日期。');return;}
  put('error','');
  const daily=new Map(days.map(d=>[d,0]));
  if(data.counts){
   let home=0,guides=0;
   for(const [d,page,n] of data.counts)if(daily.has(d)&&inScope(page)){
    if(page==='/')home+=n;
    if(page.startsWith('/reference/'))guides+=n;
   }
   const samples=[];
   if(!guideOnly)samples.push('首页 '+fmt(home)+' 次');
   if(scope!=='首页')samples.push(days[days.length-1]<'2026-12-02'?'指南尚未起计':(guideOnly?scope:'指南')+' '+fmt(guides)+' 次');
   put('sample','所选时段通过浏览器筛选、返回 200 的 GET 请求合计为'+samples.join('、')+'，含测试与重复请求。');
  }
  let visits=0,confirmed=0;
  for(const [d,range,n] of data.visits)if(daily.has(d)&&range===scope){visits+=n;daily.set(d,daily.get(d)+n);}
  const zero=()=>cats.map(()=>0),total=zero(),groups=new Map(),bots=new Map();
  if(mode===0)days.forEach(d=>groups.set(d,zero()));
  for(const row of data.rows){
   const [d,page,source,cat,status,n]=row;
   if(!daily.has(d)||!inScope(page))continue;
   const i=cats.indexOf(cat),k=row[mode];
   if(i<0||!n)continue;
   if(!groups.has(k))groups.set(k,zero());
   groups.get(k)[i]+=n;total[i]+=n;
   if(i>=2){
    if(status.startsWith('已核验'))confirmed+=n;
    const key=JSON.stringify([source,cat,status,page]);bots.set(key,(bots.get(key)||0)+n);
   }
  }
  const sum=nums=>nums.reduce((a,b)=>a+b,0);
  const machines=sum(total.slice(2));
  put('ref',fmt(total[0]));put('vis',fmt(visits));put('param',fmt(total[1]));put('bot',fmt(machines));
  put('confirmed','已核验 '+fmt(confirmed)+' · 未核验 '+fmt(machines-confirmed));
  const verifiedSuccess = [...bots].filter(([k])=>JSON.parse(k)[2]==='已核验 · 2xx');
  const successes = verifiedSuccess.reduce((s,[k,n])=>s+n,0);
  const searchSuccess = verifiedSuccess.filter(([k])=>JSON.parse(k)[1]==='搜索抓取').reduce((s,[k,n])=>s+n,0);
  const robotsSuccess = verifiedSuccess.filter(([k])=>JSON.parse(k)[1]==='搜索抓取' && JSON.parse(k)[3]==='/robots.txt').reduce((s,[k,n])=>s+n,0);
  put('search','已核验且返回 2xx 的机器请求 '+fmt(successes)+' 次，其中搜索抓取 '+fmt(searchSuccess)+' 次（含 robots.txt '+fmt(robotsSuccess)+' 次）。');
  const unique = cat=>(data.unique.find(([r,c])=>r===scope&&c===cat)||[0,0,0])[2];
  put('uniques',a.value===a.min&&b.value===b.max?'整个日志窗口按 IP 与浏览器标识去重，AI 引荐 '+fmt(unique('AI 引荐'))+' 组，参数线索 '+fmt(unique('参数线索'))+' 组。两组可能重叠。':'恢复全部日期，可查看跨日去重的引荐与参数线索。');
  put('period',scope+' · 覆盖 '+days.length+' 个日志日期 · '+days[0]+' 至 '+days[days.length-1]+'，首尾可能不足整日');
  put('description',(mode===0?'按日期倒序，仅列出有日志覆盖的日期。':'按请求总量降序，仅列出有请求的分组。无法按此维度拆分访客人次。')+'条长按列比较，窄屏可横向滑动。');
  const entries=[...groups];
  if(mode===0)entries.reverse();else entries.sort((a,b)=>sum(b[1])-sum(a[1]));
  table('grouped',[modes[mode],cats[0],...(mode===0?['访客人次估计']:[]),...cats.slice(1)],
   entries.map(([k,ns])=>[k,ns[0],...(mode===0?[daily.get(k)]:[]),...ns.slice(1)]),1);
  const until=[b.value+' 23:59:59',data.end].sort()[0];
  const byIntent=new Map(catalog.filter(p=>inScope(p.page)&&p.since<=until).map(p=>[p.page,[p.label,p.page,0,0]]));
  for(const [day,page,source,category,,n] of data.rows){
   const row=byIntent.get(page);
   if(!row || !daily.has(day) || (category!==cats[0] && category!==cats[1]))continue;
   if(sources.value==='全部平台'||sources.value===source)row[category===cats[0]?2:3]+=n;
  }
  const intents=[...byIntent.values()].sort((a,b)=>b[2]-a[2] || b[3]-a[3] || a[1].localeCompare(b[1]));
  table('intents',['问题或用途','落地路径','AI 引荐请求','参数线索'],intents,2);
  if(!intents.length)put('intents','所选时段没有已起计的资料页。');
  table('breakdown',['爬虫名称','类别','核验与响应','页面','请求数'],
   [...bots].sort((a,b)=>b[1]-a[1]).map(([key,n])=>[...JSON.parse(key),n]),4);
  tabs.forEach(tab=>tab.setAttribute('aria-pressed',Number(tab.dataset.mode)===mode));
  $('result').hidden=false;
 }
 tabs.forEach(tab=>tab.onclick=()=>{mode=Number(tab.dataset.mode);render();});
 a.onchange=b.onchange=s.onchange=sources.onchange=render;
 function selectDay(daysAgo){
  const date = new Date(Date.now() + (8 - 24 * daysAgo) * 3600000).toISOString().slice(0, 10);
  a.value=b.value=date;
  render();
 }
 $('today').onclick=()=>selectDay(0);
 $('yesterday').onclick=()=>selectDay(1);
 function reset(){a.value=a.min;b.value=b.max;s.selectedIndex=sources.selectedIndex=0;mode=0;render();}
 $('reset').onclick=reset;
 if(filters){
  mode=filters.mode;
  s.value=[...s.options].some(o=>o.value===filters.scope)?filters.scope:'指南';
  if([...sources.options].some(o=>o.value===filters.source))sources.value=filters.source;
  a.value=filters.all ? a.min : filters.from;
  b.value=filters.all ? b.max : filters.to;
  render();
 }else reset();
}

const allowed = location.origin === 'https://ailgns.dev' && window.self === window.top;
if (!allowed) {
  put('message', '请在 https://ailgns.dev/admin/ai-report/ 单独打开此页。当前环境禁止登录。');
  return;
}

let activeKey = '', pending = null, ageTimer = 0;
function savedKey() {
  try { return (localStorage.getItem('fbKey') || '').trim(); }
  catch (_) { return ''; }
}

function clearReport() {
  clearTimeout(ageTimer);
  put('coverage', '');
  $('report').hidden = true;
  $('report').replaceChildren();
}

function lock(message = '', problem = false) {
  if (pending) pending.abort();
  pending = null;
  activeKey = '';
  $('key').value = '';
  clearReport();
  $('actions').hidden = true;
  $('login').hidden = false;
  $('saved').hidden = !savedKey();
  $('saved').disabled = $('key').disabled = $('open').disabled = false;
  $('message').classList.toggle('problem', problem);
  put('message', message);
}

function updatedAt(data) {
  const stamp = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  if (!data || !stamp.test(data.updated)) return NaN;
  if (!['notes', 'verified', 'days', 'visits', 'unique', 'rows'].every(k => Array.isArray(data[k]))) return NaN;
  if (typeof data.start !== 'string' || typeof data.end !== 'string' || !data.days.length) return NaN;
  return Date.parse(data.updated.replace(' ', 'T') + '+08:00');
}

function checkAge(updated) {
  const remaining = updated + 36 * 60 * 60 * 1000 - Date.now();
  $('stale').hidden = remaining >= 0;
  if (remaining >= 0) ageTimer = setTimeout(() => checkAge(updated), Math.min(remaining + 1, 60 * 60 * 1000));
}

function responseError(status) {
  if (status === 401 || status === 403) return '口令无效或无权查看这份报表，请核对工单后台口令。';
  if (status === 429) return '请求过于频繁，请稍后再试。';
  if (status === 503) return '报表服务暂不可用，可能尚未生成快照。请稍后重试或检查定时更新任务。';
  return '无法读取报表（HTTP ' + status + '）。请稍后重试。';
}

async function load(key, filters) {
  if (!key || pending) return;
  const request = new AbortController();
  pending = request;
  activeKey = '';
  $('key').value = '';
  clearReport();
  $('saved').disabled = $('key').disabled = $('open').disabled = $('refresh').disabled = true;
  $('message').classList.remove('problem');
  put(filters ? 'progress' : 'message', '正在验证口令并读取快照…');
  const timeout = setTimeout(() => request.abort(), 30000);
  let failure = '报表请求失败，请检查网络后重试。';
  try {
    const response = await fetch('/api/ai-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
      cache: 'no-store', credentials: 'omit', redirect: 'error', mode: 'same-origin',
      referrerPolicy: 'strict-origin', signal: request.signal
    });
    if (pending !== request) return;
    if (!response.ok) {
      lock(responseError(response.status), true);
      return;
    }
    failure = '报表数据缺失或格式不正确，请检查服务与快照。';
    const {data} = await response.json();
    if (pending !== request) return;
    const updated = updatedAt(data);
    if (!Number.isFinite(updated)) {
      lock(failure, true);
      return;
    }
    $('report').append($('layout').content.cloneNode(true));
    start(data, filters);
    checkAge(updated);
    activeKey = key;
    $('login').hidden = true;
    $('report').hidden = $('actions').hidden = false;
    $('refresh').disabled = false;
    put('progress', '已读取最新可用快照。');
  } catch (_) {
    if (pending === request) lock(request.signal.aborted ? '读取报表超时，请稍后重试。' : failure, true);
  } finally {
    clearTimeout(timeout);
    if (pending === request) pending = null;
  }
}

$('auth').onsubmit = event => {
  event.preventDefault();
  const key = $('key').value.trim();
  if (key) load(key);
  else { put('message', '请输入工单后台口令。'); $('key').focus(); }
};
$('saved').onclick = () => {
  const key = savedKey();
  if (key) load(key);
  else lock('未找到已保存的口令，请手动输入。');
};
$('refresh').onclick = () => {
  if (!activeKey) return;
  const from = $('from'), to = $('to');
  load(activeKey, {
    from: from.value, to: to.value, scope: $('scope').value, source: $('intentSource').value, mode,
    all: from.value === from.min && to.value === to.max
  });
};
$('logout').onclick = () => lock('已退出报表。');
// Remove the rendered snapshot and cancel in-flight requests before history caching.
window.addEventListener('pagehide', () => lock());
window.addEventListener('pageshow', event => { if (event.persisted) lock(); });
window.addEventListener('storage', event => {
  if (event.key === null || event.key === 'fbKey') lock('工单后台登录信息已更改，请重新验证。');
});
lock();
$('auth').hidden = false;
})();
