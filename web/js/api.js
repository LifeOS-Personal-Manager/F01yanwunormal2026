// API 封装：统一处理登录失效（401）和时长锁定（423）。

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * 调用后端 API。
 * @param {string} path  例如 "/api/home"
 * @param {object} [body] 有 body 时用 POST（除非显式传入 method）
 * @param {string} [method] 可选 HTTP 方法（例如 "DELETE"）
 */
export async function api(path, body, method) {
  const m = method || (body === undefined ? "GET" : "POST");
  const opt = { method: m, credentials: "same-origin" };
  if (body !== undefined) {
    opt.headers = { "Content-Type": "application/json" };
    opt.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opt);
  } catch {
    throw new ApiError(0, "网络连接失败，请检查网络后再试");
  }
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON */ }
  if (!res.ok) {
    let msg = data && data.detail;
    if (Array.isArray(msg)) {
      const first = msg[0];
      const loc = Array.isArray(first?.loc) ? first.loc[first.loc.length - 1] : "";
      msg = loc ? `字段“${loc}”格式不对，请检查填写范围` : "填写的内容格式不对，请检查";
    }
    throw new ApiError(res.status, msg || `请求失败（${res.status}）`);
  }
  return data;
}
