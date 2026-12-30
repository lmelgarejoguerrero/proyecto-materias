import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const meta = loadTypeScript("src/data/minorsMetadata.ts");
const suggestion = loadTypeScript("src/lib/planSuggestion.ts");
const planner = loadTypeScript("src/lib/plannerUtils.ts");

const plan = JSON.parse(readFileSync(new URL("../src/data/planDeEstudio.json", import.meta.url), "utf8"));
const materias = meta.enriquecerMateriasConMinors(plan.materias);
const byId = new Map(materias.map((course) => [course.id, course]));

const slotsFor = (...ids) =>
  ids.map((id) => {
    const [year, period] = id.split("-").map(Number);
    return { id, year, period, label: `${period}° cuatrimestre de ${year}`, shortLabel: `${year} · ${period}°` };
  });

const SLOTS = slotsFor("2026-2", "2027-1", "2027-2", "2028-1", "2028-2", "2029-1");

const course = (id, extra = {}) => ({
  id,
  nombre: id,
  creditos: 6,
  cuatrimestre: 1,
  creditosRequeridos: 0,
  correlativas: [],
  tipoCorrelativa: "cursada",
  grupo: "obligatoria",
  estadoOferta: "activa",
  ...extra,
});

const offering = (courseId, year = 2026, period = 2) => ({
  courseId,
  courseName: courseId,
  year,
  period,
  courseStart: "",
  courseEnd: "",
  commissions: [{ id: "A", name: "A" }],
});

/**
 * Recorre el plan como lo haría el cuatrimestre real: evalúa todas las materias de un
 * cuatrimestre con los créditos aprobados al inicio y recién después las aprueba.
 */
function assertValidPlan({
  courses,
  progreso = {},
  result,
  idealCredits = 24,
  maxCredits = 30,
  enforceIdeal = true,
}) {
  const map = new Map(courses.map((item) => [item.id, item]));
  const state = { ...progreso };
  const initialStatus = { ...progreso };
  const seen = new Set(
    Object.entries(progreso)
      .filter(([, status]) => status === "aprobada" || status === "regular")
      .map(([id]) => id),
  );
  let approvedCredits = courses.reduce(
    (total, item) => total + (progreso[item.id] === "aprobada" ? item.creditos : 0),
    0,
  );
  const plannedIds = [];

  let firstTerm = true;
  for (const slotId of Object.keys(result.plan).sort()) {
    const ids = result.plan[slotId];
    assert.ok(ids.length > 0, `${slotId} no debería estar vacío`);
    assert.ok(/^(?:19|20|21)\d{2}-[12]$/.test(slotId), `cuatrimestre inválido ${slotId}`);
    const termCredits = ids.reduce((total, id) => total + (map.get(id)?.creditos ?? 0), 0);
    assert.ok(termCredits <= maxCredits, `${slotId} supera el máximo (${termCredits} > ${maxCredits})`);
    if (enforceIdeal) {
      assert.ok(termCredits <= idealCredits, `${slotId} supera el objetivo (${termCredits} > ${idealCredits})`);
    }

    for (const id of ids) {
      const item = map.get(id);
      assert.ok(item, `materia desconocida ${id}`);
      assert.ok(!seen.has(id), `${id} está repetida`);
      seen.add(id);
      plannedIds.push(id);
      const inProgressNow = firstTerm && initialStatus[id] === "cursando";
      if (!inProgressNow) {
        const check = planner.checkPlannerEligibility(item, state, approvedCredits);
        assert.ok(
          check.ready,
          `${id} en ${slotId} no cumple requisitos: faltan correlativas ${check.missingPrerequisites.join(", ") || "-"} y ${check.missingCredits} créditos`,
        );
      }
    }

    for (const id of ids) {
      if (state[id] !== "aprobada") {
        approvedCredits += map.get(id)?.creditos ?? 0;
        state[id] = "aprobada";
      }
    }
    firstTerm = false;
  }

  assert.deepEqual(result.slotIds, Object.keys(result.plan).sort());
  assert.equal(result.termCount, Object.keys(result.plan).length);
  assert.equal(result.scheduledCount, plannedIds.length);
  assert.equal(result.scheduledIds.length, plannedIds.length);
  assert.deepEqual([...result.scheduledIds].sort(), [...plannedIds].sort());
  const scheduledCredits = plannedIds.reduce((total, id) => total + (map.get(id)?.creditos ?? 0), 0);
  assert.equal(result.scheduledCredits, scheduledCredits);
  return {
    termCreditsBySlot: Object.fromEntries(
      Object.keys(result.plan).map((slotId) => [
        slotId,
        result.plan[slotId].reduce((total, id) => total + (map.get(id)?.creditos ?? 0), 0),
      ]),
    ),
  };
}

