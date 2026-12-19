# Producción de videos de vista previa

Exporta clips cortos que conserven la proporción de la portada y puedan empezar a reproducirse mientras el navegador descarga el archivo.

## Especificación recomendada

- Contenedor MP4 con video H.264 y píxeles `yuv420p` para compatibilidad amplia.
- Duración de 8 a 15 segundos y 24 o 30 FPS.
- Peso objetivo de 500 KB a 1.5 MB. Respeta el límite configurable que muestra el panel (inicialmente 10 MiB).
- Usa la misma proporción que la portada. Para una portada 4:3, una exportación de 800 × 600 px es un buen punto de partida.
- Mantén el encuadre estable y muestra pronto el detalle más atractivo; los clips se reproducen en silencio y en bucle.

## Descarga progresiva

El índice `moov` debe quedar al comienzo del MP4 para que el navegador pueda leer sus metadatos y presentar el video antes de recibir el archivo completo. En FFmpeg, `-movflags +faststart` mueve ese índice al inicio al terminar la exportación.

Ejemplo local para una portada 4:3:

```bash
ffmpeg -i entrada.mov -t 12 \
  -vf "scale=800:600:force_original_aspect_ratio=decrease,pad=800:600:(ow-iw)/2:(oh-ih)/2,format=yuv420p" \
  -c:v libx264 -preset medium -crf 27 -r 24 \
  -movflags +faststart -an vista-previa.mp4
```

Este comando es una receta de producción para una estación de trabajo. No forma parte del servidor ni del flujo de subida. Ajusta `800:600` a la proporción de la portada; si el archivo supera el peso objetivo, aumenta `-crf` o reduce la resolución. El tamaño resultante depende del contenido y debe comprobarse después de exportar.

Se omite el audio (`-an`) para reducir el peso de una vista previa que la interfaz reproduce silenciada. Si necesitas conservar sonido en el archivo, quita esa opción y vuelve a comprobar el tamaño.

## Revisión antes de subir

Confirma que el archivo final:

1. Termina en `.mp4`, usa H.264 y conserva la proporción de la portada.
2. Dura aproximadamente 8–15 segundos, se reproduce correctamente y no supera el límite que muestra el panel (inicialmente 10 MiB).
3. Tiene `moov` al inicio por `-movflags +faststart`.
4. Mantiene el contenido principal dentro del encuadre y se ve bien al repetirse.

Después, súbelo desde «Vista previa animada» en el formulario administrativo de la plantilla. El reemplazo crea una ruta nueva, por lo que la caché no debería mostrar el video anterior.

## Comprobaciones manuales en móviles — pendientes

Estas comprobaciones deben realizarse en dispositivos reales; iPhone Safari y Android Chrome no se probaron en esta entrega. En ambos navegadores, verifica:

- El botón reproduce y detiene el video dentro de la tarjeta, sin abrir pantalla completa.
- Al desplazar la tarjeta fuera de pantalla, la reproducción se detiene; al iniciar otra vista previa, la anterior también se detiene.
- Si el video falla al cargar, vuelve a mostrarse la portada.
- El botón de vista previa no interfiere con la navegación a los detalles de la plantilla.
- Al cambiar entre orientación vertical y horizontal, se conserva la proporción y no aparece desbordamiento ni un salto de diseño.
