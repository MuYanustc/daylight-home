# Daylight 主页 · 0.3.0

适用于 Obsidian 1.8.7 及以上。以独立标签页展示当天的专注、习惯与日历。启用 Cupertino 可沿用它的配色和阴影，其他主题也能使用。无需 Dataview、Templater 或额外的看板插件。

## 安装

推荐在 Obsidian 的第三方插件市场安装并启用 BRAT，在 BRAT 设置里选择「添加 Beta 插件」，输入 `MuYanustc/daylight-home`，选择「最新版本」后添加，再启用「Daylight 主页」。Android、Windows 和 macOS 都可以使用这种方式。

- Windows 下完整解压安装包，将你的 Obsidian 库文件夹拖到同级的 `Install-Windows.cmd` 上。脚本只向新目录复制三个运行文件，不会修改启用列表。目标已有同名目录时会停止。
- 手动安装或在 macOS、Android 使用时，把包含 `manifest.json`、`main.js`、`styles.css` 的整个 `daylight-home` 文件夹放到目标库的 `.obsidian/plugins/` 下。确认没有多套一层目录。macOS 可用 Command + Shift + . 显示隐藏文件，Android 需使用可访问该库、能显示隐藏目录的文件管理器。
- 重启 Obsidian，在「设置 → 第三方插件」中启用「Daylight 主页」。首页默认随库打开，其他笔记标签保留。Windows 用 Ctrl + P，macOS 用 Command + P，在命令面板搜索「Daylight」即可找到「打开主页」「打开统计看板」「开始或暂停计时」「结束并保存专注」。
- 更新时退出 Obsidian。Windows 可把库文件夹拖到解压后的 `Update-Windows.cmd`，它会在脚本旁备份旧版的三个运行文件，再替换并校验。手动更新只替换这三个文件，保留 `data.json`。源码和 Git 仓库留在笔记库之外。

## 主页操作

