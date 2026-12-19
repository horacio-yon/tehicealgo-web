# Validación de red para el modal de video

La prueba automatizada de Chromium simula una redirección HTTP `302` con `Cache-Control: no-store` hacia un objeto de video que también responde con `no-store`. La vista integrada y el modal reutilizan el mismo elemento `<video>`. La prueba cuenta las solicitudes `GET` de la redirección y del objeto y comprueba que abrir el modal no añade otra descarga.

El entorno no tiene credenciales ni un endpoint R2 real disponible. Esta prueba no confirma el comportamiento de la redirección firmada, Cloudflare ni la entrega de rangos en R2. Antes de aceptar R2, abrir el detalle en Chromium con el almacenamiento real y revisar Network: reproducir la vista integrada, abrir «Ampliar video» y confirmar que no aparece otro `GET`/`Range` para el MP4; comprobar también que los rangos necesarios para reproducir el recurso funcionan.

El MP4 sintético usado por la prueba no contiene una pista de audio. Chromium verifica reproducción con `muted=false` y, si bloquea el inicio automático con sonido, la prueba inicia el video mediante sus controles nativos. La salida audible de un archivo con pista de audio queda pendiente de comprobar con un video real.
