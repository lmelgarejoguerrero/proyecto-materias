import {
  campusTravelMinutes,
  detectBlockOverlaps,
  detectScheduleConflicts,
  isAsynchronousMeeting,
  isValidScheduleMeeting,
  timeToMinutes,
} from "@/lib/scheduleUtils";
import type {
  CeitbaScheduleMeeting,
  PlannerScheduleEvent,
  ScheduleBlock,
  ScheduleBlockOverlap,
  ScheduleCommission,
  ScheduleConflict,
  ScheduleOffering,
} from "@/types/schedule";

export interface SchedulerRow {
  courseId: string;
  courseName: string;
  offering?: ScheduleOffering;
}

export interface SchedulerInput {
  rows: SchedulerRow[];
  blocks?: ScheduleBlock[];
  /** Selecciones actuales: se prefieren mientras no generen conflictos. */
  current?: Record<string, string>;
  /** Curso cuya selección actual tiene prioridad extra (la que el usuario acaba de elegir). */
  priorityCourseId?: string;
  /** Si se indica, ignora `current` y busca la mejor combinación global. */
  forceBest?: boolean;
  /** courseId → commissionId que no puede cambiarse; el resto se acomoda alrededor. */
  pinned?: Record<string, string>;
}

export interface TermScheduleSuggestion {
  /** courseId → commissionId para cada materia con comisiones disponibles. */
  selections: Record<string, string>;
  /** Materias con oferta pero sin comisiones publicadas. */
  unassigned: string[];
  conflicts: ScheduleConflict[];
  blockOverlaps: ScheduleBlockOverlap[];
  metrics: {
    assigned: number;
    schedulable: number;
    days: number;
    gapMinutes: number;
    conflictFree: boolean;
  };
}

export interface CommissionCombination {
  /** courseId → commissionId de una combinación sin cruces ni bloqueos. */
  selections: Record<string, string>;
  /** Cantidad de días con clases presenciales. */
  days: number;
  /** Minutos libres entre clases a lo largo de la semana. */
  gapMinutes: number;
  /** Comisiones elegidas que no tienen cupo disponible. */
  noSeats: number;
  /** Materias que cambian respecto de la selección actual. */
  changed: number;
}

export interface CommissionCombinationsResult {
  combinations: CommissionCombination[];
  /** Hay más combinaciones además de las listadas (o la búsqueda se agotó por presupuesto). */
  truncated: boolean;
}

export interface JointSchedulerInput {
  myRows: SchedulerRow[];
  myBlocks?: ScheduleBlock[];
  myCurrent?: Record<string, string>;
  myPinned?: Record<string, string>;
  /** Si es true, las materias no compartidas se pueden reacomodar alrededor de las compartidas. */
  myAuto?: boolean;
  friendRows: SchedulerRow[];
  friendBlocks?: ScheduleBlock[];
  friendCurrent?: Record<string, string>;
  sharedCourseIds: string[];
}

export interface JointSharedSuggestion {
  courseId: string;
  suggestedCommissionId: string | null;
  myCurrent: string | null;
  friendCurrent: string | null;
  paired: boolean;
  myChanged: boolean;
  friendChanged: boolean;
  reason: "no-common" | "pinned-unavailable" | null;
}

export interface JointScheduleSuggestion {
  mySelections: Record<string, string>;
  friendSelections: Record<string, string>;
  shared: JointSharedSuggestion[];
  myConflicts: ScheduleConflict[];
  myBlockOverlaps: ScheduleBlockOverlap[];
  friendConflicts: ScheduleConflict[];
  friendBlockOverlaps: ScheduleBlockOverlap[];
  metrics: {
    sharedCount: number;
    pairedCount: number;
    myChanges: number;
    friendChanges: number;
    myConflictFree: boolean;
    friendConflictFree: boolean;
    bothConflictFree: boolean;
    friendUnknownCommissions: number;
  };
}

export interface CommissionOptionAnnotation {
  recommended: boolean;
  block: boolean;
  overlapsWith: string[];
  commuteWith: string[];
  noSeats: boolean;
  /** Sin cruces con bloqueos ni con las otras comisiones elegidas actualmente. */
  conflictFree: boolean;
}

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const DAY_INDEX = new Map(DAYS.map((day, index) => [day, index]));

const BLOCK_PENALTY = 10_000;
const OVERLAP_PENALTY = 3_000;
const COMMUTE_PENALTY = 800;
const COMMUTE_SHORTFALL_PENALTY = 10;
const MAX_SEARCH_NODES = 120_000;

interface Interval {
  start: number;
  end: number;
}

interface PreparedOption {
  courseId: string;
  courseName: string;
  commission: ScheduleCommission;
  meetings: CeitbaScheduleMeeting[];
  blockPenalty: number;
  daysMask: number;
  noSeats: boolean;
  index: number;
}

interface PreparedRow {
  courseId: string;
  courseName: string;
  options: PreparedOption[];
}

interface SearchTuple {
  hard: number;
  deviation: number;
  days: number;
  gapMinutes: number;
  noSeats: number;
}

