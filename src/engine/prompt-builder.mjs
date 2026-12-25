import { matchLorebook } from './lore-matcher.mjs';
import { STYLE_PRESETS } from './store.mjs';

const LENGTH_GUIDANCE = {
  short: '控制在一到两段精炼口语（约 80–160 字）。',
  medium: '保持两到三段适中篇幅（约 180–360 字）。',
  long: '展开细节与环境互动（约 450–800 字）。',
};

const POV_GUIDANCE = {
  second: '使用第二人称「你」称呼玩家。',
  third: '使用玩家身份名称以第三人称叙述。',
  first: '角色以第一人称「我」直接回应。',
};

/**
 * Builds a concise, token-efficient context payload for the Antigravity agent before generating a reply.
 */
export function buildTurnContext(store, { inputText = '', charId = '', recentLimit = 8 } = {}) {
  const config = store.getConfig();
  const targetId = charId || config.activeCharId;
  const isGroup = config.roomMode === 'group' && Array.isArray(config.groupIds) && config.groupIds.length >= 2;
  const activeChars = isGroup
    ? config.groupIds.map(id => store.getCard(id)).filter(Boolean)
    : [store.getCard(targetId)].filter(Boolean);
  const primaryChar = activeChars[0] || store.listCards()[0];
  const save = store.getSave(primaryChar.id, primaryChar);
  const persona = store.getPersonas().find(p => p.id === config.personaId) || store.getPersonas()[0];
  const style = STYLE_PRESETS.find(s => s.id === config.styleId) || STYLE_PRESETS[0];

  const recentMsgs = save.messages.slice(-recentLimit).map(m => {
    if (m.role === 'user') return { role: 'user', speaker: persona.name, text: m.text };
    const idx = ((m.swipeIdx || 0) % m.swipes.length + m.swipes.length) % m.swipes.length;
    return { role: 'ai', speaker: primaryChar.name, text: m.swipes[idx] };
  });

  const lorebook = store.getLorebook();
  const loreMatch = matchLorebook(lorebook, {
    inputText,
    recentTexts: recentMsgs.map(m => m.text),
    maxTokens: Math.round(((lorebook.advanced?.budget || 20) / 100) * 12000),
  });

  const pinnedMemories = (save.memories || []).filter(m => m.pin);
  const unpinnedMemories = (save.memories || []).filter(m => !m.pin).slice(0, 3);

  const constraints = [];
  if (config.fmt?.noGodmod) constraints.push('禁止代写玩家的动作、台词或心理决定。');
  if (config.fmt?.keepVoice) constraints.push('保持角色既有口吻与设定，不退化为通用助手语气。');
  constraints.push(LENGTH_GUIDANCE[config.replyLen] || LENGTH_GUIDANCE.medium);
  constraints.push(POV_GUIDANCE[config.pov] || POV_GUIDANCE.second);

  return {
    mode: config.playMode,
    roomMode: isGroup ? 'group' : 'solo',
    groupPolicy: config.groupPolicy,
    scene: save.scene || primaryChar.scene,
    turn: save.turns,
    persona,
    characters: activeChars.map(c => ({
      id: c.id,
      name: c.name,
      role: c.role,
      bio: c.bio,
      personality: c.personality,
      scenario: c.scenario,
      systemPrompt: c.systemPrompt,
    })),
    style: { id: style.id, name: style.name, desc: style.desc },
    authorsNote: config.authorsNote || '',
    constraints,
    loreMatches: loreMatch.entries.map(e => ({
      id: e.id,
      title: e.title,
      hitReason: e.hitReason,
      body: e.body,
    })),
    loreTokens: loreMatch.totalTokens,
    memories: [...pinnedMemories, ...unpinnedMemories],
    state: config.playMode === 'stat'
      ? { stats: save.stats || [], inv: save.inv || [], clues: save.clues || [] }
      : null,
    recentMessages: recentMsgs,
  };
}
