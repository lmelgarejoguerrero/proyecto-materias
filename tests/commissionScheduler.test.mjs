import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const scheduler = loadTypeScript("src/lib/commissionScheduler.ts");

const meeting = (day, from, to, building = "SDR", classroom = "101") => ({
  day,
  classroom,
  building,
  time_from: from,
  time_to: to,
});

const commission = (name, meetings, availableSeats = null) => ({
  id: name,
  name,
  label: `Comisión ${name}`,
  meetings,
  availableSeats,
});

const offering = (courseId, commissions) => ({
  courseId,
  courseName: courseId,
  year: 2026,
  period: 2,
  courseStart: "2026-07-26",
  courseEnd: "2026-12-31",
  commissions,
});

const row = (courseId, commissions) => ({
  courseId,
  courseName: courseId,
  offering: offering(courseId, commissions),
});

const block = (day, from, to, label = "Trabajo") => ({ id: `${day}-${from}`, day, from, to, label });

test("elige la comisión que no se superpone con un bloqueo", () => {
  const result = scheduler.suggestCommissions({
    rows: [
      row("A", [
        commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")]),
        commission("A2", [meeting("TUESDAY", "09:00:00", "11:00:00")]),
      ]),
    ],
    blocks: [block("MONDAY", "08:00", "12:00")],
  });
  assert.equal(result.selections.A, "A2");
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.blockOverlaps.length, 0);
  assert.equal(result.metrics.conflictFree, true);
});

test("evita cruces entre materias y prefiere menos días con clases", () => {
  const result = scheduler.suggestCommissions({
    rows: [
      row("A", [
        commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")]),
        commission("A2", [meeting("TUESDAY", "09:00:00", "11:00:00")]),
      ]),
      row("B", [
        commission("B1", [meeting("MONDAY", "10:00:00", "12:00:00")]),
        commission("B2", [meeting("TUESDAY", "11:00:00", "13:00:00")]),
      ]),
    ],
  });
  // A2 + B2 comparten un solo día (martes) y no se superponen.
  assert.deepEqual(result.selections, { A: "A2", B: "B2" });
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.metrics.days, 1);
});

