// Storage for the design preview is separate from the existing site.
;(() => {
  const prefix='ui-358ff8e8e2acbee8d878:'
  for (const k of ['localStorage','sessionStorage']) {
    try {
      const storage=window[k]
      const scopedKeys=()=>Object.keys(storage).filter(key=>key.startsWith(prefix))
      Object.defineProperty(window,k,{value:{
        getItem:key=>storage.getItem(prefix+key),
        setItem:(key,v)=>storage.setItem(prefix+key,v),
        removeItem:key=>storage.removeItem(prefix+key),
        clear:()=>scopedKeys().forEach(key=>storage.removeItem(key)),
        key:i=>scopedKeys()[i]?.slice(prefix.length)??null,
        get length(){return scopedKeys().length}
      }})
    }catch{}
  }
})()
;// Local fixtures for the unmodified AiLGNS order book, chart and loan views.
// All balances, addresses, prices and totals are invented for the preview.
(() => {
  'use strict'
  const started = Math.floor(Date.now() / 1000)
  const addr = i => '0xd' + (0xe00 + i).toString(16).padStart(3,'0') +
    '0'.repeat(32) + (0xb000 + i*37).toString(16).padStart(4,'0')
  const units = (n,d=18) => BigInt(Math.round(n*1e8))*10n**BigInt(d-8)
  const pack = values => '0x' + values.map(x => BigInt(x).toString(16).padStart(64,'0')).join('')
  // dex reference, OTC midpoint, tick, typical order size, decimals, 24h volume
  const pairs = {
    ailgns:[125,123.25,.09,1,18,345610],
    lgns:[.075,.0396,.0001,4000,9,196420],
    glgns:[83000,82000,37.5,.002,18,59700],
    plgns:[.15,.146,.0001,1000,9,14706],
    lp:[500000,500000,380,.0002,18,16920],
    nft:[520,520,5,1,0,23150]
  }
  const entries = fn => Object.fromEntries(Object.entries(pairs).map(([k,v])=>[k,fn(v,k)]))
  const markets = entries(([,px,,,,vol])=>({px,vol,more:false}))
  const guide = entries(([dex,mid,tick])=>({buy:(mid-tick)/dex,sell:(mid+tick)/dex,n:{buy:25,sell:30}}))
  function orderBook(key) {
    const loan = key.startsWith('lend_')
    const mk = key.replace(/^lend_/,'')
    const [dex,mid,tick,size,dec] = Object.hasOwn(pairs,mk) ? pairs[mk] : pairs.ailgns
    const rows = []
    const empty = mk==='old' || !Object.hasOwn(pairs,mk)
    const count = empty ? 0 : loan || mk==='nft' ? 8 : 20
    for(let i=0;i<count;i++){
      const maker=addr(i+1), side=i%2, level=Math.floor(i/2)
      const expiry=started + 15000 + i*84723
      if(loan){
        const principal=[100,300,500,1000][level]
        const term=[7,15,30,60][level]
        const interest=Math.max(.02,.05*term/30)
        rows.push(side ? 0 : maker,side ? maker : 0,side,0,expiry,term*86400,0,
          units(principal*1.5/mid,dec),units(principal),units(principal*(1+interest)))
      } else {
        const px=mid+tick*(side?1:-1)*(level+1)
        if(mk==='nft') rows.push(maker,side,1,expiry,side?7600+i:0,units(px))
        else {
          const quantity=size*[2,5,1.5,8,3,10,4.5,18,12,6][level]*(side?1:1.2)
          const coins=units(quantity,dec), dai=units(quantity*px)
          const [give,want]=side?[coins,dai]:[dai,coins]
          rows.push(maker,side,1,expiry,give,want,i%4===2?give*3n/4n:give)
        }
      }
    }
    const out = {from:15300,count:15300+count,orders:pack([32,count,...rows]),
      older:[],old:[],h:'preview-'+key+'-'+started,at:started}
    if(!empty && !['nft','lp'].includes(mk)){
      const poolTokens=mk==='glgns'?164:mk==='ailgns'?81000:68000000
      const tokenRes=units(poolTokens,dec), daiRes=units(poolTokens*dex)
      out.reserves=pack(['glgns','plgns'].includes(mk)?[daiRes,tokenRes,started]:[tokenRes,daiRes,started])
    }
    if(key==='ailgns') out.qinfo=pack([units(600),units(72),units(528),10309278350515463n,8,0,units(332),units(40131),units(401.31)])
    return out
  }

  function candles(query,px){
    const interval=query.get('i') || '15m'
    const step=({m:60,h:3600,d:86400,w:604800}[interval.slice(-1)]||60)*(parseInt(interval,10)||1)
    const end=Math.floor(started/step)*step
    const n=Math.min(500,Math.max(1,Number(query.get('n'))||160))
    const price=i=>px*(1+0.00012*i+.012*Math.sin(i*.17)+.009*Math.sin(i*.048)+.004*Math.sin(i*1.84))
    const c=Array.from({length:n},(_,index)=>{
      const i=index-n+1,o=price(i-1),cl=price(i),spread=.0018*px*(1+Math.abs(Math.sin(i)))
      return [end+step*i,o,Math.max(o,cl)+spread,Math.min(o,cl)-spread,cl,Math.round(460+248*Math.sin(i*2.12))]
    })
    return {ok:true,c,cur:px,done:true}
  }
  const tokens=[
    ['AiLGNS',125,3.07,'core'],['LGNS',.075,1.84,'core'],['gLGNS',83000,-1.17,'eco'],
    ['DAI',1,.01,'major'],['USDT',1.0001,-.02,'major'],['fLGNS',1.18,3.2,'aiswap'],
    ['AAPL',259.7,2.25,'stock'],['NVDA',188.3,-1.32,'stock']
  ].map(([sym,px,c24,cat],i)=>{
    const slug=sym.toLowerCase(),pool=addr(100+i),quoteSym=sym==='DAI'?'USDT':'DAI'
    const vol24=markets[slug]?.vol || Math.round(492000/(i+1))
    const liq=vol24*14, dex=cat==='aiswap'?'AiSwap':'RocketSwap'
    return {slug,sym,px,c24,c5m:c24*.04,c1h:c24*.16,c6h:c24*.42,cat,pool,activePool:pool,
      pools:[{pool,dex,quoteSym,liq,vol24}],quoteSym,addr:addr(40+i),dex,vol24,liq,
      ico:'icons/tokens/'+slug+'.png',dec:pairs[slug]?.[4]||18,name:sym,
      buys24:236-i*11,sells24:211-i*13,holders:9360-i*720,fdv:liq*11,
      trade:pairs[slug]?'#/otc/'+slug:'#/stocks/coins',
      spark:Array.from({length:28},(_,j)=>px*(1+(j-27)*c24/2700+.005*Math.sin(j*(i+1))))}
  })
  function marketData(q){
    const total=k=>tokens.reduce((n,t)=>n+t[k],0)
    if(q.get('act')==='ohlcv') return candles(q,tokens.find(t=>t.pool===q.get('pool'))?.px||125)
    if(q.get('act')==='token'){
      const name=(q.get('q')||'').toLowerCase()
      const token=tokens.find(t=>t.slug===name || t.addr===name)
      if(!token)return {ok:false,error:'演示数据不包含此币种'}
      const trades=Array.from({length:12},(_,i)=>{
        const d=120+i*19
        return {tx:addr(i)+'0'.repeat(24),a:addr(i),d,q:d/token.px,t:started-i*118,s:i%3?'b':'s'}
      })
      const holders=Array.from({length:12},(_,i)=>({a:addr(i+6),tag:'示例',pct:5/(i+1),amt:5000/(i+1)}))
      return {ok:true,token,trades,holders,audit:{}}
    }
    return {ok:true,tokens,at:started,stats:{totalTokens:tokens.length,pricedTokens:tokens.length,
      activePools:tokens.length,totalVol24:total('vol24'),totalLiq:total('liq')}}
  }
  window.demoBook=(path,query=new URLSearchParams())=>{
    const key=query.get('m') || 'ailgns'
    switch(path){
      case '/api/book':return orderBook(key)
      case '/api/fills':{
        const [,mid,tick,,,vol]=Object.hasOwn(pairs,key)?pairs[key]:pairs.ailgns
        const list=Array.from({length:240},(_,i)=>({
          px:mid+Math.round(4*Math.sin(i*.54)-i/50)*tick,
          dai:vol/240*(1+.58*Math.sin(i*Math.PI/6)),t:started-360*i
        }))
        return {list}
      }
      case '/api/who':{
        const n={}
        for(const [i,label] of [[1,'mint'],[4,'echo'],[9,'violet'],[12,'river']]){
          if(query.get('a')?.includes(addr(i)))n[addr(i)]={p:[label+'.ailgns'],o:[]}
        }
        if(Object.keys(n).length)return {n}
        return
      }
      case '/api/cred':{
        const entries=[1,4,7,8,10,15].filter(i=>query.get('a')?.includes(addr(i)))
        if(!entries.length)return
        return Object.fromEntries(entries.map(i=>[addr(i),{lv:(i%3)+1,n:30+i,vol:i*800,wk:null}]))
      }
      case '/api/guide':return guide
      case '/api/sell-tax':return {lgns:.498}
      case '/api/markets':return {m:markets,at:started}
      case '/api/totals':return {today:{fillDai:373184.82,fills:816}}
      case '/api/saved':return {all:{dai:135263,n:6280}}
      case '/api/candles':return candles(query,pairs[key]?.[0]||125)
      case '/api/anubis-market':return marketData(query)
    }
  }
})()


