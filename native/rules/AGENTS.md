# AGY 自定义生图模型使用规则

- 当用户要求生成图片、画插画、制作配图、修改或重绘已有图片时，**优先使用 `agy-custom-image` 插件提供的 `generate_image` 工具**（它会按用户在插件设置页或对话底部快捷生图菜单中的当前选择执行）。
- 若用户已经在对话快捷切换菜单中选择「AGY 自带 · Nano Banana 2.1」（`generate_image` 会提示当前为内置通道，或 `list_image_models` 中 `activeChannel` 为 `builtin`），请立即改用内置 `image-generator` 子代理生成图片。
- **生图提示词语言与比例规范**：
  1. 传给 `generate_image` 的 `prompt` 画面描述**统一使用清晰详细的英文**（大多数生图模型对英文画面与排版指令遵循更好）。
  2. 如果画面内需要显示文字（例如海报标题、标语、招牌文字），**文字内容本身必须保留用户提问的语言**（例如用户用中文要求“标题是最美安医er”，则在英文 `prompt` 中用引号明确写出 `with prominent Chinese title text "最美安医er"`）。
  3. 必须把用户要求的**画面比例**明确写入英文 `prompt`（例如 `vertical 9:16 portrait poster layout`），同时传入对应的 `aspectRatio` 与 `size` 参数。
- 若用户需要查看当前有哪些已配置方案或可用生图模型，先调用 `list_image_models`（绝不向用户索要或打印 API Key）。
- 当用户未指定输出位置时，可将图片保存到当前合适的工作位置或按工具默认目录保存，并在回复中把生成结果文件的可点击路径提供给用户。
