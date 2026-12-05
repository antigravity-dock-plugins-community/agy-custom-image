# AGY 自定义生图模型 (`antigravity-dock-plugins-community.agy-custom-image`)

- **原作者 / 维护者**：`HaoAn`
- **开源协议**：`GPL-3.0`（详见仓库根目录 [LICENSE](./LICENSE)）
- **社区仓库**：`https://github.com/antigravity-dock-plugins-community/agy-custom-image`

---

## 功能简介

这是一个专为 **Antigravity (AGY)** 打造的自定义生图与改图插件。通过它，你可以把自己的官方画图接口或第三方中转站 API Key 接入 AGY，告别只能用单一内置生图模型的限制：

1. **同时兼容主流官方接口与各类泛用中转站**：
   - 支持智能读取中转站声明的模型可用通道（`supported_endpoint_types`），老站点也会按模型名自动匹配
   - OpenAI 标准生图格式（OpenAI 官方、NewAPI / OneAPI 中转站、元衡 API、硅基流动、火山方舟 Seedream、xAI Grok 等）
   - 中转站对话生图模式（适合 Nano Banana / Gemini Image / GPT-4o-Image 等走聊天接口画图的模型）
   - 新版统一响应接口（`/v1/responses`，支持 `grok-imagine-image` 与 `image_generation` 工具流式返回）
   - Google Gemini 原生生图格式（`:generateContent`）与 Google Imagen 原生接口（`:predict`）
2. **管理页自动获取模型列表**：
   - 填入接口地址和 API Key 后，点一下 **「自动获取模型列表」** 即可自动拉取可用模型，支持关键词搜索、优先筛选常见生图模型或查看全部模型，也支持手动输入任意隐藏模型名。
3. **支持多套配置方案与快捷切换（自带 / 自定义随心切）**：
   - 支持在 Antigravity 对话输入框旁（「模型」按钮右侧）直接展开 **生图模型快捷切换面板**，自适应融合各类 UI 美化插件与亮暗主题；
   - 顶部一键切回 **AGY 自带 · Nano Banana 2.1**，下面将接入的模型**按厂商分类 + 鼠标悬浮展开二级列表**（支持实时搜索与只看生图过滤），底部滑动条**根据当前模型自动联动切换生成质量 / 清晰度档位**并支持常用比例秒切。
   - 也可以在设置页保存多个站点的 Key（例如“我的中转站”和“Google 官方”）并切换默认方案。
4. **在线测试画图 & 一键接管 AGY 自带生图**：
   - 在设置页里可以直接点 **「测试生图」** 现场预览画出来的效果。
   - 默认开启“拦截 AGY 自带生图”，防止聊天画图时误扣自带额度；想用自带 Nano Banana 2.1 时直接在输入框旁一点即可无感切回。

## 使用方法

1. 将插件包 `antigravity-dock-plugins-community.agy-custom-image-v1.1.1.zip` 拖入 **AGY Dock → 我的插件** 完成安装并开启。
2. 点击插件右侧 **「管理 → 插件设置」**：
   - 选择或套用预设平台模板，填入你的 **接口地址** 与 **API Key**。
   - 点击 **「自动获取模型列表」**，从列表点选（或手动填写）你喜欢的模型，点 **「设为全局默认」**，最后点 **「保存全部设置」**。
3. 打开 Antigravity 对话，直接像平时一样说“帮我画一张……”或“把这张图片改成……”即可自动使用你的自定义生图模型。
