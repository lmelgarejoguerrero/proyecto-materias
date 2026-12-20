# ITBA SGA · Exportador de horarios

Extensión local Manifest V3 para Brave y Chrome. Recorre secuencialmente las materias que aparecen en **Materias de grado disponibles**, abre cada detalle, extrae comisiones, horarios, aulas y cupos, vuelve mediante **Cancelar** y genera un JSON local. Si configurás la clave de publicación, además guarda el snapshot en la web para todos.

## Seguridad

- Sólo se ejecuta en `https://sga.itba.edu.ar/app2/*`.
- No lee ni almacena usuario, contraseña, cookies, URLs de sesión ni docentes.
- No selecciona radios y nunca pulsa **Confirmar**.
- Ejecuta un único recorrido visible y secuencial; no hace consultas paralelas.
- No pide el permiso `tabs`: sólo accede a la URL de la pestaña del SGA y de la web de horarios.
- La clave de publicación queda en `chrome.storage.local` con acceso restringido a contextos confiables (popup y service worker); los content scripts no pueden leerla.
- Una materia que no se puede abrir queda registrada con error y el recorrido sigue con las demás. Si no se puede leer ninguna, o el SGA muestra una pantalla desconocida, el recorrido se pausa sin publicar nada.

## Instalación local

1. Abrir `brave://extensions` o `chrome://extensions`.
2. Activar **Modo desarrollador**.
3. Elegir **Cargar descomprimida**.
4. Seleccionar esta carpeta: `extension/sga-horarios`.

## Uso

1. Abrir la pantalla de matriculación del SGA donde aparece **Materias de grado disponibles**.
2. Abrir la extensión y pulsar **Actualizar desde el SGA**.
3. Mantener abierta la pestaña mientras recorre las materias.
4. La primera vez, pegar la clave privada de publicación y pulsar **Guardar**.
5. Al terminar, la extensión publica el snapshot en `/api/horarios/sga` y reutiliza (o abre) la pestaña del planificador.
6. **Descargar copia JSON** queda como respaldo opcional.

### Pausas y reanudación

Si el SGA muestra una pantalla inesperada, la sesión expira o se pulsa **Detener**, el avance queda guardado. Volver al listado de matriculación, abrir la extensión y pulsar **Reanudar recorrido**: se retoma desde la primera materia pendiente sin releer las ya procesadas. **Empezar de nuevo** descarta el avance y comienza otro recorrido.

## Pruebas

```bash
npm run test:extension
```

`parser.test.mjs` cubre el parseo de materias, comisiones, horarios y aulas (incluido un snapshot real del SGA) y `background.test.mjs` simula el SGA y Chrome para verificar el recorrido completo, la expansión de orientaciones, los errores por materia, la pausa/reanudación y la publicación.
