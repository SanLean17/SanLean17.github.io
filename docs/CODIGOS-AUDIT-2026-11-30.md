# Auditoría CÓDIGOS — 30/11/2026

## Diagnóstico previo a modificar el pipeline

Base examinada: `84fdc09` de main. Alcance exclusivo: CÓDIGOS público.
Se preservan histórico, revisión manual, fuentes autorizadas y NightLight apagado.

### HARTSHORNE: cronología y reproducción exacta

- Publicación oficial: https://bsky.app/profile/deadbydaylight.com/post/3n3kcrpck7o2a
- Fecha devuelta por la API: 2026-11-30T18:00:27.831Z (15:00 Argentina).
- Último análisis auditado: run 46455303418, 2026-11-30T15:52:43.734Z,
  anterior a la publicación. El FULL de 13:23 también era anterior.
- La publicación contiene HARTSHORNE en texto y alt, además de la imagen.
  El clasificador anterior devuelve CONFIRMED y Bunny Ride Charm. No hay
  evidencia de que ese run haya omitido una publicación que aún no existía.
- Reproducción con esa misma respuesta API: `officialPost` encuentra una imagen,
  `collect` devuelve `imageScanned:0`, y el lector OCR no se llama: la rama
  `candidatePattern.test(text + alt)` ejecuta `continue`. Es una omisión
  intencional de OCR cuando el texto parece suficiente, no un error de Tesseract.
- FAST anterior inspeccionaba desde el éxito previo menos dos horas; en la
  ventana del run citado no había nuevas publicaciones de DBD. Descargar una
  página de 100 elementos no implica inspeccionar sus 100 publicaciones.
- No se dispone de un inventario por imagen de la caché de los runs antiguos:
  no es posible atribuir todos los ceros de FULL a una razón única demostrada.

### Defectos comprobados en código y respuestas reales

1. Caché OCR por URI de publicación (`{text}`), sin URL/CID, versión, fecha ni
   resultado por imagen. Una entrada vacía evita reintentos indefinidamente.
2. Solo dos imágenes por post; terminar al encontrar el primer código marca
   igualmente el post como procesado. Un límite de ocho puede dejar trabajo
   incompleto sin reflejarlo en salud ni recuperarlo en FAST.
3. FULL usa la misma caché y el mismo límite visual de 14 días. El número cero
   no diferencia caché válida, imagen ignorada, ausencia de imágenes o errores.
4. La API real incluye `app.bsky.embed.gallery#view` con `items` de tipo
   `viewImage` (post 3n362lrcbh226, siete imágenes). El adaptador anterior solo
   lee `embed.images`/`embed.media.images`, perdiendo esas siete imágenes.
5. `runCycle` considera completo todo resultado resuelto de `collect`, incluso
   con errores de OCR o trabajo pendiente, y avanza lastCompleteSuccessAt,
   lastFullAt y lastDailyAt. publish-health solo cuenta fuentes, no cobertura.
6. La Wiki valida metadatos pero no que la respuesta de contenido contenga todas
   las revisiones solicitadas. Una respuesta parcial puede producir falsa salud.
7. `before January 1st` en un post de noviembre pierde su fecha por el salto de
   año; queda sin plazo aunque la imagen pueda aportar el año explícito.
8. OCR devuelve texto sin confianza por palabra. No hay evidencia suficiente
   para distinguir una lectura sólida de una confusión O/0 o I/1.

La reparación debe demostrar cobertura, no exigir artificialmente OCR > 0.
Un cero con caché por imagen válida o sin imágenes elegibles puede ser correcto.
No se agrega HARTSHORNE manualmente: debe entrar por el motor y fuentes reales.

## Arquitectura implementada

- `image-inspection.mjs`: seguimiento por URL/CID oficial, versión OCR 2,
  fecha de procesamiento, resultado, texto, confianza, hash SHA-256 y backlog.
  Una URL vista no acredita procesamiento. La caché antigua por post no cuenta.
- Toda imagen adjunta oficial reciente es elegible, aunque su texto sea genérico
  o el código ya figure en texto/alt. Galerías propias se incluyen; contenido de
  cuentas citadas, enlaces externos y fotogramas de videos no se usan como OCR.
- Ventana visual de 30 días, 8 imágenes FAST / 16 FULL o DAILY por ejecución,
  con presupuesto de 180 segundos. Lo pendiente persiste y marca DEGRADED,
  incluso si el presupuesto impide hacer una sola imagen. Se prioriza contexto
  de canje y después publicaciones nuevas. No se abandona una galería al detectar
  el primer código. Un post pendiente fuera del feed se verifica por getPosts.
- FAST vuelve a consultar una ventana reciente independiente del cursor de
  imágenes y procesa nuevas/pedientes; FULL cada seis horas recupera hasta
  150 días de texto y refresca Wiki; DAILY cada 24 horas recupera un año de texto,
  verifica publicaciones del catálogo activo y refresca Wiki. La ventana visual
  limita descargas en los tres modos. Los modos amplios solo avanzan al completarse.
