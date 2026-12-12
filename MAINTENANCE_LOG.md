# Maintenance Log

## [v1.1.3] - 2026-12-13 02:47

### Summary
- 适配 Antigravity `44.9.1` 输入框底栏重构，修复更新后对话输入框下方生图模型快捷切换胶囊按钮消失的问题：
  - `lib/chat-switcher-ui.mjs`：新增 `findChatModelTrigger()` 优先从 `[data-testid="input-box-bottom-toolbar"]` 查找触发器，并同时兼容经典 `[data-testid="model-selector-trigger"]` 与新版多模式预设胶囊 `[data-testid="model-selector-mode-pill"]`；放宽 `ensureTriggerMounted()` 的横向 `flex` 容器判定（移除旧版 `.flex-1`、`.agy-composer-footer` 及 `width > 340px` 硬限制），兼容新版 `<div class="min-w-0">` 外层包裹与窄视口布局。
  - `lib/cdp-bridge.mjs`：放宽 `isAntigravityChatPageUrl()` 对本地 `http:` 与 `https:` 环回页面协议的兼容校验。
  - 同步升级全部版本号载体（`agy-plugin.json`、`package.json`、`native/plugin.json`、`index.mjs`、`scripts/mcp-server.mjs`、`README.md`）至 `1.1.3`。

### Files Changed
- `lib/chat-switcher-ui.mjs` — 新增 `findChatModelTrigger()` 兼容 `model-selector-trigger` 与 `model-selector-mode-pill`，放宽底栏横向 `flex` 行容器锚点检测。
- `lib/cdp-bridge.mjs` — 放宽 `isAntigravityChatPageUrl()` 对本地 `http:`/`https:` 回环页面的匹配。
- `agy-plugin.json`, `package.json`, `native/plugin.json`, `index.mjs`, `scripts/mcp-server.mjs`, `README.md` — 同步版本号至 `1.1.3`。
- `test/plugin.test.mjs` — 新增 Antigravity `44.9.1` 包裹层触发器与 `model-selector-mode-pill` 挂载回归测试及 `http://127.0.0.1` 页面校验测试。
- `MAINTENANCE_LOG.md` — 记录 `v1.1.3` 修复与实测结果。

### Verification
- `Get-ChildItem -Path index.mjs,lib\*.mjs,hooks\*.mjs,scripts\*.mjs,test\*.mjs | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }; Write-Output "SYNTAX_OK"` -> `SYNTAX_OK`
- `node --test test\*.test.mjs` -> 16/16 项测试全部通过（`fail: 0`, `skipped: 0`）。
- `node scripts\package.mjs` -> 成功构建 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.1.3.zip`（19 个文件）。

## [v1.1.2] - 2026-12-06 01:16

### Summary
- 修复生成 4K 大分辨率图片（如 `3840×2160`、超过 20 MB 的 PNG）时，MCP 工具将超大 Base64 原图直接内联进 JSON-RPC 回传消息导致 Antigravity 通道断联报错的问题。
- 优化 `LINKED_SIZE_MATRIX` 中 `4K` 档位标准像素规格（`16:9 -> 3840x2160`、`9:16 -> 2160x3840`、`1:1 -> 2880x2880` 等），并在服务端拒绝 `4K` 尺寸时改为逐级阶梯回退（`4K -> 2K -> OpenAI 标准尺寸`），避免直接跳降到最低标准分辨率。
- 在工具返回的 `savedFiles` 摘要中自动解析并附带实际出图宽高 `width` / `height`。

### Files Changed
- `scripts/mcp-server.mjs` — 增加内联图像编码阈值保护（`1.5 MB` 以内保留内联预览，大图仅保留磁盘路径与尺寸信息避免撑爆通道），同步 `serverInfo.version` 至 `1.1.2`。
- `lib/image-client.mjs` — 新增 `readImageDimensions`（支持 PNG/JPEG/WebP/GIF）、`stepDownOpenAISize`（`4K -> 2K -> 标准尺寸` 阶梯回退）并更新 `LINKED_SIZE_MATRIX` `4K` 预设像素。
- `settings.html` — 同步 `LINKED_SIZE_MATRIX` 的 `4K` 像素实时预览数值。
- `agy-plugin.json`, `package.json`, `native/plugin.json`, `index.mjs`, `README.md` — 同步版本号至 `1.1.2`。
- `test/plugin.test.mjs` — 更新 `4K` 联动尺寸断言，新增 `stepDownOpenAISize`、`readImageDimensions` 与 4K 大图跳过超长内联编码的单测。

### Verification
- `node --test test\*.test.mjs` -> 16/16 项测试全部通过。
- `node scripts\package.mjs` -> 成功构建 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.1.2.zip`。
- `node "d:\Documents\codex\agy plugins mannager\scripts\scan-plugin.mjs" dist\antigravity-dock-plugins-community.agy-custom-image-v1.1.2.zip` -> 安全扫描通过（无高风险阻断项）。

