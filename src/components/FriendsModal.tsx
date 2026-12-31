"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Copy,
  Share2,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from "lucide-react";

import { Modal } from "@/components/Modal";
import { usePlanner, type PlannerScheduleRow } from "@/components/PlannerProvider";
import {
  buildFriendRows,
  buildShareProfile,
  decodeFriendCode,
  defaultFriendsStorage,
  encodeFriendCode,
  findSharedCoursesByTerm,
  FRIENDS_STORAGE_KEY,
  MAX_FRIEND_CODE_LENGTH,
  MAX_NAME_LENGTH,
  parseFriendsStorage,
  removeFriend,
  serializeFriendsStorage,
  upsertFriend,
  type FriendProfile,
  type FriendsStorage,
} from "@/lib/friendCoordination";
import { suggestJointCommissions, type JointScheduleSuggestion } from "@/lib/commissionScheduler";
import { formatCommission } from "@/lib/scheduleUtils";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400";
const SECTION = "rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-400 dark:focus:ring-blue-950";
const SECONDARY_BUTTON = `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white ${FOCUS}`;
const PRIMARY_BUTTON = `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-slate-700 dark:disabled:text-slate-400 ${FOCUS}`;

const EMPTY_COURSES: Record<string, string> = {};
const EMPTY_FRIEND_TERMS: Record<string, Record<string, string>> = {};

