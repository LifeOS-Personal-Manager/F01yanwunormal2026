# 交接状态（跨 Harness 共享，以此为准，不依赖聊天记录）

## 当前 Harness
Antigravity 已根据用户授权完成全站 A 组自然语音包（1,684 条 C1 晓晓 `-7%` + E3 Jenny `-12%` 本地 MP3）与隐私脱敏动态自然语音合成升级（程序 v3.4.1，说明书 v3.10），并重启发布至正式环境与 GitHub 主分支。

## 宪法版本
SCOPE v1.5.0 sha=fd727877 ACK

## 已完成
2026-12-17 v3.4.1 全站切换自然语音更新与发布（说明书 v3.10）：针对用户反馈“使用过程中仍是机器声音”，经用户明确授权后：① 使用本机 `edge-tts` 按 A 组参数（中文 C1 晓晓 `zh-CN-XiaoxiaoNeural` `-7%`、英文 E3 Jenny `en-US-JennyNeural` `-12%`，音高 `+0Hz`）离线预生成全站 58 节课（欢迎语、精讲、练习/挑战题干与听音、情景分支）、英语大冒险（111 词、36 句、48 条日常短语与情境、38 场情景对话）及全部互动教具共 **1,684 条**自然语音包落盘（缺失 `0` 条）；② 新增 `scrub_personal_info` 隐私脱敏（自动剔除孩子昵称/英文名/电话/邮箱）+ 常驻 `edge-tts` 动态合成缓存（Tier 2），仅在断网离线时回退本机 SAPI（Tier 3）；③ 全套缓存版本升级至 `v3.9-neural-a1` / `?v=20261216e` 并清理旧版机器音 `.wav` 缓存，更新说明书至 v3.10 并导出 `docs/export/云学堂说明书_v3.10_2026-12-16.html`，重启 `127.0.0.1:18780` 正式服务并同步推送至 GitHub `origin/main`。
2026-12-16 v3.4 正式更新与发布（Git 提交 `83ad316`，说明书 v3.9）：① 执行 `scripts/backup_db.py` 对本机真实数据库 `data/yanwustudy.db` 完成在线热备与 `PRAGMA integrity_check` 校验（备份至 `data/backups/yanwustudy_20261216_185528_632930.db`）；② 启动本机 `127.0.0.1:18780` 正式服务并联通 `https://yanwustudy.trialmatch.xin`；③ 更新说明书至 v3.9 并推送至 GitHub `origin/main`。
2026-12-16 第一批改版实施（程序 v3.4，说明书 v3.8）：落地第二版暖色绘本视觉与陪伴伙伴「小云」，机库保留五级成长机甲；新增单一 `AudioContext` + 单一 `<audio>` 统一音频底座 `audio.js` 与五路「试试声音」面板 `sound_check.js`，修复三条静默吞错路径；落地「今日 · 探索 · 复习 · 机库」导航、`pro-01` 凑十法全课、`pro-29` 英语开口跟读、`gen-01` 四季同一棵树、家长五分区独立总览，修复重复推首课、退出丢学科位置与家长预览污染 `localStorage`。
评审 03 · 家长确认第二版方向。新增 .handoff/out/ux-v3/中英文选声.html 和 mix/ 下的中文、英语、双语连听及 24 段样音，说明书 v3.6。
评审 02 · 用户反馈 iPad 主屏幕与其他地方均无声。新增 .handoff/out/ux-v2/ 声音与体验方案、试听 HTML，文档 v3.5。
2026-12-16 本地 main 与 origin HEAD 均为 4338007。产物见 .handoff/out/ux-v1/，文档 v3.4。

## 进行中
2026-12-17（Claude Code）方案定稿：D31–D32 导航与探索五模块、D33–D36 成长式自我迭代与多元互动全部经家长确认（说明书 v3.14）。P1 任务单已下达，待执行器执行。正式域名 `https://yanwustudy.trialmatch.xin` 仍为 v3.4.1。

## 下一步
1. Antigravity 在临时云开发服务器上按 `.handoff/tasks/任务单-P1统一执行.md` 执行：从 main 新建分支 `p1-explore-growth`，开发测试后只推送该分支。完成后 Claude 在家里电脑拉取验收，家长同意后合并 main，再迁移真实数据、做 T5 运维修复。
2. 注意：当前开机自启任务已不存在，`start.ps1` 为前台运行；P1 修复前，电脑重启后需手动启动服务。
3. P1 验收后下达 P2（每周课程规划器与自动补课）。
4. 原有待办：用户核验自然语音效果；第二版故事化文案推广至其余课程。

## 门禁结果
2026-12-17 `harness.ps1 gate .` 通过（`uv run pytest` 47 passed, 1 warning）；全站自然语音包就绪 `1684 / 1682`（缺失 `0` 条）；Playwright 5 视口与音频回归通过；本机 `127.0.0.1:18780` 与公网 `https://yanwustudy.trialmatch.xin` 返回 `version: "3.4.1", ok: true`。
