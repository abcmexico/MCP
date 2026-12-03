# Endurecimiento del proceso

Este paquete aplica estos controles:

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
16. El puente conserva localmente su identidad para intentar reutilizar una sesión visible entre reinicios, sin exponer el token en las respuestas.
17. La ejecución analiza primero una sesión visible; si no existe, puede iniciar RStudio automáticamente con el proyecto MCP. Una ventana visible sin puente no se cierra ni se secuestra.
18. El diagnóstico verifica R/RStudio, Quarto, Julia, los paquetes R requeridos y opcionales, Git, Node.js LTS y npm.
19. Las versiones instaladas se comparan con fuentes oficiales y con una referencia explícita de compatibilidad; la consulta no actualiza componentes.
20. Las actualizaciones de R, RStudio, Quarto y Julia requieren confirmación explícita y una fuente oficial. El instalador solo se abre si hay SHA-256 oficial válido; Quarto y Julia lo publican. Las actualizaciones de R/RStudio fallan de forma segura mientras sus fuentes no proporcionen la huella requerida.
21. Solo la actualización de R/RStudio requiere que RStudio esté cerrado; el MCP no cierra procesos.
22. MCP Inspector es opcional y solo valida initialize/tools/list; no ejecuta herramientas R ni inicia RStudio.

Si una etapa falla, conserva la ventana de PowerShell y el mensaje completo. No continúes pegando comandos posteriores.

23. La actualización de mcp-r-local desde GitHub se ejecuta en un proceso PowerShell independiente y visible, limitado al repositorio abcmexico/MCP y a main; exige confirmación explícita y bloquea actualizaciones simultáneas.
24. El actualizador valida el clon, su manifiesto, los archivos requeridos, el commit de origen, install-state.json y doctor.ps1 antes de reportar éxito; solicita una decisión de respaldo mediante el instalador existente.
25. El instalador conserva entrada y salidas al reemplazar la versión; el CSV estándar datos_validacion.csv se vuelve a instalar desde el repositorio para mantener una prueba reproducible.
26. El MCP registra el estado de actualización fuera de la carpeta reemplazada y ofrece una herramienta de consulta por job_id; el reinicio de Codex se solicita solo después del diagnóstico correcto.
