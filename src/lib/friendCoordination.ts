import type { SchedulerRow } from "@/lib/commissionScheduler";
import { isValidPlannerBlock, isPlannerSlotId } from "@/lib/plannerUtils";
import type { PlannerSlot } from "@/lib/plannerUtils";
import { findOffering, findReferenceOffering } from "@/lib/scheduleUtils";
import type { ScheduleBlock, ScheduleOffering } from "@/types/schedule";

export const FRIENDS_STORAGE_KEY = "tablero-materias:amigos:v1";
export const FRIEND_CODE_PREFIX = "PM-AMIGO-1.";
export const MAX_FRIEND_CODE_LENGTH = 80_000;
export const MAX_FRIENDS = 12;
export const MAX_NAME_LENGTH = 30;

const MAX_TERMS = 40;
const MAX_COURSES_PER_TERM = 80;
const MAX_TOTAL_COURSES = 400;
const MAX_BLOCKS_PER_TERM = 100;
const MAX_TOTAL_BLOCKS = 400;
const MAX_COMMISSION_ID_LENGTH = 700;
const COURSE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export interface FriendProfile {
  name: string;
  activeTerm?: string;
  /** cuatrimestre → materia → comisión elegida ("" si todavía no eligió). */
  terms: Record<string, Record<string, string>>;
  blocks: Record<string, ScheduleBlock[]>;
}

export interface SavedFriend extends FriendProfile {
  id: string;
  addedAt: number;
}

export interface FriendsStorage {
  version: 1;
  ownerName: string;
  friends: SavedFriend[];
}

export type FriendCodeResult =
  | { ok: true; profile: FriendProfile }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCommissionValue(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_COMMISSION_ID_LENGTH &&
    !CONTROL_CHARACTERS.test(value)
  );
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function readTermMap(
  value: unknown,
  validCourseIds?: Set<string>,
): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_COURSES_PER_TERM) return null;
  const map: Record<string, string> = {};
  for (const [courseId, commissionId] of entries) {
    if (!COURSE_ID_PATTERN.test(courseId) || !isCommissionValue(commissionId)) return null;
    if (validCourseIds && !validCourseIds.has(courseId)) return null;
    map[courseId] = commissionId;
  }
  return map;
}

function readTerms(
  value: unknown,
  validCourseIds?: Set<string>,
): Record<string, Record<string, string>> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_TERMS) return null;
  const terms: Record<string, Record<string, string>> = {};
  let totalCourses = 0;
  for (const [slotId, termValue] of entries) {
    if (!isPlannerSlotId(slotId)) return null;
    const term = readTermMap(termValue, validCourseIds);
    if (!term) return null;
    totalCourses += Object.keys(term).length;
    if (totalCourses > MAX_TOTAL_COURSES) return null;
    terms[slotId] = term;
  }
  return terms;
}

function readStoredBlocks(value: unknown): Record<string, ScheduleBlock[]> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_TERMS) return null;
  const blocks: Record<string, ScheduleBlock[]> = {};
  let totalBlocks = 0;
  for (const [slotId, list] of entries) {
    if (!isPlannerSlotId(slotId) || !Array.isArray(list) || list.length > MAX_BLOCKS_PER_TERM) {
      return null;
    }
    totalBlocks += list.length;
    if (totalBlocks > MAX_TOTAL_BLOCKS) return null;
    const seen = new Set<string>();
    const rows: ScheduleBlock[] = [];
    for (const item of list) {
      if (!isValidPlannerBlock(item) || seen.has(item.id)) return null;
      seen.add(item.id);
      rows.push({
        id: item.id,
        day: item.day,
        from: item.from,
        to: item.to,
        label: item.label.trim().slice(0, 40),
      });
    }
    if (rows.length > 0) blocks[slotId] = rows;
  }
  return blocks;
}

function readCompactBlocks(value: unknown): Record<string, ScheduleBlock[]> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_TERMS) return null;
  const blocks: Record<string, ScheduleBlock[]> = {};
  let totalBlocks = 0;
  for (const [slotId, list] of entries) {
    if (!isPlannerSlotId(slotId) || !Array.isArray(list) || list.length > MAX_BLOCKS_PER_TERM) {
      return null;
    }
    totalBlocks += list.length;
    if (totalBlocks > MAX_TOTAL_BLOCKS) return null;
    const rows: ScheduleBlock[] = [];
    for (let index = 0; index < list.length; index += 1) {
      const item: unknown = list[index];
      if (
        !Array.isArray(item) ||
        item.length !== 4 ||
        item.some((part) => typeof part !== "string")
      ) {
        return null;
      }
      const [day, from, to, label] = item as [string, string, string, string];
      const id = `amigo-${slotId}-${index}`;
      const candidate = { id, day, from, to, label };
      if (!isValidPlannerBlock(candidate)) return null;
      rows.push({ id, day, from, to, label: label.trim().slice(0, 40) });
    }
    if (rows.length > 0) blocks[slotId] = rows;
  }
  return blocks;
}