;
// In-memory examples for public data views. No wallet, admin, or write handlers.
(() => {
  'use strict'
  const now=Date.now(), hr=3600000, day=24*hr, sec=Math.floor(now/1000)
  const date=ms=>new Date(ms+8*hr).toISOString().slice(0,10)
  const midnight=Math.floor((now+8*hr)/day)*day-8*hr
  const monday=midnight-((new Date(midnight+8*hr).getUTCDay()+6)%7)*day
  const cutoff=midnight+15*hr+(now>=midnight+15*hr?day:0)
  const round=date(cutoff)
  const names=['luna','nova','orbit','aria','frost','horizon','nori','echo','ivy','ace','aster','mint']
  const address=i=>'0xded0'+'0'.repeat(32)+(45000+i*19).toString(16)
  const players=names.map((label,i)=>({name:label+'.ailgns',ps:[(124.985+i*.011).toFixed(3),(125.28-i*.038).toFixed(3)]}))
  const last={
    at:cutoff-day+7*hr, day:date(cutoff-day), px:124978, pxRaw:124.97823, dec:3,
    blockTime:Math.floor((cutoff-day+6.5*hr)/1000), block:21103420, b0:21102340,b1:21105940,
    jackpot:{winners:[],pool:720,each:0},n:players.length,guesses:players.length*2
  }
  function oracle(q){
    if(q.has('recent')) return {day:round,list:[]}
    const drawing={dec:3,day:date(cutoff-day),cutoff:cutoff-day,from:cutoff-day+6*hr,to:cutoff-day+7*hr,
      list:players,res:now>last.at?last:null}
    return {round,cutoff,dec:3,drawing,players,last:now>last.at?last:{...last,day:date(cutoff-2*day),at:last.at-day},
      funds:{px:125,ail:5.2,dai:78,owed:0,otc:{px:125,n:98,vol:12650,at:now-80000,src:'otc24'}},
      daily:{on:true,each:10,prize:10,top:3,from:'2026-11-16',cool:7},pays:[],history:[]}
  }
  function pool(poolId,queuedCount,ailQueuedNum,tokBQueuedNum) {
    const regular=poolId==='lgns'
    const tokBSym=regular?'LGNS':'gLGNS'
    const tokBQueuedAilEq=tokBQueuedNum*(regular?.075:83000)/125
    const matchableAilEq=Math.min(ailQueuedNum,tokBQueuedAilEq)
    return {
      id:'demo-'+poolId,poolId,poolName:'AiLGNS / '+tokBSym,title:'演示期 · '+tokBSym,
      tokBSym,tokBDec:regular?9:18,status:'open',unlimited:true,createdAt:now-18*hr,closeAt:now+30*hr,
      launchAt:now+54*hr,lockDays:30,settleEveryDays:3,countdownDays:2,processDays:1,
      queuedCount,ailQueuedNum,ailQueuedDai:ailQueuedNum*125,tokBQueuedNum,tokBQueuedAilEq,
      tokBQueuedDai:tokBQueuedAilEq*125,matchableAilEq,matchableTotalDai:matchableAilEq*250,
      ailFillPct:100*matchableAilEq/tokBQueuedAilEq,tokBFillPct:100*matchableAilEq/ailQueuedNum
    }
  }
  const match={
    ok:true,open:true,isAdmin:false,
    cfg:{vault:'0xDEMO…仅供预览',paused:false,minEntryDai:10,lockDays:30,settleEveryDays:3,recoupBps:350,
      matchPriority:['lgns','glgns'],updatedAt:now},
    chain:{ailPx:125,lgnsPx:.075,glgnsPx:83000},
    batches:[pool('lgns',86,322.75,696500),pool('glgns',56,204.6,.225)],
    stats:{openBatches:2,activeBatches:5,totalDistributedNetAil:124.058},
    myEntries:[],myPayouts:[],mySummary:{}
  }
  const domainLabels=['sky','星河','oasis','helix','光年','alpha','tea','forest','月光','green','orbit','pulse']
  const list=domainLabels.map((label,id)=>({
    id,t:'ailgns',label,tid:(id+4999).toString(16).padStart(64,'0'),maker:address(id),O:address(18),
    sell:true,open:true,expired:false,expiry:sec+7*86400,exp:sec+86400*(180+id*4),
    price:String(BigInt([850,210,25,96,85,64,725,18,136,22,75,50][id])*10n**18n)
  }))
  const g=Object.fromEntries(list.slice(0,6).map((x,i)=>[x.tid,i*132+30]))
  const top=names.map((label,i)=>({name:label+'.ailgns',a:address(i),vol:850420/(i+1),n:460-32*i,tier:Math.min(4,Math.ceil(i/2))}))
  const weekly={
    on:true,demo:true,pre:false,rules:{top:5,burnDays:3,burnMin:50,from:'2026-11-16',cap:3},cyc:date(monday),to:date(monday+6*day),endAt:monday+7*day,
    pool:{avail:635.5,owed:0},pays:[],
    top:top.slice(0,5).map((x,i)=>({...x,amt:635.5*(5-i)/15,fee:48.7*(5-i),share:(5-i)/15}))
  }
  const balance=i=>1250000+Math.round(58000*Math.sin(i*.61)+i*8500)
  const days=Array.from({length:30},(_,i)=>{
    const start=balance(i-30),end=balance(i-29),buy=Math.round(123500+18000*Math.sin(i))
    return {date:date(midnight+(i-29)*day),final:i<29,pool_dai_start:start,pool_dai_end:end,
      price_end:125+3*Math.sin((i-29)*.42),buy_dai:buy,sell_dai:buy+start-end,buy_n:173+i%9,sell_n:152+i%6,
      buy_max:8500,sell_max:6110}
  })
  // The local funds renderer checks the published pool IDs and order. Balances are fictional.
  const poolIds=['0x27cb55ee75e777ff972b74b6e68782d12bd4ec46', '0xcc95906da4b92b3a5c4b187553050df0f90eae08', '0x85ff1e15cabca867f244b9c2465227477f251972', '0x0664f1369209677fecb279f5ec3df1e53a22212e', '0x589b441a19fdfd28aee5e57891a842e96d91de31', '0xf1fb9ce9472dec231bced60d6aa729f5e403020b', '0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0']
  const pools=[[1420900,4200,5400],[3250,780500,0],[236500,600,1200],[116000,9960,846],[87000,2060,0],[41800,4260,0],[1250000,10000,0]]
  const fixtures={
    '/api/lpmatch':match,
    '/api/name-market':{list},'/api/name-genesis':{g,n:10000,day:0,recent:[],pool:326.8,newest:names.slice(1,5).map((nm,i)=>({nm,ago:90+i*240})),list:list.slice(0,6).map(x=>x.label+'.ailgns')},
    '/api/name-ai':{at:now,picks:[
      {t:'ailgns',id:1,tag:'中文双字',why:'「星河」两个字，读音清楚，适合作为中文主名字。'},
      {t:'ailgns',id:3,tag:'品牌相关',why:'与 Helix 同名，容易与社区联系起来。'},
      {t:'ailgns',id:6,tag:'英文短词',why:'三个字母组成的日常单词，方便口述。'},
      {t:'ailgns',id:8,tag:'中文双字',why:'常用词，便于他人直接输入。'}
    ]},
    '/api/name-want':{list:['sunrise','北极星','oasis'].map((label,i)=>({
      id:i+1,name:label+'.ailgns',by:address(i+4),price:[32,45,25][i],at:now-(4+i)*60000
    }))},
    '/api/name-stolen':{list:[]},'/api/name-owned':{list:[]},'/api/name-pin':{pins:[]},
    '/api/name-logs':{to:21109667,l:[]},'/api/name-burns':{n:92,list:['azure','star','light'].map((label,i)=>({label,no:1034+125*i,t:now-(1+i*7)*hr,from:address(25+i)}))},
    '/api/bonus':{day:date(now),round:26,goal:500,pool:{avail:326.8},draws:[],all:{w:218,today:83}},
    '/api/weekly':weekly,
    '/api/flows':{days,updated:now},
    '/api/v1/power':{totalActivePower:4210000,participants:2647,today:{newPower:16420}},
    '/api/v1/overview':{latest:{new_users_24h:56,volume_24h_usd:245630}},
    '/api/funds':{at:now,prev:null,f:pools.map(([dai,ail,lgns],i)=>({a:poolIds[i],dai,ail,lgns}))},
    '/api/kline':{c:Array.from({length:24},(_,i)=>{
      const t=Math.floor(now/hr)-(23-i),p=124.3+Math.sin(i/2),c=124.3+Math.sin((i+1)/2)
      return [t*3600,p,Math.max(p,c)+.16,Math.min(p,c)-.19,c]
    })},
    '/api/px':{r:'0x'+[10000n*10n**18n,1250000n*10n**18n,BigInt(sec)].map(x=>x.toString(16).padStart(64,'0')).join('')},
    '/api/danmaku':{list:[]}
  }
  window.demoData=(path,q)=>{
    if(path==='/api/member'&&q.has('vols'))return {vols:Object.fromEntries(top.map(x=>[x.a,Math.round(x.vol)]))}
    if(path==='/api/who'){
      const addresses=q.get('a')||''
      return {n:Object.fromEntries(top.filter(x=>addresses.includes(x.a)).map(x=>[x.a,{p:[x.name],o:[]}]))}
    }
    if(path==='/api/bonus'&&q.has('rank')) {
      return {round:26,w:218,list:top.map((x,i)=>({a:x.a,n:19-i,t:32-i*2,td:i%3!==0,gn:1,g:[[1800+i*48,names[i]]]}))}
    }
    if(path==='/api/gale')return {ok:true,lim:{DAI:[10,10000],USDT:[10,10000]},fix:{PD:1.5,PU:1.5,BU:1.5,BD:1.5}}
    if(path==='/api/fast'){
      const r=Math.floor(Date.now()/600000)
      const draws=[7,3,6,1,8,0,4,7,5,9].map((d,i)=>({d,r:r-1-i,b:21108000-i*600}))
      return {r,ends:(r+1)*600,open:true,trial:true,multi:true,tk:65,by:[7,2,13,4,12,5,3,9,4,6],
        pot:58.5,carry:0,draws,done:[],trend:[]}
    }
    if(path==='/api/oracle')return oracle(q)
    if(path==='/api/rank'){
      const d=new Date(now+8*hr)
      return {ym:date(now).slice(0,7),end:Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)-8*hr,badges:{},
        top:q.has('ticker')?[]:top,hof:[],mil:[],ev:[]}
    }
    return fixtures[path]
  }
})()

