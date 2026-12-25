import { existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { extname, join } from 'node:path';
import { ensureDir, readJsonSafe, writeFileAtomic, writeJsonAtomic } from '../shared/fs-atomic.mjs';
import { getDataPaths, REPO_ROOT, sanitizeFileName, sanitizeId } from '../shared/paths.mjs';
import { normalizeStCard, parseStCardPngBuffer } from '../shared/st-card.mjs';
import { commitSaveCheckpoint, inspectGitRepo } from './git-saves.mjs';

export const DEFAULT_CONFIG = {
  version: '0.1.0',
  activeCharId: 'zhouyan',
  roomMode: 'solo', // 'solo' | 'group'
  groupIds: ['zhouyan', 'chengshu'],
  groupPolicy: 'auto', // 'auto' | 'order' | 'mention'
  playMode: 'text', // 'text' | 'stat'
  personaId: 'p2',
  styleId: 'realist',
  replyLen: 'medium', // 'short' | 'medium' | 'long'
  pov: 'second', // 'second' | 'third' | 'first'
  authorsNote: '保持平实克制的口语节奏，避免过度修辞，按日常细节自然推进。',
  autoGitCommit: true,
  fmt: {
    quoteColor: true,
    italicAction: true,
    foldThink: true,
    noGodmod: true,
    keepVoice: true,
  },
  optics: {
    preset: 'liquid',
    layout: 'islands',
    polarity: 'dark',
    scheme: 'slate',
    wpId: 'obsidian',
    customWpFile: '',
    autoAccent: true,
    accent: '#74a9f7',
    blur: 22,
    alpha: 42,
    rim: 44,
    sat: 185,
    grain: 3,
    scrim: 28,
    wpBlur: 0,
    fontSize: 14.5,
  },
};

export const DEFAULT_PERSONAS = [
  { id: 'p1', name: '默认访客', desc: '普通来访者，无特殊职业背景。' },
  { id: 'p2', name: '胶片摄影师', desc: '带着两台旧手动胶片机在老城拍纪实的自由摄影师。' },
  { id: 'p3', name: '外勤核查员', desc: '负责核对港区单据与物流异常时间线的工作人员。' },
];

export const DEFAULT_LOREBOOK = {
  advanced: { depth: 4, budget: 20, recursive: true },
  entries: [
    {
      id: 'l1',
      title: '基础叙事口径',
      type: 'always',
      kws: [],
      on: true,
      tok: 85,
      body: '使用平实、克制的现代汉语，减少形容词堆砌和套话，重点描写具体动作、物件与对话逻辑。',
    },
    {
      id: 'l2',
      title: '南门维修铺设定',
      type: 'keyword',
      kws: ['胶片', '快门', '机械表', '维修铺'],
      on: true,
      tok: 110,
      body: '位于老城南门巷口，木质工作台常年放着校表仪和超声波清洗槽，晚上八点关门。',
    },
    {
      id: 'l3',
      title: '三号泊位冷链流程',
      type: 'keyword',
      kws: ['提单', '泊位', '冷链', 'B4', '封条'],
      on: true,
      tok: 120,
      body: '所有冷链箱进场须经南门地磅称重与电子封条比对，异常偏差超过 15 分钟自动留存闸口快照。',
    },
    {
      id: 'l4',
      title: '垭口气象安全规程',
      type: 'keyword',
      kws: ['气压', '北坡', '吹雪', '气象站'],
      on: true,
      tok: 95,
      body: '三小时气压跌幅超过 5 hPa 时发布大风预警，非必要不建议单人穿越北坡碎石带。',
    },
  ],
};

export const STYLE_PRESETS = [
  { id: 'realist', name: '克制写实', desc: '短句为主，重具体物件与自然口语' },
  { id: 'investigate', name: '推理调查', desc: '突出时间线、证据与逻辑矛盾' },
  { id: 'daily', name: '平淡日常', desc: '节奏放缓，减少戏剧冲突' },
  { id: 'trpg', name: '规则跑团', desc: '严格按状态数值与 d20 检定结算' },
];

function makeDefaultCardsAndSaves() {
  const now = new Date().toISOString();
  const cards = [
    {
      id: 'zhouyan',
      name: '周砚',
      role: '机械表与胶片相机修理师',
      tag: '日常写实',
      defaultMode: 'text',
      portraitFile: 'zhouyan.webp',
      coverKind: 'photo',
      scene: '南门维修铺 · 19:40',
      bio: '在南门老街经营一间小维修铺，主要修机械表和手动胶片机。性格偏静，习惯先看故障本身，不太主动寒暄。',
      personality: '冷静、务实、专注手头工艺，话不多但条理清晰。',
      scenario: '傍晚的南门老街维修铺，台灯亮着，桌上放着待测速的旧相机和机械表零件。',
      systemPrompt: '',
      suggestions: [
        '不急，明天下午过来取，顺便把测光误差也一起校一下。',
        '如果换旧件的话，耐用度和原装差别大吗？',
        '我桌上那块老机械表走时最近也偏快，下周一起拿来给你看。',
      ],
    },
    {
      id: 'chengshu',
      name: '程疏',
      role: '港区三号泊位夜班调度',
      tag: '冷调悬疑',
      defaultMode: 'stat',
      portraitFile: '',
      coverKind: 'port',
      scene: '三号泊位调度室 · 23:15',
      bio: '港口货运夜班调度员，熟悉冷链箱流转与闸口核验流程。说话直接，只认单据编号和监控时间戳。',
      personality: '直率、谨慎、对时间与单据异常高度敏感。',
      scenario: '深夜三号泊位调度室，窗外能看到 B4 堆场照明与货运闸口。',
      systemPrompt: '',
      suggestions: [
        '原始封条号在我这儿，核对一下末尾四位是不是 4072。',
        '南门辅道那段监控上周刚报修，可能只剩地磅记录可查。',
        '先让场区锁死这票货的放行权限，我陪你去堆场看一眼铅封。',
      ],
    },
    {
      id: 'suheng',
      name: '苏衡',
      role: '高海拔气象站值守员',
      tag: '规则探索',
      defaultMode: 'stat',
      portraitFile: '',
      coverKind: 'meteo',
      scene: '垭口观测站 · 14:10 · -6°C',
      bio: '在海拔四千米的垭口气象站轮值，负责每日气压、风速校准与通行记录。情绪平稳，按规程处理风险。',
      personality: '沉稳、按规程判断风险、不替他人做决定。',
      scenario: '四千米垭口观测站室内，气压正在快速下降，北坡云层压低。',
      systemPrompt: '',
      suggestions: [
        '留站等明天早上风停再走，顺便帮你校准一下风速仪。',
        '检查背包电池和补给，评估现在出发能否在日落前下到二号营地。',
        '先用短波电台联系山下接应点，确认北坡道路最新状况。',
      ],
    },
  ];

  const saves = {
    zhouyan: {
      charId: 'zhouyan',
      turns: 4,
      scene: '南门维修铺 · 19:40',
      messages: [
        { role: 'user', text: '上次留在这里的那台 Nikon FM2 查出问题了吗？高速档好像偶尔会卡。', ts: now },
        {
          role: 'ai',
          swipeIdx: 0,
          think: '核对已记录的机身型号与维修进度；保持周砚简洁、直接、注重工艺细节的口语习惯。',
          swipes: [
            '*她摘下目镜，把机身放回防静电垫上，用镊子指了指快门帘边缘。*\n“查过了，快门幕帘有点老化，1/500 秒以上会偏慢。库房里还有两套拆机件，如果不赶着出门用，明天下午能换完测速。”',
            '*周砚把机盖合上，翻开手边的维修登记本核对编号。*\n“高速档没彻底卡死，主要是阻尼油干了，外加反光板缓冲海绵碎掉落在轨道里。做一次常规清洗和换海绵就行，不用大修。”',
            '*她把相机推到台灯下，拧开底盖让你看了一眼内部齿轮。*\n“问题不大，但测光表电池仓有轻微漏液痕迹。我顺手把触点清了，快门明天校准完给你发消息。”',
          ],
          ts: now,
        },
        { role: 'user', text: '那顺便帮我换一套拆机件吧，顺带把反光板海绵也更新一下。费用大概多少？', ts: now },
        {
          role: 'ai',
          swipeIdx: 0,
          think: '按老街维修铺合理价位给出明确报价与交付时间，维持克制自然的语气。',
          swipes: [
            '*她在工单纸上写下两项明细，撕下半联递过来。*\n“快门组件加海绵一共三百八，校测光表算在保养里不另收。明天五点后直接过来取，顺手带一卷过期胶卷现场试几张。”',
            '*周砚把零件盒盖好，抬头看了一眼墙上的挂钟。*\n“含配件和人工四百整。如果明晚赶不及，周五上午也行，铺子十点开门。”',
          ],
          ts: now,
        },
      ],
      stats: [
        { label: '熟悉度', val: 62, max: 100 },
        { label: '工单进度', val: 75, max: 100 },
      ],
      inv: ['Nikon FM2 机身', '50mm f/1.4 镜头', '维修取件单'],
      clues: ['快门 1/500s 以上偏慢', '库房余 2 套拆机快门组件'],
      memories: [
        { id: 'm1', tag: '阶段摘要', pin: true, text: '你把一台高速档偶发偏慢的 Nikon FM2 送到南门维修铺，与周砚约定检测后报价。' },
        { id: 'm2', tag: '关键细节', pin: true, text: '机身测光表电池仓有轻微漏液痕迹，周砚已顺手清理触点。' },
        { id: 'm3', tag: '后续约定', pin: false, text: '计划下周再带一块走时偏快的旧机械表过来校准。' },
      ],
      activeBranchId: 'b3',
      branches: [],
    },
    chengshu: {
      charId: 'chengshu',
      turns: 2,
      scene: '三号泊位调度室 · 23:15',
      messages: [
        { role: 'user', text: 'B4 区冷链箱的提单核完了，电子回执和货代发来的时间差了四十分钟。', ts: now },
        {
          role: 'ai',
          swipeIdx: 0,
          think: '结合港区单据时间差线索，给出清晰分工，维持冷静态度。',
          swipes: [
            '*程疏把两份打印单并排压在桌角，用红笔圈出进闸时间。*\n“四十分钟足够车厢在南门辅道停一次。你先核对货代原始封条号，我去调 22:10 到 22:50 的卡口录像。”',
            '*她看了一眼屏幕上跳动的集装箱定位列表，把对讲机调到二频道。*\n“箱子目前还在 B4 堆场没动。先别打草惊蛇，等我确认当班叉车记录后再决定要不要开箱复检。”',
          ],
          ts: now,
        },
      ],
      stats: [
        { label: '核查进度', val: 48, max: 100 },
        { label: '配合度', val: 70, max: 100 },
      ],
      inv: ['电子提单副本', '临时港区通行证', '加密对讲机'],
      clues: ['进闸记录偏差 40 分钟', 'B4 堆场冷链箱待复核'],
      memories: [
        { id: 'mc1', tag: '异常线索', pin: true, text: 'B4 冷链箱进闸电子回执与货代回执相差 40 分钟。' },
      ],
      activeBranchId: 'b1',
      branches: [],
    },
    suheng: {
      charId: 'suheng',
      turns: 2,
      scene: '垭口观测站 · 14:10 · -6°C',
      messages: [
        { role: 'user', text: '下午两点这组气压数据掉得很快，傍晚前北坡还能过吗？', ts: now },
        {
          role: 'ai',
          swipeIdx: 0,
          think: '根据气象站气压数据与安全规范客观提示风险，不替玩家做出行决定。',
          swipes: [
            '*苏衡把记录板合上，指了指窗外已经压低的灰白云层。*\n“三小时降了六个百帕，傍晚前大概率起吹雪。站里柴油够烧三天，你要今天翻北坡，现在就得清点保暖层和备用电池。”',
            '*他给电台换上满电电池，把垭口路线图折平放在桌上。*\n“能见度降到五十米以下就只能原地扎营。留站等明早窗口期最稳妥，如果必须今天走，我把二号中继频率抄给你。”',
          ],
          ts: now,
        },
      ],
      stats: [
        { label: '体温稳定', val: 92, max: 100 },
        { label: '设备电量', val: 78, max: 100 },
        { label: '饮水补给', val: 65, max: 100 },
      ],
      inv: ['便携气压计', '短波对讲机', '保温壶与急救包'],
      clues: ['三小时气压下降 6 hPa', '北坡傍晚预计大风吹雪'],
      memories: [
        { id: 'ms1', tag: '气象记录', pin: true, text: '14:00 气压三小时内下降 6 hPa，北坡傍晚大概率起吹雪。' },
      ],
      activeBranchId: 'b1',
      branches: [],
    },
  };

  // Populate initial branch snapshots cleanly
  saves.zhouyan.branches = [
    {
      id: 'b1',
      br: 'main',
      parentId: null,
      turn: 2,
      title: '故障检测',
      summary: '确认 Nikon FM2 快门幕帘老化，核对库房拆机组件。',
      time: '初始节点',
      snapshot: {
        messages: saves.zhouyan.messages.slice(0, 2),
        stats: [{ label: '熟悉度', val: 58, max: 100 }, { label: '工单进度', val: 45, max: 100 }],
        inv: [...saves.zhouyan.inv],
        clues: [...saves.zhouyan.clues],
      },
    },
    {
      id: 'b3',
      br: 'main',
      parentId: 'b1',
      turn: 4,
      title: '确认维修方案',
      summary: '确定更换拆机快门组件与海绵，报价三百八，次日五点取件。',
      time: '当前节点',
      snapshot: {
        messages: saves.zhouyan.messages,
        stats: saves.zhouyan.stats,
        inv: [...saves.zhouyan.inv],
        clues: [...saves.zhouyan.clues],
      },
    },
  ];
  for (const cid of ['chengshu', 'suheng']) {
    const s = saves[cid];
    s.branches = [
      {
        id: 'b1',
        br: 'main',
        parentId: null,
        turn: s.turns,
        title: '初始节点',
        summary: '当前对话起点。',
        time: '当前节点',
        snapshot: {
          messages: s.messages,
          stats: s.stats,
          inv: [...s.inv],
          clues: [...s.clues],
        },
      },
    ];
  }
  return { cards, saves };
}

function deepMerge(target, patch) {
  if (!patch || typeof patch !== 'object') return target;
  const out = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function cloneJson(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export class TavernStore {
  constructor({ dataDir, repoRoot = REPO_ROOT } = {}) {
    this.paths = getDataPaths(dataDir);
    this.repoRoot = repoRoot;
    this.ensureSeeded();
  }

  ensureSeeded() {
    ensureDir(this.paths.dataDir);
    ensureDir(this.paths.cardsDir);
    ensureDir(this.paths.savesDir);
    ensureDir(this.paths.wallpapersDir);

    if (!existsSync(this.paths.configFile)) {
      writeJsonAtomic(this.paths.configFile, DEFAULT_CONFIG);
    }
    if (!existsSync(this.paths.personasFile)) {
      writeJsonAtomic(this.paths.personasFile, DEFAULT_PERSONAS);
    }
    if (!existsSync(this.paths.lorebookFile)) {
      writeJsonAtomic(this.paths.lorebookFile, DEFAULT_LOREBOOK);
    }
    const existingCards = readdirSync(this.paths.cardsDir).filter(f => f.endsWith('.json'));
    if (existingCards.length === 0) {
      const { cards, saves } = makeDefaultCardsAndSaves();
      for (const c of cards) {
        writeJsonAtomic(join(this.paths.cardsDir, `${c.id}.json`), c);
      }
      for (const [cid, s] of Object.entries(saves)) {
        writeJsonAtomic(join(this.paths.savesDir, `${cid}.json`), s);
      }
    }
  }

  getConfig() {
    const raw = readJsonSafe(this.paths.configFile, {});
    return deepMerge(DEFAULT_CONFIG, raw || {});
  }

  updateConfig(patch) {
    const next = deepMerge(this.getConfig(), patch || {});
    writeJsonAtomic(this.paths.configFile, next);
    return next;
  }

  getPersonas() {
    const list = readJsonSafe(this.paths.personasFile, DEFAULT_PERSONAS);
    return Array.isArray(list) && list.length ? list : DEFAULT_PERSONAS;
  }

  addPersona({ name, desc }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('请提供身份名称');
    const list = this.getPersonas();
    const id = sanitizeId(cleanName, 'p') + '-' + Date.now().toString(36).slice(-4);
    const item = { id, name: cleanName, desc: String(desc || '').trim() || '自定义用户身份。' };
    list.push(item);
    writeJsonAtomic(this.paths.personasFile, list);
    return item;
  }

  getLorebook() {
    const raw = readJsonSafe(this.paths.lorebookFile, DEFAULT_LOREBOOK);
    return {
      advanced: deepMerge(DEFAULT_LOREBOOK.advanced, raw?.advanced || {}),
      entries: Array.isArray(raw?.entries) ? raw.entries : [],
    };
  }

  saveLorebook(lorebook) {
    const next = {
      advanced: deepMerge(DEFAULT_LOREBOOK.advanced, lorebook?.advanced || {}),
      entries: Array.isArray(lorebook?.entries) ? lorebook.entries : [],
    };
    writeJsonAtomic(this.paths.lorebookFile, next);
    return next;
  }

  upsertLoreEntry(entry) {
    const lb = this.getLorebook();
    const title = String(entry.title || '').trim();
    const body = String(entry.body || '').trim();
    if (!title || !body) throw new Error('世界书条目的标题与正文不能为空');
    const type = entry.type === 'always' ? 'always' : 'keyword';
    const kws = type === 'keyword'
      ? (Array.isArray(entry.kws) ? entry.kws : String(entry.kws || '').split(/[,，、\s]+/))
          .map(s => String(s).trim())
          .filter(Boolean)
      : [];
    if (type === 'keyword' && kws.length === 0) {
      throw new Error('关键词触发条目至少需要一个触发词');
    }
    const tok = Math.max(20, Math.round(body.length * 1.3));
    const idx = entry.id ? lb.entries.findIndex(x => x.id === entry.id) : -1;
    let saved;
    if (idx >= 0) {
      saved = { ...lb.entries[idx], title, type, kws, body, tok, on: entry.on !== undefined ? Boolean(entry.on) : lb.entries[idx].on };
      lb.entries[idx] = saved;
    } else {
      saved = {
        id: 'l_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        title,
        type,
        kws,
        on: entry.on !== false,
        tok,
        body,
      };
      lb.entries.push(saved);
    }
    this.saveLorebook(lb);
    return saved;
  }

  toggleLoreEntry(id) {
    const lb = this.getLorebook();
    const item = lb.entries.find(x => x.id === id);
    if (!item) throw new Error('未找到世界书条目');
    item.on = !item.on;
    this.saveLorebook(lb);
    return item;
  }

  deleteLoreEntry(id) {
    const lb = this.getLorebook();
    const before = lb.entries.length;
    lb.entries = lb.entries.filter(x => x.id !== id);
    if (lb.entries.length === before) throw new Error('未找到世界书条目');
    this.saveLorebook(lb);
    return { deleted: id };
  }

  listCards() {
    ensureDir(this.paths.cardsDir);
    const files = readdirSync(this.paths.cardsDir).filter(f => f.endsWith('.json')).sort();
    const cards = [];
    for (const file of files) {
      const card = readJsonSafe(join(this.paths.cardsDir, file));
      if (!card || !card.id) continue;
      const save = this.getSave(card.id, card);
      cards.push({
        ...card,
        portraitUrl: card.portraitFile && existsSync(join(this.paths.cardsDir, card.portraitFile))
          ? `/api/media/cards/${encodeURIComponent(card.portraitFile)}`
          : '',
        turns: save.turns,
      });
    }
    return cards;
  }

  getCard(charId) {
    const safe = sanitizeId(charId, '');
    if (!safe) return null;
    const card = readJsonSafe(join(this.paths.cardsDir, `${safe}.json`));
    if (!card) return null;
    return {
      ...card,
      portraitUrl: card.portraitFile && existsSync(join(this.paths.cardsDir, card.portraitFile))
        ? `/api/media/cards/${encodeURIComponent(card.portraitFile)}`
        : '',
    };
  }

  createCard({ name, role = '自定义角色', bio, tag = '自定义', defaultMode = 'text', firstMessage = '', greetings = null, portraitBuffer = null, portraitExt = '.png', scenario = '', personality = '', systemPrompt = '' }) {
    const cleanName = String(name || '').trim();
    const cleanBio = String(bio || '').trim();
    if (!cleanName || !cleanBio) throw new Error('角色名称与设定不能为空');

    let id = sanitizeId(cleanName, 'char');
    if (existsSync(join(this.paths.cardsDir, `${id}.json`))) {
      id = `${id}-${Date.now().toString(36).slice(-4)}`;
    }

    let portraitFile = '';
    if (portraitBuffer && portraitBuffer.length > 0) {
      const ext = ['.png', '.webp', '.jpg', '.jpeg'].includes(portraitExt.toLowerCase()) ? portraitExt.toLowerCase() : '.png';
      portraitFile = `${id}${ext}`;
      writeFileAtomic(join(this.paths.cardsDir, portraitFile), portraitBuffer);
    }

    const card = {
      id,
      name: cleanName,
      role: String(role || '自定义角色').trim(),
      tag: String(tag || '自定义').trim(),
      defaultMode: defaultMode === 'stat' ? 'stat' : 'text',
      portraitFile,
      coverKind: portraitFile ? 'photo' : 'meteo',
      scene: scenario ? scenario.slice(0, 32) : '初始场景',
      bio: cleanBio,
      personality: String(personality || '').trim(),
      scenario: String(scenario || '').trim(),
      systemPrompt: String(systemPrompt || '').trim(),
      suggestions: ['继续当前话题', '询问更多细节', '转向下一事项'],
    };
    writeJsonAtomic(join(this.paths.cardsDir, `${id}.json`), card);

    const swipes = Array.isArray(greetings) && greetings.length
      ? greetings
      : [String(firstMessage || `“你好，我是${cleanName}。先说说今天要处理什么。”`).trim()];

    const now = new Date().toISOString();
    const initialMessages = [{ role: 'ai', swipeIdx: 0, think: '', swipes, ts: now }];
    const initialSave = {
      charId: id,
      turns: 1,
      scene: card.scene,
      messages: initialMessages,
      stats: [{ label: '熟悉度', val: 50, max: 100 }],
      inv: ['随身物品'],
      clues: ['暂无记录'],
      memories: [],
      activeBranchId: 'b1',
      branches: [
        {
          id: 'b1',
          br: 'main',
          parentId: null,
          turn: 1,
          title: '初始开场',
          summary: '角色导入后的起点。',
          time: '初始节点',
          snapshot: {
            messages: cloneJson(initialMessages),
            stats: [{ label: '熟悉度', val: 50, max: 100 }],
            inv: ['随身物品'],
            clues: ['暂无记录'],
          },
        },
      ],
    };
    writeJsonAtomic(join(this.paths.savesDir, `${id}.json`), initialSave);
    return { card: this.getCard(id), save: initialSave };
  }

  importStCard({ filename = 'card.png', rawBuffer = null, jsonObj = null, defaultMode = 'text' }) {
    let parsed;
    let portraitBuffer = null;
    let portraitExt = '.png';
    if (rawBuffer && !String(filename).toLowerCase().endsWith('.json')) {
      parsed = parseStCardPngBuffer(rawBuffer);
      portraitBuffer = rawBuffer;
      portraitExt = '.png';
    } else if (jsonObj) {
      parsed = normalizeStCard(jsonObj);
    } else if (rawBuffer) {
      parsed = normalizeStCard(JSON.parse(rawBuffer.toString('utf8')));
    } else {
      throw new Error('缺少角色卡文件内容');
    }

    const { card, save } = this.createCard({
      name: parsed.name,
      role: parsed.role,
      bio: parsed.bio,
      tag: parsed.spec,
      defaultMode,
      greetings: parsed.greetings,
      portraitBuffer,
      portraitExt,
      scenario: parsed.scenario,
      personality: parsed.personality,
      systemPrompt: parsed.systemPrompt,
    });

    const importedLore = [];
    if (parsed.lorebookEntries.length > 0) {
      const lb = this.getLorebook();
      for (const en of parsed.lorebookEntries) {
        const entry = {
          id: 'imp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          ...en,
        };
        lb.entries.push(entry);
        importedLore.push(entry);
      }
      this.saveLorebook(lb);
    }

    return { card, save, spec: parsed.spec, importedLoreCount: importedLore.length };
  }

  getSave(charId, cardHint = null) {
    const safe = sanitizeId(charId, 'zhouyan');
    const file = join(this.paths.savesDir, `${safe}.json`);
    const existing = readJsonSafe(file);
    if (existing) return existing;
    const card = cardHint || this.getCard(safe);
    const now = new Date().toISOString();
    const fallbackMsgs = [{ role: 'ai', swipeIdx: 0, think: '', swipes: [`“你好，我是${card?.name || safe}。”`], ts: now }];
    const fresh = {
      charId: safe,
      turns: 1,
      scene: card?.scene || '初始场景',
      messages: fallbackMsgs,
      stats: [{ label: '熟悉度', val: 50, max: 100 }],
      inv: [],
      clues: [],
      memories: [],
      activeBranchId: 'b1',
      branches: [
        {
          id: 'b1',
          br: 'main',
          parentId: null,
          turn: 1,
          title: '初始节点',
          summary: '会话起点。',
          time: '初始节点',
          snapshot: { messages: cloneJson(fallbackMsgs), stats: [{ label: '熟悉度', val: 50, max: 100 }], inv: [], clues: [] },
        },
      ],
    };
    writeJsonAtomic(file, fresh);
    return fresh;
  }

  saveSave(charId, saveObj) {
    const safe = sanitizeId(charId, 'zhouyan');
    writeJsonAtomic(join(this.paths.savesDir, `${safe}.json`), saveObj);
    return saveObj;
  }

  recordTurn({ charId, userText = '', assistantText = '', think = '', scene = '', statDeltas = null, addInv = [], addClues = [], addMemory = '', checkpointTitle = '' }) {
    const cfg = this.getConfig();
    const targetId = sanitizeId(charId || cfg.activeCharId, cfg.activeCharId);
    const save = this.getSave(targetId);
    const now = new Date().toISOString();

    if (String(userText || '').trim()) {
      save.messages.push({ role: 'user', text: String(userText).trim(), ts: now });
      save.turns += 1;
    }
    if (String(assistantText || '').trim()) {
      save.messages.push({
        role: 'ai',
        swipeIdx: 0,
        think: String(think || '').trim(),
        swipes: [String(assistantText).trim()],
        ts: now,
      });
      save.turns += 1;
    }
    if (String(scene || '').trim()) {
      save.scene = String(scene).trim();
    }

    // Deterministic numeric stat updates
    if (statDeltas && typeof statDeltas === 'object') {
      for (const [label, deltaRaw] of Object.entries(statDeltas)) {
        const delta = Number(deltaRaw);
        if (!Number.isFinite(delta)) continue;
        const found = save.stats.find(s => s.label === label);
        if (found) {
          found.val = Math.max(0, Math.min(found.max, found.val + delta));
        } else {
          save.stats.push({ label, val: Math.max(0, Math.min(100, 50 + delta)), max: 100 });
        }
      }
    }
    for (const item of (Array.isArray(addInv) ? addInv : [])) {
      const t = String(item || '').trim();
      if (t && !save.inv.includes(t)) save.inv.push(t);
    }
    for (const clue of (Array.isArray(addClues) ? addClues : [])) {
      const t = String(clue || '').trim();
      if (t && !save.clues.includes(t)) save.clues.push(t);
    }
    if (String(addMemory || '').trim()) {
      save.memories.unshift({
        id: 'm_' + Date.now().toString(36),
        tag: `第 ${save.turns} 轮记录`,
        pin: false,
        text: String(addMemory).trim(),
      });
    }

    // Update current branch snapshot
    const curBr = save.branches.find(b => b.id === save.activeBranchId) || save.branches[save.branches.length - 1];
    if (checkpointTitle || !curBr) {
      const nid = 'b_' + Date.now().toString(36);
      const brName = curBr ? curBr.br : 'main';
      save.branches.push({
        id: nid,
        br: brName,
        parentId: curBr ? curBr.id : null,
        turn: save.turns,
        title: String(checkpointTitle || `第 ${save.turns} 轮存档`).trim(),
        summary: String(assistantText || userText || '').slice(0, 64),
        time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
        snapshot: {
          messages: cloneJson(save.messages),
          stats: cloneJson(save.stats),
          inv: [...save.inv],
          clues: [...save.clues],
        },
      });
      save.activeBranchId = nid;
    } else {
      curBr.turn = save.turns;
      curBr.snapshot = {
        messages: cloneJson(save.messages),
        stats: cloneJson(save.stats),
        inv: [...save.inv],
        clues: [...save.clues],
      };
    }

    this.saveSave(targetId, save);

    let git = { committed: false, reason: 'disabled' };
    if (cfg.autoGitCommit) {
      git = commitSaveCheckpoint(this.repoRoot, `tavern(${targetId}): turn ${save.turns}`);
    }
    return { save, git };
  }

  addSwipeAlternative({ charId, messageIndex, text, think = '' }) {
    const save = this.getSave(charId);
    const msg = save.messages[messageIndex];
    if (!msg || msg.role !== 'ai') throw new Error('目标消息不是角色回复');
    msg.swipes.push(String(text || '').trim());
    msg.swipeIdx = msg.swipes.length - 1;
    if (think) msg.think = think;
    this.saveSave(charId, save);
    return msg;
  }

  setSwipeIndex({ charId, messageIndex, delta = 0, index = null }) {
    const save = this.getSave(charId);
    const msg = save.messages[messageIndex];
    if (!msg || msg.role !== 'ai' || !Array.isArray(msg.swipes) || msg.swipes.length === 0) {
      throw new Error('目标消息不支持版本切换');
    }
    const len = msg.swipes.length;
    const next = index !== null && index !== undefined ? Number(index) : (Number(msg.swipeIdx || 0) + Number(delta || 0));
    msg.swipeIdx = ((next % len) + len) % len;
    this.saveSave(charId, save);
    return msg;
  }

  addMemory({ charId, text, tag = '手动记录', pin = true }) {
    const clean = String(text || '').trim();
    if (!clean) throw new Error('记忆内容不能为空');
    const save = this.getSave(charId);
    const item = { id: 'm_' + Date.now().toString(36), tag: String(tag || '手动记录'), pin: Boolean(pin), text: clean };
    save.memories.unshift(item);
    this.saveSave(charId, save);
    return item;
  }

  toggleMemoryPin({ charId, memId }) {
    const save = this.getSave(charId);
    const m = save.memories.find(x => x.id === memId);
    if (!m) throw new Error('未找到记忆条目');
    m.pin = !m.pin;
    this.saveSave(charId, save);
    return m;
  }

  deleteMemory({ charId, memId }) {
    const save = this.getSave(charId);
    save.memories = save.memories.filter(x => x.id !== memId);
    this.saveSave(charId, save);
    return { deleted: memId };
  }

  checkoutBranch({ charId, branchId }) {
    const save = this.getSave(charId);
    const node = save.branches.find(b => b.id === branchId);
    if (!node || !node.snapshot) throw new Error('未找到目标分支节点');
    save.activeBranchId = node.id;
    save.turns = node.turn;
    save.messages = cloneJson(node.snapshot.messages || []);
    save.stats = cloneJson(node.snapshot.stats || []);
    save.inv = [...(node.snapshot.inv || [])];
    save.clues = [...(node.snapshot.clues || [])];
    this.saveSave(charId, save);
    return save;
  }

  forkBranch({ charId, fromBranchId, title = '' }) {
    const save = this.getSave(charId);
    const base = save.branches.find(b => b.id === fromBranchId) || save.branches.find(b => b.id === save.activeBranchId) || save.branches[0];
    if (!base) throw new Error('当前无可用节点');
    const altNum = save.branches.filter(b => b.br !== 'main').length + 1;
    const brName = `alt-${altNum}`;
    const nid = 'b_' + Date.now().toString(36);
    const node = {
      id: nid,
      br: brName,
      parentId: base.id,
      turn: base.turn,
      title: String(title || `分支：自「${base.title}」延伸`).trim(),
      summary: `基于第 ${base.turn} 轮建立的平行存档线。`,
      time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
      snapshot: cloneJson(base.snapshot),
    };
    save.branches.push(node);
    save.activeBranchId = nid;
    save.turns = node.turn;
    save.messages = cloneJson(node.snapshot.messages || []);
    save.stats = cloneJson(node.snapshot.stats || []);
    save.inv = [...(node.snapshot.inv || [])];
    save.clues = [...(node.snapshot.clues || [])];
    this.saveSave(charId, save);
    return { node, save };
  }

  saveUploadedWallpaper({ filename = 'wallpaper.png', dataUrl }) {
    const match = String(dataUrl || '').match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) throw new Error('仅支持 PNG、JPEG、WebP 或 GIF 图片');
    const mime = match[1];
    const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buf.length > 12 * 1024 * 1024) throw new Error('图片体积超过 12 MB 上限');
    const extMap = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
    const ext = extMap[mime] || extname(filename) || '.png';
    const base = sanitizeFileName(filename.replace(/\.[^.]+$/, ''), 'wallpaper');
    const finalName = `${base}-${Date.now().toString(36)}${ext}`;
    writeFileAtomic(join(this.paths.wallpapersDir, finalName), buf);
    const config = this.updateConfig({ optics: { customWpFile: finalName } });
    return {
      file: finalName,
      url: `/api/media/wallpapers/${encodeURIComponent(finalName)}`,
      config,
    };
  }

  listUploadedWallpapers() {
    ensureDir(this.paths.wallpapersDir);
    return readdirSync(this.paths.wallpapersDir)
      .filter(f => /\.(png|jpe?g|webp|gif)$/i.test(f))
      .sort()
      .map(file => ({ file, url: `/api/media/wallpapers/${encodeURIComponent(file)}` }));
  }

  deleteCard(charId) {
    const safe = sanitizeId(charId, '');
    if (!safe) throw new Error('无效角色 ID');
    const cards = this.listCards();
    if (cards.length <= 1) throw new Error('至少保留一个角色');
    const cardPath = join(this.paths.cardsDir, `${safe}.json`);
    if (!existsSync(cardPath)) throw new Error('角色不存在');
    const card = readJsonSafe(cardPath);
    unlinkSync(cardPath);
    if (card?.portraitFile) {
      const pPath = join(this.paths.cardsDir, card.portraitFile);
      if (existsSync(pPath)) try { unlinkSync(pPath); } catch {}
    }
    const cfg = this.getConfig();
    if (cfg.activeCharId === safe) {
      const next = this.listCards()[0];
      if (next) this.updateConfig({ activeCharId: next.id });
    }
    return { deleted: safe };
  }

  getFullState() {
    const config = this.getConfig();
    const personas = this.getPersonas();
    const characters = this.listCards();
    let activeChar = characters.find(c => c.id === config.activeCharId) || characters[0];
    if (activeChar && activeChar.id !== config.activeCharId) {
      config.activeCharId = activeChar.id;
      this.updateConfig({ activeCharId: activeChar.id });
    }
    const activeSave = activeChar ? this.getSave(activeChar.id, activeChar) : null;
    const lorebook = this.getLorebook();
    const customWallpapers = this.listUploadedWallpapers();
    const git = inspectGitRepo(this.repoRoot);
    return {
      config,
      personas,
      characters,
      activeSave,
      lorebook,
      presets: STYLE_PRESETS,
      customWallpapers,
      git,
    };
  }
}
