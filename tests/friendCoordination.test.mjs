import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const {
  FRIEND_CODE_PREFIX,
  buildShareProfile,
  decodeFriendCode,
  encodeFriendCode,
  findSharedCoursesByTerm,
  parseFriendsStorage,
  removeFriend,
  upsertFriend,
  validateFriendsStorageForBackup,
} = loadTypeScript("src/lib/friendCoordination.ts");
const { suggestJointCommissions } = loadTypeScript("src/lib/commissionScheduler.ts");
const { normalizeScheduleData } = loadTypeScript("src/lib/scheduleUtils.ts");

const meeting = (day, from, to, building = "SDF", classroom = "101") => ({
  day, time_from: from, time_to: to, building, classroom,
});

const commission = (id, meetings, availableSeats = 3) => ({
  id, name: id, label: `Comisión ${id}`, meetings, applicants: null, availableSeats, source: "ceitba",
});

const offering = (courseId, commissions) => ({
  courseId, courseName: courseId, year: 2026, period: 2,
  courseStart: "2026-08-01", courseEnd: "2026-12-01", commissions,
});

const row = (courseOffering) => ({
  courseId: courseOffering.courseId,
  courseName: courseOffering.courseName,
  offering: courseOffering,
});

const block = (day, from, to, label = "Ocupado") => ({ id: `${day}-${from}`, day, from, to, label });

function base64Url(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

const PROFILE = {
  name: "Ana Ñandú",
  activeTerm: "2026-2",
  terms: {
    "2026-2": {
      "71.20": "A|TUESDAY|17:00:00|20:00:00|SDR|006R",
      "81.07": "",
    },
    "2027-1": { "81.06": "A|WEDNESDAY|08:00:00|11:00:00|SDR|008R" },
  },
  blocks: {
    "2026-2": [{ id: "b1", day: "TUESDAY", from: "17:00", to: "20:00", label: "Trabajo" }],
  },
};

test("el código de amigo conserva nombre, materias, comisiones y bloqueos", () => {
  const code = encodeFriendCode(PROFILE);
  assert.ok(code.startsWith(FRIEND_CODE_PREFIX));
  const decoded = decodeFriendCode(code);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.profile.name, "Ana Ñandú");
  assert.equal(decoded.profile.activeTerm, "2026-2");
  assert.deepEqual(decoded.profile.terms, PROFILE.terms);
  assert.deepEqual(
    decoded.profile.blocks["2026-2"].map(({ day, from, to, label }) => ({ day, from, to, label })),
    [{ day: "TUESDAY", from: "17:00", to: "20:00", label: "Trabajo" }],
  );

  const wrapped = `${code.slice(0, FRIEND_CODE_PREFIX.length + 12)}\n  ${code.slice(FRIEND_CODE_PREFIX.length + 12)}  `;
  assert.deepEqual(decodeFriendCode(wrapped), decoded);
});

test("el código de amigo rechaza formatos inválidos sin romper la app", () => {
  assert.equal(decodeFriendCode("").ok, false);
  assert.equal(decodeFriendCode("hola").ok, false);

  const wrongVersion = decodeFriendCode(`${FRIEND_CODE_PREFIX}${base64Url({ v: 2, t: { "2026-2": { "71.20": "A" } } })}`);
  assert.equal(wrongVersion.ok, false);
  assert.match(wrongVersion.error, /versión/);

  const empty = decodeFriendCode(`${FRIEND_CODE_PREFIX}${base64Url({ v: 1, t: { "2026-2": {} } })}`);
  assert.equal(empty.ok, false);
  assert.match(empty.error, /materias/);

  const badBlock = decodeFriendCode(`${FRIEND_CODE_PREFIX}${base64Url({
    v: 1,
    t: { "2026-2": { "71.20": "A" } },
    b: { "2026-2": [["MONDAY", "18:00", "09:00", "x"]] },
  })}`);
  assert.equal(badBlock.ok, false);
  assert.match(badBlock.error, /bloqueos/);

  const badTerm = decodeFriendCode(`${FRIEND_CODE_PREFIX}${base64Url({
    v: 1,
    t: { "2026-9": { "71.20": "A" } },
  })}`);
  assert.equal(badTerm.ok, false);

  const tooLong = decodeFriendCode(`${FRIEND_CODE_PREFIX}${"A".repeat(80_001)}`);
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.error, /largo/);

  assert.equal(decodeFriendCode(`${FRIEND_CODE_PREFIX}@@@`).ok, false);
});

