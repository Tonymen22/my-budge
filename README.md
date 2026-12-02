# Mi presupuesto

Aplicación web instalable para planificar gastos mensuales en quetzales, registrar ingresos y gastos, y comparar el consumo con el plan.

## Probar la nueva versión

Desde la raíz del proyecto, ejecuta `python -m http.server 8000` y abre [localhost:8000](http://localhost:8000). Con `supabase-config.js` vacío, la aplicación guarda los datos en el navegador. Ese modo conserva el formato de almacenamiento de la versión anterior cuando ambos se abren bajo el mismo origen.

## Conectar Supabase

1. Crea un proyecto en [Supabase](https://supabase.com/dashboard). En **SQL Editor**, abre una consulta, pega el contenido de [`001_budget_workspaces.sql`](supabase/migrations/001_budget_workspaces.sql) y pulsa **Run**. La tabla guarda un registro por cuenta. Las políticas RLS limitan la lectura y la escritura al propietario.
2. En **Authentication → Users**, crea tu usuario con correo y contraseña desde **Add user → Create new user** y confirma su correo al crearlo si aparece la opción. Para un presupuesto de uso personal puedes desactivar el registro público en la configuración de autenticación y administrar las cuentas desde ese panel. La app incluye inicio de sesión por correo y contraseña.
3. Abre **Connect** en el panel del proyecto, copia **Project URL** y **Publishable key** y colócalas en [`supabase-config.js`](supabase-config.js).

   ```javascript
   window.budgetSupabaseConfig = {
       url: 'https://TU-PROYECTO.supabase.co',
       publishableKey: 'sb_publishable_...',
   };
   ```

   La clave publicable está diseñada para el frontend. Conserva las claves `sb_secret_...`, `service_role` y la contraseña de Postgres en Supabase.
4. Abre la aplicación, inicia sesión y registra un movimiento de prueba. Cuando el estado indique **Presupuesto sincronizado**, abre la app en otro navegador e inicia sesión con la misma cuenta para comprobar el movimiento.
5. En la aplicación anterior, abre **Planear → Respaldar Datos**. Tras verificar la conexión de la nueva versión, inicia sesión y abre **Plan → Importar Datos**. El archivo reemplaza el presupuesto actual previa confirmación. Descarga un respaldo antes si quieres conservar los datos de prueba o cualquier cambio de la cuenta.

La versión con Supabase requiere conexión para iniciar sesión y cargar el presupuesto. Tras cargarlo, los cambios se guardan automáticamente. Si falla la conexión durante una edición, la pestaña conserva los cambios pendientes y muestra **Reintentar**. Si ya se guardó otra versión desde otro dispositivo, descarga un respaldo antes de cargar la versión de la nube. Cada cuenta usa una instantánea JSON de todos los meses, con una revisión para evitar que una edición antigua sobrescriba cambios de otro dispositivo.

Puedes servir estos archivos desde GitHub Pages. Para probar la rama en tu equipo, sirve la copia de esa rama con el comando de arriba.

## Registro y primeros pasos

Publica los archivos web del paquete sobre el sitio actual y conserva `supabase-config.js`. Esta actualización usa las tablas existentes.

- En Supabase, mantén habilitados el proveedor correo y el registro de nuevos usuarios. Con la confirmación por correo activa, verifica que la URL exacta donde se abre el formulario esté autorizada en Authentication → URL Configuration. Si sirves la app en GitHub Pages y Vercel, añade las dos URL que utilices.
- El servicio de correo predeterminado de Supabase solo envía a miembros del equipo del proyecto. Para registro público con confirmación, configura SMTP propio en Authentication → SMTP Settings y prueba con una dirección externa que puedas consultar. Mantén las credenciales SMTP en Supabase.
- En la app, selecciona **Crear cuenta**. Tras registrarte, la pantalla **Confirma tu correo** permite reenviar el enlace o volver al inicio de sesión.
- Una cuenta nueva muestra **Primeros pasos** al entrar. Puedes ocultar la guía en ese navegador y abrirla de nuevo desde **Perfil → Ver primeros pasos**. La categoría de ejemplo está disponible para el primer gasto. Apple Pay es un paso opcional y la prueba de conexión no registra gastos.

## Importación bancaria

Publica los archivos web del paquete en el sitio actual y conserva su copia de **supabase-config.js**. La revisión y los movimientos se guardan en el mismo presupuesto de tu cuenta. Esta actualización usa la tabla existente y no requiere una migración SQL.

1. En **Plan** o **Perfil**, entra a **Importar movimientos bancarios**. Descomprime el paquete histórico y elige **Cargar JSON**. Selecciona **movimientos-importacion.json**.
2. En **Por comercio**, asigna categoría e ítem. La selección se aplica a los gastos elegibles de ese comercio y queda disponible para futuras cargas en esta cuenta. El grupo de abonos recurrentes se prepara como ingreso solo al asignarle una categoría de ingreso y su ítem, si lo tiene.
3. En **Movimientos**, usa los filtros de mes, cuenta, moneda y estado. Puedes confirmar un ingreso, registrar un reembolso como reducción de gasto, asignar un gasto o dejar una fila omitida. Antes de registrar un movimiento en dólares, indica su equivalente en quetzales.
4. Las coincidencias muestran referencias del lote o del historial, incluidos pagos de Apple Pay cercanos por fecha e importe. Selecciona **Omitir** si corresponde al mismo movimiento o confirma que es distinto si debe registrarse.
5. **Registrar movimientos listos** añade los registros a sus meses. La revisión conserva los demás registros para que puedas continuar en otra sesión. Cargar el mismo archivo otra vez conserva decisiones y evita repetir IDs ya cargados.

El JSON depurado se elige dentro de la app autenticada, separado de los archivos web que se publican. El flujo de importación bancaria agrega movimientos al presupuesto. **Importar Datos** se mantiene como restauración de respaldos.
