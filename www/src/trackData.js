// 所有赛道、车辆与比赛规则数据。程序生成的原创内容，未使用原作素材。

export const TRACKS = [
  {
    id: 'coast',
    name: '翡翠海岸',
    en: 'EMERALD COAST',
    desc: '海风、棕榈与高速长弯。适合大马力赛车发挥极速。',
    laps: 3,
    width: 17,
    difficulty: 1,
    lengthLabel: '1.8 KM',
    theme: {
      skyTop: '#116cc4',
      skyMid: '#5fc2ff',
      skyBottom: '#d9f2ff',
      fog: '#c9eaff',
      fogNear: 140,
      fogFar: 1050,
      ground: '#16809d',
      terrainNear: '#d8c18a',
      terrainFar: '#7fa35a',
      road: '#3a3f47',
      shoulder: '#9b8660',
      curbA: '#f2f2f2',
      curbB: '#e0442e',
      mountain: '#5f8a62',
      mountainSnow: '#d9e8d4',
      accent: '#ff8a1a',
      sun: '#fff3c4',
      sunDirection: [-0.55, 0.38, -1],
      sunColor: '#fff0cf',
      sunIntensity: 2.6,
      ambient: 1.05,
      hemisphereSky: '#bfe9ff',
      hemisphereGround: '#6b6a4d',
      scenery: ['palm', 'bush', 'rock', 'building', 'lamp'],
      mountainStyle: 'island',
      cloudCount: 16,
    },
    points: [
      [0, 0, 0], [80, 0, 0], [160, 1, 20], [240, 3, 80], [290, 5, 170],
      [300, 7, 270], [260, 8, 370], [180, 7, 450], [70, 5, 490],
      [-50, 4, 480], [-150, 3, 430], [-210, 2, 340], [-235, 1, 240],
      [-230, 0.6, 140], [-200, 0.2, 60], [-120, 0, 10], [-60, 0, 0],
    ],
  },
  {
    id: 'canyon',
    name: '赤焰峡谷',
    en: 'RED CANYON',
    desc: '落日下的峡谷公路，连续发卡弯与起伏路面，考验刹车点。',
    laps: 3,
    width: 16,
    difficulty: 2,
    lengthLabel: '1.7 KM',
    theme: {
      skyTop: '#261c4b',
      skyMid: '#c34f68',
      skyBottom: '#ffb36b',
      fog: '#d9815d',
      fogNear: 120,
      fogFar: 900,
      ground: '#7d3324',
      terrainNear: '#c46e3c',
      terrainFar: '#9d4a2c',
      road: '#443b39',
      shoulder: '#8a5334',
      curbA: '#f4e8d0',
      curbB: '#d93a25',
      mountain: '#6f2d25',
      mountainSnow: '#c47a55',
      accent: '#ffb21e',
      sun: '#ffe0a3',
      sunDirection: [-0.75, 0.18, -1],
      sunColor: '#ffb466',
      sunIntensity: 2.1,
      ambient: 0.85,
      hemisphereSky: '#ffb98a',
      hemisphereGround: '#4b2119',
      scenery: ['cactus', 'rock', 'mesa', 'bush'],
      mountainStyle: 'mesa',
      cloudCount: 8,
    },
    points: [
      [0, 0, 0], [80, 0, 0], [170, 1, 20], [240, 3, 80], [285, 5, 170],
      [280, 8, 270], [230, 10, 350], [140, 11, 400], [30, 11, 420],
      [-80, 10, 395], [-165, 8, 330], [-205, 6, 230], [-215, 4, 140],
      [-265, 3, 50], [-255, 1, -40], [-190, 0, -80], [-120, 0, -40],
      [-60, 0, 0],
    ],
  },
  {
    id: 'alpine',
    name: '极光雪山',
    en: 'AURORA ALPS',
    desc: '高海拔雪线赛道，长坡与盲弯。低温路面让抓地力更加珍贵。',
    laps: 3,
    width: 16,
    difficulty: 3,
    lengthLabel: '1.9 KM',
    theme: {
      skyTop: '#3d8fd8',
      skyMid: '#a8d8ff',
      skyBottom: '#eef9ff',
      fog: '#dceef8',
      fogNear: 160,
      fogFar: 1100,
      ground: '#d5e7f1',
      terrainNear: '#f4fbff',
      terrainFar: '#c9deea',
      road: '#3c4148',
      shoulder: '#aebfcb',
      curbA: '#f4fbff',
      curbB: '#2b74c9',
      mountain: '#7b8fa3',
      mountainSnow: '#ffffff',
      accent: '#5fe3ff',
      sun: '#ffffff',
      sunDirection: [-0.45, 0.55, -1],
      sunColor: '#eaf6ff',
      sunIntensity: 2.3,
      ambient: 1.15,
      hemisphereSky: '#cceaff',
      hemisphereGround: '#8fa3b3',
      scenery: ['pine', 'rock', 'bush'],
      mountainStyle: 'alps',
      cloudCount: 18,
    },
    points: [
      [0, 0, 0], [80, 0, 0], [170, 1, 25], [250, 3, 95], [300, 6, 190],
      [295, 9, 290], [240, 12, 380], [145, 14, 435], [30, 15, 455],
      [-85, 14, 430], [-175, 12, 365], [-225, 10, 270], [-230, 8, 170],
      [-285, 7, 80], [-300, 5, -20], [-230, 2, -80], [-140, 0, -40],
      [-60, 0, 0],
    ],
  },
];