interface JointOption extends PreparedOption {
  friendBlockPenalty: number;
  friendFixedPenalty: number;
  friendDeviation: number;
  /** La comisión se comparte con el amigo y cuenta también en su horario. */
  pairedShared: boolean;
}

interface JointRow {
  courseId: string;
  courseName: string;
  shared: boolean;
  paired: boolean;
  options: JointOption[];
  unpairedReason: "no-common" | "pinned-unavailable" | null;
}

interface JointFixedGroup {
  courseId: string;
  meetings: CeitbaScheduleMeeting[];
}

const MAX_JOINT_SEARCH_NODES = 150_000;

function validSyncMeetings(meetings: CeitbaScheduleMeeting[]): CeitbaScheduleMeeting[] {
  return meetings.filter((meeting) => isValidScheduleMeeting(meeting) && !isAsynchronousMeeting(meeting));
}

function blockOverlapsBetween(meetings: CeitbaScheduleMeeting[], blocks: ScheduleBlock[]): number {
  let overlaps = 0;
  for (const block of blocks) {
    if (!DAY_INDEX.has(block.day)) continue;
    const blockStart = timeToMinutes(block.from);
    const blockEnd = timeToMinutes(block.to);
    if (!Number.isFinite(blockStart) || !Number.isFinite(blockEnd) || blockStart >= blockEnd) continue;
    for (const meeting of meetings) {
      if (meeting.day !== block.day) continue;
      const start = Math.max(blockStart, timeToMinutes(meeting.time_from));
      const end = Math.min(blockEnd, timeToMinutes(meeting.time_to));
      if (start < end) overlaps += 1;
    }
  }
  return overlaps;
}

function pairPenalty(left: CeitbaScheduleMeeting[], right: CeitbaScheduleMeeting[]): number {
  let penalty = 0;
  for (const a of left) {
    const aStart = timeToMinutes(a.time_from);
    const aEnd = timeToMinutes(a.time_to);
    for (const b of right) {
      if (a.day !== b.day) continue;
      const bStart = timeToMinutes(b.time_from);
      const bEnd = timeToMinutes(b.time_to);
      if (Math.max(aStart, bStart) < Math.min(aEnd, bEnd)) {
        penalty += OVERLAP_PENALTY;
        continue;
      }
      const required = campusTravelMinutes(a.building, b.building);
      if (required <= 0) continue;
      const gap = aEnd <= bStart ? bStart - aEnd : aStart - bEnd;
      if (gap < required) {
        penalty += COMMUTE_PENALTY + (required - gap) * COMMUTE_SHORTFALL_PENALTY;
      }
    }
  }
  return penalty;
}

function daysMaskOf(meetings: CeitbaScheduleMeeting[]): number {
  let mask = 0;
  for (const meeting of meetings) {
    const index = DAY_INDEX.get(meeting.day);
    if (index !== undefined) mask |= 1 << index;
  }
  return mask;
}

function countBits(mask: number): number {
  let count = 0;
  let value = mask;
  while (value > 0) {
    count += value & 1;
    value >>= 1;
  }
  return count;
}

function gapMinutesOf(
  chosen: Array<{ meetings: CeitbaScheduleMeeting[] }>,
): { days: number; gapMinutes: number } {
  const byDay: Interval[][] = DAYS.map(() => []);
  let mask = 0;
  for (const option of chosen) {
    for (const meeting of option.meetings) {
      const dayIndex = DAY_INDEX.get(meeting.day);
      if (dayIndex === undefined) continue;
      mask |= 1 << dayIndex;
      byDay[dayIndex].push({ start: timeToMinutes(meeting.time_from), end: timeToMinutes(meeting.time_to) });
    }
  }
  let gapMinutes = 0;
  for (const intervals of byDay) {
    if (intervals.length === 0) continue;
    intervals.sort((left, right) => left.start - right.start || left.end - right.end);
    let covered = 0;
    let mergedStart = intervals[0].start;
    let mergedEnd = intervals[0].end;
    for (let index = 1; index < intervals.length; index += 1) {
      const interval = intervals[index];
      if (interval.start <= mergedEnd) {
        mergedEnd = Math.max(mergedEnd, interval.end);
      } else {
        covered += mergedEnd - mergedStart;
        mergedStart = interval.start;
        mergedEnd = interval.end;
      }
    }
    covered += mergedEnd - mergedStart;
    const firstHourStart = intervals[0].start;
    const lastHourEnd = intervals.reduce((latest, interval) => Math.max(latest, interval.end), 0);
    gapMinutes += Math.max(0, lastHourEnd - firstHourStart - covered);
  }
  return { days: countBits(mask), gapMinutes };
}

function compareTuple(left: SearchTuple, right: SearchTuple): number {
  if (left.hard !== right.hard) return left.hard - right.hard;
  if (left.deviation !== right.deviation) return left.deviation - right.deviation;
  if (left.days !== right.days) return left.days - right.days;
  if (left.gapMinutes !== right.gapMinutes) return left.gapMinutes - right.gapMinutes;
  return left.noSeats - right.noSeats;
}