function compactBlocks(
  blocks: Record<string, ScheduleBlock[]>,
): Record<string, Array<[string, string, string, string]>> {
  const result: Record<string, Array<[string, string, string, string]>> = {};
  for (const slotId of Object.keys(blocks).sort()) {
    const list = blocks[slotId];
    if (!Array.isArray(list) || list.length === 0) continue;
    result[slotId] = list.map(({ day, from, to, label }) => [day, from, to, label ?? ""]);
  }
  return result;
}

/** Arma el perfil que se comparte con amigos a partir del planificador local. */
export function buildShareProfile(source: {
  ownerName: string;
  activeSlotId: string;
  slots: Array<Pick<PlannerSlot, "id">>;
  plan: Record<string, string[]>;
  commissions: Record<string, Record<string, string>>;
  blocks: Record<string, ScheduleBlock[]>;
}): FriendProfile {
  const slotIds = new Set([
    ...source.slots.map((slot) => slot.id),
    ...Object.keys(source.plan),
  ]);
  const terms: Record<string, Record<string, string>> = {};
  for (const slotId of [...slotIds].sort()) {
    const courseIds = source.plan[slotId] ?? [];
    if (courseIds.length === 0) continue;
    const term: Record<string, string> = {};
    for (const courseId of courseIds) {
      term[courseId] = source.commissions[slotId]?.[courseId] ?? "";
    }
    terms[slotId] = term;
  }
  const blocks: Record<string, ScheduleBlock[]> = {};
  for (const slotId of Object.keys(source.blocks).sort()) {
    const list = source.blocks[slotId] ?? [];
    if (list.length === 0) continue;
    blocks[slotId] = list.map((block) => ({ ...block }));
  }
  return {
    name: source.ownerName.trim().slice(0, MAX_NAME_LENGTH),
    activeTerm: source.activeSlotId,
    terms,
    blocks,
  };
}

/** Código copiable y corto: JSON en base64url, con prefijo de versión. */
export function encodeFriendCode(profile: FriendProfile): string {
  const terms: Record<string, Record<string, string>> = {};
  for (const slotId of Object.keys(profile.terms).sort()) {
    const term = profile.terms[slotId];
    if (!term) continue;
    const courseIds = Object.keys(term).sort();
    if (courseIds.length === 0) continue;
    terms[slotId] = Object.fromEntries(courseIds.map((courseId) => [courseId, term[courseId] ?? ""]));
  }
  const payload: Record<string, unknown> = { v: 1, t: terms };
  const name = profile.name.trim().slice(0, MAX_NAME_LENGTH);
  if (name) payload.n = name;
  if (profile.activeTerm) payload.a = profile.activeTerm;
  const blocks = compactBlocks(profile.blocks ?? {});
  if (Object.keys(blocks).length > 0) payload.b = blocks;
  const json = JSON.stringify(payload);
  return FRIEND_CODE_PREFIX + encodeBase64Url(new TextEncoder().encode(json));
}

function parseCodePayload(payload: unknown): FriendCodeResult {
  if (!isRecord(payload)) {
    return { ok: false, error: "El código no tiene el formato esperado." };
  }
  if (payload.v !== 1) {
    return { ok: false, error: "El código no es compatible con esta versión de la app." };
  }
  if (payload.n !== undefined && (typeof payload.n !== "string" || payload.n.length > 120)) {
    return { ok: false, error: "El nombre del código no es válido." };
  }
  let activeTerm: string | undefined;
  if (payload.a !== undefined) {
    if (typeof payload.a !== "string" || !isPlannerSlotId(payload.a)) {
      return { ok: false, error: "El cuatrimestre del código no es válido." };
    }
    activeTerm = payload.a;
  }
  const rawTerms = readTerms(payload.t);
  if (!rawTerms) return { ok: false, error: "Las materias o comisiones del código no son válidas." };
  const terms = Object.fromEntries(
    Object.entries(rawTerms).filter(([, term]) => Object.keys(term).length > 0),
  );
  if (Object.keys(terms).length === 0) {
    return { ok: false, error: "El código no incluye materias planificadas." };
  }
  let blocks: Record<string, ScheduleBlock[]> = {};
  if (payload.b !== undefined) {
    const parsed = readCompactBlocks(payload.b);
    if (!parsed) return { ok: false, error: "Los bloqueos del código no son válidos." };
    blocks = parsed;
  }
  return {
    ok: true,
    profile: {
      name: (payload.n ?? "").trim().slice(0, MAX_NAME_LENGTH),
      ...(activeTerm ? { activeTerm } : {}),
      terms,
      blocks,
    },
  };
}