// Hand-laid circuits share terrain palettes, while elevation, corners and landmarks
// belong to each circuit. Coordinates are metres in the simulation.
const extraCircuits = [
  ['harbor', '霓虹港湾', 'NIGHT HARBOR', 0, '深夜港区的长直道接连续直角弯。', [
    [0,0,0],[140,0,0],[220,2,20],[240,3,85],[155,4,105],[115,5,170],[180,4,210],[155,2,285],[30,1,315],[-105,1,290],[-155,2,205],[-90,3,150],[-105,2,75],[-150,0,25],[-65,0,0]],
    {skyTop:'#101b39',skyMid:'#49557e',skyBottom:'#d89b8b',fog:'#76778d',ground:'#163847',sunIntensity:1.5}],
  ['temple', '丛林神庙', 'TEMPLE RUN', 0, '穿过石门，沿密林中的高架弯攀升。', [
    [0,0,0],[100,0,0],[175,5,40],[125,10,90],[95,17,155],[160,22,190],[195,19,260],[80,12,315],[-45,7,255],[-150,5,305],[-220,3,225],[-195,7,120],[-100,4,65],[-55,0,0]],
    {terrainNear:'#778351',ground:'#425d48',mountain:'#476746',scenery:['palm','rock','bush']}],
  ['volcano', '熔岩山口', 'LAVA PASS', 1, '沿火山坡俯冲，再冲上回头弯。', [
    [0,0,0],[120,2,0],[195,8,45],[205,18,120],[140,28,155],[65,34,120],[30,29,160],[95,18,230],[40,12,305],[-70,8,275],[-180,3,190],[-120,1,90],[-130,0,20],[-50,0,0]],
    {skyTop:'#231d39',skyMid:'#853e44',skyBottom:'#ffa65c',terrainNear:'#633d38',ground:'#432d33',mountain:'#572d38'}],
  ['glacier', '冰川隧道', 'GLACIER RUN', 2, '雪廊出口收窄，出洞前提早收油。', [
    [0,0,0],[145,0,0],[220,6,45],[245,12,140],[190,14,205],[80,19,180],[35,22,225],[80,15,305],[-30,7,355],[-155,4,275],[-190,1,145],[-115,2,70],[-55,0,0]], {}],
  ['wall', '长城山脊', 'DRAGON RIDGE', 1, '山脊上的烽火台标出上下坡和连续弯。', [
    [0,0,0],[85,1,0],[165,8,45],[235,18,25],[310,29,100],[295,32,210],[205,25,200],[150,18,250],[60,11,220],[-45,8,290],[-135,5,210],[-95,2,110],[-135,1,50],[-60,0,0]],
    {skyTop:'#527a96',skyMid:'#b1c1bb',skyBottom:'#ebd5ae',fog:'#c1c6b7',mountain:'#687b62',terrainNear:'#90915e',terrainFar:'#67754e',ground:'#707653',scenery:['pine','rock','bush']}],
  ['speedway', '日落赛车场', 'SUNSET SPEEDWAY', 1, '高速椭圆外圈衔接技术内场。', [
    [0,0,0],[165,0,0],[270,1,45],[290,3,150],[230,3,220],[145,1,235],[105,0,165],[45,0,135],[-5,0,210],[-90,1,240],[-170,2,175],[-175,1,70],[-95,0,5],[-45,0,0]],
    {terrainNear:'#829557',terrainFar:'#9d966e',scenery:['building','lamp','bush']}],
  ['island', '热带群岛', 'ISLAND SPRINT', 0, '跨海长桥与岛上急弯交替出现。', [
    [0,0,0],[125,1,0],[190,5,55],[175,10,135],[250,7,210],[220,2,290],[115,1,300],[50,5,220],[-35,8,225],[-95,3,305],[-185,1,255],[-205,3,125],[-110,1,65],[-55,0,0]],
    {skyTop:'#168bac',ground:'#118f98',scenery:['palm','palm','rock','bush']}],
];
for (const [id, name, en, family, desc, points, theme] of extraCircuits) {
  const base = TRACKS[family];
  TRACKS.push({ ...base, id, name, en, desc, points, theme: { ...base.theme, ...theme } });
}
for (const track of TRACKS) {
  let distance = 0;
  track.points.forEach((p, i) => {
    const q = track.points[(i + 1) % track.points.length];
    distance += Math.hypot(q[0]-p[0], q[1]-p[1], q[2]-p[2]);
  });
  track.lengthLabel = (distance / 1000).toFixed(1) + ' KM';
}