function prepareRows(rows: SchedulerRow[], blocks: ScheduleBlock[], current: Record<string, string>): PreparedRow[] {
  return rows
    .map((row) => {
      const commissions = row.offering?.commissions ?? [];
      const options: PreparedOption[] = commissions.map((commission, index) => {
        const meetings = validSyncMeetings(commission.meetings);
        return {
          courseId: row.courseId,
          courseName: row.courseName,
          commission,
          meetings,
          blockPenalty: blockOverlapsBetween(meetings, blocks) * BLOCK_PENALTY,
          daysMask: daysMaskOf(meetings),
          noSeats: commission.availableSeats === 0,
          index,
        };
      });
      // Prioriza explorar primero opciones compatibles con bloqueos y con la selección actual.
      options.sort((left, right) => {
        if (left.blockPenalty !== right.blockPenalty) return left.blockPenalty - right.blockPenalty;
        const leftCurrent = left.commission.id === current[row.courseId] ? 0 : 1;
        const rightCurrent = right.commission.id === current[row.courseId] ? 0 : 1;
        if (leftCurrent !== rightCurrent) return leftCurrent - rightCurrent;
        if (left.noSeats !== right.noSeats) return Number(left.noSeats) - Number(right.noSeats);
        return left.index - right.index;
      });
      return { courseId: row.courseId, courseName: row.courseName, options };
    })
    .filter((row) => row.options.length > 0)
    .sort((left, right) => left.options.length - right.options.length || left.courseId.localeCompare(right.courseId));
}

function deviationFor(option: PreparedOption, current: Record<string, string>, priorityCourseId?: string): number {
  const existing = current[option.courseId];
  if (!existing || existing === option.commission.id) return 0;
  return option.courseId === priorityCourseId ? 2 : 1;
}

/**
 * Busca la mejor combinación de comisiones para un cuatrimestre.
 *
 * Prioridad (de mayor a menor):
 * 1. Evitar bloqueos, cruces de horario y traslados insuficientes entre sedes.
 * 2. Conservar las comisiones ya elegidas (salvo que generen conflictos).
 * 3. Menor cantidad de días con clases.
 * 4. Menos huecos libres entre clases.
 * 5. Evitar comisiones sin cupo.
 *
 * Las comisiones fijadas (`pinned`) se mantienen sí o sí, aunque generen cruces;
 * el resto de las materias se acomoda alrededor de ellas.
 */
export function suggestCommissions(input: SchedulerInput): TermScheduleSuggestion {
  const blocks = (input.blocks ?? []).filter((block) => DAY_INDEX.has(block.day));
  const current = input.forceBest ? {} : (input.current ?? {});
  const prepared = prepareRows(input.rows, blocks, current);

  const unassigned = input.rows
    .filter((row) => (row.offering?.commissions.length ?? 0) === 0)
    .map((row) => row.courseId);

  const chosen: (PreparedOption | null)[] = prepared.map(() => null);
  let bestScore: SearchTuple | null = null;
  let bestChosen: (PreparedOption | null)[] = [];
  let nodes = 0;

  const evaluateLeaf = (hard: number, deviation: number, days: number) => {
    const finalChosen = chosen.filter((option): option is PreparedOption => option !== null);
    const { gapMinutes } = gapMinutesOf(finalChosen);
    const score: SearchTuple = {
      hard,
      deviation,
      days,
      gapMinutes,
      noSeats: finalChosen.filter((option) => option.noSeats).length,
    };
    if (!bestScore || compareTuple(score, bestScore) < 0) {
      bestScore = score;
      bestChosen = chosen.map((option) => option);
    }
  };

  const search = (index: number, hard: number, deviation: number, daysMask: number) => {
    if (nodes >= MAX_SEARCH_NODES) return;
    nodes += 1;
    const partialDays = countBits(daysMask);
    if (bestScore) {
      if (
        hard > bestScore.hard ||
        (hard === bestScore.hard && deviation > bestScore.deviation) ||
        (hard === bestScore.hard && deviation === bestScore.deviation && partialDays > bestScore.days)
      ) {
        return;
      }
    }
    if (index === prepared.length) {
      evaluateLeaf(hard, deviation, partialDays);
      return;
    }
    const row = prepared[index];
    const pinnedId = input.pinned?.[row.courseId];
    const pinnedOption = pinnedId
      ? row.options.find((option) => option.commission.id === pinnedId)
      : undefined;
    const options = pinnedOption ? [pinnedOption] : row.options;
    for (const option of options) {
      let pairCost = 0;
      for (let previous = 0; previous < index; previous += 1) {
        const selected = chosen[previous];
        if (selected) pairCost += pairPenalty(option.meetings, selected.meetings);
      }
      chosen[index] = option;
      search(
        index + 1,
        hard + option.blockPenalty + pairCost,
        deviation + deviationFor(option, current, input.priorityCourseId),
        daysMask | option.daysMask,
      );
      chosen[index] = null;
    }
  };

  if (prepared.length > 0) {
    search(0, 0, 0, 0);
  }

  const selections: Record<string, string> = {};
  for (const option of bestChosen) {
    if (option) selections[option.courseId] = option.commission.id;
  }

  const events = buildCommissionEvents(input.rows, selections);
  const conflicts = detectScheduleConflicts(events);
  const blockOverlaps = detectBlockOverlaps(events, blocks);
  const assigned = Object.keys(selections).length;
  const { days, gapMinutes } = gapMinutesOf(bestChosen.filter((option): option is PreparedOption => option !== null));
  // `days` y `gapMinutes` del resultado final ya se calcularon sobre la combinación elegida.

  return {
    selections,
    unassigned,
    conflicts,
    blockOverlaps,
    metrics: {
      assigned,
      schedulable: prepared.length,
      days,
      gapMinutes,
      conflictFree: assigned === prepared.length && conflicts.length === 0 && blockOverlaps.length === 0,
    },
  };
}

