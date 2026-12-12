// Storage for the design preview is separate from the existing site.
;(() => {
  const prefix='ui-358ff8e8e2acbee8d878:public-v1:'
  for (const k of ['localStorage','sessionStorage']) {
    try {
      const storage=window[k]
      const scopedKeys=()=>Object.keys(storage).filter(key=>key.startsWith(prefix))
      Object.defineProperty(window,k,{value:{
        getItem:key=>String(key).startsWith('otc:book:')?null:storage.getItem(prefix+key),
        setItem:(key,v)=>{if(!String(key).startsWith('otc:book:'))storage.setItem(prefix+key,v)},
        removeItem:key=>storage.removeItem(prefix+key),
        clear:()=>scopedKeys().forEach(key=>storage.removeItem(key)),
        key:i=>scopedKeys()[i]?.slice(prefix.length)??null,
        get length(){return scopedKeys().length}
      }})
    }catch{}
  }
})()
;
// Design preview only. Anonymous public reads, no wallets.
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
   el.textContent='只读预览 · 已停用钱包、交易和外部跳转'
   clearTimeout(el.timeout);el.timeout=setTimeout(()=>el.remove(),2500)
 }
 window.open=()=>{warn();return null}
 for(const name of ['ethereum','bitkeep','okxwallet','trustwallet','tokenpocket','imToken','tronWeb','coinbaseWalletExtension','rabby','binancew3w','deboxWallet']){
  try{Object.defineProperty(window,name,{value:undefined,configurable:false})}catch{}
 }
 window.addEventListener('eip6963:announceProvider',e=>e.stopImmediatePropagation(),true)
 navigator.sendBeacon=()=>true
 try{Object.defineProperty(navigator,'serviceWorker',{value:{register:()=>Promise.reject(new Error('Preview')),getRegistrations:async()=>[],addEventListener:()=>{}}});Object.defineProperty(window,'Notification',{value:{permission:'denied',requestPermission:async()=>'denied'}})}catch{}
 // Use the same public responses and original rendering code as the main site.
 // All other requests, including app analytics and signed writes, stay disabled.
 const read = window.fetch.bind(window)
 window.__ailNet=1 // Do not let the old app cache replay synthetic previews.
 const feeds = new Set(('book markets guide saved totals games-top sell-tax debox-bot px kline fast weekly gale flows funds power-cap name-burns name-genesis name-stolen name-want name-ai fills lpmatch rank bonus oracle candles danmaku name-market name-pin name-logs who cred member u2d').split(' '))
 const readMethods = new Set(('eth_call eth_blockNumber eth_chainId eth_getLogs eth_getBalance eth_getBlockByNumber eth_getBlockByHash eth_getTransactionByHash eth_getTransactionReceipt eth_getCode eth_getTransactionCount eth_gasPrice').split(' '))
 const nodes = new Set(['https://rpc.anubispace.org','https://rpc2.anubispace.org','https://rpc3.anubispace.org','https://rpc.ailgns.dev','https://polygon-bor-rpc.publicnode.com','https://bsc-rpc.publicnode.com'])
 const updates = new Map()
 const statusKey=()=>{
   if(location.pathname!==prefix&&location.pathname!==prefix+"index.html")return
   const [,route,sub]=location.hash.split('?')[0].split('/')
   if(!route||route==='otc'||route==='trade'){
     if(sub==='markets')return 'markets'
     if(sub==='swap')return 'book:ailgns'
     return 'book:'+(sub||'ailgns')
   }
   return ({lpmatch:'lpmatch',names:'name-market',oracle:'oracle',fast:'fast',weekly:'weekly',rank:'rank',bonus:'bonus',chart:'candles'})[route]
 }
 function showStatus(){
   const label=document.getElementById('review-status')
   if(!label)return
   const key=statusKey(), state=updates.get(key)
   const name=key?.startsWith('book:')?'挂单':key==='name-market'?'域名市场':'数据'
   const old=state&&Date.now()-state.received>(key?.startsWith('book:')?24000:300000)
   const time=state?.at?new Date(state.at).toLocaleTimeString('zh-CN',{hour12:false}):''
   const bad=old||state?.failed
   label.dataset.state=bad?'stale':state?.at?'ok':'idle'
   label.textContent=!key?'只读预览 · 钱包已停用':bad?(time?'更新延迟 · 上次 '+time:name+'暂不可用')+' · 只读':time?name+' '+time+' · 只读':'正在读取'+name+' · 只读'
   label.title='来源 ailgns.dev 公开数据。时间为本地时区，钱包与交易已停用。'
 }
 addEventListener('hashchange',showStatus)
 setInterval(showStatus,4000)
 const blocked=()=>new Response('{"error":"read only preview"}',{status:403,headers:{'content-type':'application/json'}})
 window.fetch=async(input, init={})=>{
   const url=new URL(input.url||input,location.href)
   const method=(init.method||input.method||'GET').toUpperCase()
   const clean={credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:init.signal||input.signal}
   if(method==='POST' && nodes.has(url.origin) && url.pathname==='/' && !url.search){
     let body
     try {body=JSON.parse(init.body)} catch{return blocked()}
     const batch=Array.isArray(body)?body:[body]
     if(!batch.length||batch.some(i=>!i||i.jsonrpc!=='2.0'||!readMethods.has(i.method)))return blocked()
     return read(url.origin+'/',{...clean,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
   }
   if(method!=='GET'||url.origin!==location.origin)return blocked()
   const path=url.pathname.startsWith(prefix)?'/'+url.pathname.slice(prefix.length):url.pathname
   const feed=path.startsWith('/api/')?path.slice(5):''
   if(!feeds.has(feed))return blocked()
   const q=url.searchParams
   if(feed==='member'&&q.has('vols')){
     const sellers=[...new Set(q.get('vols').split(',').filter(a=>/^0x[0-9a-f]{40}$/i.test(a)))].slice(0,80)
     if(!sellers.length)return blocked()
     q.set('vols',sellers.join(','))
   }
   const key=feed==='book'?feed+':'+(q.get('m')||'ailgns'):feed
   const live=new URL(prefix+'market-data',location.origin)
   live.search=q.toString()
   live.searchParams.set('feed',feed)
   const tracked=['book','markets','lpmatch','name-market','oracle','fast','weekly','bonus','candles','rank'].includes(feed)
   try {
     const response=await read(live,clean)
     if(!response.ok||!response.headers.get('x-source-time'))throw Error('Data unavailable')
     if(tracked){
       const data=await response.clone().json()
       if(!data||data.error||feed==='lpmatch'&&!data.ok||feed==='book'&&!data.orders&&!data.same)throw Error('Invalid data')
       const serverNow=Number(response.headers.get('x-source-time'))
       const age=Number(response.headers.get('x-age')||0)
       const at=Number(data.at)>1e12?Number(data.at):serverNow-age
       if(feed==='book'&&(serverNow-at>24000||age>20000||response.headers.get('x-book')==='stale'))throw Error('Stale book')
       updates.set(key,{at,received:Date.now()-Math.max(0,serverNow-at)})
       showStatus()
     }
     return response
   } catch(e){
     if(tracked){updates.set(key,{...updates.get(key),failed:true});showStatus()}
     throw e
   }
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
 document.addEventListener('submit',e=>{e.preventDefault();if(e.target.id==='nm-f')return;e.stopImmediatePropagation();warn()},true)
 document.addEventListener('DOMContentLoaded',()=>{
   document.title='[只读预览] '+document.title
   const skin=document.querySelector('link[href*="refine/skin.css"]')
   if(!skin)return
   const note=document.createElement('div')
   note.setAttribute('data-nolang','')
   note.id='review-tools'
   note.innerHTML='<div><span id="review-status"></span><button type="button" id="preview-compare"></button></div>'
   const compare=note.querySelector('button')
   const render=()=>{
     compare.textContent=skin.disabled?'切回新版 ⇄':'对比原版 ⇄'
     compare.setAttribute('aria-label',skin.disabled?'切回新版样式':'查看原版样式')
   }
   compare.addEventListener('click',()=>{
     skin.disabled=!skin.disabled
     render()
     requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')))
   })
   document.body.prepend(note)
   showStatus()
   render()
 })
})()
