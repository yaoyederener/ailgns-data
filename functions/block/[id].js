// 🔗 钱包把本站当成区块浏览器时，点区块会打开 /block/<区块号>：直接跳到中文账本 #/scan。
export function onRequestGet({ request }) {
  return Response.redirect(new URL("/#/scan", request.url).toString(), 302);
}