- Caché positiva válida reutilizable por CID; negativos se reinspeccionan en
  FULL/DAILY después de siete días. Errores no se guardan como éxito: reintento
  desde 30 minutos. Caché perdida/corrupta/versionada vuelve a reconciliación
  amplia, sin inventar marcas de procesamiento. Persistencia compartida v3.
- Tesseract real con TSV, dos segmentaciones (11 y 6). Para confirmar un código
  exclusivamente visual se exige acuerdo exacto y confianza mínima 85 en código
  y contexto de ambas lecturas. No se sustituyen 0/O, 1/I o 5/S. Un candidato
  sin ese respaldo va a REVIEW; confirmar requiere identidad oficial y contexto.
  Dos lecturas concordantes reducen errores, no prueban el canje dentro del juego.
- Descargas limitadas a CDN de la identidad oficial, sin redirecciones, con
  tipo MIME, límite de 5 MB y timeouts. No se añade ningún servicio de OCR externo.

## Salud, persistencia y recuperación

`schemaVersion:1` se conserva; `functionalVersion:2` acredita nuevas reglas.

- SUCCESS: todas las fuentes configuradas acreditan cobertura; imágenes
  elegibles = procesadas + caché verificada; sin pendientes ni errores.
- DEGRADED: alguna fuente utilizable, pero falta cobertura, una publicación no
  puede verificarse, OCR falla/no está disponible, hay presupuesto pendiente o
  métricas inconsistentes. No avanza lastCompleteSuccessAt/lastFullAt/lastDailyAt.
- FAILURE: ninguna fuente utilizable o fallo crítico de cálculo/persistencia/
  publicación. Las expiraciones locales se calculan incluso con fuentes caídas.
- El proceso puede terminar técnicamente bien al conservar trabajo parcial:
  `Codigos-health` queda NEUTRAL con título DEGRADED, nunca success. El resumen,
  JSON y `?debug=1` distinguen ambos resultados. Fallo crítico produce failure.
- Health conserva intentos, último éxito realmente completo, posts obtenidos,
  inspeccionados y nuevos, candidaturas, imágenes descubiertas/elegibles/nuevas/
  cacheadas/pendientes, errores, motivos de skip, evidencia OCR acotada y expiraciones.
- La agenda usa exclusivamente timestamps funcionales versión 2. Respeta trabajos
  en curso y cooldown progresivo de 30, 60 y 180 minutos; también cuenta intentos
  de Actions que fallaron antes de poder escribir health. Un workflow verde
  sin diagnóstico completo no evita la recuperación. El cron sigue siendo
  best-effort de GitHub: principal :23, respaldo :07/:37; no garantiza cada hora.
- Solo se guarda la caché tras publicar correctamente. Health durable tiene
  prioridad sobre timestamps de caché. Rebase/retry y comprobación de ascendencia
  remota verifican publicación. No se comitea al omitir una consulta; el catálogo
  mantiene updatedAt si no cambia. Los commits de health de análisis reales son
  necesarios para diagnóstico/recuperación, aunque no haya códigos nuevos.
- Workflow manual admite modo y force para auditoría controlada. Force no es
  usado por la agenda. Artefactos de diagnóstico duran 14 días.

## Catálogo y vencimientos

- Se conserva CONFIRMED/REVIEW y prioridad de fuentes oficiales. Un resultado OCR
  dudoso no equivale a un fallo técnico si la imagen se inspeccionó correctamente.
- Vencimiento por fecha se ejecuta sin red. Un anuncio oficial textual explícito
  de caducidad archiva un código conocido, sin importar históricos nuevos.
- Enero tras una publicación de fin de año se admite solo si la fecha siguiente
  está dentro de 90 días; se registra inferencia de año. El convenio `before`
  corresponde al inicio del día UTC, no a una hora oficial inventada.
- Sin plazo/permanencia explícita: las entradas confirmadas sin evidencia reciente
  pasan a REVIEW después de 30 días desde el anuncio/evidencia, nunca a expired
  por antigüedad. Permanente requiere declaración explícita o decisión histórica
  ya registrada. No se reinicia ese plazo por releer la misma publicación.
- Los archivados no se reactivan automáticamente. Una revisión existente tampoco
  se levanta por metadata o por nueva consulta: hace falta una decisión documentada.
- MISSBEHAVIOURWEPLAY2026 permanece REVIEW; MISSBEHAVIOURGC2026,
  GRASPINGTHEDARKNESS y NIGHTSHIFT conservan el archivo anterior. NightLight sigue
  enabled/canConfirm/canPublish=false, sin consultas ni importación de historial.

## Validación

Pruebas estables: texto, alt, imagen, texto genérico, imagen irrelevante,
confianza OCR, errores/ausencia, caché válida/antigua, cambio de CID, galerías,
presupuesto, FAST/FULL/DAILY, fuentes parciales/caídas, caducidad sin red,
permanencia/vigencia desconocida, reactivación bloqueada, cobertura incompleta,
agenda/cooldown, respuestas Wiki incompletas y publicación fallida.

Referencias de implementación: API oficial Bluesky y formato TSV documentado en
https://tesseract-ocr.github.io/tessdoc/Command-Line-Usage.html#tsv-output

La ejecución real y sus métricas se registrarán al completar la publicación.