const DEFAULT_MAX_COMBINATIONS = 30;
const MAX_COMBINATION_SEARCH_NODES = 120_000;

/**
 * Lista las mejores combinaciones de comisiones sin cruces de horario, traslados
 * insuficientes ni superposición con bloqueos. Respeta las comisiones fijadas y
 * ordena primero las más parecidas a la selección actual, con menos días, menos
 * huecos y cupo disponible.
 */
export function listCommissionCombinations(
  input: SchedulerInput,
  limit = DEFAULT_MAX_COMBINATIONS,
): CommissionCombinationsResult {
  const blocks = (input.blocks ?? []).filter((block) => DAY_INDEX.has(block.day));
  const current = input.forceBest ? {} : (input.current ?? {});
  const prepared = prepareRows(input.rows, blocks, current);
  const rows = prepared
    .map((row) => {
      const pinnedId = input.pinned?.[row.courseId];
      const pinnedOption = pinnedId
        ? row.options.find((option) => option.commission.id === pinnedId)
        : undefined;
      return { ...row, options: pinnedOption ? [pinnedOption] : row.options };
    })
    .sort((left, right) =>
      left.options.length - right.options.length ||
      left.courseId.localeCompare(right.courseId),
    );
  const maxResults = Math.min(100, Math.max(1, Math.floor(limit)));
  if (rows.length === 0) return { combinations: [], truncated: false };

  const chosen: PreparedOption[] = [];
  const best: Array<{ selections: Record<string, string>; score: SearchTuple }> = [];
  let found = 0;
  let nodes = 0;
  let budgetExhausted = false;

  const search = (index: number, deviation: number) => {
    if (nodes >= MAX_COMBINATION_SEARCH_NODES) {
      budgetExhausted = true;
      return;
    }
    nodes += 1;
    if (index === rows.length) {
      const { days, gapMinutes } = gapMinutesOf(chosen);
      const score: SearchTuple = {
        hard: 0,
        deviation,
        days,
        gapMinutes,
        noSeats: chosen.filter((option) => option.noSeats).length,
      };
      found += 1;
      const item = {
        selections: Object.fromEntries(chosen.map((option) => [option.courseId, option.commission.id])),
        score,
      };
      if (best.length < maxResults) {
        best.push(item);
        best.sort((left, right) => compareTuple(left.score, right.score));
      } else if (compareTuple(score, best[best.length - 1].score) < 0) {
        best[best.length - 1] = item;
        best.sort((left, right) => compareTuple(left.score, right.score));
      }
      return;
    }
    const row = rows[index];
    for (const option of row.options) {
      if (option.blockPenalty > 0) continue;
      let compatible = true;
      for (const previous of chosen) {
        if (pairPenalty(option.meetings, previous.meetings) > 0) {
          compatible = false;
          break;
        }
      }
      if (!compatible) continue;
      chosen.push(option);
      search(index + 1, deviation + deviationFor(option, current, input.priorityCourseId));
      chosen.pop();
      if (budgetExhausted) return;
    }
  };

  search(0, 0);

  return {
    combinations: best.map(({ selections, score }) => ({
      selections,
      days: score.days,
      gapMinutes: score.gapMinutes,
      noSeats: score.noSeats,
      changed: score.deviation,
    })),
    truncated: budgetExhausted || found > best.length,
  };
}

/**
 * Busca las comisiones compartidas con un amigo.
 *
 * Cada materia en común recibe una única comisión para ambos. Se minimizan, en orden:
 * cruces/traslados/bloqueos en los dos horarios, cambios respecto de las comisiones
 * actuales de cada uno, días de clase, huecos y comisiones sin cupo.
 * Las materias no compartidas del amigo quedan fijas; las propias se reacomodan sólo
 * si `myAuto` está activo (`true` por defecto).
 */