test("los amigos se guardan, actualizan por nombre y se quitan", () => {
  const base = { version: 1, ownerName: "", friends: [] };
  const first = upsertFriend(base, PROFILE, { id: "f1", now: 100 });
  assert.equal(first.ok, true);
  assert.equal(first.updated, false);
  assert.equal(first.friend.id, "f1");
  assert.equal(first.storage.friends.length, 1);

  const updated = upsertFriend(first.storage, {
    ...PROFILE,
    terms: { "2027-1": { "81.06": "X" } },
  }, { id: "f2", now: 200 });
  assert.equal(updated.ok, true);
  assert.equal(updated.updated, true);
  assert.equal(updated.friend.id, "f1");
  assert.deepEqual(updated.storage.friends[0].terms, { "2027-1": { "81.06": "X" } });
  assert.equal(updated.storage.friends.length, 1);

  const second = upsertFriend(updated.storage, { ...PROFILE, name: "Beto" }, { id: "f2", now: 300 });
  assert.equal(second.ok, true);
  assert.equal(second.storage.friends.length, 2);
  assert.deepEqual(removeFriend(second.storage, "f1").friends.map((friend) => friend.name), ["Beto"]);

  const empty = parseFriendsStorage(null);
  assert.deepEqual(empty, { version: 1, ownerName: "", friends: [] });
  assert.deepEqual(parseFriendsStorage("no es json"), { version: 1, ownerName: "", friends: [] });
  assert.deepEqual(parseFriendsStorage(JSON.stringify({ version: 1, ownerName: "Yo", friends: [{ id: "x" }] })), {
    version: 1, ownerName: "Yo", friends: [],
  });
});

test("la validación del backup acepta amigos válidos y rechaza materias desconocidas", () => {
  const storage = {
    version: 1,
    ownerName: "Yo",
    friends: [{ ...PROFILE, id: "f1", addedAt: 100 }],
  };
  const valid = validateFriendsStorageForBackup(storage, new Set(["71.20", "81.07", "81.06"]));
  assert.equal(valid.friends.length, 1);
  assert.equal(valid.ownerName, "Yo");
  assert.throws(() => validateFriendsStorageForBackup(storage, new Set(["71.20"])));
  assert.throws(() => validateFriendsStorageForBackup({ ...storage, version: 2 }, new Set(["71.20", "81.07", "81.06"])));
});

test("arma el perfil compartido y encuentra materias en común por cuatrimestre", () => {
  const profile = buildShareProfile({
    ownerName: "  Yo  ",
    activeSlotId: "2026-2",
    slots: [{ id: "2026-2" }, { id: "2027-1" }],
    plan: { "2026-2": ["71.20", "81.07"], "2027-1": ["81.06"], "2027-2": [] },
    commissions: { "2026-2": { "71.20": "A" } },
    blocks: { "2026-2": PROFILE.blocks["2026-2"], "2027-1": [] },
  });
  assert.equal(profile.name, "Yo");
  assert.equal(profile.activeTerm, "2026-2");
  assert.deepEqual(profile.terms, {
    "2026-2": { "71.20": "A", "81.07": "" },
    "2027-1": { "81.06": "" },
  });
  assert.deepEqual(profile.blocks, { "2026-2": PROFILE.blocks["2026-2"] });
  assert.deepEqual(findSharedCoursesByTerm({
    "2026-2": ["71.20", "81.07"],
    "2027-1": ["81.06"],
  }, { terms: { "2026-2": { "81.07": "", "99.99": "" }, "2027-1": { "81.06": "X" } } }), [
    { slotId: "2026-2", courseIds: ["81.07"] },
    { slotId: "2027-1", courseIds: ["81.06"] },
  ]);
});