;
// Design preview only. Live data and wallet interactions stay outside this version.
(() => {
 try{if(!localStorage.getItem('ail:lang'))localStorage.setItem('ail:lang','zh')}catch{}
 const prefix='/ui-358ff8e8e2acbee8d878/'
 const warn=()=>{
   let el=document.getElementById('preview-notice')
   if(!el){
     el=document.createElement('div');el.id='preview-notice'
     el.style.cssText='position:fixed;bottom:40px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#222;color:white;border-radius:20px;font:14px/1.5 system-ui;padding:10px 18px;width:max-content;max-width:94%'
     document.body.append(el)
   }
   el.textContent='设计预览 · 未连接外部服务或真实钱包'
   clearTimeout(el.timeout);el.timeout=setTimeout(()=>el.remove(),2500)
 }
 window.open=()=>{warn();return null}
 for(const name of ['ethereum','bitkeep','okxwallet','trustwallet','tokenpocket','imToken','tronWeb','coinbaseWalletExtension','rabby','binancew3w','deboxWallet']){
  try{Object.defineProperty(window,name,{value:undefined,configurable:false})}catch{}
 }
 window.addEventListener('eip6963:announceProvider',e=>e.stopImmediatePropagation(),true)
 navigator.sendBeacon=()=>true
 try{Object.defineProperty(navigator,'serviceWorker',{value:{register:()=>Promise.reject(new Error('Preview')),getRegistrations:async()=>[],addEventListener:()=>{}}});Object.defineProperty(window,'Notification',{value:{permission:'denied',requestPermission:async()=>'denied'}})}catch{}
 const u256=v=>BigInt(v).toString(16).padStart(64,'0')
 const unit=10n**18n
 function rpc(r){
   if(!r)return {}
   const entry=r.params?.[0]||{}
   let result='0x'+u256(0).repeat(16)
   if(r.method==='eth_chainId')result='0x1a3a'
   if(r.method==='eth_blockNumber')result='0x1421ba3'
   if(r.method==='eth_getLogs')result=[]
   const pair=String(entry.to).slice(0,8).toLowerCase()
   const sig=entry.data?.slice(0,10)
   const valuesByMethod={
     '0x18160ddd':(pair==='0xc5029d'?100n:100000n)*unit,
     '0x0dfe1681':'0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB',
     '0xaeb8ce9b':1, '0x97a5d5b5':1, '0x8935ced5':3200, '0x76671808':11,
     '0x5ce84e86':(entry.data?.includes('c5029d')?52n:50000n)*unit
   }
   if(sig in valuesByMethod)result='0x'+u256(valuesByMethod[sig])
   if(sig==='0x4a4aac1a')result='0x'+u256(0).repeat(2)+u256(5000)
   if(sig==='0x13b0be33' && entry.data.length>=74)result='0x'+u256(BigInt('0x'+entry.data.slice(10,74))/125n)
   if(sig==='0x0902f1ac'){
     const values=({'0xc5029d':[260000n*unit,495000000n*10n**9n],'0xbfaae8':[83000n*unit,125n*unit],'0x0a1cce':[10000n*unit,1250000n*unit],'0x32a458':[10000000000000000n,750000n*unit],'0x882df4':[1500000n*unit,10000000000000000n],'0x8c4ea5':[830000n*unit,10n*unit]})[pair]||[unit*500000n,unit*500000n]
     result='0x'+values.map(u256).join('')+u256(Math.floor(Date.now()/1000))
   }
   return {id:r.id,jsonrpc:'2.0',result}
 }
 window.previewReads=new Set()
 window.fetch=async (input,init={})=>{
   const url=new URL(input.url||input,location.href)
   const path=url.pathname.startsWith(prefix)?'/'+url.pathname.slice(prefix.length):url.pathname, q=url.searchParams
   window.previewReads.add(path)
   let data={},body
   try {body=JSON.parse(init.body)}catch{}
   if(Array.isArray(body)&&body[0]?.method)data=body.map(rpc)
   else if(body?.method)data=rpc(body)
   else if((init.method||input.method||'GET').toUpperCase()==='GET'){
     data=window.demoBook?.(path,q)??window.demoData?.(path,q)??{}
   }
   return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}})
 }
 document.addEventListener('click',event=>{
   const a=event.target.closest('a[href]')
   const block=()=>{event.preventDefault();event.stopImmediatePropagation();warn()}
   const target=event.target.closest('button,[role="button"],a')
   if(target && /连接钱包|連接錢包|connect wallet|지갑 연결|वॉलेट कनेक्ट/i.test(target.innerText||''))return block()
   if(a){
     const url=new URL(a.href,location.href)
     if(url.origin!==location.origin)return block()
     if(url.pathname.startsWith(prefix+'play/g/'))return block()
     if(!url.pathname.startsWith(prefix)){
       if(url.pathname==='/'||/^\/(?:play|reference|otc-guide|app)(?:\/|$)/.test(url.pathname)){
         a.href=prefix+url.pathname.substring(1)+url.search+url.hash
       }else return block()
     }
   }
   if(event.target.closest('[data-group],[data-connect],.wallet-connect,[data-wallet],#otc-connect,#otc-top-c,#dw-wallet,.debox-group'))return block()
 },true)
 document.addEventListener('submit',e=>{e.preventDefault();e.stopImmediatePropagation();warn()},true)
 document.addEventListener('DOMContentLoaded',()=>{
   document.title='[预览] '+document.title
   const note=document.createElement('div')
   note.setAttribute('data-nolang','')
   note.style.cssText='font:11px/1.35 system-ui;color:#61646f;background:#f6f7fa;text-align:center;padding:4px 0;letter-spacing:.03em'
   note.textContent='设计预览 · 示例数据 · 不连接钱包'
   document.body.prepend(note)
// In-place A/B comparison in the preview notice. Keep current route, form and book state.
;(function(){
 const skin=document.querySelector('link[href*="refine/skin.css"],link[href="/preview/skin.css"]')
 if(!skin)return
 const bar=document.createElement('div')
 bar.style.cssText='display:flex;align-items:center;justify-content:space-between;max-width:1120px;padding:0 14px;height:27px;margin:auto;font:11px/1.3 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;letter-spacing:.005em'
 const label=document.createElement('span')
 const compare=document.createElement('button')
 compare.type='button'
 compare.id='preview-compare'
 compare.style.cssText='display:inline-flex;align-items:center;gap:4px;font:600 12px/1.3 system-ui;color:inherit;background:none;border:0;box-shadow:none;padding:3px;min-height:26px;border-radius:5px;cursor:pointer'
 const render=()=>{
  const original=skin.disabled
  label.textContent=(original?'原版样式':'新版样式')+' · 示例数据 · 钱包已停用'
  compare.textContent=original?'切回新版 ⇄':'对比原版 ⇄'
  compare.setAttribute('aria-label',original?'切回新版样式':'查看原版样式')
 }
 compare.addEventListener('click',()=>{
  skin.disabled=!skin.disabled
  render()
  requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')))
 })
 bar.append(label,compare)
 note.style.cssText='color:#705c9f;background:#f2efff'
 note.replaceChildren(bar)
 render()
})()

 })
})()