export function suggestJointCommissions(input: JointSchedulerInput): JointScheduleSuggestion {
  const myBlocks = (input.myBlocks ?? []).filter((block) => DAY_INDEX.has(block.day));
  const friendBlocks = (input.friendBlocks ?? []).filter((block) => DAY_INDEX.has(block.day));
  const myCurrent = input.myCurrent ?? {};
  const friendCurrent = input.friendCurrent ?? {};
  const myPinned = input.myPinned ?? {};
  const sharedIds = [...new Set(input.sharedCourseIds)];
  const sharedSet = new Set(sharedIds);
  const myAuto = input.myAuto !== false;
  const friendRowById = new Map(input.friendRows.map((row) => [row.courseId, row]));
  const jointRows: JointRow[] = [];

  for (const row of input.myRows) {
    const commissions = row.offering?.commissions ?? [];
    if (commissions.length === 0) {
      if (sharedSet.has(row.courseId)) {
        jointRows.push({
          courseId: row.courseId,
          courseName: row.courseName,
          shared: true,
          paired: false,
          options: [],
          unpairedReason: "no-common",
        });
      }
      continue;
    }
    const baseOptions: JointOption[] = commissions.map((commission, index) => {
      const meetings = validSyncMeetings(commission.meetings);
      return {
        courseId: row.courseId,
        courseName: row.courseName,
        commission,
        meetings,
        blockPenalty: blockOverlapsBetween(meetings, myBlocks) * BLOCK_PENALTY,
        daysMask: daysMaskOf(meetings),
        noSeats: commission.availableSeats === 0,
        index,
        friendBlockPenalty: 0,
        friendFixedPenalty: 0,
        friendDeviation: 0,
        pairedShared: false,
      };
    });

    if (!sharedSet.has(row.courseId)) {
      let options: JointOption[];
      const pinnedId = myPinned[row.courseId];
      const currentId = myCurrent[row.courseId];
      if (!myAuto) {
        const currentOption = currentId
          ? baseOptions.find((option) => option.commission.id === currentId)
          : undefined;
        options = currentOption ? [currentOption] : [];
      } else if (pinnedId) {
        const pinnedOption = baseOptions.find((option) => option.commission.id === pinnedId);
        options = pinnedOption ? [pinnedOption] : baseOptions;
      } else {
        options = [...baseOptions];
      }
      if (options.length === 0) continue;
      options.sort((left, right) => {
        if (left.blockPenalty !== right.blockPenalty) return left.blockPenalty - right.blockPenalty;
        const leftCurrent = left.commission.id === currentId ? 0 : 1;
        const rightCurrent = right.commission.id === currentId ? 0 : 1;
        if (leftCurrent !== rightCurrent) return leftCurrent - rightCurrent;
        if (left.noSeats !== right.noSeats) return Number(left.noSeats) - Number(right.noSeats);
        return left.index - right.index;
      });
      jointRows.push({
        courseId: row.courseId,
        courseName: row.courseName,
        shared: false,
        paired: false,
        options,
        unpairedReason: null,
      });
      continue;
    }

    const friendRow = friendRowById.get(row.courseId);
    const friendCommissions = friendRow?.offering?.commissions ?? [];
    const friendAllowed = friendCommissions.length > 0
      ? new Set(friendCommissions.map((commission) => commission.id))
      : null;
    const pinnedId = myPinned[row.courseId];
    let paired = true;
    let unpairedReason: JointRow["unpairedReason"] = null;
    let options = baseOptions.filter((option) => !friendAllowed || friendAllowed.has(option.commission.id));

    if (pinnedId) {
      const pinnedMine = baseOptions.find((option) => option.commission.id === pinnedId);
      if (pinnedMine) {
        options = [pinnedMine];
        if (friendAllowed && !friendAllowed.has(pinnedId)) {
          paired = false;
          unpairedReason = "pinned-unavailable";
        }
      }
    }
    if (options.length === 0) {
      paired = false;
      unpairedReason = "no-common";
      const currentOption = baseOptions.find((option) => option.commission.id === myCurrent[row.courseId]);
      options = currentOption ? [currentOption] : [];
    }
    if (options.length === 0) paired = false;
    const friendCurrentId = friendCurrent[row.courseId];
    for (const option of options) {
      option.pairedShared = paired;
      option.friendBlockPenalty = paired
        ? blockOverlapsBetween(option.meetings, friendBlocks) * BLOCK_PENALTY
        : 0;
      option.friendDeviation = paired && friendCurrentId && friendCurrentId !== option.commission.id ? 1 : 0;
    }
    jointRows.push({
      courseId: row.courseId,
      courseName: row.courseName,
      shared: true,
      paired,
      options,
      unpairedReason,
    });
  }

  const jointRowByCourse = new Map(jointRows.map((row) => [row.courseId, row]));
  const pairedSharedIds = new Set(
    jointRows.filter((row) => row.shared && row.paired).map((row) => row.courseId),
  );
  const friendFixed: JointFixedGroup[] = [];
  let friendUnknownCommissions = 0;
  for (const row of input.friendRows) {
    if (sharedSet.has(row.courseId) && pairedSharedIds.has(row.courseId)) continue;
    const selectedId = friendCurrent[row.courseId];
    if (!selectedId) continue;
    const commission = row.offering?.commissions.find((item) => item.id === selectedId);
    if (!commission) {
      friendUnknownCommissions += 1;
      continue;
    }
    const meetings = validSyncMeetings(commission.meetings);
    if (meetings.length === 0) continue;
    friendFixed.push({ courseId: row.courseId, meetings });
  }

  let friendBaseHard = 0;
  let friendFixedMask = 0;
  for (let index = 0; index < friendFixed.length; index += 1) {
    const current = friendFixed[index];
    friendFixedMask |= daysMaskOf(current.meetings);
    friendBaseHard += blockOverlapsBetween(current.meetings, friendBlocks) * BLOCK_PENALTY;
    for (let previous = 0; previous < index; previous += 1) {
      friendBaseHard += pairPenalty(current.meetings, friendFixed[previous].meetings);
    }
  }

  for (const row of jointRows) {
    if (!row.shared || !row.paired) continue;
    const friendCurrentId = friendCurrent[row.courseId];
    for (const option of row.options) {
      let fixedPenalty = 0;
      for (const group of friendFixed) fixedPenalty += pairPenalty(option.meetings, group.meetings);
      option.friendFixedPenalty = fixedPenalty;
    }
    row.options.sort((left, right) => {
      const leftBase = left.blockPenalty + left.friendBlockPenalty + left.friendFixedPenalty;
      const rightBase = right.blockPenalty + right.friendBlockPenalty + right.friendFixedPenalty;
      if (leftBase !== rightBase) return leftBase - rightBase;
      const leftCurrent =
        (left.commission.id === myCurrent[row.courseId] ? 0 : 1) +
        (left.commission.id === friendCurrentId ? 0 : 1);
      const rightCurrent =
        (right.commission.id === myCurrent[row.courseId] ? 0 : 1) +
        (right.commission.id === friendCurrentId ? 0 : 1);
      if (leftCurrent !== rightCurrent) return leftCurrent - rightCurrent;
      if (left.noSeats !== right.noSeats) return Number(left.noSeats) - Number(right.noSeats);
      return left.index - right.index;
    });
  }

  const decisionRows = jointRows
    .filter((row) => row.options.length > 0)
    .sort((left, right) =>
      left.options.length - right.options.length || left.courseId.localeCompare(right.courseId),
    );
  const chosen: Array<JointOption | null> = decisionRows.map(() => null);
  let bestScore: SearchTuple | null = null;
  let bestChosen: Array<JointOption | null> = [];
  let nodes = 0;

  const evaluateLeaf = (
    hard: number,
    deviation: number,
    myMask: number,
    friendMask: number,
    totalHard: number,
  ) => {
    const finalChosen = chosen.filter((option): option is JointOption => option !== null);
    const pairedChosen = finalChosen.filter((option) => option.pairedShared);
    const { gapMinutes: myGap } = gapMinutesOf(finalChosen);
    const { gapMinutes: friendGap } = gapMinutesOf([...pairedChosen, ...friendFixed]);
    const score: SearchTuple = {
      hard: totalHard,
      deviation,
      days: countBits(myMask) + countBits(friendMask | friendFixedMask),
      gapMinutes: myGap + friendGap,
      noSeats: finalChosen.filter((option) => option.noSeats).length,
    };
    if (!bestScore || compareTuple(score, bestScore) < 0) {
      bestScore = score;
      bestChosen = chosen.map((option) => option);
    }
  };

  const search = (
    index: number,
    hard: number,
    deviation: number,
    myMask: number,
    friendMask: number,
  ) => {
    if (nodes >= MAX_JOINT_SEARCH_NODES) return;
    nodes += 1;
    const totalHard = friendBaseHard + hard;
    const partialDays = countBits(myMask) + countBits(friendMask | friendFixedMask);
    if (bestScore) {
      if (
        totalHard > bestScore.hard ||
        (totalHard === bestScore.hard && deviation > bestScore.deviation) ||
        (totalHard === bestScore.hard &&
          deviation === bestScore.deviation &&
          partialDays > bestScore.days)
      ) {
        return;
      }
    }
    if (index === decisionRows.length) {
      evaluateLeaf(hard, deviation, myMask, friendMask, totalHard);
      return;
    }
    const row = decisionRows[index];
    for (const option of row.options) {
      let incremental = option.blockPenalty;
      if (option.pairedShared) {
        incremental += option.friendBlockPenalty + option.friendFixedPenalty;
      }
      for (let previous = 0; previous < index; previous += 1) {
        const selected = chosen[previous];
        if (!selected) continue;
        const penalty = pairPenalty(option.meetings, selected.meetings);
        incremental += penalty;
        if (option.pairedShared && selected.pairedShared) incremental += penalty;
      }
      chosen[index] = option;
      search(
        index + 1,
        hard + incremental,
        deviation + deviationFor(option, myCurrent) + (option.pairedShared ? option.friendDeviation : 0),
        myMask | option.daysMask,
        option.pairedShared ? friendMask | option.daysMask : friendMask,
      );
      chosen[index] = null;
    }
  };

  search(0, 0, 0, 0, 0);

  const chosenByCourse = new Map<string, JointOption>();
  decisionRows.forEach((row, index) => {
    const option = bestChosen[index];
    if (option) chosenByCourse.set(row.courseId, option);
  });

  const mySelections: Record<string, string> = {};
  for (const row of input.myRows) {
    const chosenOption = chosenByCourse.get(row.courseId);
    if (chosenOption) {
      mySelections[row.courseId] = chosenOption.commission.id;
      continue;
    }
    if ((row.offering?.commissions.length ?? 0) === 0) continue;
    const currentId = myCurrent[row.courseId];
    if (currentId && row.offering?.commissions.some((commission) => commission.id === currentId)) {
      mySelections[row.courseId] = currentId;
    }
  }

  const friendSelections: Record<string, string> = {};
  for (const row of input.friendRows) {
    const jointRow = jointRowByCourse.get(row.courseId);
    const chosenOption = jointRow?.shared && jointRow.paired
      ? chosenByCourse.get(row.courseId)
      : undefined;
    if (chosenOption) {
      friendSelections[row.courseId] = chosenOption.commission.id;
      continue;
    }
    const currentId = friendCurrent[row.courseId];
    if (currentId) friendSelections[row.courseId] = currentId;
  }

  const shared: JointSharedSuggestion[] = sharedIds.map((courseId) => {
    const jointRow = jointRowByCourse.get(courseId);
    const chosenOption = jointRow?.paired ? chosenByCourse.get(courseId) : undefined;
    const paired = Boolean(chosenOption);
    const suggestedCommissionId = chosenOption?.commission.id ?? null;
    const myCurrentId = myCurrent[courseId] || null;
    const friendCurrentId = friendCurrent[courseId] || null;
    return {
      courseId,
      suggestedCommissionId,
      myCurrent: myCurrentId,
      friendCurrent: friendCurrentId,
      paired,
      myChanged: paired && suggestedCommissionId !== myCurrentId,
      friendChanged: paired && suggestedCommissionId !== friendCurrentId,
      reason: paired ? null : jointRow?.unpairedReason ?? "no-common",
    };
  });

  const myEvents = buildCommissionEvents(input.myRows, mySelections);
  const myConflicts = detectScheduleConflicts(myEvents);
  const myBlockOverlaps = detectBlockOverlaps(myEvents, myBlocks);
  const friendEvents = buildCommissionEvents(input.friendRows, friendSelections);
  const friendConflicts = detectScheduleConflicts(friendEvents);
  const friendBlockOverlaps = detectBlockOverlaps(friendEvents, friendBlocks);
  const myConflictFree = myConflicts.length === 0 && myBlockOverlaps.length === 0;
  const friendConflictFree = friendConflicts.length === 0 && friendBlockOverlaps.length === 0;

  return {
    mySelections,
    friendSelections,
    shared,
    myConflicts,
    myBlockOverlaps,
    friendConflicts,
    friendBlockOverlaps,
    metrics: {
      sharedCount: shared.length,
      pairedCount: shared.filter((item) => item.paired).length,
      myChanges: shared.filter((item) => item.myChanged).length,
      friendChanges: shared.filter((item) => item.friendChanged).length,
      myConflictFree,
      friendConflictFree,
      bothConflictFree: myConflictFree && friendConflictFree,
      friendUnknownCommissions,
    },
  };
}