## [v1.1.1] - 2026-12-06 00:47

### Summary
- 修复快捷切换菜单展示过多语言模型与未拉取占位模型的问题：仅保留接口列表内识别为生图能力的模型（及当前正在使用的自定义模型），自动隐藏纯文本/语言模型与多余占位模型。
- 全面升级视觉与质感：
  - 输入框底栏触发按钮与弹窗厂商/模型列表统一更换为对应厂商矢量品牌图标（Google 四色星芒、OpenAI 花瓣标、阿里通义标、xAI、Flux、字节跳动等）；
  - 输入框下方触发按钮增加圆形端点胶囊描边与微投影层次感；
  - 底部「生成质量 / 清晰度档位」滑动条全面复用 Obsidian Prism Lite 同款星云流光能量滑条（蓝紫渐变轨道、22 颗黄金比星尘粒子、刻度点与光晕值闪烁，GPL-3.0 协议兼容适配）。
- 修复调节滑条时整个菜单会重新渲染闪烁的问题，并改为在二级菜单或搜索列表选完模型后保持弹窗常开，方便连续调节下方的质量/清晰度滑条与画面比例。

### Files Changed
- `lib/model-vendors.mjs` — 严格过滤仅展示 API 拉取列表内的生图模型，清理未拉取的占位模型，新增 `activeVendorId` 与 `vendorId` 标识。
- `lib/chat-switcher-ui.mjs` — 替换全部品牌矢量图标、为触发胶囊按钮增加圆角描边、移植 Obsidian Prism Lite 星云星尘滑动条与拖动手感、改为就地无闪烁刷新并在选模型后保持弹窗开启。
- `agy-plugin.json`, `package.json`, `native/plugin.json`, `index.mjs`, `README.md` — 同步版本号至 `1.1.1`。
- `test/plugin.test.mjs` — 强化过滤纯文本/语言模型及 `activeVendorId` 的单测断言。

### Verification
- `node --test test\*.test.mjs` -> 15/15 项测试全部通过。
- `node scripts\package.mjs` -> 成功构建 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.1.1.zip`（90514 字节，19 个文件）。
- `node "d:\Documents\codex\agy plugins mannager\scripts\scan-plugin.mjs" dist\antigravity-dock-plugins-community.agy-custom-image-v1.1.1.zip` -> 安全扫描通过（无高风险阻断项）。
- 使用用户真实 `settings.json` 校验 `buildChatSwitcherSnapshot` -> 仅展示 21 个生图模型（OpenAI 7、Google 7、阿里/通义 5、xAI 1、其他厂商 1），全部语言模型已过滤。

## [v1.1.0] - 2026-12-06 00:35

### Summary
- 新增对话输入框底栏「生图模型快捷切换」界面挂件：紧挨原生「模型」选择按钮右侧渲染独立自适应胶囊按钮，完全隔离于原文字模型弹窗之外，天然兼容各类 UI 美化插件及亮/暗/毛玻璃主题。
- 点击弹出专属生图切换卡片：顶部固定「AGY 自带 · Nano Banana 2.1」（点选后即时切换为内置通道并同步放行 `PreToolUse` / 引导 MCP 切至内置生图，无需重启）；中间按厂商（OpenAI、Google、Flux、字节跳动、阿里通义、xAI、Midjourney 等）分类展示全部接入模型，鼠标悬浮即展开二级模型子菜单（支持“全部/仅生图”过滤与关键词搜索）。
- 弹窗底部配备跟随当前模型智能联动的滑动条（OpenAI/GPT 图像模型默认联动「生成质量：自动 / 低 / 中 / 高」，Gemini/Flux/其他模型默认联动「清晰度档位：自动 / 1K / 2K / 4K」，并支持一键切换调节维度与快捷比例），选中自带通道时自动显示系统托管状态。
- 优化 Windows 下 `--stop` 停止链路：通过本地安全密钥调用 `/api/shutdown` 完成优雅退出，确保停用插件时同步卸载界面挂件与页面注入脚本。

### Files Changed
- `lib/model-vendors.mjs` — 新增模型厂商自动归类、联动滑条描述与脱敏 UI 快照构建模块。
- `lib/chat-switcher-ui.mjs` — 新增纯原生 Shadow DOM 快捷切换按钮与自适应磨砂/实体弹窗前端组件。
- `lib/cdp-bridge.mjs` — 新增轻量本地 CDP 桥接器（基于 `DevToolsActivePort`、原生 `WebSocket` 与 `Runtime.addBinding`，不轮询 `powershell.exe`）。
- `lib/settings-store.mjs` — 新增 `activeChannel`（`custom` / `builtin`）与 `showChatModelSwitcher` 配置字段及规范化逻辑。
- `index.mjs` — 接入 `CdpUiBridge`、`applyChatUiAction` 实时持久化广播、`/api/shutdown` 优雅退出及 `/health` 的 `cdpPort` / `attachedPages` 状态上报。
- `hooks/pre-tool-use.mjs`, `scripts/mcp-server.mjs`, `native/rules/AGENTS.md` — 支持在选定 `builtin` 通道时免重启直通自带 Nano Banana 2.1，并在切回自定义模型后立即恢复接管。
- `settings.html` — 在总览区增加「在对话输入框旁显示生图模型切换按钮」与「当前生效的生图通道」配置项。
- `agy-plugin.json`, `package.json`, `native/plugin.json`, `README.md` — 同步版本号至 `1.1.0` 并更新功能说明。
- `test/plugin.test.mjs` — 补充厂商分组、联动滑条、自带/自定义切换联动、JS 语法与 CDP URL 校验单测。

### Verification
- `node --test test\*.test.mjs` -> 15/15 项测试全部通过。
- `node scripts\package.mjs` -> 成功构建 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.1.0.zip`。
- `node "d:\Documents\codex\agy plugins mannager\scripts\scan-plugin.mjs" dist\antigravity-dock-plugins-community.agy-custom-image-v1.1.0.zip` -> 安全扫描通过（无高风险阻断项）。
- 本地隔离环境变量临时拉起守护进程与 `--stop` 实测 -> `/health` 正常返回 `attachedPages: 1`，弹窗卡片与悬浮二级菜单与原生模型栏同排对齐渲染，`Esc` 关闭及 `--stop` 后页面 DOM 残留归零。

