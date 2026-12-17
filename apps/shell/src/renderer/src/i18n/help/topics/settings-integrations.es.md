# Configuración, idioma, tema e integraciones MCP

## Abrir la configuración

El botón de configuración en la parte inferior izquierda de Inicio abre el panel de configuración. Tiene tres secciones: General, Integraciones y Acerca de.

![Configuración ▸ General, donde están el idioma, el tema, el guardado automático y el interruptor de estadísticas de uso](img/settings-general.png)

## Idioma

- La configuración ofrece **23 idiomas de interfaz**: inglés, chino simplificado, japonés, coreano, francés, alemán, español, tailandés, indonesio, ruso, árabe, portugués, italiano, polaco, checo, neerlandés, malayo, hebreo, hindi, chino tradicional, vietnamita, turco, húngaro.
- El cambio se aplica de inmediato y se conserva; la barra de menús nativa se reconstruye con el idioma.

## Tema

Claro / Oscuro / Seguir el sistema. «Seguir el sistema» sigue la apariencia del sistema operativo, y los editores cambian de aspecto en sincronía sin parpadeos.

## General

- **Enviar estadísticas de uso anónimas** — activado de forma predeterminada. Usa Google Analytics 4 y envía tu IP pública y metadatos de transporte; nunca se recopilan los contenidos de los documentos ni los nombres de archivo, y cada evento lleva solo un tipo como «se abrió un .docx». Puedes desactivarlo aquí en cualquier momento.
- **Guardar automáticamente todos los documentos** activa el guardado automático de forma predeterminada en todos los editores; todavía puedes desactivarlo para una ventana.
- **Carpetas excluidas** — los archivos de estas carpetas quedan fuera de recientes, búsqueda y restauración de sesión.
- **Ubicación de guardado** con un botón **Cambiar** y **App predeterminada para documentos de Office** para reclamar .docx / .xlsx / .pptx para GenOffice.

## Acerca de

- **Versión**, el enlace del proyecto en GitHub y un botón **Dar una estrella en GitHub**.
- **Canal de actualización**: Estable o Beta. Cambiarlo surte efecto de inmediato y busca una actualización; no bajará una instalación Beta a Estable.

## Aplicaciones predeterminadas

La configuración puede registrar GenOffice como programa predeterminado para .docx / .xlsx / .pptx / .pdf y formatos similares (registro de aplicación predeterminada a nivel de plataforma; confirme cuando se le pida).

## Avisos de software de terceros y actualizaciones

- Ayuda ▸ Avisos de software de terceros: el inventario completo de licencias de código abierto que se distribuye con la aplicación.
- Ayuda ▸ Buscar actualizaciones: lanza una comprobación manual; si hay una versión más reciente, ofrece instalarla.

## Integración MCP (para usuarios avanzados / clientes MCP)

**Integraciones** es el panel que conecta GenOffice con herramientas externas y agentes de programación, y tiene su propio artículo: Conectar un agente de programación. La versión corta: use la línea de comandos local o MCP, siga esa sección y después inicie una sesión desde su cliente.

![Configuración ▸ Integraciones: el estado del lanzador de la CLI y las opciones de configuración de MCP](img/settings-integrations.png)

En **Servidor HTTP local**, la aplicación también puede ejecutar el servidor por su cuenta —un interruptor de activación y un puerto— y **Avanzado** añade la URL de comprobación de estado y el archivo de registro, en lugar de dejarlo en manos del asistente. Solo escucha en localhost.

## Chuleta de la línea de comandos

| Comando            | Qué hace                      |
| ------------------ | ----------------------------- |
| `genoffice <file>` | abrir un archivo              |
| `genoffice mcp`    | iniciar el servidor MCP local |
| `genoffice --help` | todos los comandos y opciones |
