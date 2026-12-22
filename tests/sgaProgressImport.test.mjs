import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const { parseSgaProgress, previewSgaProgress } = loadTypeScript("src/lib/sgaProgressImport.ts");
const plan = JSON.parse(readFileSync(new URL("../src/data/planDeEstudio.json", import.meta.url), "utf8"));
const materias = plan.materias;

const SGA_TEXT = `
Rendimiento académico: 6,64
Rendimiento académico lineal: 7,50
Resumen de créditos aprobados
Créditos totales aprobados 96
Ciclo Básico
Año 1 - Cuatrimestre 1
Materia
CURSADA
FINALES
Acciones
Nota (Fecha)
Nota (Fecha)
✔ 71.20 - Informática General (3 Créditos)
3 Primer Cuat. 2024
3,5 Segundo Cuat. 2024
7 Primer Cuat. 2025
3,00 (22-07-2025) Acta: 85425
6,50 (10-12-2025) Acta: 86158
✔ 71.30 - Introducción a la tecnología informática (3 Créditos)
9 Primer Cuat. 2024
9,00 (06-07-2024) Acta: 82675
✔ 71.90 - Certificaciones tecnológicas (0 Créditos)
Aprobado Primer Cuat. 2025
Ausente (05-12-2025) Acta: 86444
Aprobado Segundo Cuat. 2025
Aprobado (06-02-2026) Acta: 86635
81.67 - Logística E-commerce (3 Créditos)
4,5 Primer Cuat. 2025
2,00 (10-12-2025) Acta: 11111
11.85 - Toma de Decisiones (6 Créditos)
2 Primer Cuat. 2024
93.20 - Análisis Matemático (6 Créditos)
2 Segundo Cuat. 2024
4 Primer Cuat. 2025
2,00 (04-07-2025) Acta: 84741
4,00 (08-07-2025) Acta: 84778
99.99 - Materia Inventada (3 Créditos)
9 Primer Cuat. 2024
`;

test("deriva aprobadas, regulares y pendientes de la historia académica del SGA", () => {
  const result = parseSgaProgress(SGA_TEXT, materias);
  assert.deepEqual(result.statuses, {
    "11.85": "pendiente",
    "71.20": "aprobada",
    "71.30": "aprobada",
    "71.90": "aprobada",
    "81.67": "regular",
    "93.20": "aprobada",
  });
  assert.deepEqual(result.counts, { pendiente: 1, cursando: 0, regular: 1, aprobada: 4 });
  assert.deepEqual(result.unknownCourseIds, ["99.99"]);
  assert.equal(result.entries.find((entry) => entry.courseId === "71.20").courseName, "Informatica General");
});

test("lee el HTML copiado o guardado de la tabla del SGA", () => {
  const html = `<!doctype html><html><body>
    <h2>Año 1 - Cuatrimestre 1</h2>
    <table>
      <thead><tr><th>Materia</th><th>CURSADA</th><th>FINALES</th><th>Acciones</th></tr></thead>
      <tbody>
        <tr>
          <td><img src="tick.gif" alt="Aprobada"> 71.20 - Inform&aacute;tica General (3 Cr&eacute;ditos)</td>
          <td>3 Primer Cuat. 2024<br>3,5 Segundo Cuat. 2024<br>7 Primer Cuat. 2025</td>
          <td>3,00 (22-07-2025) Acta: 85425<br>6,50 (10-12-2025) Acta: 86158</td>
          <td></td>
        </tr>
        <tr>
          <td>81.67 - Log&iacute;stica E-commerce (3 Cr&eacute;ditos)</td>
          <td>4,5 Primer Cuat. 2025</td>
          <td>2,00 (10-12-2025) Acta: 11111</td>
          <td></td>
        </tr>
        <tr>
          <td>61.81 - Microeconom&iacute;a (3 Cr&eacute;ditos)</td>
          <td>4,5 Segundo Cuat. 2025</td>
          <td>2,00 (16-12-2025) Acta: 86240<br>2,00 (11-02-2026) Acta: 86622<br>4,75 (14-07-2026) Acta: 87405</td>
          <td></td>
        </tr>
        <tr>
          <td>11.85 - Toma de Decisiones (6 Cr&eacute;ditos)</td>
          <td>2 Primer Cuat. 2024</td>
          <td></td>
          <td></td>
        </tr>
      </tbody>
    </table>
  </body></html>`;
  const result = parseSgaProgress(html, materias);
  assert.deepEqual(result.statuses, {
    "11.85": "pendiente",
    "61.81": "aprobada",
    "71.20": "aprobada",
    "81.67": "regular",
  });
  assert.deepEqual(result.unknownCourseIds, []);
});