test("coordina una materia compartida en la comisión libre para ambos horarios", () => {
  const shared = offering("S", [
    commission("A", [meeting("MONDAY", "08:00", "10:00")]),
    commission("B", [meeting("TUESDAY", "08:00", "10:00")]),
    commission("C", [meeting("WEDNESDAY", "08:00", "10:00")]),
  ]);
  const myOther = offering("M", [commission("A", [meeting("MONDAY", "08:00", "12:00")])]);
  const friendOther = offering("F", [commission("A", [meeting("WEDNESDAY", "08:00", "12:00")])]);
  const result = suggestJointCommissions({
    myRows: [row(shared), row(myOther)],
    myCurrent: { S: "A", M: "A" },
    myAuto: false,
    friendRows: [row(shared), row(friendOther)],
    friendCurrent: { S: "C", F: "A" },
    sharedCourseIds: ["S"],
  });
  assert.equal(result.shared[0].paired, true);
  assert.equal(result.shared[0].suggestedCommissionId, "B");
  assert.equal(result.shared[0].myChanged, true);
  assert.equal(result.shared[0].friendChanged, true);
  assert.equal(result.mySelections.S, "B");
  assert.equal(result.mySelections.M, "A");
  assert.equal(result.friendSelections.S, "B");
  assert.equal(result.friendSelections.F, "A");
  assert.equal(result.metrics.pairedCount, 1);
  assert.equal(result.metrics.myChanges, 1);
  assert.equal(result.metrics.friendChanges, 1);
  assert.equal(result.metrics.bothConflictFree, true);
});

test("respeta los bloqueos del amigo al elegir la comisión compartida", () => {
  const shared = offering("S", [
    commission("A", [meeting("MONDAY", "08:00", "10:00")]),
    commission("B", [meeting("TUESDAY", "08:00", "10:00")]),
  ]);
  const result = suggestJointCommissions({
    myRows: [row(shared)],
    myAuto: false,
    myCurrent: { S: "B" },
    friendRows: [row(shared)],
    friendCurrent: { S: "B" },
    friendBlocks: [block("TUESDAY", "08:00", "10:00")],
    sharedCourseIds: ["S"],
  });
  assert.equal(result.shared[0].suggestedCommissionId, "A");
  assert.equal(result.friendBlockOverlaps.length, 0);
  assert.equal(result.metrics.friendConflictFree, true);
  assert.equal(result.metrics.myChanges, 1);
  assert.equal(result.metrics.friendChanges, 1);
});

test("respeta mi comisión fijada aunque genere un cruce", () => {
  const shared = offering("S", [
    commission("A", [meeting("MONDAY", "08:00", "10:00")]),
    commission("B", [meeting("TUESDAY", "08:00", "10:00")]),
  ]);
  const myOther = offering("M", [commission("A", [meeting("MONDAY", "08:00", "12:00")])]);
  const result = suggestJointCommissions({
    myRows: [row(shared), row(myOther)],
    myAuto: false,
    myCurrent: { S: "A", M: "A" },
    myPinned: { S: "A" },
    friendRows: [row(shared)],
    friendCurrent: { S: "B" },
    sharedCourseIds: ["S"],
  });
  assert.equal(result.shared[0].suggestedCommissionId, "A");
  assert.equal(result.mySelections.S, "A");
  assert.equal(result.myConflicts.length, 1);
  assert.equal(result.metrics.bothConflictFree, false);
});

test("con ajuste automático reacomoda mis otras materias alrededor de la comisión compartida", () => {
  const shared = offering("S", [
    commission("A", [meeting("MONDAY", "08:00", "10:00")]),
    commission("B", [meeting("TUESDAY", "08:00", "10:00")]),
  ]);
  const myOther = offering("M", [
    commission("A", [meeting("MONDAY", "08:00", "12:00")]),
    commission("B", [meeting("THURSDAY", "08:00", "12:00")]),
  ]);
  const base = {
    myRows: [row(shared), row(myOther)],
    myCurrent: { S: "A", M: "A" },
    friendRows: [row(shared)],
    friendCurrent: { S: "A" },
    sharedCourseIds: ["S"],
  };
  const withAuto = suggestJointCommissions({ ...base, myAuto: true });
  assert.equal(withAuto.shared[0].suggestedCommissionId, "A");
  assert.equal(withAuto.mySelections.M, "B");
  assert.equal(withAuto.metrics.bothConflictFree, true);

  const withoutAuto = suggestJointCommissions({ ...base, myAuto: false });
  assert.equal(withoutAuto.shared[0].suggestedCommissionId, "B");
  assert.equal(withoutAuto.mySelections.M, "A");
  assert.equal(withoutAuto.metrics.bothConflictFree, true);
});

