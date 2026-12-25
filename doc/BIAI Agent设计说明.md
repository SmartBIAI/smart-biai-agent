# BIAI Agent 设计说明

本文以 Smart BIAI Agent v0.4.7 为基准，解释工作台如何把自然语言转成可检查的草稿和可确认的操作。服务启动、源码目录和接口导航见 [开发者说明书](开发者说明书.md)。

## 1. 职责与执行边界

BIAI Agent 由对话模型、服务端工具和确认卡片组成。模型根据当前消息和本轮工具结果决定下一步。服务端核对引用对象、参数和业务状态。用户在卡片上检查内容及费用，再通过对应接口确认。已启用的计划由后台按规则生成与发布，人工审核规则会等待用户批准。

| 组件 | 负责的工作 |
| --- | --- |
| 对话模型 | 识别用户意图、选择工具及参数、根据工具结果提问或说明草稿 |
| Agent 工具 | 查询账号、模型和任务，形成或更新草稿，准备素材及报价 |
| 工作台卡片 | 显示数据来源、已有及缺少的字段、参考附件、积分和确认入口 |
| 业务接口 | 检查当前版本、授权、预算、时区和任务状态，保存已确认记录 |
| 后台任务 | 处理已确认的生成和发布、查询上游进度，执行已启用的自动化日程 |

模型通过服务端工具读取必要资料，仅能调用工具清单支持的操作。生成、发布、修改连接配置等业务权限由 HTTP 接口及后台任务控制。Agent 请求可以产生对话草稿、临时报价，以及报价所需的素材签名链接或 OSS 上传。

## 2. 一条消息如何变成草稿

```mermaid
sequenceDiagram
    actor User as 用户
    participant Web as 工作台网页
    participant Server as 工作台服务
    participant Agent as Agent 工具循环
    participant Model as 对话 AI
    participant Worker as 后台任务
    User->>Web: 发送需求和附件
    Web->>Server: 保存消息与当前会话版本
    Web->>Server: POST /api/agent，提交轮次和会话版本
    Server->>Agent: 装载会话、任务摘要及允许引用的对象
    loop 直到回复或达到调用上限
        Agent->>Model: 指令、工具清单、上下文和观察结果
        Model-->>Agent: 返回结构化工具调用
        Agent->>Agent: 校验并执行查询、草稿或报价操作
    end
    Agent-->>Server: 更新后的对话、草稿及任务摘要
    Server-->>Web: 保存轮次并返回确认卡片
    User->>Web: 检查参数与费用，点击确认
    Web->>Server: 调用对应业务接口
    Server-->>Worker: 已确认的任务可进入后台处理
    Worker-->>Server: 写入任务进度和结果
```

网页先保存用户消息，再调用 `POST /api/agent`。`agent.v1` 请求包含 `turnId`、`conversationId`、当前 `revision`、`message` 和 `fileIds`。服务端校验该消息及附件与对话末条用户消息一致，随后调用 `runConversationAgent()`。响应包含 `{ protocol, conversation, updates, turnId }`，网页用返回的会话版本和增量任务数据更新卡片。

真实模式下，`integrations.mjs` 的 `planAgent()` 调用已配置的 DeepSeek 或豆包。模型以文本 JSON 返回统一的 `calls` 数组。服务端读取并校验 JSON，再按工具名称调用实际代码。模拟模式的普通对话走项目内的命令识别，支持的结构化入口使用 `mockAgentPlanner()`，可验证工具和卡片流程而无需外部 AI。

```json
{
  "calls": [
    {
      "tool": "list_accounts",
      "arguments": { "platforms": ["TikTok"], "countries": ["JP"] }
    }
  ]
}
```

每次模型响应返回 1～3 个调用。一条用户消息最多执行 5 次规划、记录 10 条工具观察，最多新建 3 份图片、视频或发布草稿。服务在规划和工具调用之间检查约 90 秒的处理预算，已发起的外部调用仍受各自的请求超时限制。`respond` 在单独的模型响应中给出最终回复。已有草稿时，后续规划出错可保留草稿，便于用户检查或接着修改。

## 3. 多轮上下文、任务与附件