test("respeta el tiempo de traslado entre sedes", () => {
  const result = scheduler.suggestCommissions({
    rows: [
      row("A", [commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00", "SDF")])]),
      row("B", [
        commission("B1", [meeting("MONDAY", "11:15:00", "13:00:00", "SDR")]),
        commission("B2", [meeting("MONDAY", "12:00:00", "14:00:00", "SDR")]),
      ]),
    ],
  });
  assert.equal(result.selections.B, "B2");
  assert.equal(result.conflicts.length, 0);
});

test("conserva la comisión actual si no genera conflictos, aunque haya otra con menos días", () => {
  const rows = [
    row("A", [
      commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00"), meeting("WEDNESDAY", "09:00:00", "11:00:00")]),
      commission("A2", [meeting("TUESDAY", "09:00:00", "11:00:00")]),
    ]),
  ];
  const kept = scheduler.suggestCommissions({ rows, current: { A: "A1" } });
  assert.equal(kept.selections.A, "A1");
  const fresh = scheduler.suggestCommissions({ rows, forceBest: true });
  assert.equal(fresh.selections.A, "A2");
});

test("cambia la comisión actual cuando un bloqueo nuevo la deja inválida", () => {
  const rows = [
    row("A", [
      commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")]),
      commission("A2", [meeting("TUESDAY", "09:00:00", "11:00:00")]),
    ]),
  ];
  const before = scheduler.suggestCommissions({ rows, current: { A: "A1" } });
  assert.equal(before.selections.A, "A1");
  const after = scheduler.suggestCommissions({
    rows,
    blocks: [block("MONDAY", "08:00", "12:00")],
    current: { A: "A1" },
  });
  assert.equal(after.selections.A, "A2");
  assert.equal(after.blockOverlaps.length, 0);
});

test("prioriza conservar la materia recién elegida a mano y reacomoda la otra", () => {
  const rows = [
    row("X", [
      commission("X1", [meeting("MONDAY", "09:00:00", "11:00:00")]),
      commission("X2", [meeting("THURSDAY", "09:00:00", "11:00:00")]),
    ]),
    row("Y", [
      commission("Y1", [meeting("MONDAY", "10:00:00", "12:00:00")]),
      commission("Y2", [meeting("FRIDAY", "09:00:00", "11:00:00")]),
    ]),
  ];
  const result = scheduler.suggestCommissions({
    rows,
    current: { X: "X1", Y: "Y1" },
    priorityCourseId: "X",
  });
  assert.equal(result.selections.X, "X1");
  assert.equal(result.selections.Y, "Y2");
  assert.equal(result.conflicts.length, 0);
});

test("si todas las comisiones chocan con un bloqueo, asigna la mejor y reporta el choque", () => {
  const result = scheduler.suggestCommissions({
    rows: [
      row("A", [
        commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")]),
        commission("A2", [meeting("MONDAY", "10:00:00", "12:00:00")]),
      ]),
    ],
    blocks: [block("MONDAY", "08:00", "14:00")],
  });
  assert.equal(Object.keys(result.selections).length, 1);
  assert.ok(result.blockOverlaps.length > 0);
  assert.equal(result.metrics.conflictFree, false);
});

test("prefiere comisiones con cupo y evita materias sin comisiones", () => {
  const result = scheduler.suggestCommissions({
    rows: [
      row("A", [
        commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")], 0),
        commission("A2", [meeting("MONDAY", "09:00:00", "11:00:00")], 4),
      ]),
      { courseId: "B", courseName: "B", offering: offering("B", []) },
      { courseId: "C", courseName: "C", offering: undefined },
    ],
  });
  assert.equal(result.selections.A, "A2");
  assert.deepEqual(new Set(result.unassigned), new Set(["B", "C"]));
  assert.equal(result.metrics.schedulable, 1);
});

test("ignora actividades asincrónicas al buscar cruces", () => {
  const result = scheduler.suggestCommissions({
    rows: [
      row("A", [
        commission("A1", [
          meeting("MONDAY", "09:00:00", "11:00:00", "SDR", "Asincrónica"),
          meeting("MONDAY", "09:00:00", "11:00:00", "SDR", "101"),
        ]),
      ]),
      row("B", [commission("B1", [meeting("MONDAY", "09:00:00", "11:00:00", "SDR", "102")])]),
    ],
  });
  // A1 tiene una actividad asincrónica (se ignora) y una sincrónica que sí cruza con B1.
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].kind, "overlap");
});

test("respeta una comisión fijada aunque haya una mejor opción o se pida la mejor combinación", () => {
  const rows = [
    row("X", [
      commission("X1", [meeting("MONDAY", "09:00:00", "11:00:00"), meeting("TUESDAY", "09:00:00", "11:00:00")]),
      commission("X2", [meeting("WEDNESDAY", "09:00:00", "11:00:00")]),
    ]),
    row("Y", [
      commission("Y1", [meeting("MONDAY", "10:00:00", "12:00:00")]),
      commission("Y2", [meeting("THURSDAY", "09:00:00", "11:00:00")]),
    ]),
  ];
  const fresh = scheduler.suggestCommissions({ rows, forceBest: true });
  assert.equal(fresh.selections.X, "X2");
  assert.equal(rows[0].offering.commissions.length, 2);

  for (const input of [
    { rows, forceBest: true, pinned: { X: "X1" } },
    { rows, current: { X: "X2", Y: "Y1" }, priorityCourseId: "X", pinned: { X: "X1" } },
  ]) {
    const result = scheduler.suggestCommissions(input);
    assert.equal(result.selections.X, "X1");
    assert.equal(result.selections.Y, "Y2");
    assert.equal(result.conflicts.length, 0);
    assert.equal(result.metrics.conflictFree, true);
  }
});

