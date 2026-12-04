---
name: filepreview-frontend
description: FilePreview Vue 3/Tauri 前端开发规范。修改 src 下的页面、组件、Pinia store、API 客户端或样式时使用。
---

# FilePreview 前端规范

## 分层

- 使用 Vue 3 Composition API、TypeScript、Vite、Element Plus、Pinia 和 SCSS。
- `src/api/` 封装 Tauri Command 调用及类型；`src/stores/` 管理跨组件状态；`src/pages/` 负责页面布局与编排；`src/components/` 提供可复用交互。
- 页面不直接访问 Rust 状态或文件系统，必须经过 API 和 store。

## 交互

- 打开工作区、切换目录、刷新目录和选择历史记录后，刷新受影响的列表或菜单数据。
- 加载、空数据、错误和保存状态必须可见；历史记录写入失败不能阻止文件预览。
- 图标按钮应使用 Element Plus Icons 并提供 `aria-label` 或 tooltip。
- 保持三栏桌面布局紧凑、可扫描，最小宽度下不得遮挡文件名或预览内容。

## 预览器

- 格式判断只允许在 `PreviewRenderer` 的 `canHandle` 中实现。
- 新增格式时注册渲染器，不在页面或文件列表中堆叠扩展名分支。
- 通过 `v-html` 显示的 Markdown 或 Office HTML 必须经过清理。
- Blob URL 在切换图片预览时释放。

## 测试

- 任何会改变用户可见行为、状态流转、数据转换、错误处理或异步时序的改动，都必须新增或更新自动化回归测试；修 bug 时，测试先覆盖原有失败场景，再验证修复后的行为。
- 按职责选择测试边界：纯函数和快捷键映射测输入/输出；Pinia store 测状态转换、并发与定时行为；组件测用户交互、事件和关键渲染状态；页面流程通过组件集成测试覆盖关键跨层契约。
- 测试应验证外部行为和边界条件，不要只断言实现细节、快照或“函数被调用”。时间、IPC、文件系统等副作用应通过可控 mock/依赖替身隔离。
- 纯样式、文案或不改变行为的机械调整可不新增测试；需在变更说明中明确理由。`npm run build` 和 `format:check` 不能替代测试。
- 前端单元测试使用 Vitest 与 Vue Test Utils，通过 `npm run test:unit` 执行；新增行为改动时应把对应测试放在被测模块附近，并保持测试可独立、可重复运行。

## 验证

```powershell
npm run format:check
npm run test:unit
npm run build
```
