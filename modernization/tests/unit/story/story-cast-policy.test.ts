import { describe, expect, it } from 'vitest';
import {
  compileNarrativeDirectorRequest, compileNarrativeSnapshot, compileRuntimeCapabilityOptions,
  compileStoryGraphProposalV2, NARRATIVE_MAX_PARTICIPANTS, normalizeNarrativeSituationSession,
  selectNarrativeParticipants, validateStoryArcInstanceV1, validateStoryGraphProposalV2,
  storyTemplateDocumentFromFavorite, validateStoryTemplateDocumentV2,
  type StoryGraphProposalV2,
} from '../../../runtime/story/index.js';
import { narrativeCastWaitReason } from '../../../runtime/story/attendance.js';
import { buildSeededGameState } from '../_helpers/build-game-state.js';
import { emptyCharaSlotState, type GameState } from '../../../runtime/state/game-state.js';
import { CFLAG_ID } from '../../../runtime/state/settlement.js';

const SCENE = '神社:境内';
function world() {
  const s = buildSeededGameState();
  s.master.location = SCENE;
  for (let id = 1; id <= 8; id++) s.charas[id] = { charaNum: id, callName: `角色甲${id}号`, location: SCENE, state: emptyCharaSlotState() };
  s.agentRuntime = { activeRoster: [1], cognitions: {} } as NonNullable<GameState['agentRuntime']>;
  return s;
}

describe('L3 cast size, explicit casting and attendance', () => {
  it('keeps seven named NPCs outside the L2 roster through graph compilation and persisted Arc validation', () => {
    const s = world(), ids = [0, 1, 2, 3, 4, 5, 6, 7];
    const playerIntent = ids.slice(1).map(id => s.charas[id]!.callName).join('、') + '一起准备聚会';
    const request = compileNarrativeDirectorRequest(s, { generation: 1, manual: true, playerIntent })!;
    expect(request).not.toBeNull();
    expect(request.context.snapshot.characters.map(c => c.id)).toEqual(ids);
    expect(validateStoryArcInstanceV1(request.workingState.storyArcs![0])).toEqual([]);
    const move = request.context.capabilities.find(c => c.kind === 'move')!;
    expect(move).toMatchObject({ actorIds: ids });
    const graph: StoryGraphProposalV2 = {
      version: 2, proposalId: 'large-cast', title: '聚会之前', contextHash: request.context.snapshot.contextHash,
      participantIds: ids, locationIds: [SCENE], factIds: [], startNodeId: 'start',
      nodes: [{ id: 'start', kind: 'narration', text: '众人准备商量安排。', nextNodeId: 'end' },
        { id: 'end', kind: 'end', outcomeId: 'later', summary: '事情留待讨论。' }],
    };
    expect(validateStoryGraphProposalV2(graph, { snapshot: request.context.snapshot, capabilities: request.context.capabilities })).toEqual([]);
    const compiled = compileStoryGraphProposalV2(graph, request.context, { createdAtTick: s.time.tickValue });
    expect(compiled.accepted).toBe(true);
    if (!compiled.accepted) throw new Error(compiled.diagnostics.join('; '));
    expect(compiled.program.actorIds).toEqual(ids);
    const template = storyTemplateDocumentFromFavorite({ version: 1, id: 'favorite', eventId: 'large-event', requestedAtTick: 0, suggestedTitle: '聚会之前',
      sourceProgram: compiled.program, status: 'pending-export' },
      'large-cast', '聚会之前', '2026-10-23');
    expect(validateStoryTemplateDocumentV2(template)).toEqual([]);
    expect(validateStoryGraphProposalV2({ ...graph, participantIds: [...ids, 8] }, { snapshot: request.context.snapshot, capabilities: request.context.capabilities }).length).toBeGreaterThan(0);
    expect(NARRATIVE_MAX_PARTICIPANTS).toBe(8);
  });

  it('retains a single complete eight-person candidate on save/load', () => {
    const participants = [0, 1, 2, 3, 4, 5, 6, 7];
    const session = { version: 1, id: 'menu', createdAtTick: 0, dayIndex: 0, contextHash: 'hash', situations: [{
      id: 'gather', premise: '大家准备聚会', tension: '安排尚待商量', meetingPoint: '境内集合',
      characters: participants.slice(1).map(characterId => ({ characterId, wants: '提出自己的安排' })),
      participantIds: participants, locationIds: [SCENE],
    }] };
    expect(normalizeNarrativeSituationSession(JSON.parse(JSON.stringify(session)))).toEqual(session);
    expect(normalizeNarrativeSituationSession({ ...session, situations: [] })).toBeNull();
  });

  it('does not mistake 星光 for the single-character alias 星', () => {
    const s = world(); s.charas[8]!.callName = '星';
    expect(selectNarrativeParticipants(s, '和角色甲1号一起看星光')).toEqual([0, 1]);
    expect(selectNarrativeParticipants(s, '角色甲1号、星一起参加聚会')).toEqual([0, 1, 8]);
  });

  it('can plan from real world characters without an L2 active roster', () => {
    const s = world(); s.agentRuntime!.activeRoster = [];
    expect(selectNarrativeParticipants(s).length).toBeGreaterThan(1);
    expect(compileNarrativeSnapshot(s).snapshot.characters.length).toBe(9);
    expect(compileRuntimeCapabilityOptions(s, [0,1,2,3,4,5,6,7]).find(c => c.kind === 'move')).toMatchObject({ actorIds: [0,1,2,3,4,5,6,7] });
  });

  it('permits on-site work, activity and following without releasing their owners, but refuses relocation', () => {
    const s = world();
    s.workRuntime = { entries: [{ charaNum: 1, status: 'active' }] } as GameState['workRuntime'];
    s.freeActions = { 2: { remainingMinutes: 20 } } as GameState['freeActions'];
    s.charas[3]!.state.CFLAG[CFLAG_ID.同行] = 30;
    const before = structuredClone(s);
    expect(narrativeCastWaitReason(s, [0,1,2,3], SCENE)).toBeNull();
    for (const id of [1,2,3]) expect(narrativeCastWaitReason(s, [id], '神社:参道')).not.toBeNull();
    expect(s).toEqual(before);
  });

  it('still waits for sleep, H, co-sleep, weakness and delay on site', () => {
    for (const flag of [CFLAG_ID.睡眠, CFLAG_ID.诶嘿嘿, CFLAG_ID.陪睡中, CFLAG_ID.衰弱, CFLAG_ID.延迟]) {
      const s = world(); s.charas[1]!.state.CFLAG[flag] = 1;
      expect(narrativeCastWaitReason(s, [1], SCENE)).not.toBeNull();
      expect(s.charas[1]!.state.CFLAG[flag]).toBe(1);
    }
  });
});
