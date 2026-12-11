// API 封装：统一处理登录失效（401）和时长锁定（423）。

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * 调用后端 API。
 * @param {string} path  例如 "/api/home"
 * @param {object} [body] 有 body 时用 POST
 */
export async function api(path, body) {
  const opt = body === undefined
    ? { credentials: "same-origin" }
    : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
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
    if (Array.isArray(msg)) msg = "填写的内容格式不对，请检查";
    throw new ApiError(res.status, msg || `请求失败（${res.status}）`);
  }
  return data;
}