| 上下文 | 来源与使用方式 |
| --- | --- |
| 最近消息 | 取最后 28 条会话记录，携带用户文字、已有卡片和相关对象引用 |
| 用户目标备忘 | `respond.memory` 保存简要目标、约束和待补事项。服务还提取最近 3 条已保存轮次的工具摘要 |
| 活动草稿 | 图片、视频、发布草稿随 `conversation` 保存。规则、项目和推广计划草稿保存在当前对话卡片中 |
| 任务和模型 | 初始上下文提供已关联任务和模型的概要。`get_task` 读取任务当前状态及参数，`list_models` 提供当前应用的可用模型与规格 |
| 本轮附件 | 使用文件 ID、名称、类型等元数据。需要用于生成时，服务端按 ID 读取已上传文件并准备生成服务能读取的链接 |

任务用 `{kind, id}` 标识，`kind` 为 `image`、`video`、`publication` 或 `draft`。初始可引用对象来自当前会话的卡片、查询结果和草稿。明确要求查找其他历史任务时，可用 `list_tasks` 的 `workspace` 范围，把找到的任务关联到当前会话。草稿通过所属会话访问。同一描述可能匹配多个对象时，由 Agent 询问具体目标。

对话模型用备忘理解用户目标，用工具结果判断任务是否完成、是否存在可用结果，以及模型和账号是否可用。创作工具会检查附件属于本轮、已有会话或明确选定的任务。引用图片或视频结果时，需要指定来源任务与结果位置，并检查该结果当前可读。模型查看任务时收到经过整理的元数据，生成服务通过限时链接读取实际媒体。

## 4. 工具分组与确认方式

| 能力 | 工具 | 执行点 |
| --- | --- | --- |
| 查询任务、模型、账号及标签 | `get_task`、`list_tasks`、`list_models`、`list_accounts`、`list_account_tags` | 查询直接返回记录或卡片。标签用于筛选，发布资格由账号授权及服务状态判定 |
| 图片或视频创作 | `prepare_generation`、`quote_draft` | 更新草稿及积分报价，用户点击确认后调用 `POST /api/images` 或 `POST /api/generations` |
| 视频发布 | `prepare_publication` | 准备立即发布或排期草稿，用户确认后调用 `POST /api/publications` |
| 素材成片 | `list_recordings`、`prepare_recording` | 查看已有制作批次，或用源视频准备分析草稿。用户确认后分析原片，随后确认所选成片再渲染 |
| 项目及推广计划 | `list_projects`、`prepare_project`、`list_campaigns`、`prepare_campaign`、`prepare_campaign_action` | 对话收集资料和排期，生成保存或启停卡片，通过 `/api/content/confirm` 确认 |
| 自动化规则及审核 | `list_automations`、`prepare_automation` | 新规则草稿经 `/api/automation/confirm-draft` 确认。已有规则的保存与启停、执行、审核使用 `/api/automation/*` 对应业务接口 |
| 回复或澄清 | `respond` | 给出检查要点，或请用户补充最相关的信息 |

### 图片与视频草稿

`prepare_generation` 以 `source` 指定来源，在 `changes` 中只传需要修改的字段。修改未确认的同类草稿时沿用草稿 ID，重新核对模型规格并获取报价。引用已结束任务发起新尝试时生成新草稿 ID，原任务继续保留，来源关系记录在 `agent_lineage` 中。原任务仍在生成、审核或状态待确认时，先查询已有任务。

附件可以继承、追加、替换或清空。原文件缺失、蒙版不兼容、素材超限时提示用户处理。工具创建草稿后会尝试报价，失败时可保留草稿，并在卡片中提示原因。确认生成时，由业务接口再次核对任务编号、报价、冻结参数与当前连接。

### 发布和计划草稿

发布草稿引用已完成且可用的视频。可以先保留待选择的账号，指定账号后按真实授权和服务状态校验。定时发布使用 IANA 时区加当地日期时间，检查夏令时切换、预约时间和视频有效期。已确认且尚未结束的发布任务先查看原状态，尚未提交的预约可在任务页取消后重建。

项目、推广计划和自动化规则的多轮收集采用字段合并。卡片以 `missing`、`issues` 和 `ready` 表示需要补充的字段、需要处理的问题和是否可确认。计划和规则保存之后还需要独立启用确认。推广计划按「期数 × 账号数」创建草稿对应的独立账号排期，使用保存时的项目资料和参考素材。动态自动化规则在每次执行时调用 AI 写出新创意。人工审核场景先创建待审核排期，通过审核后释放同一条排期。

