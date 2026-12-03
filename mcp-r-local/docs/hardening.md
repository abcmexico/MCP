# Endurecimiento del proceso

Esta rama de prueba aplica estos controles:

1. Se clona una rama explícita y verificable; no se usa una copia local ambigua.
2. La instalación exige manifest.json y todos los archivos obligatorios antes de preparar el destino.
3. La instalación se construye en una carpeta temporal aislada; una falla no deja un destino parcialmente copiado.
4. npm ci, node --check y la verificación de paquetes R terminan antes de promover la instalación.
5. Si ya existe una instalación, RESPALDAR mueve la versión anterior a una copia recuperable y verificable.
6. La promoción final se realiza solo después de validar la copia; si falla, se intenta restaurar la versión anterior.
7. Las dependencias se instalan con npm ci, package-lock.json y reintentos limitados.
8. El diagnóstico comprueba que package.json y package-lock.json resuelven la misma versión del SDK.
9. El diagnóstico comprueba el estado persistido, las rutas finales y los paquetes R privados.
10. El puente Node-RStudio usa un token y una identidad efímera por proceso; las solicitudes sin ambos valores se rechazan y un estado de otra sesión no se acepta.
11. El puente de RStudio solo envía código mediante rstudioapi::sendToConsole con execute=TRUE y echo=TRUE.
12. El código R está limitado a 64 KiB y las entradas a 20 archivos de 100 MiB cada uno.
13. Se bloquean operaciones destructivas, instalación de paquetes, ejecución de procesos y carga dinámica en el código enviado; las escrituras solo pueden usar mcp_output_file() con un nombre seguro dentro de salidas.
14. No se cierran sesiones visibles automáticamente y las sesiones ocultas requieren confirmación.
15. El instalador actualiza automáticamente .codex\config.toml después de validar el paquete, respalda el archivo y reemplaza solo un bloque [mcp_servers.r].

Si una etapa falla, conserva la ventana de PowerShell y el mensaje completo. No continúes pegando comandos posteriores.
