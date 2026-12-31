# Mi carrera · Plan L20

Tablero personal para organizar la Licenciatura en Gestión de Negocios: materias, correlativas, minors y horarios. Construido con Next.js 16, React 19, TypeScript y Tailwind CSS 4.

## Qué permite hacer

- **Mi avance:** ver un resumen compacto de créditos aprobados, materias en curso, regulares y materias habilitadas, y consultar las 153 materias del catálogo con búsqueda, filtros por estado y vista de tarjetas o lista. El botón **Seleccionar** permite marcar varias materias visibles y cambiarles el estado en bloque, con deshacer. El botón **Importar desde SGA** convierte la Historia académica pegada o subida en estados (`aprobada`, `regular`, `cursando`, `pendiente`), sin guardar notas: muestra los cambios detectados, deja destildar o corregir el estado destino de cada materia y recién aplica al confirmar. El detalle de materia permite cambiar estados, deshacer y navegar por las correlativas. El botón **Armar cuatrimestre** del encabezado lleva directo al planificador.
- **Mis electivas:** comparar cuatro minors, conservar la selección al cambiar de línea y ver créditos aprobados, planificados, faltantes y excedentes. La selección sigue visible aunque una materia esté inactiva.
- **Planificador:** organizar cuatrimestres actuales, futuros e históricos y proyectar requisitos. Las materias se mueven con el selector **Mover a** o arrastrándolas entre cuatrimestres; antes de mover se avisa si la materia queda sin correlativas o si otra materia del plan deja de cumplirlas. **Agregar materia** agrupa las disponibles por año y cuatrimestre del plan, con el año fijo al desplazarse. El botón de pin de cada materia la fija en su cuatrimestre para que **Armar plan sugerido** no la mueva; las demás materias se acomodan a su alrededor. Hay deshacer/rehacer, un escenario guardado para comparar cargas y materias antes y después, y **Armar plan sugerido** distribuye las materias pendientes según correlativas, créditos y oferta publicada, comenzando por el cuatrimestre en curso o por el siguiente si las clases ya terminaron (30/6 y 30/11).
- **Horario:** ver la semana o la agenda móvil, elegir comisiones, detectar cruces y bloquear horarios fijos. El **ajuste automático de comisiones** busca la mejor combinación compatible con bloqueos, cruces y tiempos de traslado entre sedes, y la recalcula al agregar o quitar bloqueos o materias. Se puede pausar por cuatrimestre; una comisión elegida a mano se prioriza mientras sea compatible. El pin de comisión la deja fija: el ajuste automático y **Buscar mejor combinación** no la cambian, aunque se informe si se superpone con un bloqueo. Las materias y comisiones fijadas se conservan al cambiar de cuatrimestre sólo cuando siguen siendo válidas.
- **Mis datos:** descargar y restaurar copias JSON. La importación valida todos los apartados antes de escribir y ofrece un resumen para confirmar. La copia incluye estados, minors, planificación, comisiones, bloqueos, cuatrimestres con ajuste automático pausado y materias o comisiones fijadas.
- **Sugerencias:** el botón **Dejame tu sugerencia** del pie y de **Mis datos** abre un formulario que envía el mensaje por mail directo a `lmelgarejoguerrero@itba.edu.ar`. El nombre y el email de quien escribe son opcionales; si deja su email, se configura como dirección de respuesta. Si el envío falla, el texto se conserva y se ofrece un enlace `mailto:` con el mensaje ya escrito.
- Tema claro/oscuro, barra de navegación inferior en móvil, navegación por teclado con foco al cambiar de vista y diálogos con foco contenido y cierre con Escape. Respeta `prefers-reduced-motion` y usa controles táctiles de al menos 40 px.

## Desarrollo local

Requiere Node.js 20.9 o superior y npm.

```sh
npm ci
npm run dev
```

Abrí http://localhost:3000. El catálogo y el seguimiento de progreso no necesitan credenciales. Los horarios consultan CEITBA y cuentan con una copia SGA incluida en `src/data/sgaHorarios.json`.

