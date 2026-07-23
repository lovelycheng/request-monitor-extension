# AGENTS.md

## 项目规则

### 1. 测试驱动改动

**任何修改 background.js / popup.js / content.js 后，必须：**

1. 同步更新对应的测试文件
2. 运行 `npx vitest run` 确保全部通过（当前 39 条）
3. 如有新增函数，必须新增至少 3 条测试用例

### 2. 提交前检查

```bash
npx vitest run   # 必须全部绿色
```

### 3. 测试文件对应关系

| 源代码 | 测试文件 |
|--------|----------|
| `background.js` | `tests/unit/background.test.js` |
| `popup.js` | `tests/unit/popup.test.js` |

### 4. 可用 Agent

- **ext-tester** — 插件测试专家。说 `测插件` 或 `检查测试` 触发

### 5. 关键命令

```bash
npx vitest run            # 运行全部测试
npx vitest                # watch 模式
node record.js <url>      # 无头浏览器录制
node login-test.js        # 华为云登录回放
```

### 6. 文件不要随意新增

- 新增 .js 文件需确认必要性
- 测试文件只放在 `tests/unit/` 下
- 文档更新 CL AUDE.md 或 FEATURES.md
