# Daylight 主页 · 0.2.0

适用于 Obsidian 1.8.7 及以上。以独立标签页展示当天的专注、习惯与日历。启用 Cupertino 可沿用它的配色和阴影，其他主题也能使用。无需 Dataview、Templater 或额外的看板插件。

## 安装

- Windows 下完整解压安装包，将你的 Obsidian 库文件夹拖到同级的 `Install-Windows.cmd` 上。脚本只向新目录复制三个运行文件，不会修改启用列表。目标已有同名目录时会停止。
- 手动安装或在 macOS、Android 使用时，把包含 `manifest.json`、`main.js`、`styles.css` 的整个 `daylight-home` 文件夹放到目标库的 `.obsidian/plugins/` 下。确认没有多套一层目录。macOS 可用 Command + Shift + . 显示隐藏文件，Android 需使用可访问该库、能显示隐藏目录的文件管理器。
- 重启 Obsidian，在「设置 → 第三方插件」中启用「Daylight 主页」。首页默认随库打开，其他笔记标签保留。Windows 用 Ctrl + P，macOS 用 Command + P，在命令面板搜索「Daylight」即可找到「打开主页」「开始或暂停计时」「结束并保存专注」。
- 更新时退出 Obsidian。Windows 可把库文件夹拖到解压后的 `Update-Windows.cmd`，它会在脚本旁备份旧版的三个运行文件，再替换并校验。手动更新只替换这三个文件，保留 `data.json`。源码和 Git 仓库留在笔记库之外。

## 主页操作

1. **专注**。番茄钟默认 25 分钟，完成后切换到 5 分钟休息，点「开始休息」才开始倒计时。设置里可将两者各自改为 1 到 180 分钟，进行中的计时不变。正计时从零开始。暂停后可以继续，点方形按钮可以提前结束。番茄钟和正计时均按单次实际专注计算，满 10 分钟才保存时长，暂停和休息不计入。只有满 10 分钟且走完倒计时的番茄才增加轮数。重置会询问是否放弃。跨午夜的时长分到对应的本地日期。
2. **日历**。点日期查看已保存的专注总时长、当前未归档习惯的完成数，下面的周视图和看板随日期切换。有专注或已完成习惯的日期带圆点。点「今天」返回当天。
3. **习惯**。初始的阅读、运动和写作只是可编辑条目，实际安装没有预填打卡。点加号新增，点习惯名改名、换图标或归档。设置里可恢复已归档习惯。周视图点格子完成或撤销，允许补签，未来日期不可打卡。横线表示进行中。宽屏右侧显示连续天数，今天尚未完成时延续昨天的连续数。
4. **看板**。通过箭头在待完成、进行中、已完成三列间移动。与周视图共用当天状态，每天从空白状态开始，历史可以通过日历回看。
5. **天气**。点「设置天气」输入城市，选择候选项。首页显示天气、当前温度和当日高低温，单位为摄氏度。点天气可刷新、更换或关闭。数据由 [Open-Meteo](https://open-meteo.com/) 提供，需联网。默认不定位、不请求天气。搜索会发送城市关键词，查询使用所选城市的经纬度，不发送笔记内容。主页打开时有效缓存为 30 分钟，失败会标记缓存，约 5 分钟后再试。
6. **外观**。自动识别桌面和移动平台。macOS 使用较大的圆角和轻阴影，Windows 沿用 Cupertino 的圆角、悬停底色与缓动，切换标签有短下划线，打卡有轻微缩放，支持减少动态效果，Android 使用大触控区域、胶囊按钮及低对比卡片。深浅色与强调色跟随 Obsidian。可从右上角的齿轮手动切换风格，窄窗根据实际宽度改成单列。

## 用坚果云接续计时

1. 在各设备的同一个库分别启用 Daylight 0.2.0 和坚果云同步。请同步库根目录下的 Daylight/ 及其中的 JSON 文件。即使坚果云仅同步 .obsidian 里的书签，也可以接续计时。
2. 在电脑上开始番茄钟，等待坚果云上传，再让手机完成下载。手机收到文件后会根据开始时刻显示剩余时间。可以在手机上暂停、继续或结束，换回电脑前同样等两端同步。请让设备自动校时，避免离线时并行操作。
3. 如果状态没更新，先在两端用坚果云执行同步，再到主页齿轮 → 多端计时 → 重新读取本地计时文件。该按钮只读取当前设备的文件，无法触发云端传输。文件数是本机已读的设备记录数，不表示云端最新状态。

每个设备首次操作计时器时会创建一份 Daylight/timer-随机编号.json。文件记录会话编号、操作时间、计时模式、阶段和分日时长，不含笔记内容、城市、账号或密码。操作时更新，倒计时每秒在本机计算。相同会话按编号去重，手动结束或放弃优先于迟到的继续操作。暂停记录延迟到达时，先前推算出的完成结果会重新计算。两台设备离线各自新开一次计时，可能产生独立会话。

## 数据与已知限制

- 0.2.0 起新增的专注统计来自 Daylight/。习惯、城市、设置和旧版累计值仍在插件目录的 data.json，旧版汇总无法按单次重新过滤。两端旧的累计值可能不同。备份和迁移时请保留两处数据。无需同步整个插件目录。
- 睡眠、锁屏或退出时不保证准点提醒，重新打开后按时间戳推算截止时间。正计时会包含离开前未暂停的时长。提醒使用 Obsidian 内提示。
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
- src/journal.ts 负责设备记录、离线重试、去重和跨端计时统计。
- src/model.ts 实现日期、阶段、连续天数和按日计时。src/weather.ts 处理地名搜索与天气响应。
- src/view.ts、src/dom.ts、src/modals.ts 与 styles.css 负责布局、图形、交互和设置。
- dist/daylight-home 内的三个文件是正式插件。dist 下其他文件和 tests 下的模拟宿主不部署到笔记库。

## 开发参考

- [Obsidian 官方示例](https://github.com/obsidianmd/obsidian-sample-plugin) 与 [API 类型](https://github.com/obsidianmd/obsidian-api)
- [Homepage](https://github.com/mirnovov/obsidian-homepage) 的启动入口与 [HomePulse](https://github.com/jukkau/HomePulse) 的独立视图思路
- [Obsidian Skills](https://github.com/obsidianmd/obsidian-skills) 的 CLI 工作流可用于进一步调试，插件运行不依赖它。
- [Open-Meteo 城市查询](https://open-meteo.com/en/docs/geocoding-api) 与 [天气接口](https://open-meteo.com/en/docs)
- 正式插件使用 Obsidian 的图标接口。离线预览中嵌入的 Lucide 图标附带原许可证。