1. **专注**。番茄钟默认 25 分钟，完成后切换到 5 分钟休息，点「开始休息」才开始倒计时。设置里可将两者各自改为 1 到 180 分钟，进行中的计时不变。正计时从零开始。暂停后可以继续，点方形按钮可以提前结束。番茄钟和正计时均按单次实际专注计算，满 10 分钟才保存时长，暂停和休息不计入。只有满 10 分钟且走完倒计时的番茄才增加轮数。重置会询问是否放弃。跨午夜的时长分到对应的本地日期。
2. **日历**。点日期查看已保存的专注总时长、当前未归档习惯的完成数，下面的周视图和看板随日期切换。有专注或已完成习惯的日期带圆点。点「今天」返回当天。
3. **习惯**。初始的阅读、运动和写作只是可编辑条目，实际安装没有预填打卡。点加号新增，点习惯名改名、换图标或归档。设置里可恢复已归档习惯。周视图点格子完成或撤销，允许补签，未来日期不可打卡。横线表示进行中。宽屏右侧显示连续天数，今天尚未完成时延续昨天的连续数。
4. **统计看板**。点「习惯 → 看板」或在命令面板执行「Daylight 主页：打开统计看板」。看板展示专注趋势、每项习惯的打卡天数与年度热力图。日常打卡仍在周视图完成。
5. **天气**。点「设置天气」输入城市，选择候选项。首页显示天气、当前温度和当日高低温，单位为摄氏度。点天气可刷新、更换或关闭。数据由 [Open-Meteo](https://open-meteo.com/) 提供，需联网。默认不定位、不请求天气。搜索会发送城市关键词，查询使用所选城市的经纬度，不发送笔记内容。主页打开时有效缓存为 30 分钟，失败会标记缓存，约 5 分钟后再试。
6. **外观**。自动识别桌面和移动平台。macOS 使用较大的圆角和轻阴影，Windows 沿用 Cupertino 的圆角、悬停底色与缓动，切换标签有短下划线，打卡有轻微缩放，支持减少动态效果，Android 使用大触控区域、胶囊按钮及低对比卡片。深浅色与强调色跟随 Obsidian。可从右上角的齿轮手动切换风格，窄窗根据实际宽度改成单列。

## 永久删除习惯（开发版）

在周视图点习惯名 → 永久删除，或在主页设置的「已归档的习惯」中点对应的垃圾桶。确认前会显示习惯名和本机已知的完成天数。确认后无法撤销。想保留打卡和统计，请选择归档。

- 删除后，该习惯的全部打卡、累计和连续天数会从日历、看板及热力图中移除。专注时间和其他习惯不受影响。重新创建同名习惯从零开始。
- 请在所有设备上使用支持永久删除的版本。历史文件通过 `deletedHabits` 保留已删除的习惯 ID，防止旧打卡重新出现。各设备同步后清理自己写入的历史文件。旧版插件不识别删除标记，离线设备的文件、旧版导入源及备份可能仍保留原记录。

## 读懂看板

- 顶部的累计专注始终统计全部历史。区间专注时长和折线图按所选时段计算，默认近 90 天，可切换近 7 天、近 30 天、今年、近一年和全部。点击或滑动查看单日时长。日均包括没有专注的日子，专注日均只计算有专注的日子。
- 习惯按实际完成的自然日计数。补签和撤销会重新计算区间、累计及连续天数。今天还没有打卡时，连续天数可延续到昨天。当前连续和历史最长都基于全部记录。超窄屏会优先展示累计、当前连续与最长连续。
- 年度热力图覆盖最近 365 天，左上角从周一开始，选中区间以外的日期淡化。右上角可选专注时长、番茄数、全部习惯或单个习惯。点格子看当天数值，手机可横向滑动查看更早的月份。

## 用坚果云同步历史

1. 在同一个库的各设备上分别安装 0.3.0 或更新版本，确保坚果云包含库根目录 Daylight/ 中的 JSON 文件。无需同步整个 .obsidian，也无需单独设置账号或连接 Daylight 服务器。
2. 在本机开始、暂停、继续、放弃和休息只更新本地计时状态。单次专注达到 10 分钟并主动结束或到时后，才写入历史。改动习惯、打卡和撤销也会写入历史。Daylight 不调用坚果云同步命令。
3. 等坚果云正常同步完成，另一台设备读取文件后重建主页日历和统计看板。两端计时器相互独立。若下载后看不到记录，可在主页齿轮 → 历史同步 → 重新读取本地历史文件。它只读取本机文件。

## 历史文件夹的显示

从 0.3.1 起，Obsidian 文件列表默认隐藏库根目录的 `Daylight/` 及其全部内容。打开主页右上角齿轮 → 历史同步，关闭「在文件列表中隐藏 Daylight 文件夹」即可立即显示。这个开关只影响当前设备的 Obsidian 文件列表，保留原路径、文件属性及同步方式。其他目录下的同名文件夹仍然可见。

## 数据与升级

- 每台设备写入自己的 Daylight/history-随机编号.json，包含已结算专注的分日时长、是否完整番茄、习惯名称、图标、归档和打卡状态等。文件不含笔记正文或天气城市。请备份整个 Daylight/ 文件夹和插件的 data.json。天气、外观和计时偏好由各设备分别保存。
- 相同会话按编号去重。不同设备各自完成的专注会累加，即使时间重叠。同一习惯同一天的修改按最新记录合并，撤销也会同步。设备时间需要准确。
- 可从 0.1.x 直接升级。首次启动会导入旧习惯和按天汇总，保留原 data.json。旧版没有单次明细，无法逐次过滤，只导入当天累计满 10 分钟的值。若多端都有旧版同日汇总，取较大值，避免同一份历史重复计算。
- 0.2.0 的 timer-*.json 仅用于读取已保存和已到期的历史，请保留原文件。升级前请先结束旧版未完成的计时。0.3.0 不再跨设备接续。系统休眠时不保证准点提醒，回到本机后按时间戳结算。
- 独立预览 Daylight.html 使用同一套视图与模拟宿主，记录、天气、地名搜索结果均为演示数据，刷新即重置，不读取真实笔记。预览顶栏只用于切换设备与配色。正式插件不含预览工具栏与模拟服务。

## 开发与 Git

请在空的父目录执行以下命令。

```sh
git clone https://github.com/MuYanustc/daylight-home.git
cd daylight-home
npm ci
npm run build
npm test
npm run test:ui
```

需要 Node.js 22.18+ 和 npm。UI 测试需要 Chrome，可通过 BROWSER 指定其他已安装的 Playwright Chromium 通道。设置环境变量 CUPERTINO 为本地 theme.css 的路径可做附加样式检查。执行 npm run dev 持续构建，npm run preview 生成独立预览。Windows 下构建后在 PowerShell 运行 `& .\tests\install.ps1` 可在 dist 中的全新模拟库验证安装。

- src/main.ts 管理 Obsidian 生命周期、计时、持久化和网络请求。
- src/journal.ts 负责历史合并、离线重试与去重。src/legacy.ts 只读取旧版记录。
- src/stats.ts 与 src/board.ts 实现专注统计、连续天数、趋势图和热力图。
- src/model.ts 实现日期、阶段、连续天数和按日计时。src/weather.ts 处理地名搜索与天气响应。
- src/view.ts、src/dom.ts、src/modals.ts 与 styles.css 负责布局、图形、交互和设置。
- dist/daylight-home 内的三个文件是正式插件。dist 下其他文件和 tests 下的模拟宿主不部署到笔记库。

## 通过 GitHub CLI 发布

仓库通过 GitHub Actions 调用 `gh`。先在同一个提交里更新 manifest.json、package.json 和 package-lock.json 中的版本，运行上面的构建和测试。确认准备好公开版本后，在该提交上执行以下命令。

```sh
node scripts/check-release.mjs X.Y.Z
git push origin main
git tag -a X.Y.Z -m "Daylight X.Y.Z"
git push origin refs/tags/X.Y.Z
```

请将 X.Y.Z 全部替换成新的纯数字版本号。推送新版本标签会触发构建、版本校验、单元和界面测试，成功后创建正式 Release，单独上传 main.js、manifest.json、styles.css，再下载逐字节核对。已有版本不会被覆盖。普通分支提交不发布，修改发布流程时 main 会运行只读检查。

运行记录见 [Actions](https://github.com/MuYanustc/daylight-home/actions/workflows/release.yml)。工作流使用 GitHub 提供的临时令牌，无需在本机保存个人令牌。

## 开发参考

- [Obsidian 官方示例](https://github.com/obsidianmd/obsidian-sample-plugin) 与 [API 类型](https://github.com/obsidianmd/obsidian-api)
- [Homepage](https://github.com/mirnovov/obsidian-homepage) 的启动入口与 [HomePulse](https://github.com/jukkau/HomePulse) 的独立视图思路
- [Obsidian Skills](https://github.com/obsidianmd/obsidian-skills) 的 CLI 工作流可用于进一步调试，插件运行不依赖它。
- [Open-Meteo 城市查询](https://open-meteo.com/en/docs/geocoding-api) 与 [天气接口](https://open-meteo.com/en/docs)
- 正式插件使用 Obsidian 的图标接口。离线预览中嵌入的 Lucide 图标附带原许可证。