## [v1.0.4] - 2026-12-05 23:48

### Summary
- 核对并修复「参考图改图（`/v1/images/edits`）」分支漏传 `quality` 画质参数及未应用比例联动像素换算的问题。
- 精简设置页画质下拉选项为「自动 / 低（`low`）/ 中（`medium`）/ 高（`high`）」（旧模型如 `dall-e-3` 拒绝时自动映射兼容 `standard` / `hd`），并新增可选「内容审查等级（`moderation`：`auto` / `low` / `high`）」调节。

### Files Changed
- `lib/settings-store.mjs` — 新增 `VALID_QUALITIES`、`VALID_MODERATIONS` 与 `defaultModeration` 持久化字段。
- `lib/image-client.mjs` — 在 `/v1/images/edits` 分支补齐 `resolveLinkedPixelSize`、`quality` 与 `moderation` 表单参数及 400 参数兼容回退；在 `/v1/images/generations` 与 `/v1/responses` 加入 `moderation` 透传、不支持参数自动回退以及 `high/medium/low -> hd/standard` 老模型映射。
- `index.mjs`, `scripts/mcp-server.mjs` — 透传 `moderation` 参数，更新工具枚举与说明，同步版本至 `1.0.4`。
- `settings.html` — 精简画质档位为自动/低/中/高，新增「内容审查等级」下拉选框并兼容旧配置平滑映射。
- `README.md`, `agy-plugin.json`, `package.json`, `native/plugin.json` — 同步版本号至 `1.0.4`。
- `test/plugin.test.mjs` — 新增文生图与改图 `quality`/`moderation`/联动尺寸透传、老模型画质映射与不支持 `moderation` 回退测试。