function buildCommissionEvents(
  rows: SchedulerRow[],
  selections: Record<string, string>,
): PlannerScheduleEvent[] {
  const events: PlannerScheduleEvent[] = [];
  for (const row of rows) {
    const commissionId = selections[row.courseId];
    if (!commissionId || !row.offering) continue;
    const commission = row.offering.commissions.find((item) => item.id === commissionId);
    if (!commission) continue;
    commission.meetings.forEach((meeting, index) => {
      events.push({
        ...meeting,
        id: `${row.courseId}:${commission.id}:${index}`,
        courseId: row.courseId,
        courseName: row.courseName,
        commissionId: commission.id,
        commissionName: commission.name,
        isReference: false,
        sourceYear: row.offering!.year,
        sourcePeriod: row.offering!.period,
      });
    });
  }
  return events;
}

/**
 * Comprueba si las materias indicadas tienen al menos una combinación de comisiones
 * sin cruces de horario ni traslados insuficientes entre sedes.
 * Las materias sin comisiones publicadas no restringen la búsqueda.
 */
export function hasConflictFreeSchedule(rows: SchedulerRow[]): boolean {
  const optionsByRow = rows
    .map((row) => {
      const commissions = row.offering?.commissions ?? [];
      if (commissions.length === 0) return null;
      const seen = new Set<string>();
      const meetingsList: CeitbaScheduleMeeting[][] = [];
      for (const commission of commissions) {
        const meetings = validSyncMeetings(
          Array.isArray(commission.meetings) ? commission.meetings : [],
        );
        const signature = meetings
          .map((meeting) =>
            [meeting.day, meeting.time_from, meeting.time_to, meeting.building, meeting.classroom].join("|"),
          )
          .sort()
          .join(";");
        if (seen.has(signature)) continue;
        seen.add(signature);
        meetingsList.push(meetings);
      }
      return { courseId: row.courseId, meetingsList };
    })
    .filter((row): row is { courseId: string; meetingsList: CeitbaScheduleMeeting[][] } => row !== null)
    .sort((left, right) =>
      left.meetingsList.length - right.meetingsList.length ||
      left.courseId.localeCompare(right.courseId),
    );

  const chosen: CeitbaScheduleMeeting[][] = [];

  const search = (index: number): boolean => {
    if (index === optionsByRow.length) return true;
    for (const meetings of optionsByRow[index].meetingsList) {
      let compatible = true;
      for (const previous of chosen) {
        if (pairPenalty(meetings, previous) > 0) {
          compatible = false;
          break;
        }
      }
      if (!compatible) continue;
      chosen.push(meetings);
      if (search(index + 1)) return true;
      chosen.pop();
    }
    return false;
  };

  return search(0);
}