export function decodeFriendCode(raw: string): FriendCodeResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Pegá el código que te compartió tu amigo/a." };
  }
  if (!trimmed.startsWith(FRIEND_CODE_PREFIX)) {
    return {
      ok: false,
      error: `El código no es válido: tiene que empezar con ${FRIEND_CODE_PREFIX}`,
    };
  }
  const encoded = trimmed.slice(FRIEND_CODE_PREFIX.length).replace(/\s+/g, "");
  if (encoded.length === 0) {
    return { ok: false, error: "El código está incompleto." };
  }
  if (trimmed.length > MAX_FRIEND_CODE_LENGTH) {
    return { ok: false, error: "El código es demasiado largo para ser un horario compartido." };
  }
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) {
    return { ok: false, error: "El código tiene caracteres inválidos. Pedile a tu amigo/a que lo copie de nuevo." };
  }
  let payload: unknown;
  try {
    const bytes = decodeBase64Url(encoded);
    payload = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return { ok: false, error: "No pudimos leer el código. Pedile a tu amigo/a que lo copie de nuevo." };
  }
  return parseCodePayload(payload);
}

/** Filas de horario del amigo para el cuatrimestre indicado, usando la oferta publicada. */
export function buildFriendRows(
  courses: Record<string, string>,
  slot: Pick<PlannerSlot, "year" | "period">,
  offerings: ScheduleOffering[],
  courseMap: Map<string, { nombre: string }>,
): SchedulerRow[] {
  return Object.keys(courses).map((courseId) => {
    const exactOffering = findOffering(offerings, courseId, slot.year, slot.period);
    const referenceOffering =
      !exactOffering?.commissions.length
        ? findReferenceOffering(offerings, courseId, slot.year, slot.period)
        : undefined;
    return {
      courseId,
      courseName: courseMap.get(courseId)?.nombre ?? courseId,
      offering: exactOffering?.commissions.length
        ? exactOffering
        : referenceOffering ?? exactOffering,
    };
  });
}

export function findSharedCoursesByTerm(
  plan: Record<string, string[]>,
  friend: Pick<FriendProfile, "terms">,
): Array<{ slotId: string; courseIds: string[] }> {
  return Object.keys(friend.terms)
    .sort()
    .map((slotId) => {
      const friendCourses = friend.terms[slotId] ?? {};
      const courseIds = (plan[slotId] ?? []).filter((courseId) =>
        Object.prototype.hasOwnProperty.call(friendCourses, courseId),
      );
      return { slotId, courseIds };
    })
    .filter((entry) => entry.courseIds.length > 0);
}

export function defaultFriendsStorage(): FriendsStorage {
  return { version: 1, ownerName: "", friends: [] };
}

function parseStoredProfile(value: unknown, validCourseIds?: Set<string>): FriendProfile | null {
  if (!isRecord(value) || typeof value.name !== "string" || value.name.length > 120) return null;
  let activeTerm: string | undefined;
  if (value.activeTerm !== undefined) {
    if (typeof value.activeTerm !== "string" || !isPlannerSlotId(value.activeTerm)) return null;
    activeTerm = value.activeTerm;
  }
  const terms = readTerms(value.terms, validCourseIds);
  if (!terms) return null;
  let blocks: Record<string, ScheduleBlock[]> = {};
  if (value.blocks !== undefined) {
    const parsed = readStoredBlocks(value.blocks);
    if (!parsed) return null;
    blocks = parsed;
  }
  return {
    name: value.name.trim().slice(0, MAX_NAME_LENGTH),
    ...(activeTerm ? { activeTerm } : {}),
    terms,
    blocks,
  };
}

