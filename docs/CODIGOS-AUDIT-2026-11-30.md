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

## Evidencia de producción y correcciones de la validación

Los horarios siguientes están en Argentina (UTC−3), 30/11/2026.

| Ejecución | Modo | Hora | Descubiertas | Elegibles | OCR nuevos correctos | Caché verificada | Pendientes | Errores OCR | Resultado funcional |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| [46489618073](https://github.com/SanLean17/SanLean17.github.io/actions/runs/46489618073) | DAILY, migración | 15:55 | 575 | 44 | 16 | 0 | 28 | 0 | DEGRADED |
| [46541358380](https://github.com/SanLean17/SanLean17.github.io/actions/runs/46541358380) | DAILY, recuperación | 20:59 | 576 | 45 | 16 | 16 | 13 | 0 | DEGRADED |
| [46541623005](https://github.com/SanLean17/SanLean17.github.io/actions/runs/46541623005) | FULL controlado | 21:01 | 218 | 45 | 13 | 32 | 0 | 0 | SUCCESS |
| [46542068635](https://github.com/SanLean17/SanLean17.github.io/actions/runs/46542068635) | DAILY completo | 21:04 | 576 | 45 | 0 | 45 | 0 | 0 | SUCCESS |
| [46542303884](https://github.com/SanLean17/SanLean17.github.io/actions/runs/46542303884) | FAST controlado | 21:06 | 45 | 45 | 0 | 45 | 0 | 0 | SUCCESS |

Descubiertas cuenta imágenes del conjunto inspeccionado, incluso fuera de los
30 días visuales; FULL y DAILY tienen distintas ventanas de texto. Una nueva
publicación agregó una imagen entre la primera y la segunda ejecución. En total
se procesaron 45 imágenes distintas (16 + 16 + 13). DAILY posterior no repitió
OCR: las 45 tenían prueba de procesamiento. Esto demuestra un cero justificado,
a diferencia de una imagen ignorada o una caché antigua sin evidencia.

Los dos DEGRADED publicaron `Codigos-health: neutral`, título `CÓDIGOS: DEGRADED`;
no adelantaron la marca global completa. FULL sí la adelantó a
`2026-12-01T00:01:21.412Z`. DAILY completo actualizó también lastDailyAt a
`2026-12-01T00:04:33.386Z`. No basta con mirar el success técnico del job.

### Prueba real HARTSHORNE

- Ingreso automático en el primer DAILY, sin edición manual del catálogo.
- Imagen de la publicación oficial `3n3kcrpck7o2a` realmente descargada y pasada
  por Tesseract. Ambas segmentaciones leyeron `USE CODE HARTSHORNE`.
- Confianza de la palabra HARTSHORNE: 91.199081 y 92.133247. El criterio completo
  de contexto OCR fue conservador: `reliableCandidates: []`. Se detectó el
  candidato visual, pero la confirmación automática se respaldó en el texto y
  alt oficiales, que también contienen el código. Esta publicación no demuestra
  por sí sola la confirmación de un código exclusivamente visual; ese caso se
  verifica con fixtures de dos lecturas fiables y con lecturas dudosas a REVIEW.
- Decisión registrada: CONFIRMED; `catalogPresent: true`, `catalogStatus: active`.
- Recompensa: Bunny Ride Charm. `expiresAt: 2027-01-01T00:00:00.000Z`, política
  existente de inicio UTC para “before January 1st”, sin atribuir una hora exacta
  a Behaviour. La Wiki, revisión 195954 de 19:05 UTC, corroboró después el rango
  30 November 2026 – 1 January 2027 y aportó la segunda imagen de la galería.
- El catálogo pasó de 29 a 30 códigos. Ninguna entrada anterior desapareció ni
  cambió de estado. Cero códigos archivados reactivados. Los 44 códigos del
  catálogo comunitario histórico conservan su tratamiento previo.
- No se realizó un canje dentro del juego; se acredita el anuncio oficial y su
  procesamiento automático, no la respuesta de los servidores de canje.

### Dos problemas encontrados al validar de extremo a extremo

1. El primer dispatch forzado, [46541102847](https://github.com/SanLean17/SanLean17.github.io/actions/runs/46541102847),
   falló antes de consultar fuentes: `CODE_FORCE_SCAN=true` afectaba dos pruebas
   de agenda. `shouldScan` ahora recibe la opción explícitamente; solo `due.mjs`
   lee la variable. Suite completa: 107/107 incluso con el entorno forzado.
   Corrección publicada: `599bc48e5f6b38e3e5acb29177e0f6cfd8a3143a`.
2. El navegador mostró “1 de enero de 2026” aunque el catálogo ya guardaba 2027:
   `expiryLabel` reconstruía el año desde la publicación. Ahora prioriza la fecha
   conciliada; regresión estable y versión de recurso actualizada. Corrección:
   `fdfb63f7390622dc5e885e444f867b760aca3932`. No se rediseñó la tarjeta.

Suite relevante de Actions: 94/94; suite local completa: 107/107. Incluye los
modos FAST/FULL/DAILY con fixtures y las 24 situaciones pedidas. Pruebas de
navegador de publicación a 1440/390 px y galerías a 1440/900/390/320 px, incluidas
imágenes fallidas, pasaron. `git diff --check` correcto. Los archivos publicados
se comprobaron por SHA de blob y por igualdad del árbol con la copia validada.

## Índice de los 30 puntos solicitados

1. Causa raíz: diagnóstico inicial y cronología exacta; no atribuir al run previo una publicación futura.
2. OCR cero: salto por texto/alt suficiente, ventanas y caché antigua; faltaban motivos e inventario.
3. Archivos: workflow principal; scripts `agenda`, `due`, `catalog`, `detector`, `engine`, `image-ocr`, `image-inspection` (nuevo), `health` (nuevo), `publish-health`, `reconcile`, `update`, fuentes Bluesky/Wiki; `codigos.js`, `index.html`, `presentation.mjs`; tests de agenda, multisource, safety, dbd-codes y pipeline (nuevo); esta auditoría y CODIGOS-LAB. Los tres JSON de catálogo/review/health fueron generados por Actions.
4. Arquitectura: recolección oficial, inspección incremental de imágenes, clasificación, conciliación, cobertura funcional y publicación verificada.
5. FAST: novedades y pendientes con ventana visual independiente; máximo 8 OCR nuevos.
6. DAILY: un año textual, publicaciones activas revalidadas, Wiki y hasta 16 OCR nuevos.
7. FULL: 150 días textuales, recuperación visual de 30 días y pendientes anteriores; hasta 16 OCR nuevos.
8. OCR real: dos pasadas Tesseract TSV, candidato/contexto/confianza; prueba HARTSHORNE arriba.
9. Evitar repetición: URL/CID, versión, fecha y resultado exitoso comprobable.
10. Recuperación: backlog persistente, caché antigua invalidada, negativos revisados a siete días y agenda con espera.
11. SUCCESS: cobertura completa de fuentes e imágenes, conciliación y publicación verificadas.
12. DEGRADED: fuente parcial, OCR/error/presupuesto pendiente, cursor o respuesta incompletos.
13. FAILURE: ninguna fuente utilizable o fallo crítico de procesamiento/persistencia/publicación.
14. Health: functionalVersion 2, resultado, timestamps, cobertura, contadores, motivos y evidencia acotada.
15. Agenda: usa éxito funcional; concurrencia y espera progresiva de 30/60/180 minutos.
16. Nuevos: identidad y evidencia oficiales; suficientes a CONFIRMED, dudosos a REVIEW.
17. Vencidos: fecha local incluso sin red; anuncio explícito oficial sobre un código conocido.
18. Sin vencimiento: no implica permanente; a REVIEW tras 30 días sin evidencia de vigencia/permanencia.
19. Reactivación: archivo y retenciones de revisión protegidos; la Wiki no levanta esas retenciones.
20. MISSBEHAVIOURWEPLAY2026: REVIEW, sin fecha inventada, no visible como activo; no se afirma que esté vencido.
21. NightLight: enabled/canConfirm/canPublish=false, sin recolector ni solicitudes nuevas.
22. Tests: 94 relevantes y 107 totales correctos, más comprobaciones de navegador.
23. FAST: fixtures correctos y run real 46542303884 completo; 38 publicaciones inspeccionadas, 45 imágenes en caché acreditada, Wiki revisada sin descargar contenido sin cambios.
24. DAILY: migración incompleta reconocida y posterior revisión completa real, tabla de ejecuciones.
25. FULL: recuperación real de 13 pendientes, 32 imágenes en caché y cero errores.
26. Código nuevo: HARTSHORNE automático, OCR real y confirmación textual oficial, sin inserción manual.
27. Métricas reales: tabla superior, con descubiertas y elegibles separadas.
28. Actions final: Update DBD codes 46542303884 SUCCESS técnico y funcional; datos en `787bf6a4e0b2da32673736593780572bf50c06ed`; Pages 46542355308 SUCCESS. Verificación de la web publicada a 1440/390 px: fecha 2027 correcta, imagen cargada, DIABLO archivado, WEPLAY ausente y debug SUCCESS.
29. Salud: una ejecución técnica verde no acredita cobertura; neutral DEGRADED demostrado en producción.
30. Commits: implementación principal `3b5c4a75ebf7cafb98b3ee80e9364d8a91a2bd64`, ajustes `599bc48`/`fdfb63f`; el SHA de cierre documental se entrega con el informe.