### Verification
- `node --test test\*.test.mjs` -> 13/13 项测试全部通过。
- `node scripts\package.mjs` -> 成功构建 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.4.zip`。
- `node "d:\Documents\codex\agy plugins mannager\scripts\scan-plugin.mjs" dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.4.zip` -> 安全扫描通过（无高风险阻断项）。

## [v1.0.3] - 2026-12-05 22:38

### Summary
- 新增「画面比例 × 清晰度档位（1K / 2K / 4K / 自定义像素）」联动换算与实时像素预览（例如 `1:1` + `2K` = `2048x2048`，`1:2` + `2K` = `2048x4096`，`9:16` + `2K` = `1440x2560`），兼容老模型的阶梯降级尺寸回退。
- 升级提示词规则与工具引导：给生图模型的 `prompt` 统一使用英文编写画面描述并明确写入比例要求，图片内要显示的文字则保留用户原语言（如中文标题）；后台同时兜底追加英文比例提示。

### Files Changed
- `lib/settings-store.mjs` — 扩充支持比例 `3:2`、`2:3`、`2:1`、`1:2`。
- `lib/image-client.mjs` — 新增 `LINKED_SIZE_MATRIX`、`resolveLinkedPixelSize`、`appendAspectRatioHintToPrompt`，并在 `callOpenAIImages` 加入“精确联动像素 -> 标准同向比例像素 -> 无 size”的阶梯兼容回退。
- `native/rules/AGENTS.md`, `native/skills/custom-image-gen/SKILL.md`, `scripts/mcp-server.mjs` — 补充英文生图提示词、保留图内中文文字以及在提示词内声明比例的使用规范。
- `settings.html` — 将尺寸选择器改为通用的 `1K` / `2K` / `4K` / 手填精确像素，扩充比例选项并增加联动像素实时预览条。
- `README.md`, `agy-plugin.json`, `package.json`, `native/plugin.json`, `index.mjs` — 同步版本号至 `1.0.3`。
- `test/plugin.test.mjs` — 新增比例联动换算、英文比例提示追加及阶梯尺寸降级测试。

### Verification
- `node --test test\*.test.mjs` -> 12/12 项测试全部通过。
- `node scripts\package.mjs` -> 成功构建 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.3.zip`。
- `node "d:\Documents\codex\agy plugins mannager\scripts\scan-plugin.mjs" dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.3.zip` -> 安全扫描通过（无高风险阻断项）。

## [v1.0.2] - 2026-12-05 22:22

### Summary
- 面向泛用 NewAPI / OneAPI 中转站及元衡 API（Meta-API）完成全面合规化与通用适配升级：支持读取模型自带的 `supported_endpoint_types` 通道标记并优先按声明通道路由，严禁对 401/403/429/余额不足/安全审核拦截及生图超时进行自动重试或绕过，新增 `/v1/responses` 生图接口支持（含 SSE 流式与 JSON 返回），并将默认超时放宽至 3 分钟、在错误中附带请求编号（`X-Oneapi-Request-Id`）与文档域名防填错校验。

### Files Changed
- `lib/settings-store.mjs` — 注册 `openai-responses` 协议、保留模型 `endpoints` 字段、将默认请求超时放宽至 `180000ms`。
- `lib/providers.mjs` — 新增「元衡 API (Meta-API)」预设与 `docs.meta-api.com` 误填拦截提示；解析 `supported_endpoint_types` 到模型 `endpoints`；支持 OpenAI `/v1` 中转地址自动切换 `/v1beta` 访问 Gemini 原生通道；移除 `401/403` 自动重试并附带请求编号。
- `lib/image-client.mjs` — 新增 `callOpenAIResponsesImage`（支持 JSON 与 SSE 流式响应）；增加 `isNonRetryableError` 严格阻止对认证、权限、限流、余额、安全拦截与超时做重试；优先使用模型声明的 `endpoints` 进行首跳路由；优化超时报错文案并附带请求编号与 `Retry-After`。
- `settings.html` — 新增 `元衡 API (Meta-API)` 一键预设、`/responses` 协议选项、`docs.meta-api.com` 防呆提示、浏览器直连兜底解析 `supported_endpoint_types` 以及模型悬停显示支持通道。
- `README.md`, `agy-plugin.json`, `package.json`, `native/plugin.json`, `scripts/mcp-server.mjs`, `index.mjs` — 同步版本号至 `1.0.2` 并补充新接口说明。
- `test/plugin.test.mjs` — 新增 `supported_endpoint_types` 解析与路由、`docs.meta-api.com` 拦截、`/v1/responses` JSON/SSE 解析以及安全拦截/429 限流不绕过等单元测试。