function parseSavedFriend(value: unknown, validCourseIds?: Set<string>): SavedFriend | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0 || value.id.length > 64) return null;
  if (typeof value.addedAt !== "number" || !Number.isFinite(value.addedAt) || value.addedAt < 0) return null;
  const profile = parseStoredProfile(value, validCourseIds);
  if (!profile) return null;
  return { id: value.id, addedAt: value.addedAt, ...profile };
}

/** Lectura tolerante del almacenamiento local: descarta amigos inválidos sin romper el resto. */
export function normalizeFriendsStorage(value: unknown): FriendsStorage {
  if (!isRecord(value) || value.version !== 1) return defaultFriendsStorage();
  const ownerName = typeof value.ownerName === "string"
    ? value.ownerName.trim().slice(0, MAX_NAME_LENGTH)
    : "";
  const friends: SavedFriend[] = [];
  const seenIds = new Set<string>();
  if (Array.isArray(value.friends)) {
    for (const item of value.friends) {
      const friend = parseSavedFriend(item);
      if (!friend || seenIds.has(friend.id)) continue;
      seenIds.add(friend.id);
      friends.push(friend);
      if (friends.length >= MAX_FRIENDS) break;
    }
  }
  return { version: 1, ownerName, friends };
}

export function parseFriendsStorage(raw: string | null): FriendsStorage {
  if (!raw) return defaultFriendsStorage();
  try {
    return normalizeFriendsStorage(JSON.parse(raw) as unknown);
  } catch {
    return defaultFriendsStorage();
  }
}

export function serializeFriendsStorage(storage: FriendsStorage): string {
  return JSON.stringify(storage);
}

/** Validación estricta para incluir amigos en las copias de seguridad. */
export function validateFriendsStorageForBackup(
  value: unknown,
  validCourseIds: Set<string>,
): FriendsStorage {
  if (value === null) return defaultFriendsStorage();
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    typeof value.ownerName !== "string" ||
    value.ownerName.length > 120 ||
    !Array.isArray(value.friends) ||
    value.friends.length > MAX_FRIENDS
  ) {
    throw new Error("Los amigos guardados en el backup tienen un formato inválido.");
  }
  const friends: SavedFriend[] = [];
  const seenIds = new Set<string>();
  for (const item of value.friends) {
    const friend = parseSavedFriend(item, validCourseIds);
    if (!friend || seenIds.has(friend.id)) {
      throw new Error("Los amigos guardados en el backup contienen materias o datos inválidos.");
    }
    seenIds.add(friend.id);
    friends.push(friend);
  }
  return {
    version: 1,
    ownerName: value.ownerName.trim().slice(0, MAX_NAME_LENGTH),
    friends,
  };
}

export function upsertFriend(
  storage: FriendsStorage,
  profile: FriendProfile,
  options: { id?: string; now?: number } = {},
):
  | { ok: true; storage: FriendsStorage; friend: SavedFriend; updated: boolean }
  | { ok: false; error: string } {
  const name = profile.name.trim().slice(0, MAX_NAME_LENGTH);
  const normalizedName = name.toLocaleLowerCase("es");
  const existingIndex = normalizedName
    ? storage.friends.findIndex(
      (friend) => friend.name.trim().toLocaleLowerCase("es") === normalizedName,
    )
    : -1;
  const cleanProfile: FriendProfile = {
    name,
    ...(profile.activeTerm ? { activeTerm: profile.activeTerm } : {}),
    terms: profile.terms,
    blocks: profile.blocks ?? {},
  };
  if (existingIndex >= 0) {
    const existing = storage.friends[existingIndex];
    const friend: SavedFriend = { ...cleanProfile, id: existing.id, addedAt: existing.addedAt };
    const friends = [...storage.friends];
    friends[existingIndex] = friend;
    return { ok: true, storage: { ...storage, friends }, friend, updated: true };
  }
  if (storage.friends.length >= MAX_FRIENDS) {
    return {
      ok: false,
      error: `Podés guardar hasta ${MAX_FRIENDS} amigos. Quitá uno para agregar otro.`,
    };
  }
  const id = options.id ?? `friend-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const friend: SavedFriend = { ...cleanProfile, id, addedAt: options.now ?? Date.now() };
  return {
    ok: true,
    storage: { ...storage, friends: [...storage.friends, friend] },
    friend,
    updated: false,
  };
}

export function removeFriend(storage: FriendsStorage, friendId: string): FriendsStorage {
  return {
    ...storage,
    friends: storage.friends.filter((friend) => friend.id !== friendId),
  };
}
