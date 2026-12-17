# 交接状态（跨 Harness 共享，以此为准，不依赖聊天记录）

## 当前 Harness
Antigravity 已在临时云开发服务器按 `.handoff/tasks/任务单-P1统一执行.md` 完成 P1 改版（T1 五项顶部导航 + T2 探索五模块与四分组 + T3 本机出生年月与学段推算 + T4 掌握即毕业与 30/90/180 天稀疏抽查 + `scripts/migrate_p1.py` 原子迁移脚本，程序 v3.5.0，说明书 v3.18），全量测试 `54 passed` 与四视口浏览器检查通过，已提交至分支 `p1-explore-growth` 交付家里电脑验收。

## 宪法版本
SCOPE v1.5.0 sha=fd727877 ACK

## 已完成
2026-12-17 P1 改版云端开发与测试完成（分支 `p1-explore-growth`，程序 v3.5.0，说明书 v3.18）：① T1 顶部导航改为「今日 · 探索 · 训练营 · 任务 · 机库」（`390px` 手机一行放下），复习并入今日作为常驻卡片（有到期题时高亮并显示题数），新增训练营 `#/camp` 汇集数学思维馆与英语短语馆，任务直达 `#/offline`，「试试声音」移至家长端，`🔔` 与 `#/coach` 保持现状并在 `.handoff/reports/P1交付报告.md` 详述；② T2 探索重组为五大模块（`literacy` 求知如渴·通识素质 50 节［语言表达 17 / 自然数理 13 / 音乐美术 6 / 自然&社会 14］、`tech` 解构世界·科技特长 0 节即将开放、`hoops` 奔赴热爱·篮球特长 3 节、`social` 社会交际 5 节、`family` 愉快假期·家庭探险 0 节即将开放），配 5 台原创模块机甲，旧 `#/sector/<pro|general|exp|quality>` 路由与 API 参数自动重定向，家长统计与能力雷达改为五模块口径；③ T3 家长端档案新增出生年月（独立存本机 `growth_profile`，任何孩子端响应、分享链接与日志零泄露），按 9 月 1 日前满 6 周岁入学及 2 月换下学期推算 `K / G1A…G6B` 并支持手动覆盖，58 节课全量补齐 `stage`（`G1A` 46 / `G1B` 12）与可选 `prereq`，前置能力掌握自动提前解锁下一学段；④ T4 落地五态掌握即毕业与毕业后第 30/90/180 天稀疏抽查（每日上限 2 题，答错退回复习中第 1 轮），支持家长手动标记毕业或重新学习，新增 `scripts/migrate_p1.py` 单事务原子迁移与前后快照核验脚本。
2026-12-17（Claude Code）方案定稿：D31–D32 导航与探索五模块、D33–D36 成长式自我迭代与多元互动、D37 五模块家长定义、D38 云端分支交接与清除规范全部经家长确认（说明书 v3.17）。
2026-12-17 v3.4.1 全站切换自然语音更新与发布（说明书 v3.10）：使用本机 `edge-tts` 按 A 组参数（中文 C1 晓晓 `zh-CN-XiaoxiaoNeural` `-7%`、英文 E3 Jenny `en-US-JennyNeural` `-12%`）离线预生成全站 **1,684 条**自然语音包落盘（缺失 `0` 条），新增 `scrub_personal_info` 隐私脱敏动态合成缓存，重启本机 `127.0.0.1:18780` 正式服务并推送至 GitHub `origin/main`。
2026-12-16 v3.4 正式更新与发布（Git 提交 `83ad316`，说明书 v3.9）：本机真实库热备校验，落地第二版暖色绘本视觉、陪伴伙伴「小云」、统一音频底座 `audio.js`、五路「试试声音」面板及三门示范课。

## 进行中
正式域名 `https://yanwustudy.trialmatch.xin` 当前仍运行 main 分支上的 v3.4.1；分支 `p1-explore-growth` 待家里电脑拉取验收与合并。

## 下一步
1. Claude 在家里电脑拉取 `origin/p1-explore-growth`，审阅完整 diff 与 `.handoff/reports/P1交付报告.md`，运行 `uv run pytest` 和浏览器验收；家长确认后合并到 `main`（并决定 `🔔`、教练页与拿不准学段课程是否需微调）。
2. 家里电脑执行真实数据迁移与 T5 运维修复：① 先运行 `scripts/backup_db.py` 热备真实库 `data/yanwustudy.db`；② 运行 `uv run python scripts/migrate_p1.py --db data/yanwustudy.db --snapshot-dir data/migrations` 并逐课核对 `before.json / after.json`；③ 将 `scripts/start.ps1` 改回后台启动并重建计划任务 `yanwustudy-autostart`，实测本机与正式域名 `https://yanwustudy.trialmatch.xin` 返回 `version: "3.5.0"`；④ 运行 `scripts/export_docs.py` 导出说明书 HTML 交给家长。
3. P1 正式上线验收后，下达 P2（每周课程规划器与自动补位流水线）。
4. 原有待办：用户核验真机自然语音效果；第二版故事化文案推广至其余课程。

## 门禁结果
2026-12-17 分支 `p1-explore-growth` 云端自查通过：基线 `uv run pytest` `47 passed, 1 warning` → 改版后 `54 passed, 1 warning`（零删除、零放宽）；构造旧版数据库原子迁移前后快照逐课一致、故障注入零改动、重复运行幂等；`390×844`、`768×1024`、`1024×768`、`1440×900` 四宽度无头 Chrome 检查全部零横向溢出、顶栏五项导航单行容纳且控制台 `0` 错误；全文本 UTF-8 无 BOM，`scripts/*.ps1` 纯 ASCII，全部前端模块 CSP 静态审计通过。