test("arma un plan completo desde cero sin minor: 192 créditos en 8 cuatrimestres de 24", () => {
  const result = suggestion.armarPlanSugerido({
    materias, progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor: null, maxTerms: 12,
  });

  assert.equal(result.scheduledCredits, 192);
  assert.equal(result.termCount, 8);
  assert.deepEqual(result.unscheduled, []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.slotIds, ["2026-2", "2027-1", "2027-2", "2028-1", "2028-2", "2029-1", "2029-2", "2030-1"]);
  const { termCreditsBySlot } = assertValidPlan({ courses: materias, result });
  for (const credits of Object.values(termCreditsBySlot)) assert.equal(credits, 24);

  const totals = { obligatoria: 0, gestion: 0, tecnologia: 0, proyecto: 0 };
  for (const id of result.scheduledIds) {
    const item = byId.get(id);
    assert.notEqual(item.estadoOferta, "inactiva");
    if (item.grupo === "obligatoria") totals.obligatoria += item.creditos;
    if (item.grupo === "electiva-gestion") totals.gestion += item.creditos;
    if (item.grupo === "electiva-sistemas-tecnologia") totals.tecnologia += item.creditos;
    if (item.grupo === "electiva-proyecto-final") totals.proyecto += item.creditos;
  }
  assert.deepEqual(totals, { obligatoria: 132, gestion: 27, tecnologia: 30, proyecto: 3 });
});

test("cada minor elegido completa sus 27 créditos y los objetivos de electivas en 8 cuatrimestres", () => {
  for (const minor of meta.MINOR_OPTIONS) {
    const result = suggestion.armarPlanSugerido({
      materias, progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor, maxTerms: 12,
    });

    assert.equal(result.scheduledCredits, 192, minor);
    assert.equal(result.termCount, 8, minor);
    assert.deepEqual(result.unscheduled, [], minor);
    assert.deepEqual(result.warnings, [], minor);
    assert.equal(result.minor, minor);
    assertValidPlan({ courses: materias, result });

    const totals = { obligatoria: 0, gestion: 0, tecnologia: 0, proyecto: 0, minor: 0, libres: 0 };
    for (const id of result.scheduledIds) {
      const item = byId.get(id);
      assert.notEqual(item.estadoOferta, "inactiva", `${minor}: ${id}`);
      if (item.grupo === "obligatoria") totals.obligatoria += item.creditos;
      if (item.grupo === "electiva-proyecto-final") totals.proyecto += item.creditos;
      if (item.grupo === "electiva-gestion" || item.grupo === "electiva-sistemas-tecnologia") {
        const bucket = item.grupo === "electiva-gestion" ? "gestion" : "tecnologia";
        totals[bucket] += item.creditos;
        if ((item.minorTags ?? []).includes(minor)) totals.minor += item.creditos;
        else totals.libres += item.creditos;
      }
    }
    assert.deepEqual(totals, {
      obligatoria: 132, gestion: 27, tecnologia: 30, proyecto: 3, minor: 27, libres: 30,
    }, minor);
  }
});