export const CUPS = [
  ['海岸新秀杯','coast','harbor'], ['峡谷挑战杯','canyon','speedway'],
  ['雪线拉力杯','alpine','glacier'], ['丛林穿越杯','temple','island','coast'],
  ['火山冲刺杯','volcano','canyon','speedway'], ['山脊追逐杯','wall','temple','alpine'],
  ['海岛大师杯','island','harbor','glacier'], ['雷霆冠军杯','wall','volcano','speedway','coast'],
];
export const MODE_NAMES = {network:'联机对战',quick:'自选比赛', championship:'雷霆杯锦标赛', career:'生涯杯赛', arcade:'街机挑战', survival:'生存淘汰', timetrial:'计时赛', instant:'即时竞速'};

export const CARS = [
  {
    id: 'gt', name: '雷霆 GT', en: 'THUNDER GT', color: '#ff661c', accent: '#ffe0b8', model: 'italia',
    desc: '均衡的四驱街车，任何赛道都能跑出稳定圈速。',
    stats: { speed: 78, accel: 22, grip: 9.2, nitro: 1.0 },
  },
  {
    id: 'rs', name: '赤焰 RS', en: 'BLAZE RS', color: '#ff3b30', accent: '#ffd0a8', model: 'spectral',
    desc: '短轴距后驱，起步和出弯爆发力惊人。',
    stats: { speed: 74, accel: 27, grip: 8.5, nitro: 1.08 },
  },
  {
    id: 'x', name: '极光 X', en: 'AURORA X', color: '#dff3ff', accent: '#55d9ff', model: 'concept',
    desc: '低风阻极速机器，直道之王，弯前记得早点刹车。',
    stats: { speed: 86, accel: 19, grip: 8.8, nitro: 1.0 },
  },
  {
    id: 'v8', name: '荒野 V8', en: 'WILDLAND V8', color: '#ff8a1a', accent: '#ffe08a', model: 'rally',
    desc: '高离地间隙、宽胎和车顶灯组，抓地力最强，适合技术型赛道。',
    stats: { speed: 76, accel: 23, grip: 10.2, nitro: 0.95 },
  },
  {
    id: 's', name: '暗影 S', en: 'SHADOW S', color: '#8b5cf6', accent: '#d8c7ff', model: 'spectral',
    desc: '中置引擎的夜色猎手，极速与操控兼备。',
    stats: { speed: 80, accel: 21, grip: 9.0, nitro: 1.05 },
  },
  {
    id: 'r', name: '烈风 R', en: 'GALE R', color: '#2ee66b', accent: '#c6ffd9', model: 'endurance',
    desc: '封闭座舱与纵向背鳍的耐力原型车，转向敏捷，擅长连续弯道。',
    stats: { speed: 77, accel: 24, grip: 9.1, nitro: 1.0 },
  },
  {
    id: 'lava', name: '熔岩 GT', en: 'LAVA GT', color: '#ffcc00', accent: '#fff3b0', model: 'concept',
    desc: '大排量自然吸气，声浪与尾速同样迷人。',
    stats: { speed: 79, accel: 22, grip: 8.9, nitro: 1.02 },
  },
  {
    id: 'ice', name: '冰刃', en: 'ICE BLADE', color: '#b9c7d6', accent: '#ffffff', model: 'italia',
    desc: '雪线特别版，冷静而精准的赛道机器。',
    stats: { speed: 81, accel: 20, grip: 9.3, nitro: 1.0 },
  },
  {
    id: 'coast-gt', name: '布加迪 · 海岸蓝', en: 'COAST GT', color: '#11519b', accent: '#c7dae1', model: 'coastGT',
    desc: '以 Chiron 为灵感的蓝黑双色海岸 GT，配有马蹄形格栅、四联灯组与十辐分叉轮圈。',
    stats: { speed: 85, accel: 23, grip: 9.3, nitro: 1.04 },
  },
];