export interface OptionIssue {
  block: boolean;
  overlapsWith: string[];
  commuteWith: string[];
}

/** Evalúa una comisión contra los bloqueos y las comisiones ya elegidas de otras materias. */
export function commissionOptionIssues(
  commission: ScheduleCommission,
  otherEvents: PlannerScheduleEvent[],
  blocks: ScheduleBlock[],
): OptionIssue {
  const meetings = validSyncMeetings(commission.meetings);
  const issue: OptionIssue = {
    block: blockOverlapsBetween(meetings, blocks) > 0,
    overlapsWith: [],
    commuteWith: [],
  };
  for (const event of otherEvents) {
    if (!isValidScheduleMeeting(event) || isAsynchronousMeeting(event)) continue;
    for (const meeting of meetings) {
      if (meeting.day !== event.day) continue;
      const start = timeToMinutes(meeting.time_from);
      const end = timeToMinutes(meeting.time_to);
      const otherStart = timeToMinutes(event.time_from);
      const otherEnd = timeToMinutes(event.time_to);
      if (Math.max(start, otherStart) < Math.min(end, otherEnd)) {
        if (!issue.overlapsWith.includes(event.courseName)) issue.overlapsWith.push(event.courseName);
        continue;
      }
      const required = campusTravelMinutes(meeting.building, event.building);
      if (required <= 0) continue;
      const gap = end <= otherStart ? otherStart - end : start - otherEnd;
      if (gap < required && !issue.commuteWith.includes(event.courseName)) {
        issue.commuteWith.push(event.courseName);
      }
    }
  }
  return issue;
}