test("en un cuatrimestre con oferta publicada sólo ubica materias ofrecidas y compensa en los siguientes", () => {
  const published = new Set(["81.06", "71.20"]);
  const offerings = [...published].map((id) => offering(id));
  const result = suggestion.armarPlanSugerido({
    materias, progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor: null,
    offerings, maxTerms: 12,
  });

  assert.deepEqual(result.plan["2026-2"].slice().sort(), ["71.20", "81.06"]);
  assert.deepEqual(result.publishedTerms, ["2° cuatrimestre de 2026"]);
  assert.equal(result.unscheduled.length, 0);
  assert.equal(result.scheduledCredits, 192);
  assert.equal(result.termCount, 9);
  const later = result.slotIds.slice(1).flatMap((slotId) => result.plan[slotId]);
  assert.ok(later.includes("81.11"));
  assert.ok(later.includes("94.90"));
  assertValidPlan({ courses: materias, result });
});

test("una entrada sin comisiones no confirma oferta publicada en el cuatrimestre", () => {
  const offerings = [{ ...offering("94.90"), commissions: [] }, offering("81.06")];
  const result = suggestion.armarPlanSugerido({
    materias: materias.filter((item) => ["94.90", "81.06", "71.20"].includes(item.id)),
    progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor: null, offerings, maxTerms: 4,
  });

  assert.deepEqual(result.plan["2026-2"], ["81.06"]);
  assert.ok(result.plan["2027-1"].includes("71.20"));
  assert.ok(result.plan["2027-1"].includes("94.90"));
});

test("las materias en curso van al cuatrimestre actual y no habilitan correlativas en el mismo cuatrimestre", () => {
  const courses = [
    course("A"),
    course("B", { correlativas: ["A"], tipoCorrelativa: "final" }),
    course("C", { correlativas: ["A"], tipoCorrelativa: "cursada" }),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: { A: "cursando" }, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxTerms: 4,
  });

  assert.deepEqual(result.plan["2026-2"], ["A"]);
  assert.deepEqual(result.plan["2027-1"].slice().sort(), ["B", "C"]);
  assert.equal(result.slotIds.length, 2);
  assertValidPlan({ courses, progreso: { A: "cursando" }, result, enforceIdeal: false });
});

test("una materia regular no se vuelve a cursar: habilita correlativas de cursada pero no de final", () => {
  const courses = [
    course("A"),
    course("B", { correlativas: ["A"], tipoCorrelativa: "final" }),
    course("C", { correlativas: ["A"], tipoCorrelativa: "cursada" }),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: { A: "regular" }, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxTerms: 4,
  });

  assert.deepEqual(result.plan["2026-2"], ["C"]);
  assert.equal(result.scheduledIds.includes("A"), false);
  assert.equal(result.scheduledIds.includes("B"), false);
  assert.deepEqual(result.unscheduled, [
    { courseId: "B", reason: "Faltan correlativas: A." },
  ]);
  assertValidPlan({ courses, progreso: { A: "regular" }, result });
});

test("respeta el máximo de cuatrimestres y explica por qué quedan materias sin ubicar", () => {
  const courses = [
    course("A"),
    course("B", { correlativas: ["A"] }),
    course("C", { correlativas: ["B"] }),
    course("D", { correlativas: ["X"] }),
    course("E", { estadoOferta: "inactiva" }),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: [slotsFor("2026-2")[0]], startSlotId: "2026-2",
    minor: null, maxTerms: 2,
  });

  assert.deepEqual(result.slotIds, ["2026-2", "2027-1"]);
  assert.deepEqual(result.plan["2026-2"], ["A"]);
  assert.deepEqual(result.plan["2027-1"], ["B"]);
  const reasons = Object.fromEntries(result.unscheduled.map((item) => [item.courseId, item.reason]));
  assert.match(reasons.C, /No se pudo ubicar en los cuatrimestres disponibles/);
  assert.equal(reasons.D, "Faltan correlativas: X.");
  assert.equal(reasons.E, "Tiene oferta inactiva.");
});

test("respeta el máximo de créditos aunque haya materias en curso de más", () => {
  const courses = [
    course("A", { creditos: 18 }),
    course("B", { creditos: 18 }),
    course("C", { creditos: 6 }),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: { A: "cursando", B: "cursando" }, slots: SLOTS,
    startSlotId: "2026-2", minor: null, maxCredits: 30, idealCredits: 24, maxTerms: 4,
  });

  assert.deepEqual(result.plan["2026-2"], ["A", "C"]);
  assert.equal(result.scheduledIds.includes("B"), false);
  assert.deepEqual(result.unscheduled, [
    { courseId: "B", reason: "Está en curso y no entra en el máximo de créditos del cuatrimestre actual." },
  ]);
  assertValidPlan({
    courses, progreso: { A: "cursando", B: "cursando" }, result, maxCredits: 30, idealCredits: 24, enforceIdeal: false,
  });
});