test("lee la copia real de Chrome: celdas con tabs, filas con rowspan y alt de la tilde", () => {
  // Así quedan el portapapeles (text/plain) al copiar una tabla con rowspan como la del SGA.
  const copied = [
    "Materia\tCURSADA",
    "Nota (Fecha)\tFINALES",
    "Nota (Fecha)\tAcciones",
    "Aprobada71.20 - Informática General (3 Créditos)\t3 Primer Cuat. 2024\t\t",
    "3,5 Segundo Cuat. 2024\t",
    "7 Primer Cuat. 2025\t3,00 (22-07-2025) Acta: 85425",
    "6,50 (10-12-2025) Acta: 86158",
    "Aprobada71.30 - Introducción a la tecnología informática (3 Créditos)\t9 Primer Cuat. 2024\t9,00 (06-07-2024) Acta: 82675\t",
    "81.26 - Comercio Exterior (3 Créditos) - Comisión A\t5,5 Segundo Cuat. 2026\t\t",
    "11.85 - Toma de Decisiones (6 Créditos) - Comisión A\t6,5 Segundo Cuat. 2026\t6,75 (17-12-2026) (No consolidada)\t",
    "81.67 - Logística E-commerce (3 Créditos)\t4,5 Primer Cuat. 2025\t2,00 (10-12-2025) Acta: 11111\t",
  ].join("\n");
  const result = parseSgaProgress(copied, materias);
  assert.deepEqual(result.statuses, {
    "11.85": "aprobada",
    "71.20": "aprobada",
    "71.30": "aprobada",
    "81.26": "regular",
    "81.67": "regular",
  });
  assert.deepEqual(result.unknownCourseIds, []);
});

test("reconoce formatos alternativos de cuatrimestre y de final aprobado", () => {
  const text = `
71.30 - Introduccion a la tecnologia informatica (3 Creditos)
8 1er. Cuatrimestre 2024
Aprobado (06/07/2024)
71.20 - Informatica General (3 Creditos)
10 1° Cuat. 2024
4 (06-07-2024)
11.85 - Toma de Decisiones (6 Creditos)
Cursando
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, {
    "11.85": "cursando",
    "71.20": "aprobada",
    "71.30": "aprobada",
  });
});

test("una cursada aprobada con el formato 1er. Cuatrimestre queda regular sin final", () => {
  const text = `
71.38 - Programacion web (3 Creditos)
Aprobado 1er. Cuatrimestre 2025
81.67 - Logistica E-commerce (3 Creditos)
4,5 2do. Cuat. 2025
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, { "71.38": "regular", "81.67": "regular" });
});

test("una cursada desaprobada sin final queda pendiente y el final desaprobado no aprueba", () => {
  const text = `
11.85 - Toma de Decisiones (6 Créditos)
2 Primer Cuat. 2024
81.67 - Logística E-commerce (3 Créditos)
6 Primer Cuat. 2024
2,00 (10-12-2025) Acta: 1
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, { "11.85": "pendiente", "81.67": "regular" });
});

test("si el código no está en el plan, empareja por nombre exacto", () => {
  const text = `
99.99 - Toma de Decisiones (6 Créditos)
8 Primer Cuat. 2024
8,00 (10-12-2024) Acta: 1
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, { "11.85": "aprobada" });
  assert.equal(result.entries[0].matchedByName, true);
  assert.deepEqual(result.unknownCourseIds, []);
});