### Verification
- `node --test test\*.test.mjs` -> 11/11 项测试全部通过。
- `node scripts\package.mjs` -> 成功构建 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.2.zip`。
- `node "d:\Documents\codex\agy plugins mannager\scripts\scan-plugin.mjs" dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.2.zip` -> 安全扫描通过（无高风险阻断项）。

## [v1.0.1] - 2026-12-05 22:13

### Summary
- 新增「智能自动切换通道（`openai-auto`）」并设为通用中转站默认推荐方案，同时为 `openai-chat` 与 `openai-images` 补齐接口通道不匹配自动回退机制。
- 修复实测中部分中转站模型（如 `gpt-image-2.6-sunburst`）在对话接口报错 `This model is not supported on the Chat Completions endpoint` 以及非 Gemini 模型收到 `4K` 分辨率参数被拒的问题。

### Files Changed
- `lib/settings-store.mjs` — 支持 `openai-auto` 协议标识并将新建默认方案切为智能自动切换。
- `lib/providers.mjs` — 新增「通用中转站（智能自动切换，推荐）」预设模板。
- `lib/image-client.mjs` — 实现 `openai-auto` 智能路由、端点不匹配（400/404/405）自动切换标准/对话通道，以及 `size`/`quality`/`response_format` 参数被拒自动兼容重试。
- `settings.html` — 在设置页协议下拉菜单和快捷模板加入智能自动切换选项。
- `agy-plugin.json`, `package.json`, `native/plugin.json`, `scripts/mcp-server.mjs`, `index.mjs` — 同步版本号至 `1.0.1`。
- `test/plugin.test.mjs` — 新增针对 `Chat Completions endpoint` 不支持报错回退、`4K` 参数兼容及 `openai-auto` 智能路由的单元测试。

### Verification
- `node --test test\*.test.mjs` -> 10/10 项测试全部通过。
- `node scripts\package.mjs` -> 成功构建 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.1.zip`。
- `node "d:\Documents\codex\agy plugins mannager\scripts\scan-plugin.mjs" dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.1.zip` -> 安全扫描通过（无高风险阻断项）。

## [v1.0.0] - 2026-12-05 22:06

### Summary
- 从零新建 `antigravity-dock-plugins-community.agy-custom-image` 插件，支持接入主流官方生图接口与第三方中转站 API Key、在 AGY Dock 设置页自动获取模型列表、自定义默认模型、在线测试画图以及可选拦截 AGY 自带生图工具。

### Files Changed
- `agy-plugin.json` — 新增插件清单（`schemaVersion: 1`，`type: "node-companion"`，`healthUrl: "http://127.0.0.1:12536/health"`，启用 `settings.html`）。
- `package.json` — 配置作者 `HaoAn`、开源协议 `GPL-3.0-only` 及社区仓库地址与测试/打包脚本。
- `LICENSE` — 写入标准 `GPL-3.0` 开源协议文本。
- `README.md` — 编写中文功能介绍与使用指南，并显著标明原作者 `HaoAn` 与 `GPL-3.0` 协议。
- `index.mjs` — 实现 `--daemon` / `--stop` 单实例守护进程、本机校验接口（`/health`、`/api/fetch-models`、`/api/test-generate`）以及向 `~/.gemini/config/plugins/agy-custom-image/` 同步原生工具与规则。
- `lib/settings-store.mjs` — 实现多方案配置读写、默认值兜底、密钥安全脱敏与默认模型解析。
- `lib/providers.mjs` — 实现常见平台预设、接口地址规范化以及模型列表拉取与智能识别排序。
- `lib/image-client.mjs` — 实现 OpenAI 标准生图/改图、对话生图、Google Gemini 原生生图、Google Imagen 原生生图四类协议及本地图片落盘。
- `lib/zip.mjs` — 实现带路径穿越防护的纯 Node ZIP 打包工具。
- `scripts/mcp-server.mjs` — 提供 `generate_image` 与 `list_image_models` 两个工具，支持文生图与参考图改图。
- `hooks/pre-tool-use.mjs` — 实现可开关的自带生图拦截逻辑。
- `native/plugin.json`, `native/rules/AGENTS.md`, `native/skills/custom-image-gen/SKILL.md` — 为 Antigravity 提供原生插件元数据、使用规则与技能引导。
- `settings.html` — 制作自适应浅色/深色主题的插件设置页面（支持多方案、平台预设、自动拉取模型、搜索筛选、设置默认模型与在线预览测试）。
- `scripts/package.mjs` — 构建 `dist/antigravity-dock-plugins-community.agy-custom-image-v1.0.0.zip`。
- `test/plugin.test.mjs` — 编写覆盖配置脱敏、URL 拼接、模型拉取、4 类画图协议、Hook 拦截、MCP 调用、HTTP 服务与 ZIP 打包的单元测试。

### Verification
- `node --test test\*.test.mjs` -> 9/9 项测试全部通过。
- 隔离环境变量实测 `--daemon` 启动、`/health` 返回 HTTP 200、重复 `--daemon` 退出码 `0` 幂等保护、`--stop` 后残留进程与受管目录清理归零。
- `node scripts\package.mjs` -> 成功生成 `dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.0.zip`（含校验通过）。
- `node "d:\Documents\codex\agy plugins mannager\scripts\scan-plugin.mjs" dist\antigravity-dock-plugins-community.agy-custom-image-v1.0.0.zip` -> 安全扫描通过（无高风险阻断项）。