test("excluye electivas inactivas y avisa cuando no alcanzan las materias activas", () => {
  const courses = [
    course("E1", { creditos: 3, grupo: "electiva-gestion", minorTags: ["finanzas-cripto"] }),
    course("E2", { creditos: 3, grupo: "electiva-gestion", minorTags: ["finanzas-cripto"], estadoOferta: "inactiva" }),
    course("E3", { creditos: 3, grupo: "electiva-sistemas-tecnologia", minorTags: ["tecnologia-datos"] }),
    course("E4", { creditos: 3, grupo: "electiva-sistemas-tecnologia", minorTags: ["tecnologia-datos"], estadoOferta: "inactiva" }),
    course("PF1", { creditos: 3, grupo: "electiva-proyecto-final" }),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor: "finanzas-cripto", maxTerms: 4,
  });

  assert.deepEqual(result.plan["2026-2"].slice().sort(), ["E1", "E3", "PF1"]);
  assert.equal(result.scheduledIds.includes("E2"), false);
  assert.equal(result.scheduledIds.includes("E4"), false);
  assert.deepEqual(result.warnings, [
    "Faltan 24 cr de materias del minor Finanzas y Criptoeconomía.",
    "Faltan 27 cr de electivas libres.",
    "Faltan 24 cr de electivas de Gestión.",
    "Faltan 27 cr de electivas de Tecnología.",
  ]);
});

test("las electivas se eligen sin pasarse de los objetivos de créditos", () => {
  const gestion = Array.from({ length: 10 }, (_, index) =>
    course(`G${String(index).padStart(2, "0")}`, { creditos: 3, grupo: "electiva-gestion" }),
  );
  const tecnologia = Array.from({ length: 11 }, (_, index) =>
    course(`T${String(index).padStart(2, "0")}`, { creditos: 3, grupo: "electiva-sistemas-tecnologia" }),
  );
  const courses = [...gestion, ...tecnologia];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor: null, maxTerms: 4,
  });

  const scheduled = new Set(result.scheduledIds);
  const gestionCredits = gestion
    .filter((item) => scheduled.has(item.id))
    .reduce((total, item) => total + item.creditos, 0);
  const tecnologiaCredits = tecnologia
    .filter((item) => scheduled.has(item.id))
    .reduce((total, item) => total + item.creditos, 0);
  assert.equal(gestionCredits, 27);
  assert.equal(tecnologiaCredits, 30);
  assert.equal(result.scheduledCredits, 57);
  assert.deepEqual(result.warnings, ["Faltan 3 cr de Proyecto final."]);
  assertValidPlan({ courses, result });
});

test("respeta materias fijadas en su cuatrimestre y ubica sus correlativas después", () => {
  const courses = [
    course("A"),
    course("B", { correlativas: ["A"] }),
    course("C", { correlativas: ["B"] }),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxTerms: 4, pinned: { B: "2027-2" },
  });

  assert.deepEqual(result.plan["2026-2"], ["A"]);
  assert.equal(result.plan["2027-1"], undefined);
  assert.deepEqual(result.plan["2027-2"], ["B"]);
  assert.deepEqual(result.plan["2028-1"], ["C"]);
  assert.equal(result.warnings.some((warning) => warning.includes("B")), false);
  assertValidPlan({ courses, result });
});