test("la marca de aprobada se usa cuando no hay notas legibles", () => {
  const text = `
✔ 71.20 - Informática General (3 Créditos)
✔ 71.30 - Introducción a la tecnología informática (3 Créditos)
9 Primer Cuat. 2024
Aprobada 71.38 - Programación web (3 Créditos)
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, { "71.20": "aprobada", "71.30": "aprobada", "71.38": "aprobada" });
});

test("un ícono de advertencia o 'No aprobada' no se confunde con aprobada", () => {
  const text = `
⚠️ 81.26 - Comercio Exterior (3 Créditos)
5,5 Segundo Cuat. 2026
No aprobada 81.67 - Logística E-commerce (3 Créditos)
4,5 Primer Cuat. 2025
No aprobada 11.85 - Toma de Decisiones (6 Créditos)
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, {
    "11.85": "pendiente",
    "81.26": "regular",
    "81.67": "regular",
  });
});

test("el HTML con íconos de advertencia no aprueba de más", () => {
  const html = `
  <table><tbody>
    <tr><td><img alt="Regular"> 81.26 - Comercio Exterior (3 Créditos)</td><td>5,5 Segundo Cuat. 2026</td><td></td></tr>
    <tr><td><img alt="No aprobada"> 81.67 - Logística E-commerce (3 Créditos)</td><td>4,5 Primer Cuat. 2025</td><td></td></tr>
    <tr><td><img alt="Aprobada"> 71.30 - Introducción a la tecnología informática (3 Créditos)</td><td></td><td></td></tr>
  </tbody></table>`;
  const result = parseSgaProgress(html, materias);
  assert.deepEqual(result.statuses, {
    "71.30": "aprobada",
    "81.26": "regular",
    "81.67": "regular",
  });
});

test("una materia en curso sin notas queda cursando", () => {
  const plain = parseSgaProgress("Cursando71.20 - Informática General (3 Créditos)", materias);
  assert.deepEqual(plain.statuses, { "71.20": "cursando" });
  const html = parseSgaProgress(
    `<table><tr><td><img alt="Cursando"></td><td>71.20 - Informática General (3 Créditos)</td><td></td><td></td></tr></table>`,
    materias,
  );
  assert.deepEqual(html.statuses, { "71.20": "cursando" });
});

test("el HTML con etiquetas 'Cursada aprobada' no aprueba materias sin final", () => {
  const html = `
  <table><tbody>
    <tr><td><img alt="Cursada aprobada"></td><td>61.87 - Derecho Público y Privado I (3 Créditos)</td><td>6 Primer Cuat. 2026</td><td>2,00 (11-12-2026) Acta: 88251</td></tr>
    <tr><td><img alt="Cursada y final aprobados"> 81.29 - Gestión organizacional basada en procesos de negocio (6 Créditos)</td><td>7,5 Segundo Cuat. 2025</td><td>8,25 (17-12-2025) Acta: 86132</td></tr>
    <tr><td><img alt="Cursada aprobada"> 81.47 - Impuestos para la toma de decisiones I (3 Créditos)</td><td>6 Segundo Cuat. 2026</td><td></td></tr>
  </tbody></table>`;
  const result = parseSgaProgress(html, materias);
  assert.deepEqual(result.statuses, {
    "61.87": "regular",
    "81.29": "aprobada",
    "81.47": "regular",
  });
});

test("un fragmento HTML con spans e íconos también se lee", () => {
  const fragment = parseSgaProgress(
    `<span aria-label="Aprobada"></span><span>71.20 - Informática General (3 Créditos)</span>`,
    materias,
  );
  assert.deepEqual(fragment.statuses, { "71.20": "aprobada" });
});

test("una tilde en su propia línea marca a la materia siguiente", () => {
  const result = parseSgaProgress("☑️\n81.32 - Análisis funcional de aplicaciones informáticas (3 Créditos)", materias);
  assert.deepEqual(result.statuses, { "81.32": "aprobada" });
});