test("mantiene una comisión fijada aunque choque con un bloqueo o no exista en la oferta", () => {
  const rows = [
    row("A", [
      commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00"), meeting("THURSDAY", "09:00:00", "11:00:00")]),
      commission("A2", [meeting("TUESDAY", "09:00:00", "11:00:00")]),
    ]),
  ];
  const blocked = scheduler.suggestCommissions({
    rows,
    blocks: [block("MONDAY", "08:00", "12:00")],
    forceBest: true,
    pinned: { A: "A1" },
  });
  assert.equal(blocked.selections.A, "A1");
  assert.ok(blocked.blockOverlaps.length > 0);
  assert.equal(blocked.metrics.conflictFree, false);

  const unknownPin = scheduler.suggestCommissions({ rows, forceBest: true, pinned: { A: "missing" } });
  assert.equal(unknownPin.selections.A, "A2");
});

test("anota y ordena las opciones según bloqueos, cruces y sugerencia", () => {
  const rows = [
    row("A", [commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00", "SDR")])]),
    row("B", [
      commission("B1", [meeting("MONDAY", "10:00:00", "12:00:00", "SDR")]),
      commission("B2", [meeting("MONDAY", "11:15:00", "13:00:00", "SDF")]),
      commission("B3", [meeting("TUESDAY", "09:00:00", "11:00:00", "SDR")]),
    ]),
  ];
  const selections = { A: "A1", B: "B3" };
  const suggestion = scheduler.suggestCommissions({ rows, current: selections });
  const annotations = scheduler.annotateCommissionOptions(rows, [], selections, suggestion.selections);
  assert.equal(suggestion.selections.B, "B3");
  assert.equal(annotations.A.A1.recommended, true);
  assert.equal(annotations.A.A1.conflictFree, true);
  assert.deepEqual(annotations.B.B1.overlapsWith, ["A"]);
  assert.equal(annotations.B.B1.conflictFree, false);
  assert.deepEqual(annotations.B.B2.commuteWith, ["A"]);
  assert.equal(annotations.B.B2.conflictFree, false);
  assert.equal(annotations.B.B3.recommended, true);
  assert.equal(annotations.B.B3.conflictFree, true);

  const sorted = scheduler.sortCommissionsForDisplay(rows[1].offering.commissions, annotations.B);
  assert.equal(sorted[0].id, "B3");
  assert.deepEqual(new Set(sorted.slice(1).map((item) => item.id)), new Set(["B1", "B2"]));
});

test("indica si las materias tienen alguna combinación de comisiones sin cruces", () => {
  const conflicting = [
    row("A", [commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")])]),
    row("B", [commission("B1", [meeting("MONDAY", "10:00:00", "12:00:00")])]),
  ];
  assert.equal(scheduler.hasConflictFreeSchedule(conflicting), false);
  assert.equal(scheduler.hasConflictFreeSchedule([conflicting[0]]), true);
  assert.equal(scheduler.hasConflictFreeSchedule([]), true);

  const withEmptyOffering = [
    ...conflicting,
    { courseId: "C", courseName: "C", offering: offering("C", []) },
  ];
  assert.equal(scheduler.hasConflictFreeSchedule(withEmptyOffering), false);

  const avoidable = [
    conflicting[0],
    row("D", [
      commission("D1", [meeting("WEDNESDAY", "09:00:00", "11:00:00")]),
      commission("D2", [meeting("MONDAY", "10:00:00", "12:00:00")]),
    ]),
  ];
  assert.equal(scheduler.hasConflictFreeSchedule(avoidable), true);
});

test("considera el traslado entre sedes y las actividades asincrónicas al evaluar compatibilidad", () => {
  const base = row("A", [commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00", "SDF")])]);
  const tooShort = row("B", [commission("B1", [meeting("MONDAY", "11:15:00", "13:00:00", "SDR")])]);
  const enough = row("C", [commission("C1", [meeting("MONDAY", "11:30:00", "13:00:00", "SDR")])]);
  assert.equal(scheduler.hasConflictFreeSchedule([base, tooShort]), false);
  assert.equal(scheduler.hasConflictFreeSchedule([base, enough]), true);

  const asyncOnly = row("D", [commission("D1", [meeting("MONDAY", "09:00:00", "11:00:00", "SDR", "Asincrónica")])]);
  const inPerson = row("E", [commission("E1", [meeting("MONDAY", "09:00:00", "11:00:00", "SDR", "101")])]);
  assert.equal(scheduler.hasConflictFreeSchedule([asyncOnly, inPerson]), true);
});

test("enumera combinaciones de comisiones compatibles priorizando la selección actual", () => {
  const rows = [
    row("A", [
      commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")]),
      commission("A2", [meeting("TUESDAY", "09:00:00", "11:00:00")]),
    ]),
    row("B", [
      commission("B1", [meeting("MONDAY", "11:00:00", "13:00:00")]),
      commission("B2", [meeting("TUESDAY", "11:00:00", "13:00:00")]),
    ]),
  ];
  const listed = scheduler.listCommissionCombinations({ rows, current: { A: "A2", B: "B2" } });
  assert.equal(listed.combinations.length, 4);
  assert.equal(listed.truncated, false);
  assert.deepEqual(listed.combinations[0].selections, { A: "A2", B: "B2" });
  assert.equal(listed.combinations[0].changed, 0);
  assert.equal(listed.combinations[0].days, 1);
  const keys = new Set(listed.combinations.map((item) => Object.values(item.selections).join("+")));
  assert.equal(keys.size, 4);
  for (let index = 1; index < listed.combinations.length; index += 1) {
    assert.ok(listed.combinations[index].changed >= listed.combinations[index - 1].changed);
  }
});

test("descarta combinaciones con cruces, bloqueos o traslados imposibles y respeta fijadas y el límite", () => {
  const rows = [
    row("A", [
      commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")]),
      commission("A2", [meeting("TUESDAY", "09:00:00", "11:00:00")]),
    ]),
    row("B", [
      commission("B1", [meeting("MONDAY", "10:00:00", "12:00:00")]),
      commission("B2", [meeting("TUESDAY", "10:00:00", "12:00:00")]),
    ]),
  ];
  const compatible = scheduler.listCommissionCombinations({ rows });
  assert.deepEqual(
    new Set(compatible.combinations.map((item) => `${item.selections.A}+${item.selections.B}`)),
    new Set(["A1+B2", "A2+B1"]),
  );

  const blocked = scheduler.listCommissionCombinations({
    rows,
    blocks: [block("MONDAY", "08:00", "12:00")],
  });
  assert.equal(blocked.combinations.length, 0);

  const pinned = scheduler.listCommissionCombinations({ rows, pinned: { A: "A1" } });
  assert.equal(pinned.combinations.length, 1);
  assert.deepEqual(pinned.combinations[0].selections, { A: "A1", B: "B2" });

  const commute = scheduler.listCommissionCombinations({
    rows: [
      row("A", [commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00", "SDF")])]),
      row("B", [
        commission("B1", [meeting("MONDAY", "11:15:00", "13:00:00", "SDR")]),
        commission("B2", [meeting("MONDAY", "11:45:00", "13:00:00", "SDR")]),
      ]),
    ],
  });
  assert.equal(commute.combinations.length, 1);
  assert.equal(commute.combinations[0].selections.B, "B2");

  const manyRows = [
    row("A", [
      commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00")]),
      commission("A2", [meeting("TUESDAY", "09:00:00", "11:00:00")]),
    ]),
    row("B", [
      commission("B1", [meeting("WEDNESDAY", "09:00:00", "11:00:00")]),
      commission("B2", [meeting("THURSDAY", "09:00:00", "11:00:00")]),
    ]),
    row("C", [
      commission("C1", [meeting("FRIDAY", "09:00:00", "11:00:00")]),
      commission("C2", [meeting("SATURDAY", "09:00:00", "11:00:00")]),
    ]),
  ];
  const limited = scheduler.listCommissionCombinations({ rows: manyRows }, 3);
  assert.equal(limited.combinations.length, 3);
  assert.equal(limited.truncated, true);
  const all = scheduler.listCommissionCombinations({ rows: manyRows }, 20);
  assert.equal(all.combinations.length, 8);
  assert.equal(all.truncated, false);
});
