# Daylight 主页 · 0.1.0

适用于 Obsidian 1.8.7 及以上。以独立标签页展示当天的专注、习惯与日历。启用 Cupertino 可沿用它的配色和阴影，其他主题也能使用。无需 Dataview、Templater 或额外的看板插件。

## 安装

- Windows 下完整解压安装包，将你的 Obsidian 库文件夹拖到同级的 `Install-Windows.cmd` 上。脚本只向新目录复制三个运行文件，不会修改启用列表。目标已有同名目录时会停止。
- 手动安装或在 macOS、Android 使用时，把包含 `manifest.json`、`main.js`、`styles.css` 的整个 `daylight-home` 文件夹放到目标库的 `.obsidian/plugins/` 下。确认没有多套一层目录。macOS 可用 Command + Shift + . 显示隐藏文件，Android 需使用可访问该库、能显示隐藏目录的文件管理器。
- 重启 Obsidian，在「设置 → 第三方插件」中启用「Daylight 主页」。首页默认随库打开，其他笔记标签保留。Windows 用 Ctrl + P，macOS 用 Command + P，在命令面板搜索「Daylight」即可找到「打开主页」「开始或暂停计时」「结束并保存专注」。
- 更新时先停用插件并备份整个目录，再手动替换三个运行文件。请保留 data.json。卸载前应备份它。
- 通过坚果云等同步时，确认每端都包含上述隐藏目录和运行文件，并在各设备上检查启用状态。源码、Git 仓库和 node_modules 请保留在笔记库外。

## 主页操作

1. **专注**。番茄钟默认 25 分钟，完成后切换到 5 分钟休息，点「开始休息」才开始倒计时。设置里可将两者各自改为 1 到 180 分钟，进行中的计时不变。正计时从零开始。暂停后可以继续，方形按钮提前结束并保存时长，只有完整番茄才增加轮数。重置会询问是否放弃。跨午夜的时长分到对应的本地日期。
2. **日历**。点日期查看已保存的专注总时长、当前未归档习惯的完成数，下面的周视图和看板随日期切换。有专注或已完成习惯的日期带圆点。点「今天」返回当天。
3. **习惯**。初始的阅读、运动和写作只是可编辑条目，实际安装没有预填打卡。点加号新增，点习惯名改名、换图标或归档。设置里可恢复已归档习惯。周视图点格子完成或撤销，允许补签，未来日期不可打卡。横线表示进行中。宽屏右侧显示连续天数，今天尚未完成时延续昨天的连续数。
4. **看板**。通过箭头在待完成、进行中、已完成三列间移动。与周视图共用当天状态，每天从空白状态开始，历史可以通过日历回看。
5. **天气**。点「设置天气」输入城市，选择候选项。首页显示天气、当前温度和当日高低温，单位为摄氏度。点天气可刷新、更换或关闭。数据由 [Open-Meteo](https://open-meteo.com/) 提供，需联网。默认不定位、不请求天气。搜索会发送城市关键词，查询使用所选城市的经纬度，不发送笔记内容。主页打开时有效缓存为 30 分钟，失败会标记缓存，约 5 分钟后再试。
6. **外观**。自动识别桌面和移动平台。macOS 使用较大的圆角和轻阴影，Windows 使用较紧凑的边框与控件，Android 使用大触控区域、胶囊按钮及低对比卡片。深浅色与强调色跟随 Obsidian。可从右上角的齿轮手动切换风格，窄窗根据实际宽度改成单列。

## 数据与已知限制

- 习惯、每日汇总、城市和设置由 Obsidian 写入插件目录的 data.json。自动外观按设备决定，手动指定的风格随设置同步。插件自身不提供跨设备实时合并。多端同时写入同一份 data.json 可能冲突，切换前请等文件同步完成。
- 未结算的计时和天气缓存放在当前设备当前库的本地存储中。计时按时间戳恢复，切到其他笔记也能继续。系统挂起、强制关闭或设备休眠时不保证准点通知，恢复运行后检查截止时间。正计时包含未暂停的离开时间。提醒使用 Obsidian 内提示，未添加系统级后台闹钟。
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
- src/model.ts 实现日期、阶段、连续天数和按日计时。src/weather.ts 处理地名搜索与天气响应。
- src/view.ts、src/dom.ts、src/modals.ts 与 styles.css 负责布局、图形、交互和设置。
- dist/daylight-home 内的三个文件是正式插件。dist 下其他文件和 tests 下的模拟宿主不部署到笔记库。

## 开发参考

- [Obsidian 官方示例](https://github.com/obsidianmd/obsidian-sample-plugin) 与 [API 类型](https://github.com/obsidianmd/obsidian-api)
- [Homepage](https://github.com/mirnovov/obsidian-homepage) 的启动入口与 [HomePulse](https://github.com/jukkau/HomePulse) 的独立视图思路
- [Obsidian Skills](https://github.com/obsidianmd/obsidian-skills) 的 CLI 工作流可用于进一步调试，插件运行不依赖它。
- [Open-Meteo 城市查询](https://open-meteo.com/en/docs/geocoding-api) 与 [天气接口](https://open-meteo.com/en/docs)
- 正式插件使用 Obsidian 的图标接口。离线预览中嵌入的 Lucide 图标附带原许可证。
