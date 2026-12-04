# MiAnime

App Android para llevar tu biblioteca de anime: continuar viendo, historial, favoritos, estados (viendo, pendiente, completado, abandonado) y respaldo exportable a Google Drive.

- Catálogo e imágenes: Jikan (MyAnimeList).
- Para ver: botones a Crunchyroll, Netflix y HIDIVE, o reproductor de tus propios archivos de video (guarda en qué minuto te quedaste).

## Generar el APK con GitHub (sin instalar nada)

1. Crea una cuenta en https://github.com si no tienes.
2. Crea un repositorio nuevo (botón **New**), nombre `mianime`, privado o público.
3. Sube **todo el contenido de esta carpeta** (arrastra los archivos en "uploading an existing file"). Asegúrate de que se vean las carpetas `www` y `.github`.
   - Si el navegador no te deja subir la carpeta `.github`, usa **Add file > Create new file**, escribe como nombre `.github/workflows/build-apk.yml` y pega el contenido de ese archivo.
4. Ve a la pestaña **Actions**. El workflow "Build APK" arranca solo (tarda unos 5 a 8 minutos). Si no arranca, entra a él y pulsa **Run workflow**.
5. Al terminar (palomita verde), abre la ejecución y baja en **Artifacts** el archivo `MiAnime-apk`. Descomprime el zip y pasa `app-debug.apk` a tu celular.
6. En el celular, abre el APK y acepta "instalar apps de fuentes desconocidas" cuando lo pida.

Cada vez que cambies algo y lo subas, GitHub genera un APK nuevo.

## Respaldo con Google Drive

- **Exportar**: Ajustes > Exportar respaldo > elige **Drive** en el menú de compartir.
- **Importar**: Ajustes > Importar > en el selector de archivos abre Drive y elige el `.json`.

## Probar en el navegador

Abre `www/index.html` en un servidor local (por ejemplo `npx serve www`).