export const DIFFICULTIES = {
  easy: {
    id: 'easy', name: '轻松', desc: '对手会留出明显机会',
    aiSpeed: 0.855, aiSkill: 0.84, rubber: 0.06, playerAssist: 1.06,
  },
  normal: {
    id: 'normal', name: '标准', desc: '势均力敌的街头对决',
    aiSpeed: 0.935, aiSkill: 0.92, rubber: 0.11, playerAssist: 1.0,
  },
  hard: {
    id: 'hard', name: '狂飙', desc: '对手几乎不犯错',
    aiSpeed: 1.0, aiSkill: 0.985, rubber: 0.15, playerAssist: 0.99,
  },
};

export const AI_NAMES = ['猎鹰', '黑曜', '闪电', '曼巴', '北极星', '雷霆', '幽灵', '疾风'];

export const CHAMPIONSHIP = {
  id: 'thunder-cup',
  name: '雷霆杯',
  desc: '三条赛道，三个回合，积分最高者夺冠。',
  trackIds: ['coast', 'canyon', 'alpine'],
  points: [10, 8, 6, 5, 4, 3],
  rounds: 3,
};

export const CAMERA_MODES = {
  chase: { id: 'chase', name: '追尾' },
  far: { id: 'far', name: '远景' },
  hood: { id: 'hood', name: '车头' },
};

export function getTrack(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}

export function getCar(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}

export function normalizeCarStat(stat, value) {
  const ranges = {
    speed: [72, 88],
    accel: [18, 28],
    grip: [8.2, 10.4],
    nitro: [0.92, 1.1],
  };
  const [a, b] = ranges[stat] || [0, 1];
  return Math.max(0, Math.min(1, (value - a) / (b - a)));
}

export const UPGRADES = {
  engine: { name: '引擎', stat: 'accel', gain: 2.4 },
  tyres: { name: '轮胎', stat: 'grip', gain: 0.65 },
  aero: { name: '尾翼', stat: 'speed', gain: 2.5 },
  boost: { name: '增压', stat: 'nitro', gain: 0.14 },
};
