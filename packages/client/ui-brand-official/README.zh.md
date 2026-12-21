---
description: "官方构建使用的 DeepSeek Harness 侧边栏品牌图形。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-official

[English](README.md) | 中文

## 摘要

本包为 `official` 客户端构建提供 DeepSeek Harness 侧边栏品牌图形。发布的 Web 与 Desktop 组合默认挂载它；其他构建 profile 保留各自的品牌。本 fork 的空态 hero 不显示标题与鲸鱼动画。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

发布的 Web 与 Desktop 组合已经挂载本插件。`DSH_CLIENT_BUILD_PROFILE` 决定渲染哪套品牌：`official` 构建显示官方侧边栏 mark 与名称，其他值保留外壳回退。插件在两种情况下都会加载并校验，只有侧边栏品牌注册受 profile 门控。

### 替换品牌

需要自有品牌标识的部署可以不挂载本包，改为组合另一个占用 `sidebar.brand.mark` 与 `sidebar.brand.name` 的包。占用插槽是唯一的组合入口，品牌图形本身不可配置。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

两个占用方作为一组声明感知的注册安装：嵌套的 `ctx.slots.inject()` 等待侧边栏声明，因此无论本行在声明方之前还是之后激活都能工作，声明折叠时撤下两个占用方，并在 HMR 期间不留下半套品牌。浏览器半包是 [`src/client/index.ts`](src/client/index.ts)，Host 半包是空的 Loader 席位。本 fork 不渲染首页鲸鱼层，也不声明 `conversation.hero.frame` 占用方。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-sidebar](../ui-sidebar/README.zh.md)——声明 `sidebar.brand.mark` 与 `sidebar.brand.name` 并渲染回退。
- [ui-conversation](../ui-conversation/README.zh.md)——声明 hero 相关席位。
- [Web 客户端架构](../../../docs/subsystems/web-client.zh.md)——浏览器插件行如何加载并注册插槽。

-----

<a id="model-experience"></a>
## 模型体验

无。本包只提供浏览器展示，不会到达模型请求。

#### KV 缓存影响

无；本包既不组装也不发送提供方请求。

## 已知限制与后续工作

- **只保留侧边栏品牌**——本 fork 保留官方 mark 与文字标识；首页鲸鱼装饰与点击动画已随其余个人 chrome 一并移除。
