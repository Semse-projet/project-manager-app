# Dictado de voz en Prometeo

Fecha: 2026-12-11. Estado: PR abierto, sin merge y sin deploy.

El botón de micrófono está en el chat web y en PrometeoScreen. El texto transcrito queda en el campo. El envío sigue siendo manual. Web usa la Web Speech API y avisa si el navegador no la tiene. Móvil usa `expo-speech-recognition` 57.1.1 (reconocedor del sistema). `expo-speech` no sirve: solo lee texto en voz alta.

El binario móvil actual no incluye el módulo nativo. Hace falta un development build nuevo para que el micrófono funcione en el dispositivo.
