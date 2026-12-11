# 项目交接状态 · 言午的云学堂（yanwustudy）

## 当前 Harness

Claude Code（下一步交给 Antigravity 迭代）

## 宪法版本

SCOPE v1.4.0 sha=f333173a ACK

## 已完成

- 方案 v1、v2（历史稿）；动态说明书 `docs/云学堂说明书.md`（当前 v0.7，权威说明）。
- 登录自启：Windows 计划任务 `yanwustudy-autostart`（登录 30 秒后运行 `scripts\start.ps1`）。
- M1 初版（2026-12-11）：FastAPI 后端 + 原生前端 + 20 节课 + 6 种游戏 + 家长端；23 个 pytest 用例。
- 服务：`scripts\start.ps1` 启动（127.0.0.1:18780），`scripts\stop.ps1` 停止。
- 公网：Tailscale Funnel 443 → 127.0.0.1:18780，地址和关闭命令见本机 `data/访问地址.txt`（不进 Git）。
- Git：已推送到 https://github.com/LifeOS-Personal-Manager/F01yanwunormal2026 main（公开仓库），在原历史上提交，旧版本可从历史找回。
- 初始口令随机生成在 `data/初始密码.txt`（只存本机）；测试数据已清空，数据库为全新状态。
- 已登记到范围宪法（kind=code，gate=`uv run pytest`）；项目 `AGENTS.md`、`GEMINI.md` 含项目约定和范围宪法区块。

## 进行中

无。

## 下一步

1. 家长登录指挥中心修改初始密码和 PIN；按学校进度确认教材版本。
2. （已完成）登录自启：计划任务 `yanwustudy-autostart`，已实测可拉起服务。
3. 用 Antigravity 迭代：先看说明书第 2 章“📋 已规划”项与第 9 章待办；M2 = LLM 网关（Sub2API 主、DeepSeek 备）、内容工坊、AI 教官、TTS 预生成。
4. 办理国内轻量云 + 域名 + 备案，完成后迁移（M2.5）。
5. 范围宪法仓库和 projects.yaml 的改动尚未 git commit（家长说稍后一起提交）。

## 门禁结果

- 2026-12-11：范围门禁 PASSED，SG3 项目门禁 `uv run pytest` 23 passed。
- 浏览器走查：375px 和 1280px 下登录、首页、课程全流程、6 种游戏、Boss 战、奖励、机库、家长中心均正常；控制台无错误和警告。
- 公网：经 Funnel 两个入口 IP 访问 `/`、`/api/health`、静态文件均 200，未登录 `/api/home` 为 401；公网登录成功，Cookie 为 HttpOnly + Secure。
