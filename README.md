# 《愤怒的章鱼 ANGRY OCTO》WhackGameSDK 双人 PK · 纯静态 H5 工程

面向 **WhackGameSDK 0.1.54** 的纯静态 H5 双人弹跳投篮 PK 小游戏：
- **双人抢 5 球实时对战**：以房间 `chatRoomId` 为共同种子抽出 40 个镜像对称物理关卡。1 号位（左）为 P1 粉章鱼、2 号位（右）为 P2 紫章鱼，通过 SDK 的 WIM 聊天室以「操作指令 + 低频纠偏」实时同步。
- **单局节奏与结算**：每关左右玩家共用正中一只固定篮筐，篮筐高度随关卡变化。谁先进球谁得 1 分，双方在 3 秒后同步进入下一关。率先赢满 5 球获胜，通过 SDK `SCORE` 规则上报各自实际进球数进入统一结算页（断线超 15 秒按断线瞬间实际进球数上报）。
- **单键蓄力与反弹**。两只章鱼分别从最左、最右端向内投球。轻点时球在出手点附近落下。出手速度和角度随有效蓄力线性增加。按满约 0.75 秒时，出手速度为 1815 像素/秒，仰角为 75°。篮球能在场内多块障碍之间回弹，撞中金色弹簧的箭头面会沿箭头加速。

## 目录结构
```text
├── package.json                      # 脚本入口（start / build / pack / test）
├── 打包游戏.cmd                       # WhackGameSDK 统一打包脚本（产出测试/正式双 ZIP）
├── src/
│   ├── shared/                       # 核心物理与关卡
│   │   ├── constants.js              # 物理、蓄力、篮筐与抢 5 胜常量
│   │   ├── levels.js                 # 40 个镜像对称物理关卡 + 确定性种子洗牌器
│   │   └── physics.js                # 确定性 2D 刚体物理引擎（4x 子步进 + 10 类机关）
│   └── web/                          # 纯静态 H5 前端
│       ├── index.html                # WhackGameSDK 唯一挂载入口
│       ├── sdk.config.json           # SDK 标题、版本号、图标与大厅规则配置
│       ├── css/style.css             # 局内舞台、5 胜 HUD、蓄力条与得分面板样式
│       ├── js/
│       │   ├── whack-sdk-bridge.js   # SDK 初始化、WIM 实时同步与抢 5 球控制器
│       │   ├── renderer.js           # Canvas 2D 渲染器与粒子/礼花/庆祝帧
│       │   └── audio.js              # Web Audio API 程序化音效合成器
│       ├── vendor/whack-game-sdk/    # WhackGameSDK 静态运行资源
│       └── assets/                   # 游戏图标与透明底精灵素材
└── scripts/
    ├── dev_server.mjs                # 本地开发静态预览服务（不进发布包）
    ├── build_static.mjs              # 构建纯静态目录 dist/
    └── test_sdk_pk.mjs               # 纯静态包 + WIM 同步 + 发布 ZIP 验收脚本
```

## 常用命令（需要 Node.js >= 22，无需 `npm install`）

### 1. 本地预览与联调
```bash
npm start
```
- **双窗口真联调**（BroadcastChannel 模拟 WIM 聊天室）：
  - P1（左/房主）：`http://127.0.0.1:3000/?sdk_mock=1&slot=0`
  - P2（右/对手）：`http://127.0.0.1:3000/?sdk_mock=1&slot=1`
- **单窗口快速试玩**（含陪练 P2，按 `L` 也可手控 P2）：`http://127.0.0.1:3000/?sdk_mock=1`
- **指定首关**（单窗口模式）。追加 `&level=3` 从低篮关「双板回投」开局。中篮「侧板折返」用 `level=1`，高篮「斜簧挑高」用 `level=2`，上下弹簧用 `level=16`。
- **结算页预览**：`http://127.0.0.1:3000/?settlement=finished`

### 2. 统一打包（测试包 + 正式包）
```bash
npm run pack
# 或直接双击/运行：
打包游戏.cmd --no-pause
```
自动构建纯静态 `dist/` 并生成：
- `release/Game-test.zip`（测试环境 API/WIM + 开启调试入口）
- `release/Game.zip`（正式环境 API/WIM + 关闭调试入口）

### 3. 运行自动化验收测试
```bash
npm run pack
npm test
```

40 关分别验收左右座位，要求平均 4.0–8.5 次出手进第一球。验收扫描 5%–100% 蓄力和 60Hz 下的实际松手档位，覆盖移动机关的采样相位及可破坏机关的连续投篮。 [关卡设计与验收结果](关卡重设计方案.md)
