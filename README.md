# 拾途 Shitu

**AI Native Travel Planning Product · 从笔记到出发**

把散落在攻略、评论和图片里的旅行灵感变成可编辑的行程。拾途由浏览器扩展和 Web 工作台组成，支持收藏原文片段、安排每天去哪和每晚住哪、比较路线与已知费用，最后导出一份旅行手册。

[打开现有在线 Demo](https://shitu-ai-travel-planner.shitu-ai-travel-planner.workers.dev/) · [本地运行](#本地运行) · [技术架构](#技术架构)

## 产品预览

以下为当前 Web 工作台的实际界面，使用隔离的青岛示例数据。青岛精选行程案例采用人工筛选的景点、住宿和路线，部分金额为演示估算。价格、开放时间和预订状态以出行前核实结果为准。

**工作台首页**　从当前旅行计划继续编辑，或新建计划并整理收藏。

![拾途首页，青岛海岸主图与继续旅行入口](docs/screenshots/home.webp)

**比较方案与地图**　按天查看已核实的地点、到访顺序和住宿位置。价格或体验证据不足时，方案以「行程备选」呈现。

![青岛精选行程案例的比较页面，展示真实地图、编号站点与方案对照](docs/screenshots/compare-map.webp)

**本次攻略**　每天独立成章，景点实拍、足迹时间轴和可用的交通信息并排展示。

![青岛每日攻略，左侧为地点实拍，右侧为按顺序排列的到访站点](docs/screenshots/journey-guide.webp)

## 核心功能

| 功能 | 实际用途 |
| --- | --- |
| 网页采集与素材箱 | 在支持的小红书页面收藏选中的文字、评论和图片，在携程酒店页面保存选中的价格。素材可保留来源与收藏理由，并关联到具体旅行计划。 |
| AI 辅助与行程草案 | 配置模型后，可辅助提取地点、生成收藏理由和识别图片文字。规划器用日期、偏好和已有候选生成可编辑的草案，缺少可靠资料的安排会标为待核实。 |
| 逐日行程与逐晚住宿 | 按天安排到访顺序，支持拖拽排序。逐晚从筛选后的候选中选择一家住宿，再选择房型。 |
| 地图与路线 | 用真实底图呈现已核实的地点。道路轨迹来自实际算路，未核实位置和缺少路径的路段保留说明。 |
| 预算与方案比较 | 每套方案独立计价。按币种查看已有金额小计、费用状态、来源和待补项目，有证据时提供省钱或体验优先的依据。 |
| PDF 旅行手册 | 使用浏览器打印导出 A4 PDF，汇集旅行概览、每日路线、住宿、费用和待核实事项。 |

### 从攻略选段到路线识别

划选原文并收藏后，拾途按文中的顺序拆出景点，供用户核对和调整。

![左侧为小红书攻略原文及收藏按钮，右侧为自动识别的七个景点](docs/screenshots/xiaohongshu-capture-flow.webp)

[查看划选原图](docs/screenshots/xiaohongshu-text-capture.png) · [查看识别原图](docs/screenshots/xiaohongshu-route-recognition.png)


<details>
<summary>查看更多界面，含收藏、行程编辑、住宿与费用及 PDF</summary>

**收藏与偏好**　选出本次会用到的收藏，并确认住宿、交通和行程节奏。

![收藏与偏好，左侧为景点片段，右侧为本次旅行的偏好](docs/screenshots/materials.webp)

**逐日规划**　把收藏路线排到具体日期，增删景点并拖拽调整到访顺序。

![逐日行程编辑，两天分别显示已选景点、拖拽手柄与可添加候选](docs/screenshots/itinerary-planning.webp)

**住宿与费用**　按晚查看已选住宿、可计算费用、估算依据及报价待核实状态。

![住宿与费用检查，两晚的住宿、费用状态和补充报价入口](docs/screenshots/accommodation-expenses.webp)

**PDF 导出**　下图为当前浏览器实际导出的旅行手册封面与概览页。

![青岛精选行程案例导出的 A4 PDF 封面和概览](docs/screenshots/pdf-export.webp)

</details>

## 产品流程

```mermaid
flowchart LR
    A["网页灵感采集"] --> B["整理素材并加入旅行计划"]
    B --> C["确认偏好并生成规划草案"]
    C --> D["逐日排景点、逐晚选住宿"]
    D --> E["查看地图并比较费用"]
    E --> F["导出 PDF 旅行手册"]
```

## 技术架构

| 部分 | 实现 |
| --- | --- |
| Web 工作台 | HTML、CSS 与原生 JavaScript ES Modules。规划、方案比较和计价逻辑在浏览器中执行。 |
| 本地服务与存储 | Node.js HTTP 服务提供工作台、素材、配对和可选的外部服务 API。计划和素材元数据保存在 JSON，图片和备份保存在本机文件系统。 |
| 浏览器扩展 | Manifest V3 侧栏与内容脚本，支持 Chrome / Edge。配对后可同步素材，服务暂不可用时保留待同步队列。 |
| 模型接入 | 通过本地服务调用 OpenAI 兼容的 API。模型辅助内容理解，已选行程、费用覆盖与方案比较由可测试的规则处理。 |
| 地图与算路 | 支持配置高德。开放地图使用 Leaflet、OpenStreetMap / FOSSGIS 底图与 OSRM 道路路径。 |
| PDF | 打印专用 HTML / CSS，通过浏览器「另存为 PDF」生成。 |
| 公开 Demo | Cloudflare Workers 提供静态资源、预置案例和地图 API。修改存于当前浏览器的 localStorage，可用「数据与服务」恢复预置案例。 |
| 测试 | Node.js 内置测试运行器，覆盖规划、费用、地图、素材、配对同步、工作台持久化与打印结构。 |

### 项目结构

```text
web/                       工作台界面、规划器、费用、地图和旅行手册
extension/                 浏览器扩展的侧栏、采集与同步
server.mjs                 本地 HTTP 服务及外部 API 入口
workspace-api.mjs          工作台、素材、计划与配对 API
workspace-store.mjs        本地 JSON、图片与数据备份
map-provider.mjs           地图提供方路由及高德接入
open-journey-map.mjs       开放地图点位核验与算路
hotel-provider.mjs         携程合作接口与酒店查询
demo/                      Cloudflare Worker 和公开的算路样例
scripts/                   本地及在线版本构建脚本
test/                      Node.js 自动化测试
docs/screenshots/          当前工作台截图
```

## 本地运行

**环境**　Windows PowerShell，Node.js 24 或更新版本。项目当前没有需要安装的第三方 npm 运行时依赖。

```powershell
npm start
```

启动后打开[本地工作台](http://127.0.0.1:4174/)。开发时可用 `npm run dev` 自动重启，Windows 也可使用 [启动脚本](启动旅行规划.bat)。

**按需连接模型、地图和酒店报价**　将 [.env.example](.env.example) 复制为 `.env`。模型读取 `OPENAI_API_KEY`，可选配置 `OPENAI_MODEL` 和 `OPENAI_BASE_URL`。高德 Web 服务使用 `AMAP_KEY`，高德网页地图另需 `AMAP_JS_KEY` 和 `AMAP_JS_SERVICE_HOST`。携程实时报价需要 Trip Partner 凭证和酒店 ID 映射。密钥放在本机 `.env`，基础规划和示例可以直接运行。

**安装扩展**　执行 `npm run build`，打开 Chrome 的 `chrome://extensions` 或 Edge 的 `edge://extensions`，开启开发者模式并加载 `dist/extension`。在本机工作台中生成配对码，填入扩展侧栏，再刷新目标网页。已有扩展可在原路径重新加载，以便继续访问旧收藏。

**本地数据**　工作台使用 `.travel-data/workspace.json`、`.travel-data/images/` 和 `.travel-data/backups/`，也可通过 `WORKSPACE_DIR` 指定存储位置。旧端口或主机名上的浏览器数据，可先从原地址的 `/legacy-export.html` 导出，再在当前工作台导入。

<details>
<summary>公开 Demo 的本地预览与发布</summary>

```powershell
npm run demo:dev
npm run demo:deploy
```

脚本通过 npm 使用固定版本的 esbuild 和 Wrangler。发布需要 Cloudflare 账号授权，部署内容为 Worker 与公开构建资源。仓库中的 GitHub Pages 工作流用于静态预览。

</details>

## 测试与验证

```powershell
npm test
npm run build
```

- 本次在 Node.js 26 上实际运行，**69 项自动化测试通过，0 项失败**。构建产出 Web 和扩展文件。
- 使用 Chrome 和 Edge 的 1440px 桌面视口，以隔离青岛案例验证了首页、收藏与偏好、逐日编辑页、地图底图与点位、住宿与费用、攻略照片和 A4 PDF 输出。
- 模型、高德和携程实时接口需要相应配置。本次截图与检查使用无密钥环境。

## 项目开发与个人贡献

这是我的个人产品项目。我主导旅行场景梳理、需求取舍、交互设计和验收，用实际规划中的反馈迭代收藏、住宿、路线与预算功能。开发中使用 ChatGPT 和 Codex 辅助方案讨论、代码实现、测试与问题排查。

## 当前状态与限制

- 公开 Demo 提供青岛案例、浏览器内编辑与 PDF 导出。模型实时调用、酒店实时库存、扩展配对和跨设备同步需要本地工作台或其他相应服务。
- 地图需要联网。公开版只显示适用的、已保存的 OSRM 道路样例。餐厅分店、酒店入口或公交路线缺少可靠依据时，会继续标记待核实。
- 费用小计只覆盖已有金额。历史价格与估算会标注口径，实际报价、开放时间、预约和预订状态仍需出行前核实。