test("mantiene una materia fijada aunque la oferta publicada no la liste y avisa si le faltan requisitos", () => {
  const courses = [course("A"), course("B")];
  const offerings = [
    { ...offering("A", 2026, 2) },
    { ...offering("B", 2027, 1) },
  ];
  const offered = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxTerms: 2, offerings, pinned: { B: "2026-2" },
  });
  assert.deepEqual(offered.plan["2026-2"].slice().sort(), ["A", "B"]);
  assert.equal(offered.plan["2027-1"], undefined);
  assertValidPlan({ courses, result: offered });

  const dependent = [course("A"), course("B", { correlativas: ["A"] })];
  const unmet = suggestion.armarPlanSugerido({
    materias: dependent, progreso: {}, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxTerms: 2, pinned: { B: "2026-2" },
  });
  assert.deepEqual(unmet.plan["2026-2"].slice().sort(), ["A", "B"]);
  assert.ok(unmet.warnings.some((warning) =>
    warning.includes("B quedó fijada en 2° cuatrimestre de 2026 con requisitos pendientes (faltan correlativas: A)."),
  ));
});

test("conserva materias fijadas más allá del máximo de cuatrimestres y no completa cuatrimestres anteriores al inicio", () => {
  const beyond = suggestion.armarPlanSugerido({
    materias: [course("A"), course("B")], progreso: {}, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxTerms: 1, pinned: { B: "2027-2" },
  });
  assert.deepEqual(beyond.slotIds, ["2026-2", "2027-2"]);
  assert.deepEqual(beyond.plan["2026-2"], ["A"]);
  assert.deepEqual(beyond.plan["2027-2"], ["B"]);
  assertValidPlan({ courses: [course("A"), course("B")], result: beyond });

  const pastPin = suggestion.armarPlanSugerido({
    materias: [course("A"), course("B"), course("C")],
    progreso: { B: "cursando" },
    slots: SLOTS,
    startSlotId: "2026-2",
    minor: null,
    maxTerms: 4,
    pinned: { A: "2026-1" },
  });
  assert.deepEqual(pastPin.plan["2026-1"], ["A"]);
  assert.deepEqual(pastPin.plan["2026-2"], ["B", "C"]);
});

test("avisa y omite una materia fijada que haría superar el máximo de créditos", () => {
  const courses = [course("A", { creditos: 12 }), course("B", { creditos: 12 })];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxCredits: 18, maxTerms: 1, pinned: { A: "2026-2", B: "2026-2" },
  });
  assert.deepEqual(result.plan["2026-2"], ["A"]);
  const reason = "Está fijada en 2° cuatrimestre de 2026 y supera el máximo de 18 créditos.";
  assert.deepEqual(result.unscheduled.find((item) => item.courseId === "B"), { courseId: "B", reason });
  assert.ok(result.warnings.includes(`B: ${reason}`));
  assertValidPlan({ courses, result, maxCredits: 18 });
});

test("ignora materias fijadas que ya están aprobadas o regulares", () => {
  const courses = [course("A"), course("B"), course("C")];
  const result = suggestion.armarPlanSugerido({
    materias: courses,
    progreso: { A: "aprobada", B: "regular" },
    slots: SLOTS,
    startSlotId: "2026-2",
    minor: null,
    maxTerms: 4,
    pinned: { A: "2026-2", B: "2027-1" },
  });
  assert.deepEqual(result.plan["2026-2"], ["C"]);
  assert.equal(result.scheduledIds.includes("A"), false);
  assert.equal(result.scheduledIds.includes("B"), false);
  assert.equal(result.warnings.some((warning) => warning.includes("fijada")), false);
  assertValidPlan({ courses, progreso: { A: "aprobada", B: "regular" }, result });
});

test("las materias ya aprobadas no se repiten y desbloquean correlativas desde el primer cuatrimestre", () => {
  const courses = [
    course("A"),
    course("B", { correlativas: ["A"] }),
    course("C", { correlativas: ["B"] }),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: { A: "aprobada" }, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxTerms: 4,
  });

  assert.deepEqual(result.plan["2026-2"], ["B"]);
  assert.deepEqual(result.plan["2027-1"], ["C"]);
  assert.equal(result.scheduledIds.includes("A"), false);
  assert.equal(result.scheduledCredits, 12);
  assertValidPlan({ courses, progreso: { A: "aprobada" }, result });
});

const meeting = (day, from, to, building = "SDR") => ({
  day, classroom: "101", building, time_from: from, time_to: to,
});

const commission = (id, meetings) => ({
  id, name: id, label: `Comisión ${id}`, meetings, availableSeats: null,
});

