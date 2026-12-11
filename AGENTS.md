# 言午的云学堂（yanwustudy）· 项目约定（给 Antigravity / Codex / 任何 Harness）

- 先读 `docs/云学堂说明书.md`（权威说明）和 `.handoff/STATE.md`，再动手。
- 技术栈：Python 3.13 + FastAPI（`server/`），原生 ES Modules 前端（`web/`，无构建步骤），SQLite（`data/`，不进 Git）。
- 依赖用 uv 管理：`uv sync`；不新增依赖，除非说明书里写明原因。
- 测试：`uv run pytest`（`tests/`），全部通过才算完成；新功能要有测试，至少覆盖一条异常路径。
- 运行：`powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start.ps1`（本机 127.0.0.1:18780）；停止用 `scripts\stop.ps1`。公网由 Tailscale Funnel 443 转发，改代码后重启服务即可生效。
- 加课程：在 `content/lessons/` 新增 JSON（格式见 `server/content.py` 的 Lesson 模型），能力点必须先登记在 `content/skills.json`；启动时会校验，格式错误会拒绝启动并指出文件名。
- 内容面向 7 岁孩子：事实要准确，安全类内容遵循通行的安全教育口径；机甲角色只用原创设计，不使用任何现有动画的角色、名称和图片。
- 隐私：`data/` 里有孩子的学习记录和本机口令文件，不读取后外传、不打印口令、不提交到 Git。
- 前端遵守 CSP：不写内联 `<script>` 和 `onclick=` 属性，事件用 JS 绑定。
- PowerShell 脚本保持纯 ASCII（Windows PowerShell 5.1 读不对无 BOM 的中文脚本）。
- 每次改动：更新说明书相关章节和第 7 章日志、文档版本号 +1，运行 `uv run --no-project --with markdown python scripts/export_docs.py` 导出 HTML，并更新 `.handoff/STATE.md`。

<!-- SCOPE-CONSTITUTION:BEGIN v=1.4.0 sha=f333173a -->
<!-- 生成物：由 scope/harness.py deploy 从 scope-constitution.yaml 生成；区块内请勿手改，区块外可写项目自己的规则。 -->
# 范围宪法 v1.4.0（范围根 E:\AI\Harness）

> 适用于 `E:\AI\Harness` 下所有项目与所有 Harness（Claude Code / Codex / Gemini / Cursor …）。换任何工具，规则、门禁、交接方式都相同。
> 确认行：`SCOPE v1.4.0 sha=f333173a ACK`　门禁：`powershell -NoProfile -ExecutionPolicy Bypass -File "E:\AI\Harness\harness.ps1" gate .`

**本项目**：`02【生活统筹】/02爱的城堡（言午&许丹）/01工具方法/02 言午的云学堂 程序（yanwustudy）`（已登记项目）　类型：`code`
项目门禁命令：`uv run pytest`

## 规则优先级
1. 系统 / 平台安全规则
2. 用户在当前对话中的最新明确指令
3. 项目宪法（项目内 constitution.yaml 或项目 AGENTS.md 中区块外的项目规则）
4. 本范围宪法
5. 工具自身默认习惯
6. 说明：项目宪法可以收紧本宪法，不可放宽 U5（安全）和 U6（隐私）。

## 启动序列（动手前按顺序完成）
- **S1** 确定项目根：从工作目录向上找第一个含 .handoff/、constitution.yaml 或 .git 的目录；都没有就以工作目录为项目根。
- **S2** 读本范围宪法（范围根下 AGENTS.md / CLAUDE.md，或项目 AGENTS.md 中的 SCOPE-CONSTITUTION 区块）。
- **S3** 若项目根有 constitution.yaml，完整读取并执行它的启动序列；项目规则与本宪法同时生效。
- **S4** 若存在 .handoff/STATE.md，读它，从“下一步”继续，不靠聊天记录猜进度。
- **S5** 运行范围门禁 `powershell -NoProfile -ExecutionPolicy Bypass -File <范围根>\harness.ps1 gate <项目根>`，确认接手时的基线；沙箱禁止运行时写明“门禁未验证（沙箱限制）”。
- **S6** 第一条回复 / 报告首行写确认行 `SCOPE v<版本> sha=<前8位> ACK`（有项目宪法时在后面追加项目确认行）。

