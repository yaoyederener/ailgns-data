// 放进每个游戏页最前面的小脚本（和游戏同源、受同样的 CSP 约束）。
// 只做四件事：1 存储不可用时退回内存存储 2 去掉 Service Worker / 钱包对象 3 把 window.open 变成空操作 4 第一次触摸 / 点击 / 按键时告诉外层页面「开始玩了」（只是一条消息，不带任何标识）。
export const SHIM_FILE = "__arcade_shim.js";
export const shimSource = (slug) => `(function(){
  "use strict";
  var SLUG=${JSON.stringify(slug)};
  function mem(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}
  ["localStorage","sessionStorage"].forEach(function(n){var ok=false;try{ok=!!window[n]&&(window[n].setItem("__t","1"),window[n].removeItem("__t"),true)}catch(e){}if(!ok){try{Object.defineProperty(window,n,{value:mem(),configurable:true})}catch(e){}}});
  try{delete Navigator.prototype.serviceWorker}catch(e){}
  ["ethereum","web3","solana","tronWeb","okxwallet","phantom"].forEach(function(n){try{Object.defineProperty(window,n,{get:function(){return undefined},set:function(){},configurable:false})}catch(e){}});
  try{window.open=function(){return null}}catch(e){}
  var sent=false;function go(){if(sent)return;sent=true;try{parent.postMessage({ailgnsArcade:1,event:"start",slug:SLUG},"*")}catch(e){}}
  ["pointerdown","touchstart","keydown","mousedown"].forEach(function(t){addEventListener(t,go,{capture:true,passive:true})});
})();\n`;