test("informa cuando no hay una comisión publicada para ambos", () => {
  const mine = offering("S", [commission("A", [meeting("MONDAY", "08:00", "10:00")])]);
  const friendSubject = offering("S", [commission("X", [meeting("TUESDAY", "08:00", "10:00")])]);
  const result = suggestJointCommissions({
    myRows: [row(mine)],
    myCurrent: { S: "A" },
    myAuto: false,
    friendRows: [row(friendSubject)],
    friendCurrent: { S: "X" },
    sharedCourseIds: ["S"],
  });
  assert.equal(result.shared[0].paired, false);
  assert.equal(result.shared[0].reason, "no-common");
  assert.equal(result.shared[0].suggestedCommissionId, null);
  assert.equal(result.mySelections.S, "A");
  assert.equal(result.friendSelections.S, "X");
  assert.equal(result.metrics.pairedCount, 0);
});

test("elige una combinación conjunta sin cruces entre varias materias compartidas", () => {
  const first = offering("S1", [
    commission("A", [meeting("MONDAY", "08:00", "10:00")]),
    commission("B", [meeting("TUESDAY", "08:00", "10:00")]),
  ]);
  const second = offering("S2", [
    commission("A", [meeting("MONDAY", "09:00", "11:00")]),
    commission("B", [meeting("WEDNESDAY", "08:00", "10:00")]),
  ]);
  const result = suggestJointCommissions({
    myRows: [row(first), row(second)],
    myAuto: false,
    myCurrent: { S1: "A", S2: "A" },
    friendRows: [row(first), row(second)],
    friendCurrent: { S1: "A", S2: "A" },
    sharedCourseIds: ["S1", "S2"],
  });
  const suggested = Object.fromEntries(result.shared.map((item) => [item.courseId, item.suggestedCommissionId]));
  assert.equal(result.metrics.pairedCount, 2);
  assert.equal(result.metrics.bothConflictFree, true);
  assert.equal(result.myConflicts.length, 0);
  assert.equal(result.friendConflicts.length, 0);
  assert.equal(suggested.S1 === "A" && suggested.S2 === "A", false);
  assert.equal(new Set(result.shared.map((item) => item.suggestedCommissionId)).size, 2);
});

test("con la oferta real, las comisiones compartidas evitan los bloqueos del amigo", () => {
  const data = JSON.parse(readFileSync(new URL("../e2e/fixtures/horarios.json", import.meta.url), "utf8"));
  const offerings = normalizeScheduleData(data);
  const pick = (courseId) => offerings.find(
    (item) => item.courseId === courseId && item.year === 2026 && item.period === 2,
  );
  const first = pick("71.20");
  const second = pick("81.07");
  const rows = [
    { courseId: "71.20", courseName: first.courseName, offering: first },
    { courseId: "81.07", courseName: second.courseName, offering: second },
  ];
  const result = suggestJointCommissions({
    myRows: rows,
    myAuto: false,
    myCurrent: {},
    friendRows: rows,
    friendCurrent: {
      "71.20": first.commissions.find((item) => item.name === "A").id,
      "81.07": second.commissions.find((item) => item.name === "B").id,
    },
    friendBlocks: [
      block("TUESDAY", "17:00", "20:00"),
      block("WEDNESDAY", "17:00", "20:00"),
    ],
    sharedCourseIds: ["71.20", "81.07"],
  });
  const suggested = Object.fromEntries(
    result.shared.map((item) => [item.courseId, item.suggestedCommissionId]),
  );
  assert.ok(suggested["71.20"].startsWith("D|"));
  assert.ok(suggested["81.07"].startsWith("A|"));
  assert.equal(result.metrics.bothConflictFree, true);
  assert.equal(result.friendBlockOverlaps.length, 0);
});