const offeringWith = (courseId, commissions, year = 2026, period = 2) => ({
  ...offering(courseId, year, period),
  commissions,
});

test("no junta en el mismo cuatrimestre materias cuyas comisiones se superponen inevitablemente", () => {
  const courses = [course("A"), course("B")];
  const offerings = [
    offeringWith("A", [commission("A1", [meeting("TUESDAY", "19:00:00", "22:00:00", "SDF")])]),
    offeringWith("B", [commission("B1", [meeting("TUESDAY", "19:00:00", "22:00:00", "SDF")])]),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: SLOTS, startSlotId: "2026-2",
    minor: null, offerings, idealCredits: 24, maxCredits: 30, maxTerms: 4,
  });

  assert.equal(result.scheduledCount, 2);
  assert.equal(
    Object.values(result.plan).some((ids) => ids.includes("A") && ids.includes("B")),
    false,
  );
  assertValidPlan({ courses, result });
});

test("aprovecha comisiones alternativas y respeta el traslado entre sedes al elegir el cuatrimestre", () => {
  const courses = [course("A"), course("B"), course("C")];
  const offerings = [
    offeringWith("A", [commission("A1", [meeting("MONDAY", "09:00:00", "11:00:00", "SDF")])]),
    offeringWith("B", [
      commission("B1", [meeting("TUESDAY", "19:00:00", "22:00:00", "SDF")]),
      commission("B2", [meeting("WEDNESDAY", "09:00:00", "11:00:00", "SDR")]),
    ]),
    offeringWith("C", [commission("C1", [meeting("MONDAY", "11:15:00", "13:00:00", "SDR")])]),
  ];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: SLOTS, startSlotId: "2026-2",
    minor: null, offerings, idealCredits: 24, maxCredits: 30, maxTerms: 4,
  });

  assert.equal(result.plan["2026-2"].includes("B"), true);
  // C empieza 15 minutos después que A en otra sede y necesita 30 de traslado.
  assert.equal(result.plan["2026-2"].includes("C"), false);
  assert.equal(result.scheduledCount, 3);
  assertValidPlan({ courses, result });
});

test("no adelanta materias obligatorias de 4° año mientras queden obligatorias de 3° sin terminar", () => {
  const firstYear = ["A", "B", "C", "D", "E"].map((id) => course(id, { creditos: 6 }));
  const third = course("T3", { creditos: 3, cuatrimestre: 6, creditosRequeridos: 30 });
  const fourth = course("F4", { creditos: 3, cuatrimestre: 7 });
  const courses = [...firstYear, third, fourth];
  const result = suggestion.armarPlanSugerido({
    materias: courses, progreso: {}, slots: SLOTS, startSlotId: "2026-2",
    minor: null, idealCredits: 30, maxCredits: 30, maxTerms: 4,
  });

  assert.deepEqual(result.plan["2026-2"].slice().sort(), firstYear.map((item) => item.id).sort());
  assert.deepEqual(result.plan["2027-1"], ["T3"]);
  assert.deepEqual(result.plan["2027-2"], ["F4"]);
  assertValidPlan({ courses, result, idealCredits: 30, maxCredits: 30 });

  const alreadyDone = suggestion.armarPlanSugerido({
    materias: [fourth], progreso: { T3: "aprobada" }, slots: SLOTS, startSlotId: "2026-2",
    minor: null, maxTerms: 2,
  });
  assert.deepEqual(alreadyDone.plan["2026-2"], ["F4"]);
});