```sh
npm run check       # ESLint, TypeScript y pruebas de regresión
npm run test:e2e    # Pruebas de navegador con Playwright + axe
npm run build       # Compilación de producción
npm start           # Ejecutar la compilación
```

Las fuentes (Instrument Sans, Schibsted Grotesk y DM Mono) se cargan con `next/font/local` desde `src/app/fonts/`, por lo que el build no depende de Google Fonts.

La integración continua de GitHub Actions ejecuta `npm run check`, `npm run build` y `npm run test:e2e` en Ubuntu usando el Chrome del sistema. Las pruebas E2E usan el Chrome instalado en el sistema (`channel: "chrome"`), sin descargar navegadores. Si no hay un servidor en `http://localhost:3000`, Playwright levanta `npm run dev` automáticamente; para apuntar a otro servidor se puede definir `E2E_BASE_URL`. La oferta de horarios se sirve desde `e2e/fixtures/horarios.json`, por lo que las pruebas no dependen de la red. Cubren el plan sugerido, el ajuste automático de comisiones, los bloqueos, las materias y comisiones fijadas, el movimiento de materias con aviso de correlativas, deshacer/rehacer, escenarios, la importación desde SGA, el cambio de estado en bloque, la exportación y restauración de copias, la coordinación de comisiones con amigos, el formulario de sugerencias, el avance simplificado y accesibilidad WCAG AA con axe en escritorio, móvil y modo oscuro.

## Progreso y reglas

Los estados son `pendiente`, `cursando`, `regular` y `aprobada`. Una correlativa de tipo `cursada` admite regular o aprobada; una de tipo `final` requiere aprobada. Los mínimos de créditos consideran materias aprobadas.

El porcentaje del título respeta la distribución del plan: 132 créditos obligatorios, 27 de Gestión, 30 de Tecnología y 3 de proyecto final. Los créditos excedentes en una categoría no compensan otra. Alcanzar el total de créditos no valida automáticamente requisitos de cero créditos ni la graduación.

El estado de próxima habilitación supone regularizar las materias en curso. La proyección del planificador supone aprobar las materias previstas en cuatrimestres anteriores, siempre que sus propios requisitos se cumplan. Las materias del mismo cuatrimestre no se habilitan entre sí.

El minor combina 27 créditos de la línea (la totalidad de sus materias) y 30 libres. Dentro de esos mismos 57 créditos se requieren 27 de Gestión y 30 de Tecnología; no son cuatro totales que se suman.

El plan sugerido se arma desde el cuatrimestre actual y extiende la línea de tiempo si hace falta. Toma como máximo 24 créditos por cuatrimestre al elegir materias nuevas (hasta 30 si ya hay materias en curso), ubica las materias en curso en el cuatrimestre actual y respeta la oferta publicada disponible para cada período. Las materias fijadas se conservan en su cuatrimestre (aunque la oferta publicada no las liste o queden más allá del horizonte pedido) y las demás se acomodan a su alrededor; si una fijación deja requisitos pendientes o supera el máximo de créditos, se avisa o se omite según el caso. Si hay un minor seleccionado, busca cubrir también sus 27 créditos y los 30 libres; las materias que no se pueden ubicar se informan con el motivo. Reemplazar la planificación conserva las comisiones de las materias que quedan en el mismo cuatrimestre, los bloqueos horarios y las materias y comisiones fijadas, guarda el plan anterior como escenario para compararlo y puede deshacerse mientras no se edite el plan manualmente.

El ajuste automático de comisiones está activo por defecto en cada cuatrimestre con materias planificadas. Busca la combinación que evita bloqueos, cruces y traslados imposibles entre sedes (SDF ↔ SDT/SDR: 30 minutos; SDT ↔ SDR: 10 minutos; misma sede o virtual: 0), y entre combinaciones válidas prioriza conservar las comisiones actuales —especialmente una elegida a mano—, usar menos días de clase y dejar menos huecos. Las comisiones fijadas se mantienen siempre: el resto se acomoda a su alrededor y, si la fijada choca con un bloqueo u otra materia, se informa el conflicto. Se recalcula al agregar o quitar materias, al modificar bloqueos, al fijar o liberar una comisión y al aplicar el plan sugerido. Pausarlo, elegir una comisión vacía, seleccionar una comisión concreta, fijar materias o comisiones queda guardado en la planificación y se incluye en las copias (versión 3).