test("las etiquetas 'Cursada y final aprobados' y 'Cursada aprobada' no se mezclan entre materias", () => {
  const text = `
Año 2 - Cuatrimestre 2
Materia	CURSADA	FINALES	Acciones
Nota (Fecha)	Nota (Fecha)
61.82 - Macroeconomía (3 Créditos)			
Cursada aprobada	
7 Primer Cuat. 2026
2,00 (20-07-2026) Acta: 87685
5,50 (21-12-2026) (No consolidada)
61.87 - Derecho Público y Privado I (3 Créditos)			
Cursada aprobada	
6 Primer Cuat. 2026
2,00 (17-07-2026) Acta: 87728
2,00 (11-12-2026) Acta: 88251
Cursada y final aprobados 81.29 - Gestión organizacional basada en procesos de negocio (6 Créditos)			
7,5 Segundo Cuat. 2025
8,25 (17-12-2025) Acta: 86132
81.47 - Impuestos para la toma de decisiones I (3 Créditos)			
Cursada aprobada	
6 Segundo Cuat. 2026
81.72 - Introducción a la realidad virtual (1 Créditos)			
Cursada y final aprobados 81.73 - Introducción a la IOT (1 Créditos)			
Aprobado Primer Cuat. 2026
9,00 (27-04-2026) Acta: 86862
81.89 - Taller de Sistemas Integrados de Gestión Empresaria II (3 Créditos)			
Cursada y final aprobados 81.91 - Inteligencia Artificial Aplicada a los Negocios (3 Créditos)			
10 Segundo Cuat. 2026
9,50 (18-12-2026) Acta: 88490
94.63 - Epistemología y Heurística (3 Créditos)			
Cursada aprobada	
7 Primer Cuat. 2026
Ausente (13-07-2026) Acta: 87775
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, {
    "61.82": "aprobada",
    "61.87": "regular",
    "81.29": "aprobada",
    "81.47": "regular",
    "81.73": "aprobada",
    "81.91": "aprobada",
    "94.63": "regular",
  });
  assert.equal(result.statuses["81.72"], undefined);
  assert.equal(result.statuses["81.89"], undefined);
});

test("varias filas de la misma materia se quedan con el mejor estado", () => {
  const text = `
11.85 - Toma de Decisiones (6 Créditos)
2 Primer Cuat. 2024
11.85 - Toma de Decisiones (6 Créditos)
4 Primer Cuat. 2025
11.85 - Toma de Decisiones (6 Créditos)
✔ 11.85 - Toma de Decisiones (6 Créditos)
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, { "11.85": "aprobada" });
});

test("un texto ajeno al SGA no inventa materias", () => {
  const result = parseSgaProgress("Hola, esto es cualquier cosa\ncon números 12.34 sueltos\nFecha 17.12.2026", materias);
  assert.deepEqual(result.entries, []);
  assert.deepEqual(result.unknownCourseIds, []);
});

test("acepta filas del Analítico de notas con la nota final", () => {
  const text = `
Analítico de notas
Materia Nota Fecha Acta
71.20 - Informática General (3 Créditos)
7 22/07/2025 Acta: 85425
81.67 - Logística E-commerce (3 Créditos)
4,50 (10/12/2025) Acta: 11111
`;
  const result = parseSgaProgress(text, materias);
  assert.deepEqual(result.statuses, { "71.20": "aprobada", "81.67": "aprobada" });
});

test("previewSgaProgress separa cambios de materias que ya coinciden", () => {
  const result = parseSgaProgress(SGA_TEXT, materias);
  const preview = previewSgaProgress(result, { "71.20": "aprobada", "81.67": "pendiente" });
  assert.deepEqual(preview.changes.map((entry) => [entry.courseId, entry.previous, entry.status]), [
    ["71.30", "pendiente", "aprobada"],
    ["71.90", "pendiente", "aprobada"],
    ["81.67", "pendiente", "regular"],
    ["93.20", "pendiente", "aprobada"],
  ]);
  assert.deepEqual(preview.unchanged.map((entry) => entry.courseId), ["11.85", "71.20"]);
});