test("con la oferta real de CEITBA evita cruces en todos los cuatrimestres y respeta el orden de años", () => {
  const scheduleUtils = loadTypeScript("src/lib/scheduleUtils.ts");
  const scheduler = loadTypeScript("src/lib/commissionScheduler.ts");
  const fixture = JSON.parse(
    readFileSync(new URL("../e2e/fixtures/horarios.json", import.meta.url), "utf8"),
  );
  const offerings = scheduleUtils.normalizeScheduleData(fixture);
  const result = suggestion.armarPlanSugerido({
    materias, progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor: null,
    offerings, maxTerms: 12,
  });

  assert.equal(result.termCount, 8);
  assert.equal(result.scheduledCount, 53);
  assert.equal(result.scheduledCredits, 192);
  assert.deepEqual(result.unscheduled, []);
  assert.deepEqual(result.warnings, []);

  const offeringFor = (courseId, year, period) => {
    const exact = scheduleUtils.findOffering(offerings, courseId, year, period);
    if (exact?.commissions.length) return exact;
    return scheduleUtils.findReferenceOffering(offerings, courseId, year, period) ?? exact;
  };

  for (const [slotId, ids] of Object.entries(result.plan)) {
    const [year, period] = slotId.split("-").map(Number);
    const rows = ids.map((courseId) => ({
      courseId,
      courseName: byId.get(courseId)?.nombre ?? courseId,
      offering: offeringFor(courseId, year, period),
    }));
    const suggested = scheduler.suggestCommissions({ rows });
    assert.equal(suggested.conflicts.length, 0, `${slotId}: ${ids.join(", ")}`);
    assert.equal(ids.includes("11.83") && ids.includes("81.34"), false, slotId);
  }

  const slotIndex = new Map(result.slotIds.map((slotId, index) => [slotId, index]));
  const termOf = new Map();
  for (const [slotId, ids] of Object.entries(result.plan)) {
    for (const id of ids) termOf.set(id, slotIndex.get(slotId));
  }
  const lastThirdYear = Math.max(
    ...materias
      .filter((item) => item.grupo === "obligatoria" && Math.ceil(item.cuatrimestre / 2) <= 3)
      .map((item) => termOf.get(item.id) ?? -1),
  );
  const firstFourthYear = Math.min(
    ...materias
      .filter((item) => item.grupo === "obligatoria" && Math.ceil(item.cuatrimestre / 2) === 4)
      .map((item) => termOf.get(item.id) ?? Number.POSITIVE_INFINITY),
  );
  assert.equal(firstFourthYear > lastThirdYear, true);
});

test("ofrece varias alternativas de plan sugerido válidas, distintas y sin cruces", () => {
  const scheduleUtils = loadTypeScript("src/lib/scheduleUtils.ts");
  const scheduler = loadTypeScript("src/lib/commissionScheduler.ts");
  const fixture = JSON.parse(
    readFileSync(new URL("../e2e/fixtures/horarios.json", import.meta.url), "utf8"),
  );
  const offerings = scheduleUtils.normalizeScheduleData(fixture);
  const offeringFor = (courseId, year, period) => {
    const exact = scheduleUtils.findOffering(offerings, courseId, year, period);
    if (exact?.commissions.length) return exact;
    return scheduleUtils.findReferenceOffering(offerings, courseId, year, period) ?? exact;
  };
  const plans = suggestion.armarPlanesSugeridos({
    materias, progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor: null,
    offerings, maxTerms: 12,
  });

  assert.ok(plans.length >= 8);
  assert.equal(plans[0].key, "equilibrado");
  assert.equal(new Set(plans.map((plan) => plan.key)).size, plans.length);
  const signatures = new Set(plans.map((plan) => JSON.stringify(
    Object.entries(plan.plan).sort(([left], [right]) => left.localeCompare(right))
      .map(([slotId, ids]) => [slotId, [...ids].sort()]),
  )));
  assert.equal(signatures.size, plans.length);

  const complete = plans.filter((plan) => plan.warnings.length === 0 && plan.unscheduled.length === 0);
  assert.ok(complete.length >= 4);
  for (const plan of plans) {
    assertValidPlan({ courses: materias, result: plan });
    assert.ok(plan.scheduledCount >= 53, plan.key);
    for (const [slotId, ids] of Object.entries(plan.plan)) {
      assert.equal(ids.includes("11.83") && ids.includes("81.34"), false, `${plan.key} ${slotId}`);
      const [year, period] = slotId.split("-").map(Number);
      const rows = ids.map((courseId) => ({
        courseId,
        courseName: byId.get(courseId)?.nombre ?? courseId,
        offering: offeringFor(courseId, year, period),
      }));
      const scheduled = scheduler.suggestCommissions({ rows });
      assert.equal(scheduled.conflicts.length, 0, `${plan.key} ${slotId}: ${ids.join(", ")}`);
    }
    const slotIndex = new Map(plan.slotIds.map((slotId, index) => [slotId, index]));
    const termOf = new Map();
    for (const [slotId, ids] of Object.entries(plan.plan)) {
      for (const id of ids) termOf.set(id, slotIndex.get(slotId));
    }
    const lastThirdYear = Math.max(
      ...materias
        .filter((item) => item.grupo === "obligatoria" && Math.ceil(item.cuatrimestre / 2) <= 3)
        .map((item) => termOf.get(item.id) ?? -1),
    );
    const firstFourthYear = Math.min(
      ...materias
        .filter((item) => item.grupo === "obligatoria" && Math.ceil(item.cuatrimestre / 2) === 4)
        .map((item) => termOf.get(item.id) ?? Number.POSITIVE_INFINITY),
    );
    assert.equal(firstFourthYear > lastThirdYear, true, plan.key);
  }

  const minorPlans = suggestion.armarPlanesSugeridos({
    materias, progreso: {}, slots: SLOTS, startSlotId: "2026-2", minor: "tecnologia-datos",
    offerings, maxTerms: 12,
  });
  assert.ok(minorPlans.length >= 8);
  for (const plan of minorPlans) {
    assert.equal(plan.minor, "tecnologia-datos");
    assertValidPlan({ courses: materias, result: plan });
  }
});

