# 雷霆赛车 2 · 街机竞速学习项目

使用 Three.js 和原生 JavaScript 实现的 3D 赛车游戏。桌面浏览器可以直接用键盘驾驶，手机支持多指触屏和重力转向。车辆、赛道和音效均在本地运行，联机房间由同一台 Node.js 服务转发。

[在线试玩](https://musicten.github.io/thunder-racing-2/)支持单人赛事。联机对战需要运行下方的 Node.js 服务。

## 启动

使用 Node.js 20 或更高版本，在项目目录运行：

```sh
npm start
```

打开 [本机游戏](http://localhost:4173/)。前端依赖和模型已随项目提供，启动服务无需构建。端口被占用时可以用 `PORT=4180 npm start`。只玩单机也可以将 `www/` 放在普通静态服务器上。

手机和电脑连入同一局域网后，在手机上打开电脑的局域网 IP 和游戏端口。安装到主屏幕、离线缓存和部分设备的运动传感器需要 HTTPS 或 localhost。横屏视野更宽，竖屏提示可以跳过。

## 无限海岸线

![无限海岸线游戏实景](www/art/infinite-coast-preview.jpg)

[进入海岸公路](https://musicten.github.io/thunder-racing-2/coast.html)。车辆自动巡航，方向键或 A / D 转向，空格刹车，Shift 加速。C 切换前侧跟拍和追车镜头，P 暂停。移动端有对应触控按钮。公路按行驶位置连续生成，前后各保留五段场景。

「布加迪 · 海岸蓝」是依据参考照片独立建模的 Chiron 风格学习作品。车身、马蹄形格栅、四联灯、C 形饰条和四轮均为立体网格。海岸场景在运行时叠加清漆反射、胎纹、碳纤维编织纹理、轮辐运动模糊和悬挂反馈。独立 GLB 包含车身几何、UV 和基础材质。近景和远景 GLB 可用 `node scripts/build-coast-gt.mjs` 重新生成。[下载近景车模](www/models/coast-gt.glb) · [下载远景车模](www/models/coast-gt-far.glb)

## 驾驶

赛车自动给油。左右键或 A / D 转向，松开转向时有轻度循迹辅助。S、↓ 或空格刹车，左右 Shift 或 N 使用氮气，C 切换视角，R 回到赛道，Esc 或 P 打开比赛菜单。手机可同时按住方向和氮气。单人比赛中，持续低速贴墙或逆行时，手机会显示「回到赛道」，也可以从暂停菜单回正。选用重力转向后，按驾驶姿势握稳手机以确定中位。授权失败或收不到方向读数时，游戏会切换到按键转向。

赛车使用六速自动变速箱。速度表旁显示当前挡位和千转每分钟，升挡时会短暂收油，发动机音高随转速回落。

紧跟同方向对手可积累氮气。蓝色闪电补氮，金色 CR 增加完赛奖金，绿色菱形提供短时抓地，红叉使车辆减速。带着氮气冲撞对手可以将其推开。小地图上的橙色支路是弯道内侧的近路，两条路线共享检查点。

## 比赛

| 入口 | 规则 |
| --- | --- |
| 立即开跑 | 驾驶当前选中的赛车，随机选择赛道并直接进入发车倒计时 |
| 自选比赛 | 自选赛车、赛道与难度，六车同场跑三圈 |
| 生涯杯赛 | 八座杯赛，每杯二至四站，总积分前三晋级 |
| 生存淘汰 | 领跑者每完成一圈淘汰末位车手，最后一辆获胜 |
| 计时挑战 | 单车三圈，自动保存最佳圈速 |
| 街机挑战 | 每四分之一圈通过检查点增加九秒，完赛可继续下一站 |
| 雷霆杯锦标赛 | 在自选比赛的赛制栏选择，三场累计积分 |
| 联机对战 | 在同一服务上创建房间，用六位房间码邀请 2–6 位车手 |

车库提供九辆车。完赛奖金可用于引擎、轮胎、尾翼和增压，每项最多三级。余额、车辆升级、生涯杯赛进度和圈速保存在当前浏览器。联机使用统一基础车况，房主负责模拟，各端共享赛道位置和名次。房主退出会关闭房间。

十条赛道为翡翠海岸、赤焰峡谷、极光雪山、霓虹港湾、丛林神庙、熔岩山口、冰川隧道、长城山脊、日落赛车场和热带群岛。赛道使用独立的路线控制点，场景共享海岸、峡谷和高山三组远景美术。

翡翠海岸的车漆和玻璃使用从本赛道露天路段、桥塔下烘焙的两组反射。桥区按车的位置过渡，在关闭实时阴影时使用按太阳方向投影的桥塔和拉索遮光纹理。

## 阅读代码

| 文件 | 内容 |
| --- | --- |
| `www/src/car.js`、`input.js`、`ai.js` | 转向、抓地、碰撞、氮气与对手走线 |
| `www/src/game.js` | 比赛状态、追尾镜头、排名与淘汰 |
| `www/src/trackData.js`、`track.js`、`shortcut.js` | 赛道、分支路面与检查点 |
| `www/src/landmarks.js`、`scenery.js` | 桥塔、雪廊、植被和山体 |
| `www/src/model-assets.js` | GLB 材质、轮组动画、刹车灯、尾翼和排气 |
| `www/src/ui.js`、`storage.js` | 赛事大厅、车库升级和存档 |
| `scripts/serve.mjs`、`www/src/room.js` | 静态服务、内存房间与主机权威同步 |
| `www/sw.js` | 单机离线资源清单与版本更新 |

## 测试

```sh
npm install
npm test
```

冒烟测试使用 Playwright 和本机 Chrome，检查标题页、自选比赛、真实键盘输入、三圈模拟完赛、结算与浏览器错误。可以设置 `CHROME_PATH` 指定 Chrome，`THUNDER_URL` 指定已启动的服务。测试会使用独立浏览器存档。启动游戏服务后，运行 `npm run test:modes` 可复测双人联机、触控、淘汰赛、街机模式、生涯改装和十条赛道的近路与完赛。运行 `npm run test:interaction` 可复测键盘选车、重力感应授权与校准、震动开关和触屏回正。

在已启动的游戏服务上，可用 `THUNDER_URL=http://localhost:4180 node scripts/bench-grid.mjs` 复测固定桥区六车画面。脚本预热后采样 60 帧，同时输出实际渲染器、帧缓冲尺寸、帧时间、绘制次数与三角面数。

## 素材与参考

- 海岸光照使用 Jenelle van Heerden 拍摄、Greg Zaal 处理的 [Ocean View Lookout 1K HDR（Poly Haven，CC0）](https://polyhaven.com/a/ocean_view_lookout)。近处护栏与标线反射按公路切线近似计算。
- 海岸岩壁使用 Poly Haven 的 Rock Face 03 漫反射贴图，转为 WebP 后沿路段铺设。[原作与 CC0 许可](https://polyhaven.com/a/rock_face_03)

- 烈风 R 与荒野 V8 分别基于 drcollect 的 **Endurance** 和 **Rally-Raid**。游戏版本合并材质、减面、重绑轮组与刹车灯，添加比赛号码与条纹涂装，并制作远景网格和选车预览。模型及派生预览沿用 CC BY 4.0。[Collect Cars 原作](https://github.com/drcollect/collect-cars) · [许可](https://creativecommons.org/licenses/by/4.0/)
- 极光 X、熔岩 GT 使用 **Car Concept**。原始概念车由 Unity Fan 发布为 CC0。Eric Chadwick（Darmstadt Graphics Group GmbH）于 2024 年制作了 Khronos 的 CC BY 4.0 版本。本项目减面、合并网格、重新绑定材质与车轮，移除原标识贴图，增加了尾部套件。派生模型和对应车库预览沿用 CC BY 4.0。[上游模型](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) · [许可](https://creativecommons.org/licenses/by/4.0/)
- 赤焰 RS、暗影 S 使用 JaronKBragg7337 的 **Spectral GT RS**。本项目将网格转为游戏坐标，减面、合并同材质部件并重新绑定可转动车轮。[作者仓库与 CC0 许可](https://github.com/JaronKBragg7337/spectral-gt-rs)
- 雷霆 GT、冰刃使用 vicent091036 的 **Ferrari 458 Italia**，经坐标转换、网格精简、车轮拆分和材质重制。派生模型与车库预览沿用 CC BY 4.0。[作者原作](https://sketchfab.com/models/57bf6cc56931426e87494f554df1dab6) · [Three.js 展示](https://threejs.org/examples/webgl_materials_car.html) · [许可](https://creativecommons.org/licenses/by/4.0/)
- 路面使用 Sergej Majboroda 拍摄、Jenelle van Heerden 处理的 **Asphalt 04**，重新调色并叠加赛道标线和轮迹。[Poly Haven 素材与 CC0 许可](https://polyhaven.com/a/asphalt_04)
- 封面与三组远景为本项目生成的美术，选车图由游戏中的实际模型渲染。Three.js 及其加载器使用 MIT 许可。[Three.js 许可](https://github.com/mrdoob/three.js/blob/dev/LICENSE)
- 本项目是非官方学习复刻。赛道布局、数值、声音和美术为独立实现。原作玩法参考 Polarbit 对六种单人模式、十条赛道、八座生涯杯赛与多人联机的介绍。[Polarbit 原作公告](https://www.mynewsdesk.com/se/polarbit/pressreleases/raging-thunder-2-the-boost-is-loose-on-iphone-and-android-379931)
