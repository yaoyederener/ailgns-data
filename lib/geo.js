// 🚫 钱包连接地区与 IP 归属收集已于 2026-12-18 彻底停用（站长明确指示去除 IP/地区收集功能）。
// 仅保留空实现以兼容历史引用，不再读写任何地区、运营商或 IP 数据。
export const isRelay = () => false;
export const isDc = () => false;
export async function noteGeo() {}
export async function readGeo() { return []; }
