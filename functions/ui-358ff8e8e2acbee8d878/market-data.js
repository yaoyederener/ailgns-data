// Only fixed public, anonymous reads for the unlisted preview. Neither credentials
// nor request bodies nor client-selected upstream URLs are forwarded.
const market = /^(?:ailgns|lgns|plgns|glgns|nft|lp|rm|flgns|lend_(?:old|ailgns|lgns|glgns))$/
const flag = /^1$/
const day = /^20\d\d-\d\d-\d\d$/
const address = /^0x[\da-f]{40}$/i
const list = /^0x[\da-f]{40}(?:,0x[\da-f]{40}){0,79}$/i
const timestamp = /^\d{12,13}$/
const publicQueries = new Map([
  ...['guide','markets','totals','saved','games-top','sell-tax','debox-bot','px','kline',
      'fast','weekly','gale','flows','funds','power-cap','name-burns','name-genesis',
      'name-stolen','name-want','name-ai'].map(name => [name, {}]),
  ['book', { m:market, h:/^[a-z0-9]{1,36}$/i, fresh:flag }],
  ['fills', { m:market }],
  ['lpmatch', { _t:timestamp }],
  ['rank', { ticker:flag, board:/^(?:month|total)$/ }],
  ['bonus', { rank:flag }],
  ['oracle', { recent:day, proof:day, res:day }],
  ['candles', { i:/^(?:1m|5m|15m|30m|1h|4h|1d)$/, n:/^(?:[1-9]\d?|[1-4]\d\d|500)$/, m:market }],
  ['danmaku', { r:timestamp }],
  ['name-market', { f:flag }],
  ['name-pin', { r:timestamp }],
  ['name-logs', { a:address, t:/^0x[\da-f]{64}$/i }],
  ['who', { a:list }],
  ['cred', { a:list }],
  ['member', { vols:list }],
  ['u2d', { amt:/^[1-9]\d{0,30}$/, dir:/^(?:in|out)$/, chain:/^(?:bsc|polygon)$/ }]
])
const required = new Map([['member',['vols']],['who',['a']],['cred',['a']],['name-logs',['a','t']],['u2d',['amt','dir']]])
const headers = {
  'Content-Type':'application/json; charset=utf-8',
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow, noarchive',
  'Cross-Origin-Resource-Policy':'same-origin'
}
const fail = status => new Response('{"error":"public data unavailable"}', {status, headers})

export async function onRequest({request}) {
  if(request.method !== 'GET') return fail(405)
  const url = new URL(request.url)
  if(url.hostname !== 'sig-preview.ailgns-data.pages.dev' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return fail(404)
  if(request.headers.has('Origin') && request.headers.get('Origin') !== url.origin) return fail(403)
  const feed = url.searchParams.get('feed')
  const spec = publicQueries.get(feed)
  if(!spec || url.searchParams.getAll('feed').length !== 1) return fail(400)
  const target = new URL('https://ailgns.dev/api/' + feed)
  for(const [key, value] of url.searchParams) {
    if(key === 'feed') continue
    if(!Object.prototype.hasOwnProperty.call(spec,key) || !spec[key].test(value) || target.searchParams.has(key)) return fail(400)
    target.searchParams.set(key, value)
  }
  if((required.get(feed) || []).some(k => !target.searchParams.has(k))) return fail(400)
  // Share one cache key per advertised lifetime. Some edges serve an old
  // object on the first access after expiry and only refresh it afterwards.
  const ttl = {markets:60000, totals:60000, saved:30000, fills:10000, px:5000}[feed]
  if(ttl)target.searchParams.set('_t',String(Math.floor(Date.now()/ttl)*ttl))
  // Cloudflare's Workers runtime supports manual redirects. Never follow a redirect.
  async function fromOrigin(origin) {
    const controller = new AbortController()
    const timer = setTimeout(()=>controller.abort(), 12000)
    try {
      return await fetch(origin+target.pathname+target.search, {method:'GET',redirect:'manual',headers:{Accept:'application/json'},signal:controller.signal})
    } finally { clearTimeout(timer) }
  }
  const valid = res => res && res.ok && /application\/json/i.test(res.headers.get('content-type')||'')
  async function read() {
    // Both hosts are the site's production deployment, one via the custom domain.
    let data = await fromOrigin(target.origin).catch(()=>null)
    if(valid(data))return data
    if(data?.body) await data.body.cancel()
    return fromOrigin('https://ailgns-data.pages.dev')
  }
  try {
    let source = await read()
    // Preserve delta replies and the original freshness metadata. An outdated
    // order book must not be relabelled as a new quote.
    if(feed === 'book' && (Number(source.headers.get('x-age')) > 15000 || source.headers.get('x-book') === 'stale' || source.headers.get('x-hk-cache') === 'STALE')) {
      if(source.body) await source.body.cancel()
      target.searchParams.delete('h')
      target.searchParams.set('fresh','1')
      source = await read()
    }
    if(feed === 'name-market' && !target.searchParams.has('f') && source.ok) {
      const stored = await source.clone().json()
      if(Date.now() - stored.at > 90000) {
        target.searchParams.set('f','1')
        const updated = await read()
        if(updated.ok) source = updated
      }
    }
    if(!valid(source))return fail(source.ok?502:503)
    if(feed === 'markets' || feed === 'totals' || feed === 'px'){
      const snapshot = await source.clone().json()
      const age = Date.now() - snapshot.at
      if(!Number.isFinite(age) || age < -10000 || age > ttl + 15000) return fail(503)
      if(feed === 'totals' && (!snapshot.today || !Number.isFinite(snapshot.today.fills) ||
         !Number.isFinite(snapshot.today.fillDai))) return fail(503)
    }
    const result = new Headers(headers)
    for(const key of ['x-book','x-age']) if(source.headers.has(key)) result.set(key,source.headers.get(key))
    result.set('X-Public-Source', new URL(source.url||target.href).hostname)
    result.set('X-Source-Time', String(Date.now()))
    return new Response(source.body,{headers:result})
  } catch {return fail(504)}
}