function readStorage(): FriendsStorage {
  try {
    return parseFriendsStorage(window.localStorage.getItem(FRIENDS_STORAGE_KEY));
  } catch {
    return defaultFriendsStorage();
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function friendDisplayName(friend: FriendProfile): string {
  return friend.name.trim() || "Amigo/a";
}

function commissionName(
  rows: PlannerScheduleRow[],
  friendRows: ReturnType<typeof buildFriendRows>,
  courseId: string,
  commissionId: string | null,
): string | null {
  if (!commissionId) return null;
  const mine = rows.find((row) => row.course.id === courseId)?.offering?.commissions
    .find((commission) => commission.id === commissionId);
  const theirs = friendRows.find((row) => row.courseId === courseId)?.offering?.commissions
    .find((commission) => commission.id === commissionId);
  const commission = mine ?? theirs;
  if (commission) return `Comisión ${commission.name}`;
  const fallback = commissionId.split("|")[0];
  return fallback ? `Comisión ${fallback}` : "Comisión";
}

interface FriendsPanelProps {
  onClose: () => void;
  onApplied: (message: string) => void;
}

function FriendsPanel({ onClose, onApplied }: FriendsPanelProps) {
  const {
    activeSlot, activeSlotId, slots, plan, blocks, offerings, courseMap,
    activeScheduleRows, activeBlocks, activeAutoEnabled, commissionSelections, pinnedCommissions,
    selectSlot, applyCoordinatedCommissions,
  } = usePlanner();
  const [storage, setStorage] = useState<FriendsStorage>(readStorage);
  const [selectedFriendId, setSelectedFriendId] = useState<string>(() => storage.friends[0]?.id ?? "");
  const [friendCodeInput, setFriendCodeInput] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [codeFeedback, setCodeFeedback] = useState<string | null>(null);
  const [suggestionFeedback, setSuggestionFeedback] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const [suggestionCopied, setSuggestionCopied] = useState(false);
  const shareCodeRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!codeCopied) return;
    const timeout = window.setTimeout(() => setCodeCopied(false), 3500);
    return () => window.clearTimeout(timeout);
  }, [codeCopied]);

  useEffect(() => {
    if (!suggestionCopied) return;
    const timeout = window.setTimeout(() => setSuggestionCopied(false), 3500);
    return () => window.clearTimeout(timeout);
  }, [suggestionCopied]);

  const persist = (next: FriendsStorage) => {
    setStorage(next);
    try {
      window.localStorage.setItem(FRIENDS_STORAGE_KEY, serializeFriendsStorage(next));
      setStorageError(null);
    } catch {
      setStorageError("No pudimos guardar los amigos en este navegador. Conservá el código para volver a cargarlo.");
    }
  };

  const friend = storage.friends.find((item) => item.id === selectedFriendId) ?? storage.friends[0] ?? null;
  const friendName = friend ? friendDisplayName(friend) : "";
  const friendTerms = friend?.terms ?? EMPTY_FRIEND_TERMS;

  const shareCode = useMemo(() => {
    if (!activeSlot) return "";
    const profile = buildShareProfile({
      ownerName: storage.ownerName,
      activeSlotId,
      slots,
      plan,
      commissions: commissionSelections,
      blocks,
    });
    return encodeFriendCode(profile);
  }, [activeSlot, activeSlotId, blocks, commissionSelections, plan, slots, storage.ownerName]);

  const sharedByTerm = useMemo(
    () => (friend ? findSharedCoursesByTerm(plan, { terms: friendTerms }) : []),
    [friend, friendTerms, plan],
  );
  const activeShared = useMemo(
    () => sharedByTerm.find((entry) => entry.slotId === activeSlotId)?.courseIds ?? [],
    [activeSlotId, sharedByTerm],
  );
  const otherSharedTerms = sharedByTerm.filter((entry) => entry.slotId !== activeSlotId);
  const currentSelections = commissionSelections[activeSlotId] ?? EMPTY_COURSES;
  const friendTerm = friendTerms[activeSlotId] ?? EMPTY_COURSES;

  const friendRows = useMemo(() => {
    if (!activeSlot || !friend) return [];
    return buildFriendRows(friendTerm, activeSlot, offerings, courseMap);
  }, [activeSlot, courseMap, friend, friendTerm, offerings]);

  const suggestion = useMemo<JointScheduleSuggestion | null>(() => {
    if (!activeSlot || !friend || activeShared.length === 0) return null;
    const myPinned: Record<string, string> = {};
    for (const courseId of pinnedCommissions) {
      const selected = currentSelections[courseId];
      if (selected) myPinned[courseId] = selected;
    }
    const friendCurrent: Record<string, string> = {};
    for (const [courseId, commissionId] of Object.entries(friendTerm)) {
      if (commissionId) friendCurrent[courseId] = commissionId;
    }
    return suggestJointCommissions({
      myRows: activeScheduleRows.map(({ course, offering }) => ({
        courseId: course.id,
        courseName: course.nombre,
        offering,
      })),
      myBlocks: activeBlocks,
      myCurrent: currentSelections,
      myPinned,
      myAuto: activeAutoEnabled,
      friendRows,
      friendBlocks: friend.blocks[activeSlotId] ?? [],
      friendCurrent,
      sharedCourseIds: activeShared,
    });
  }, [
    activeAutoEnabled, activeBlocks, activeScheduleRows, activeShared, activeSlot, activeSlotId,
    currentSelections, friend, friendRows, friendTerm, pinnedCommissions,
  ]);

  if (!activeSlot) return null;

  const handleOwnerName = (value: string) => {
    persist({ ...storage, ownerName: value.slice(0, MAX_NAME_LENGTH) });
  };

  const handleCopyCode = async () => {
    if (!shareCode) return;
    const copied = await copyToClipboard(shareCode);
    if (copied) {
      setCodeCopied(true);
      setCodeFeedback("Código copiado. Pasáselo a tu amigo/a para que lo pegue acá.");
    } else {
      setCodeCopied(false);
      setCodeFeedback("No pudimos copiarlo automáticamente. Abrí “Ver código”, seleccionalo y copialo.");
    }
  };

  const handleImport = () => {
    const result = decodeFriendCode(friendCodeInput);
    if (!result.ok) {
      setImportError(result.error);
      setFeedback(null);
      return;
    }
    const upserted = upsertFriend(storage, result.profile);
    if (!upserted.ok) {
      setImportError(upserted.error);
      setFeedback(null);
      return;
    }
    persist(upserted.storage);
    setSelectedFriendId(upserted.friend.id);
    setFriendCodeInput("");
    setImportError(null);
    setSuggestionFeedback(null);
    setSuggestionCopied(false);
    setFeedback(
      upserted.updated
        ? `Actualizamos el horario de ${friendDisplayName(upserted.friend)}.`
        : `Agregamos a ${friendDisplayName(upserted.friend)}.`,
    );
  };

  const handleRemoveFriend = (friendId: string) => {
    const next = removeFriend(storage, friendId);
    persist(next);
    if (friendId === selectedFriendId || !next.friends.some((item) => item.id === selectedFriendId)) {
      setSelectedFriendId(next.friends[0]?.id ?? "");
    }
    setSuggestionFeedback(null);
    setSuggestionCopied(false);
    setFeedback("Quitamos a ese amigo/a de la lista guardada.");
  };

  const handleApply = () => {
    if (!suggestion || !friend) return;
    const paired = suggestion.shared.filter(
      (item): item is typeof item & { suggestedCommissionId: string } =>
        item.paired && item.suggestedCommissionId !== null,
    );
    if (paired.length === 0) return;
    const pinCourseIds = paired.map((item) => item.courseId);
    const applied = applyCoordinatedCommissions(suggestion.mySelections, pinCourseIds);
    const count = pinCourseIds.length;
    const message = applied.changed === 0
      ? `Las comisiones con ${friendDisplayName(friend)} ya estaban aplicadas; las fijamos para que el ajuste automático no las cambie.`
      : `Aplicamos y fijamos ${count} ${count === 1 ? "comisión coordinada" : "comisiones coordinadas"} con ${friendDisplayName(friend)}.`;
    onApplied(message);
  };

  const handleCopySuggestion = async () => {
    if (!suggestion || !friend) return;
    const paired = suggestion.shared.filter((item) => item.paired && item.suggestedCommissionId);
    if (paired.length === 0) return;
    const lines = [`Hola ${friendDisplayName(friend)}, coordinemos ${activeSlot.label}:`];
    for (const item of paired) {
      const course = courseMap.get(item.courseId);
      const offered = activeScheduleRows.find((row) => row.course.id === item.courseId)?.offering;
      const commission = offered?.commissions.find((entry) => entry.id === item.suggestedCommissionId);
      const name = course?.nombre ?? item.courseId;
      const detail = commission ? formatCommission(commission) : (item.suggestedCommissionId ?? "");
      const suffix = item.friendChanged
        ? ` (para vos cambia desde ${commissionName(activeScheduleRows, friendRows, item.courseId, item.friendCurrent) ?? "otra comisión"})`
        : "";
      lines.push(`• ${item.courseId} ${name}: ${detail}${suffix}`);
    }
    const copied = await copyToClipboard(lines.join("\n"));
    if (copied) {
      setSuggestionCopied(true);
      setSuggestionFeedback("Sugerencia copiada para mandarle a tu amigo/a.");
    } else {
      setSuggestionCopied(false);
      setSuggestionFeedback("No pudimos copiar la sugerencia. Revisá los permisos del portapapeles.");
    }
  };

  const myIssueCount = suggestion
    ? suggestion.myConflicts.length + suggestion.myBlockOverlaps.length
    : 0;
  const friendIssueCount = suggestion
    ? suggestion.friendConflicts.length + suggestion.friendBlockOverlaps.length
    : 0;
  const myIssueCourses = suggestion
    ? [...new Set([
      ...suggestion.myConflicts.flatMap((conflict) => conflict.courseIds),
      ...suggestion.myBlockOverlaps.map((overlap) => overlap.courseId),
    ])].map((courseId) => courseMap.get(courseId)?.nombre ?? courseId)
    : [];
  const friendIssueCourses = suggestion
    ? [...new Set([
      ...suggestion.friendConflicts.flatMap((conflict) => conflict.courseIds),
      ...suggestion.friendBlockOverlaps.map((overlap) => overlap.courseId),
    ])].map((courseId) => courseMap.get(courseId)?.nombre ?? courseId)
    : [];

  return (
    <div className="flex max-h-[88dvh] flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-800">
        <div className="min-w-0">
          <h2 id="friends-modal-title" className="text-xl font-bold tracking-tight">Coordinar con amigos</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
            Compartan sus planes para ver en qué comisiones les conviene cursar juntos en {activeSlot.label}.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar coordinación con amigos"
          className={`grid size-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${FOCUS}`}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        {feedback ? (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100">
            {feedback}
          </p>
        ) : null}
        {storageError ? (
          <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
            {storageError}
          </p>
        ) : null}

        <section className={SECTION} aria-labelledby="friends-share-title">
          <div className="flex items-start gap-2">
            <Share2 className="mt-0.5 size-4 shrink-0 text-blue-700 dark:text-blue-300" aria-hidden="true" />
            <div className="min-w-0">
              <h3 id="friends-share-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">Compartí tu horario</h3>
              <p className="mt-0.5 text-[11px] leading-5 text-slate-500 dark:text-slate-400">
                El código incluye todas tus materias, comisiones elegidas y bloqueos. Se pega en la app de tu amigo/a; no se envía a ningún servidor.
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="min-w-0 flex-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Tu nombre
              <input
                type="text"
                value={storage.ownerName}
                onChange={(event) => handleOwnerName(event.target.value)}
                maxLength={MAX_NAME_LENGTH}
                placeholder="Ej.: Juan"
                autoComplete="off"
                className={`mt-1 ${INPUT}`}
              />
            </label>
            <button type="button" onClick={handleCopyCode} className={PRIMARY_BUTTON}>
              {codeCopied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
              Copiar mi código
            </button>
          </div>
          {codeFeedback ? (
            <p role="status" className="mt-2 text-[11px] leading-4 text-slate-600 dark:text-slate-400">{codeFeedback}</p>
          ) : null}
          <details className="mt-3 rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950/60">
            <summary className={`cursor-pointer select-none px-3 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 ${FOCUS}`}>
              Ver código para copiar a mano
            </summary>
            <div className="border-t border-slate-200 p-3 dark:border-slate-700">
              <textarea
                ref={shareCodeRef}
                readOnly
                value={shareCode}
                rows={3}
                aria-label="Código de tu horario para compartir"
                onFocus={(event) => event.currentTarget.select()}
                className="w-full resize-none break-all rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[10px] leading-4 text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
              <p className="mt-1 text-[10px] leading-4 text-slate-500 dark:text-slate-400">
                Pasale este código completo a tu amigo/a. Tu nombre y tus datos quedan sólo en esta app.
              </p>
            </div>
          </details>
        </section>

        <section className={SECTION} aria-labelledby="friends-add-title">
          <div className="flex items-start gap-2">
            <UserPlus className="mt-0.5 size-4 shrink-0 text-blue-700 dark:text-blue-300" aria-hidden="true" />
            <div className="min-w-0">
              <h3 id="friends-add-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">Agregá a un amigo/a</h3>
              <p className="mt-0.5 text-[11px] leading-5 text-slate-500 dark:text-slate-400">
                Pegá el código que te compartió. Podés actualizarlo pegando uno nuevo con el mismo nombre.
              </p>
            </div>
          </div>
          <label htmlFor="friend-code-input" className="mt-3 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Código de tu amigo/a
          </label>
          <textarea
            id="friend-code-input"
            value={friendCodeInput}
            onChange={(event) => {
              setFriendCodeInput(event.target.value);
              if (importError) setImportError(null);
            }}
            maxLength={MAX_FRIEND_CODE_LENGTH}
            rows={2}
            placeholder="PM-AMIGO-1...."
            aria-invalid={importError ? true : undefined}
            aria-describedby={importError ? "friend-code-error" : undefined}
            className={`mt-1 resize-none break-all font-mono text-[10px] leading-4 ${INPUT}`}
          />
          {importError ? (
            <p id="friend-code-error" role="alert" className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-4 text-rose-700 dark:text-rose-300">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {importError}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleImport}
              disabled={!friendCodeInput.trim()}
              className={PRIMARY_BUTTON}
            >
              <UserPlus className="size-3.5" aria-hidden="true" /> Agregar amigo/a
            </button>
            <span className="text-[10px] leading-4 text-slate-500 dark:text-slate-400">Hasta 12 amigos guardados en este navegador.</span>
          </div>

          {storage.friends.length > 0 ? (
            <div className="mt-4">
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Amigos guardados</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {storage.friends.map((item) => {
                  const isSelected = friend?.id === item.id;
                  const sharedCount = findSharedCoursesByTerm(plan, { terms: item.terms })
                    .reduce((total, entry) => total + entry.courseIds.length, 0);
                  const displayName = friendDisplayName(item);
                  return (
                    <li key={item.id} className="flex min-w-0 items-center">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFriendId(item.id);
                          setSuggestionFeedback(null);
                          setSuggestionCopied(false);
                        }}
                        aria-pressed={isSelected}
                        className={`inline-flex min-h-9 min-w-0 items-center gap-2 rounded-l-full border py-1 pl-3 pr-2 text-xs font-semibold transition ${FOCUS} ${
                          isSelected
                            ? "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-100"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500"
                        }`}
                      >
                        <span className="max-w-[10rem] truncate">{displayName}</span>
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${isSelected ? "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}>
                          {sharedCount} en común
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveFriend(item.id)}
                        aria-label={`Quitar a ${displayName}`}
                        title={`Quitar a ${displayName}`}
                        className={`grid min-h-9 w-9 place-items-center rounded-r-full border border-l-0 border-slate-200 bg-white text-slate-500 transition hover:border-rose-300 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 ${FOCUS}`}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </section>

        {friend ? (
          <section className={SECTION} aria-labelledby="friends-compare-title">
            <div className="flex items-start gap-2">
              <UsersRound className="mt-0.5 size-4 shrink-0 text-blue-700 dark:text-blue-300" aria-hidden="true" />
              <div className="min-w-0">
                <h3 id="friends-compare-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Materias en común con {friendName}
                </h3>
                <p className="mt-0.5 text-[11px] leading-5 text-slate-500 dark:text-slate-400">
                  {activeSlot.label}
                  {friend.activeTerm && friend.activeTerm !== activeSlotId
                    ? ` · ${friendName} está viendo ${friend.activeTerm}`
                    : ""}
                </p>
              </div>
            </div>

            {activeShared.length === 0 || !suggestion ? (
              <div className="mt-3 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center dark:border-slate-600">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  No tienen materias en común en {activeSlot.label}.
                </p>
                <p className="mt-1 text-[11px] leading-5 text-slate-500 dark:text-slate-400">
                  Agregá en tu plan las materias que quieran cursar juntos o revisá otro cuatrimestre.
                </p>
              </div>
            ) : (
              <>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-900 dark:text-blue-100">
                    {suggestion.metrics.pairedCount} de {suggestion.metrics.sharedCount} en la misma comisión
                  </span>
                  {suggestion.metrics.bothConflictFree ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                      <Check className="size-3" aria-hidden="true" /> Sin cruces ni bloqueos para ambos
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      <CircleAlert className="size-3" aria-hidden="true" /> Revisá los cruces antes de aplicar
                    </span>
                  )}
                  {suggestion.metrics.friendUnknownCommissions > 0 ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      {suggestion.metrics.friendUnknownCommissions} comisión(es) de {friendName} no están en la oferta actual
                    </span>
                  ) : null}
                </div>

                {myIssueCount > 0 ? (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
                    En tu horario quedan {myIssueCount} {myIssueCount === 1 ? "cruce o bloqueo" : "cruces o bloqueos"}
                    {myIssueCourses.length > 0 ? ` (${myIssueCourses.join(", ")})` : ""}. Puede pasar por una comisión fijada o porque no hay una opción mejor.
                  </p>
                ) : null}
                {friendIssueCount > 0 ? (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
                    En el horario de {friendName} quedan {friendIssueCount} {friendIssueCount === 1 ? "cruce o bloqueo" : "cruces o bloqueos"}
                    {friendIssueCourses.length > 0 ? ` (${friendIssueCourses.join(", ")})` : ""}.
                  </p>
                ) : null}

                <ul className="mt-3 space-y-2">
                  {suggestion.shared.map((item) => {
                    const course = courseMap.get(item.courseId);
                    const row = activeScheduleRows.find((entry) => entry.course.id === item.courseId);
                    const offered = row?.offering
                      ?? friendRows.find((entry) => entry.courseId === item.courseId)?.offering;
                    const suggestedCommission = offered?.commissions.find(
                      (commission) => commission.id === item.suggestedCommissionId,
                    );
                    const myCurrentName = commissionName(activeScheduleRows, friendRows, item.courseId, item.myCurrent);
                    const friendCurrentName = commissionName(activeScheduleRows, friendRows, item.courseId, item.friendCurrent);
                    return (
                      <li
                        key={item.courseId}
                        data-testid={`friend-shared-${item.courseId}`}
                        className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-950/50"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">{item.courseId}</span>
                            <p className="text-xs font-semibold leading-snug text-slate-900 dark:text-slate-100">
                              {course?.nombre ?? item.courseId}
                            </p>
                          </div>
                          {item.paired ? (
                            <div className="flex flex-wrap gap-1">
                              {!item.myChanged && !item.friendChanged ? (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                                  Ya coinciden
                                </span>
                              ) : null}
                              {item.myChanged ? (
                                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-900 dark:text-blue-100">
                                  Cambia para vos
                                </span>
                              ) : null}
                              {item.friendChanged ? (
                                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-900 dark:text-blue-100">
                                  Cambia para {friendName}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                              Sin comisión en común
                            </span>
                          )}
                        </div>
                        {item.paired && item.suggestedCommissionId ? (
                          <>
                            <p className="mt-2 text-[11px] font-semibold leading-5 text-slate-800 dark:text-slate-100">
                              Comisión {suggestedCommission?.name ?? item.suggestedCommissionId.split("|")[0]}
                              {suggestedCommission ? (
                                <span className="font-normal text-slate-600 dark:text-slate-300">
                                  {" "}· {formatCommission(suggestedCommission)}
                                </span>
                              ) : null}
                            </p>
                            {item.myChanged ? (
                              <p className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                                Vos: {myCurrentName ?? "sin comisión elegida"} <ArrowRight className="mx-0.5 inline size-3 align-[-1px]" aria-hidden="true" /> Comisión {suggestedCommission?.name ?? "sugerida"}
                              </p>
                            ) : null}
                            {item.friendChanged ? (
                              <p className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                                {friendName}: {friendCurrentName ?? "sin comisión elegida"} <ArrowRight className="mx-0.5 inline size-3 align-[-1px]" aria-hidden="true" /> Comisión {suggestedCommission?.name ?? "sugerida"}
                              </p>
                            ) : null}
                            {!item.myChanged && !item.friendChanged ? (
                              <p className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                                Ambos ya eligieron esta comisión.
                              </p>
                            ) : null}
                          </>
                        ) : (
                          <p className="mt-2 text-[11px] leading-5 text-slate-600 dark:text-slate-300">
                            {item.reason === "pinned-unavailable"
                              ? "Tenés una comisión fijada que tu amigo/a no tiene disponible. Desfijala para probar otra."
                              : "No encontramos una comisión publicada que esté disponible para los dos. Prueben con otra materia o revisen si la oferta cambió."}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApply}
                    disabled={suggestion.metrics.pairedCount === 0}
                    className={PRIMARY_BUTTON}
                  >
                    <Check className="size-3.5" aria-hidden="true" /> Aplicar y fijar comisiones
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySuggestion}
                    disabled={suggestion.metrics.pairedCount === 0}
                    className={SECONDARY_BUTTON}
                  >
                    {suggestionCopied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                    Copiar sugerencia
                  </button>
                </div>
                {suggestionFeedback ? (
                  <p role="status" className="mt-2 text-[11px] leading-4 text-slate-600 dark:text-slate-400">{suggestionFeedback}</p>
                ) : null}
                <p className="mt-2 text-[10px] leading-4 text-slate-500 dark:text-slate-400">
                  Al aplicar, tus comisiones coordinadas quedan fijadas para que el ajuste automático no las cambie.
                  {activeAutoEnabled ? " Tus otras materias se reacomodan solas si hace falta." : " El ajuste automático está pausado, así que el resto de tus comisiones no se toca."}
                </p>
              </>
            )}

            {otherSharedTerms.length > 0 ? (
              <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-700">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">También tienen materias en común en:</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {otherSharedTerms.map((entry) => {
                    const slot = slots.find((item) => item.id === entry.slotId);
                    const count = entry.courseIds.length;
                    return (
                      <button
                        key={entry.slotId}
                        type="button"
                        disabled={!slot}
                        onClick={() => {
                          if (!slot) return;
                          selectSlot(entry.slotId);
                          setSuggestionFeedback(null);
                          setSuggestionCopied(false);
                        }}
                        className={SECONDARY_BUTTON}
                      >
                        {slot?.label ?? entry.slotId}
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-center text-[11px] leading-5 text-slate-500 dark:border-slate-600 dark:text-slate-400">
            Cuando agregues el código de un amigo/a, acá vas a ver las materias que tienen en común y la mejor comisión para cursar juntos.
          </p>
        )}
      </div>
    </div>
  );
}

/** Botón y modal para coordinar comisiones con amigos mediante códigos copiables. */
export function FriendsCoordinator() {
  const { activeSlot, activeCourses } = usePlanner();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  if (!activeSlot || activeCourses.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => {
          setFeedback(null);
          setOpen(true);
        }}
        title="Compartí tu horario con amigos y busquen juntos la mejor comisión para las materias en común."
        className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white ${FOCUS}`}
      >
        <UsersRound className="size-3.5" aria-hidden="true" /> Coordinar con amigos
      </button>
      {feedback ? (
        <span role="status" className="text-[11px] leading-4 text-slate-600 dark:text-slate-400">{feedback}</span>
      ) : null}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        labelledBy="friends-modal-title"
        className="m-auto w-[calc(100%-2rem)] max-w-3xl rounded-3xl p-0"
      >
        <FriendsPanel
          onClose={() => setOpen(false)}
          onApplied={(message) => {
            setOpen(false);
            setFeedback(message);
          }}
        />
      </Modal>
    </div>
  );
}