## Guardado y copias

Los datos se guardan en `localStorage` de este navegador y este origen. No hay cuenta ni sincronización automática entre dispositivos. El progreso de materias se actualiza entre pestañas del mismo origen.

Desde **Mis datos → Descargar copia** se exportan estados, minor, electivas y planificación con comisiones, bloqueos, cuatrimestres con ajuste automático pausado y fijaciones. Para llevarlos a otro dispositivo, usá **Restaurar copia**. Se admiten los formatos históricos `storage`, `storageDump` y `appState`, con versiones 1 a 3 y un máximo de 1 MB.

Si el navegador bloquea el guardado, la interfaz lo informa. El progreso de materias puede exportarse desde memoria aunque el almacenamiento no esté disponible; esa copia parcial se identifica en el aviso. La elección de minor y la planificación sin guardar deben conservarse antes de salir de sus vistas.

## Sugerencias por mail

El formulario de sugerencias envía el mensaje desde `POST /api/sugerencias` usando [Resend](https://resend.com). Para habilitarlo en producción:

1. Creá una cuenta en Resend con `lmelgarejoguerrero@itba.edu.ar` (con ese remitente de prueba solo se puede enviar a esa misma casilla).
2. Generá una API key y agregala como variable de entorno `RESEND_API_KEY` en Vercel (nunca con prefijo `NEXT_PUBLIC_`).
3. Opcional: si verificás un dominio propio en Resend, configurá `SUGGESTION_FROM_EMAIL` con el remitente verificado, por ejemplo `Mi carrera <sugerencias@tudominio.com>`.

Mientras `RESEND_API_KEY` no esté configurada, la API responde con un error claro y el formulario ofrece el enlace `mailto:`. La API valida y normaliza los campos, limita los envíos repetidos por IP, descarta envíos con un campo trampa y no guarda los mensajes en el servidor.

## Horarios del SGA

Para actualizar la copia incluida:

```sh
npm run import:sga -- /ruta/al/archivo-exportado.json
```

La extensión que obtiene los horarios está documentada en [extension/sga-horarios/README.md](extension/sga-horarios/README.md).

La publicación remota de horarios es opcional. Requiere configurar en el servidor `SGA_IMPORT_TOKEN` y las credenciales de Vercel Blob (`BLOB_READ_WRITE_TOKEN` o la configuración OIDC del proyecto). Nunca deben exponerse con prefijo `NEXT_PUBLIC_` ni incluirse en el repositorio. La extensión publica en `POST /api/horarios/sga` usando autorización Bearer.

Los horarios sincrónicos virtuales participan en la detección de cruces. Las actividades explícitamente asincrónicas se muestran por separado. La oferta de otro período se etiqueta como referencia; confirmá disponibilidad y cupos en el SGA antes de inscribirte.

## Estructura

- `src/components/`: tablero, minors, planificador y detalle de materia.
- `src/hooks/useProgreso.ts`: integración del progreso con React.
- `src/lib/`: reglas académicas, persistencia, backups y transformación de horarios.
- `src/data/`: plan, metadatos de minors y snapshot SGA.
- `src/app/api/horarios/`: consulta y actualización de horarios.
- `src/app/api/sugerencias/`: envío del formulario de sugerencias por mail.
- `tests/`: pruebas de reglas, persistencia, restauración, planificación y asignación de comisiones.
- `e2e/`: pruebas Playwright de flujos de usuario y accesibilidad, con su fixture de horarios.
- `extension/sga-horarios/`: extensión y pruebas de su parser.

Las pruebas unitarias transpilan los módulos TypeScript en memoria utilizando la dependencia existente; no requieren navegador, base de datos ni credenciales. Las pruebas E2E usan Playwright con el Chrome del sistema y un fixture local de horarios.
