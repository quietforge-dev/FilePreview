---
name: filepreview-backend
description: FilePreview Rust/Tauri 后端开发规范。修改 src-tauri/src 下的 command、service、dao、model、数据库或文件系统业务时使用。
---

# FilePreview 后端规范

## 分层

- `commands/` 负责 Tauri Command 的参数与返回值；`service/` 负责工作区、历史和预览业务；`dao/` 只负责 SQLx 查询和写入；`model/` 定义持久化和 IPC 类型。
- 本地文件操作通过 Tauri IPC 完成，不为本地功能引入 HTTP 中转。
- 数据库访问必须通过 DAO，页面和 Command 不直接写 SQL。

## 文件系统与数据库

- 所有读取路径必须 canonicalize 后确认位于当前工作区内；符号链接不能绕过工作区边界。
- 目录和文件读取失败返回可读错误，不应导致桌面应用退出。
- 数据库存放在 `ProjectDirs` 对应的用户数据目录中，文件名为 `filepreview.db`。
- 新表或字段必须通过 `src-tauri/migrations/` 追加 SQLx migration，禁止启动时临时修改表结构。

## 并发与错误

- 使用项目 `AppError` 和 `Result`，避免 `unwrap` 处理外部输入、文件系统和数据库错误。
- SQL 使用参数绑定；列表排序必须有稳定兜底键，查询限制返回数量。
- 异步路径避免阻塞式大文件或目录扫描；需要扩展时优先使用 Tokio 异步 API 或 `spawn_blocking`。

## 测试

- 任何会改变业务行为、状态转换、文件系统/数据库结果、IPC 契约、错误处理或并发时序的改动，都必须新增或更新自动化回归测试；修 bug 时先覆盖失败场景，再验证修复行为。
- 纯转换、路径校验和排序逻辑优先写单元测试；service 测成功、失败、边界与工作区隔离；DAO/数据库行为使用临时 SQLite 数据库，并运行真实 migrations；Command 的参数/返回契约在适当时通过 service 或集成测试验证。
- 至少覆盖关键失败路径和边界条件，包括无效输入、目标不存在、越权路径、重复/冲突状态、数据库错误及异步竞态（按功能适用）。避免只测 happy path 或以编译通过代替行为验证。
- 测试不得依赖用户真实数据目录、固定机器路径或外部网络；临时文件、数据库及目录使用测试专用临时资源，并在测试结束后清理。
- 纯注释、文案或不改变行为的机械调整可不新增测试；需在变更说明中明确理由。

## 验证

```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```
