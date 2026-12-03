# Endurecimiento del proceso

Esta rama de prueba aplica estos controles:

1. Se clona una rama explícita y verificable; no se usa una copia local ambigua.
2. La instalación exige manifest.json y todos los archivos obligatorios antes de crear el destino.
3. Si falta un archivo, el proceso termina sin ejecutar npm ni generar configuración.
4. La instalación existente solo se reemplaza después de escribir RESPALDAR.
5. El respaldo se verifica por presencia de todos los archivos obligatorios.
6. Las dependencias se instalan con npm ci, package-lock.json y reintentos limitados.
7. Se ejecuta node --check antes de habilitar el servidor.
8. La configuración se genera después de completar las verificaciones.
9. El diagnóstico bloquea si falta el SDK, Rscript, el puente o la configuración.
10. El bloque [mcp_servers.r] debe copiarse manualmente; el instalador nunca modifica .codex\config.toml.
11. El puente de RStudio solo envía código mediante rstudioapi::sendToConsole con execute=TRUE y echo=TRUE.
12. No se cierran sesiones visibles automáticamente y las sesiones ocultas requieren confirmación.

Si una etapa falla, conserva la ventana de PowerShell y el mensaje completo. No continúes pegando comandos posteriores.