test("prioriza completar el minor aunque otras electivas ya cubran sus objetivos", () => {
  const active = materias.filter((item) => item.estadoOferta !== "inactiva");
  const electivas = active.filter((item) =>
    item.grupo === "electiva-gestion" || item.grupo === "electiva-sistemas-tecnologia",
  );
  const minor = "innovacion-empresarial";
  const minorCourses = electivas.filter((item) => (item.minorTags ?? []).includes(minor));
  const pendingMinorId = "81.23";
  assert.ok(minorCourses.some((item) => item.id === pendingMinorId));
  assert.equal(
    minorCourses.filter((item) => item.id !== pendingMinorId).reduce((total, item) => total + item.creditos, 0),
    24,
  );

  const progreso = {};
  for (const item of active) {
    if (item.grupo === "obligatoria" || item.grupo === "skills-complementarias") progreso[item.id] = "aprobada";
  }
  const project = active.find((item) => item.grupo === "electiva-proyecto-final" && item.creditos >= 3);
  progreso[project.id] = "aprobada";
  for (const item of minorCourses) {
    if (item.id !== pendingMinorId) progreso[item.id] = "aprobada";
  }
  const nonMinor = electivas.filter((item) => !(item.minorTags ?? []).includes(minor));
  let libreCredits = 0;
  for (const item of nonMinor.filter((course) =>
    course.grupo === "electiva-sistemas-tecnologia" && course.creditos === 3,
  )) {
    if (libreCredits >= 27) break;
    progreso[item.id] = "aprobada";
    libreCredits += item.creditos;
  }
  for (const item of nonMinor.filter((course) =>
    course.grupo === "electiva-gestion" && course.creditos === 3,
  )) {
    if (libreCredits >= 30) break;
    progreso[item.id] = "aprobada";
    libreCredits += item.creditos;
  }

  const input = {
    materias, progreso, slots: SLOTS, startSlotId: "2026-2", minor, maxTerms: 12,
  };
  const alternatives = suggestion.armarPlanesSugeridos(input);
  assert.ok(alternatives.length >= 2);
  for (const plan of alternatives) {
    assert.equal(plan.scheduledIds.includes(pendingMinorId), true, plan.key);
    assert.deepEqual(plan.warnings, [], plan.key);
    const minorCredits = [...plan.scheduledIds, ...Object.keys(progreso)]
      .filter((id) => progreso[id] === "aprobada" || plan.scheduledIds.includes(id))
      .filter((id) => (byId.get(id)?.minorTags ?? []).includes(minor))
      .reduce((total, id) => total + (byId.get(id)?.creditos ?? 0), 0);
    assert.equal(minorCredits, 27, plan.key);
  }
});
