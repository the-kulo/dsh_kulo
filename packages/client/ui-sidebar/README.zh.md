---
description: "dsh Web 客户端的侧边栏外壳插件：顶部账号席位与折叠控件、全局面板行、可感知滚动的区域席位，以及底部固定的 Settings 席位。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-sidebar

[English](README.md) | 中文

桌面端产品事件使用可选的[产品分析服务](../product-analytics/README.zh.md)；普通 Web 交互不会上报。

## 摘要

dsh Web 客户端的侧边栏是导航外壳：可折叠为 56px 轨道、显示全局面板行、在 `sidebar.workspaces` 中托管工作区/会话浏览器，并把 Settings 固定在底部。个人 fork 保持精简 chrome：顶部行只在折叠开关旁渲染账号席位，不渲染品牌行、新建会话行或「更多」/固定菜单。它保留底部固定的 Settings 入口，并在隐藏空闲滚动条时不移动浏览器行。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发说明](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

功能插件填充外壳的席位：`ui-plugin-manager` 与 `ui-schedule` 向 `sidebar.panellist` 贡献面板图标；各 zone 包填充 `sidebar.workspaces`；`ui-settings` 在 `sidebar.settings` 注册触发行与设置面板；`ui-settings-account` 可占用 `sidebar.account`。收起轨道上的折叠开关继续渲染 `sidebar.brand.mark` 席位。

浏览器宽度低于 768px 且没有原生 Windows 标题栏时，侧边栏把展开内容保留在框架抽屉中。抽屉初次聚焦折叠开关、限制键盘焦点、以 Escape 或遮罩点击关闭，并在没有前台对话框时把焦点还给唤起控件。打开的抽屉变为收起轨道时，留在展开内容中的焦点在该内容卸载前转交给轨道开关。收起轨道变为隐藏抽屉时，侧边栏自己的焦点转交给标题栏唤起按钮，其他位置与前台对话框中的焦点保持不变。关闭抽屉后返回时立即渲染紧凑轨道。其工具提示渲染在抽屉之外。

### 顶部行与全局面板项

顶部行在折叠开关之前渲染 `sidebar.account`（如有占用）；在 Web 与 Windows 上该行高 48px，并与这一列共用 `data-window-drag` 表面。没有账号占用时，该行把开关放在右端。在 Windows Electron 中，`html[data-windows-titlebar]` 把开关固定在顶栏左上角并收起行高；顶栏工具提示在顶栏下方打开。

插件向 root 作用域的 `sidebar.panellist` 列表添加图标组件，携带 `id`、可选 `order` 与字符串或随语言变化的 `label`。同一 id 对应布局中 root 作用域 `main` 键控插槽的组件；选择不存在的主面板条目会抛错且不改变当前选择。`label` 同时作为可见文本、可访问名称与收起态工具提示。展开的导航行高 32px、间距 2px；收起轨道控件保持 36px 高、12px 间距。每一行通过 `usePanelInfo` 读取自己的选中态；把 DOM 焦点移到搜索框或目录选择器不会改变当前面板或选中行。没有面板注册时不渲染列表及其间距。发布组合注册「插件」与「自动化任务」两项。

### 折叠行为

侧边栏与会话标题栏的开关在工具提示和 `aria-keyshortcuts` 中显示命令目录里的有效快捷键；未绑定的命令只显示操作名称。顶部展开按钮在收起态承载可选的、不可交互的 `sidebar.toggle.badge` 插槽，占用方提供状态与工具提示内容，不增加额外操作。

展开内容跟随框架的列宽及其过渡：布局 owner 份额报告 `animating` 时，侧边栏沿框架轨道曲线缓动自身宽度。实时收起时，内容固定在展开宽度淡出，上方控件共用同一段淡出并向左平移进入 56px 轨道，由布局的栏滑动结束整段动画。页面初始即收起时静态渲染轨道，减弱动态效果会禁用这两段过渡。底部固定的 `sidebar.settings` 控件共享淡出时间但不做水平位移。

### macOS 桌面端

在 `html[data-platform='darwin']`（仅由桌面 preload 设置）下，展开的侧边栏列顶部有一条 52px 顶部条，避开 hiddenInset 红绿灯并承载折叠开关；收起时整列隐藏而不是保留轨道。本包向框架的 `shell.leading` 窗口 chrome 席位（ui-layout）注册 `HeaderLeadingControls`，仅在列隐藏时挂载——红绿灯旁的打开侧边栏与新建会话控件——并覆盖所有主面板。新建会话与底部滚动淡出随原生全屏切换过渡；减弱动态效果会禁用这些过渡。[桌面端参考](../../../apps/desktop/README.zh.md)负责窗口集成。

### 滚动条

栏内的滚动条是一种指针可供性：只要指针不在栏内，外壳就把滚动条间接层重新绑定为 `transparent`，因此没人指向的列表不会带着滚动条。指针离开后，滑块先保留 500ms，再在 200ms 内线性淡出；淡出结束前指针返回会立即重新显示滑块；减弱动态效果保留延迟但去掉淡出。是否在栏外按栏的盒子判定每一次到达栏内的指针移动，因此指针位于固定定位的 Settings 面板上或盒子外的 portal 菜单上时也算栏外。保持行不位移的预留属于滚动区域本身，所以显示滑块不会引起重排。

### 点击分析

在桌面端，官方导航控件在执行前上报 `sidebar_menu_click`，带 `menu_name` 与 `position`。没有分析服务时控件只做导航。通过其他方式选择面板不上报，侧边栏也不上报曝光事件。

- 「插件」与「自动化任务」行上报 `menu_name=plugin` 与 `menu_name=cron`，`position=sidebar`。其他面板行不上报。
- 桌面端红绿灯旁窗口 chrome 的新建会话控件上报 `menu_name=new_session`，`position=titlebar`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

外壳是纯组合：`SidebarRootComponentProps` 组合布局 owner 份额、全局 hook、各声明席位与注入的导航回调。侧边栏声明 `sidebar.panel.icon` Component Factory，它拥有 `sidebar.panellist` 列表；面板行通过它渲染注册的图标。`sidebar.panel.trailing`、`sidebar.panellist.actions` 与 `sidebar.session.action` 声明仍为占用方兼容而保留，但精简后的根组件既不渲染行尾内容也不渲染「更多」菜单。面板元数据来自列表注册与语言变化；选择属于布局 store。注入的 `trackEntryClick(attributes)` 转发到 `ctx.get('productAnalytics')?.track('sidebar_menu_click', attributes)`，`selectPanel` 只负责选择。

展开的面板导航与 `sidebar.workspaces` 区域共享顶部行下方唯一的纵向视口；底部操作与 Settings 位于视口之外。水平溢出被裁剪，因此工具栏边缘偏移不会产生水平滚动条。视口隐藏自身滚动条且只滚动导航离开：区域最多一屏高，并在自己的滚动容器里滚动行。展开时视口带有 `data-sidebar-scrollport`。底部淡出由外壳负责。

向下滚动时先移动导航再移动区域滚动容器；向上滚动时先把区域滚动容器回到顶部再让导航重现。首个事件必须移动视口、或起始于区域滚动容器之外的滚轮/触控板手势，会在 JavaScript 中在两者之间拆分直到手势（含惯性）结束。区域通过 `sidebar.workspaces` 获得该能力：每次渲染提供 `hookContext.useSectionScroller`，占用方的 `useSectionScroller()` 对同一个侧边栏返回同一个 `{ bindScrollerRef }` 对象。

侧边栏根向 `sidebar.workspaces` 与 `sidebar.settings` 提供继承的 CSS 属性：`--dsh-sidebar-inline-padding: 8px`、`--dsh-sidebar-row-padding: 12px`、`--dsh-sidebar-label-gap: 6px` 与 `--dsh-sidebar-paint-inset: 3px`。占用方用这些值对齐展开行；独立组合必须在祖先上提供它们。

### 插槽纪律

声明感知的 `slots.inject()` 让替换包在侧边栏之前或之后激活。底部是 `sidebar.settings` 席位：侧边栏只渲染底部固定的布局插槽并共享列状态（`wide`）。`/client` 导出仅包含插件主体（`apply`/`inject`）与契约类型；SidebarRoot、行组件与树推导保留在插槽注册后的包内部。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-workspace](../ui-workspace/README.zh.md)——渲染到 `sidebar.workspaces` 的 Workspace 与 Session 浏览器。
- [ui-settings](../ui-settings/README.zh.md)——在 `sidebar.settings` 注册触发行与设置面板的设置域基础包。
- [ui-layout](../ui-layout/README.zh.md)——折叠使用的轨道与列状态所属的布局 owner。
- [ui-theme](../ui-theme/README.zh.md)——外壳重新绑定的滚动条 token 间接层。
- [Web 客户端插槽](../../../docs/subsystems/slots.zh.md)——各席位背后的组合模型。

-----

<a id="model-experience"></a>
## 模型体验

无。本包是浏览器侧 UI 插件层，不注册任何面向模型的内容。

#### KV 缓存影响

无；本包既不组装也不发送提供方请求。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **会话状态点渲染属于 ui-workspace**——外壳没有完成/错误通知来源。
- **工作区浏览器行为由组合拥有**——分组、排序、搜索与行状态属于 ui-workspace，而不属于本外壳。
- **只有滚轮与触控板输入能让导航边界在单个手势中跨越**——触摸拖动保持原生嵌套滚动并在视口末端停下；不支持滚动状态容器查询的浏览器会先滚动区域。JavaScript 拆分的滚轮步骤在主线程运行，没有平滑滚动动画或回弹。
- **没有品牌行、新建会话行或「更多」/固定菜单**——个人 fork 的顶部行渲染账号席位与折叠开关，新会话由各 zone 或空态 hero 发起；其余插槽声明仍与占用方兼容。

<a id="dev-note"></a>
### 开发说明

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