/** Anota cada comisión de cada materia según su compatibilidad con bloqueos y el resto de la selección. */
export function annotateCommissionOptions(
  rows: SchedulerRow[],
  blocks: ScheduleBlock[],
  selections: Record<string, string>,
  suggested: Record<string, string>,
): Record<string, Record<string, CommissionOptionAnnotation>> {
  const validBlocks = blocks.filter((block) => DAY_INDEX.has(block.day));
  const result: Record<string, Record<string, CommissionOptionAnnotation>> = {};
  for (const row of rows) {
    const annotations: Record<string, CommissionOptionAnnotation> = {};
    const commissions = row.offering?.commissions ?? [];
    if (commissions.length === 0) {
      result[row.courseId] = annotations;
      continue;
    }
    const otherSelections: Record<string, string> = {};
    for (const [courseId, commissionId] of Object.entries(selections)) {
      if (courseId !== row.courseId) otherSelections[courseId] = commissionId;
    }
    const otherEvents = buildCommissionEvents(rows, otherSelections);
    for (const commission of commissions) {
      const issue = commissionOptionIssues(commission, otherEvents, validBlocks);
      const conflictFree = !issue.block && issue.overlapsWith.length === 0 && issue.commuteWith.length === 0;
      annotations[commission.id] = {
        recommended: suggested[row.courseId] === commission.id,
        block: issue.block,
        overlapsWith: issue.overlapsWith,
        commuteWith: issue.commuteWith,
        noSeats: commission.availableSeats === 0,
        conflictFree,
      };
    }
    result[row.courseId] = annotations;
  }
  return result;
}

/** Ordena las opciones mostrando primero la sugerida y luego las que no generan cruces. */
export function sortCommissionsForDisplay(
  commissions: ScheduleCommission[],
  annotations: Record<string, CommissionOptionAnnotation> | undefined,
): ScheduleCommission[] {
  if (!annotations) return commissions;
  const rank = (commission: ScheduleCommission): number => {
    const annotation = annotations[commission.id];
    if (!annotation) return 2;
    if (annotation.recommended) return 0;
    return annotation.conflictFree ? 1 : 2;
  };
  return [...commissions].sort((left, right) => rank(left) - rank(right));
}