## 通用规则
- **U1 先懂再做**：先读相关文件和已有约定，再动手；缺关键信息时只问最少的问题，否则基于合理假设推进并写明假设。
- **U2 只做范围内的事**：不顺手重构、不改无关文件、不加未要求的依赖；发现范围外的问题写进报告的遗留问题。
- **U3 完成必须有证据**：声称完成前必须实际运行验证（门禁、测试、打开产物检查）；没运行的写“未验证”，禁止编造结果。
- **U4 环境约定**：Windows + PowerShell 语法；文本文件 UTF-8 无 BOM；路径含中文和空格时一律加引号。
- **U5 安全**：不删除、不覆盖用户文件（需要时先备份或先确认）；不 git push；不读取或打印 .env、密钥、token、auth.json。
- **U6 隐私**：个人、健康、家庭、公司信息只在当前任务需要时使用，不写进对外产物，不发送给外部服务。
- **U7 生成物不手改**：带 SCOPE-CONSTITUTION 区块或“生成物”标记的内容由 deploy / sync 脚本生成；要改就改源 yaml 再重新生成。
- **U8 协作目录**：任务单与输出放项目内 .handoff/（tasks / out）；不要往项目的 .codex/ 目录放文件。
- **U9 不为过门禁而降标准**：不删除或放宽已有测试与检查，不修改门禁脚本和宪法来让结果变绿；确需修改须用户批准。

## 按项目类型追加
- **code**（本项目）：公开函数有类型注解与 docstring；新增功能必须有测试，且至少覆盖一条异常路径。 门禁 / 测试命令以项目登记的 gate 或项目 constitution.yaml 为准，全部通过才算完成。 程序说明书（动态）：程序类项目在 docs/ 维护唯一一份《<项目名>说明书.md》作为权威说明，章节含初衷与原则、功能（带状态）、架构、技术路径（选型理由 + 里程碑）、安全隐私合规、关键决策记录（决策 / 原因 / 放弃的备选）、更改日志（改了什么 / 为什么 / 要点，最新在上）、维护方式、待办与风险。 从方案阶段起建立；方案或代码每次改动都同步更新相关章节、追加日志、文档版本号 +1，再运行 scripts/export_docs.py 导出带版本号的 HTML 到 docs/export/（旧版不覆盖），并交给用户查看。 新项目从模板 `E:\AI\Harness\01【系统控制】\03【工具方法】\01 AGI 相关\AGI应用\03 Harness 工具选用与协作策略（跨平台）\templates\program-docs\` 复制起步；已有项目在下次改动时补建。
- **content**：事实性内容（尤其医疗健康）必须有可核对来源；不夸大疗效，不替代医嘱，必要时标注“仅供科普”。 保留作者原有语气和结构；修改稿另存新文件或标注版本，不覆盖原稿。
- **data**：原始数据（raw/）只读；所有处理用脚本完成并可重跑，产物写入 output/。 报告中的数字要能追溯到脚本和源文件；口径变化必须写明。
- **media**：素材原件只读；产物按版本命名输出，不覆盖已发布版本。 交付前实际打开 / 播放产物检查（分辨率、时长、字幕、音画同步）。
- **mixed**：目录内含多类内容：按所改文件的实际性质套用 code / content / data / media / notes 对应规则。
- **notes**：结论先行、结构清晰；引用外部资料注明来源和日期。

## 完成定义
- 范围门禁 `harness.ps1 gate <项目根>` 通过（含项目登记的 gate 命令）
- 更新 .handoff/STATE.md（必需小节见 handoff.required_sections）
- code 类（含 mixed 中的程序）：程序说明书已同步更新并导出 HTML 交给用户
- 报告依次写：确认行；改动文件；运行的命令及结果（未运行写“未验证”）；遗留问题与风险

## 交接协议
- 状态文件 `.handoff/STATE.md`，必需小节：当前 Harness、宪法版本、已完成、进行中、下一步、门禁结果
- 切换 Harness 前先写 STATE.md 并跑门禁；新 Harness 以 STATE.md 为准。工具意外中断时，新 Harness 先跑门禁和 git status 还原现场，再更新 STATE.md。
<!-- SCOPE-CONSTITUTION:END -->