## 5. 并发、重试与状态一致性

- **会话写入**。网页提交已保存的 `revision`。服务准备完工具结果后在事务内核对版本和已确认任务，写入对话、轮次与来源关联。其他页面已修改会话或确认草稿时，当前请求收到 `409`，网页重新获取会话记录。
- **一轮消息只处理一次**。同一个 `turnId` 对应一个请求指纹。相同请求正在处理时共享执行结果，已保存时回放轮次结果并读取最新任务状态。相同轮次 ID 用于另一请求会被拒绝。本轮重复的部分准备操作复用工具结果。
- **确认和上游提交分别校验**。内容与规则卡片核对卡片版本。图片、视频与发布按任务 ID 及业务参数校验重复请求。媒体生成使用 `request_id`，社媒发布使用 `Idempotency-Key`，后台根据已保存的外部编号或请求编号对原任务进行查询。
- **状态待确认时保留原任务**。外部受理结果不明确时保留 `unknown` 等状态，根据模块的查询能力继续核对。用户可在任务页查看错误或进度，待状态明确后再决定是否发起新尝试。

## 6. 两种常见对话如何处理

### 给失败的产品图换一个模型

用户说「沿用刚才的参考图，换个可用模型，生成两张」。Agent 根据当前会话找到原图任务，通过 `get_task` 确定失败状态及原参数，通过 `list_models` 确认模型。目标型号仍不明确时先请用户选择。选定之后通过 `prepare_generation` 传入该任务为 `source`，保留原描述和附件，只修改 `model` 与 `n`。用户检查新报价后确认生成，新旧任务均可查看。

### 给两个已授权账号制定七天推广计划

用户要求「根据这个产品，每天给日本和德国的品牌账号各做一条视频，先给我审核」。Agent 查询已保存项目和目标账号，收集七期主题、模型、生成与发布时间、同一计划采用的时区、单条及总积分预算。`prepare_campaign` 可请求 AI 生成七期主题，并保留已填写字段。用户保存并启用后，后台按期生成 14 条独立视频。每条视频在审核通过后按预约时间发布。

## 7. 代码和测试导航

| 设计点 | 入口 |
| --- | --- |
| 工具清单、会话引用、草稿与规划循环 | [`agent.mjs`](../agent.mjs) 的 `agentTools`、`agentInstructions`、`runConversationAgent()` |
| 适配模型、推广策划及执行时创意 | [`integrations.mjs`](../integrations.mjs) 的 `planAgent()`、`suggestContentPlan()`、`composeContent()` |
| 会话版本、轮次幂等、报价和确认 | [`server.mjs`](../server.mjs) 的 `conversationAgent()`、`saveConversation()`、`confirmContentCard()`、`confirmAutomationDraft()` |
| 卡片呈现与用户确认 | [`web/app.js`](../web/app.js) 的 `sendMessage()` 及卡片的表单提交事件，另见 [`web/automation.js`](../web/automation.js)、[`web/content-operations.js`](../web/content-operations.js) |
| 单元及集成测试 | [`test/agent.test.mjs`](../test/agent.test.mjs) 验证模型适配、草稿继承、失败恢复、工具与引用边界。 [`test/web-access.test.mjs`](../test/web-access.test.mjs) 验证会话与确认接口。 [`test/content-operations.test.mjs`](../test/content-operations.test.mjs) 验证计划快照、积分上限和审核 |

## 8. 扩展步骤

1. 确定新操作所需的字段、资源范围和确认节点。先查找是否已有可复用的领域函数。
2. 在 `agentTools` 中定义工具，在 `runConversationAgent()` 的执行路径中校验参数、当前模式和可引用对象。将查询、草稿准备和正式执行分别交给对应模块。
3. 对需要保存、启停或付费的操作，将待确认数据放入会话卡片，通过独立的业务接口核对当前版本、有效性和授权后执行。
4. 用替代的 `dependencies.plan` 验证模型返回缺字段、非白名单工具、引用歧义、重复调用和外部异常时的行为。再通过浏览器验证从消息、草稿到确认和任务跟踪的完整路径。
