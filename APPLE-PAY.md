# Apple Pay en Mi Presupuesto

## Publicar la integración

1. Abre el SQL Editor del proyecto de Supabase que usa Mi Presupuesto y ejecuta `002_wallet_shortcut.sql`. La migración base `001_budget_workspaces.sql` debe estar aplicada.
2. Publica en GitHub Pages los archivos web de esta actualización. Conserva el `supabase-config.js` que ya usa tu app. Cierra y abre de nuevo la PWA si muestra la versión anterior.
3. Entra con tu cuenta y abre **Apple Pay** desde el inicio o el perfil. Toca **Generar código** y cópialo. Supabase guarda un hash del código. Si lo pierdes, genera otro y actualiza el atajo. **Desconectar** revoca el código sin borrar los gastos registrados.

## Construir el atajo en iPhone

1. En Atajos crea **Mi Presupuesto · Apple Pay**. Agrega la acción **Obtener contenido de URL** y pega el valor de **Copiar URL** en el onboarding.
2. Expande las opciones de esa acción. Elige método **POST**, cuerpo **JSON**, y agrega el encabezado **apikey** con el valor de **Copiar valor de apikey**.
3. Para probar, agrega dos campos JSON de texto. Usa tu código de conexión en `p_token` y escribe `test` en `p_mode`.
4. Ejecuta el atajo desde Atajos y permite la conexión si iOS pregunta. Regresa a la PWA y toca **Comprobar ahora**. Debe aparecer **Conexión probada** y el saldo debe quedar igual.
5. En Atajos, abre **Automatización**, crea una de tipo **Transacción**, selecciona la tarjeta y elige **Ejecutar inmediatamente**. Elige el atajo existente. Si iOS no le pasa la transacción al seleccionarlo directamente, crea una automatización vacía, agrega **Ejecutar atajo**, selecciona el atajo y usa **Entrada de la automatización** como entrada.
6. Configura la rama de pago del atajo con los siguientes valores. Para la primera versión manual puedes cambiar `test` por `payment` y agregar los campos. Usa el selector de variables de Atajos para tomarlos de la entrada de la transacción.

| Campo JSON | Tipo | Valor |
| --- | --- | --- |
| `p_token` | Texto | Código de conexión |
| `p_mode` | Texto | `payment` |
| `p_amount` | Número | Cantidad, como número sin símbolo monetario |
| `p_merchant` | Texto | Comercio de la transacción |
| `p_currency` | Texto | `GTQ`. Si iOS ofrece la moneda, pasa su código. Si usas un valor fijo, limítalo a pagos reportados en quetzales. |
| `p_event_id` | Texto opcional | Identificador estable de la transacción si Atajos lo ofrece. Si se reenvía con el mismo identificador, el servidor registra un solo gasto. |

En tu próxima compra habitual con esa tarjeta acercando el iPhone al lector, vuelve a **Apple Pay → Comprobar ahora**. Si el registro llegó verás **Primer registro recibido** y la hora del último registro. Confirma el comercio y el monto en **Gastos** o en la categoría **Apple Pay** del resumen. La prueba manual verifica la conexión. La compra compatible verifica el disparador del iPhone. El activador de Apple está documentado para uso sin contacto y la automatización se configura en cada dispositivo.

## Incorporar un atajo prearmado

1. Construye y verifica una versión reutilizable en iPhone. Incluye dos ramas. Si la entrada del atajo es el texto `test`, envía la prueba. Si la entrada es la transacción, envía el pago con sus datos. Usa preguntas de importación para pedir los valores de configuración, incluido el código de conexión. Borra cualquier código personal de la versión que vas a compartir.
2. En Atajos, elige **Compartir → Copiar enlace de iCloud**.
3. Agrega la propiedad opcional `walletShortcutICloudLink` al objeto existente `window.budgetSupabaseConfig` en `supabase-config.js`. Pega el enlace de iCloud de tu plantilla, con formato `https://www.icloud.com/shortcuts/ID`.
4. La PWA mostrará **Agregar atajo** y **Ejecutar prueba en Atajos**. El primer botón abre la importación de iCloud. El segundo ejecuta el atajo instalado con la entrada `test`. **Abrir Atajos** funciona independientemente del enlace de iCloud. La selección de tarjeta y activación de la automatización se hacen dentro de Atajos.

El registro se realiza en Supabase y puede completarse con la PWA cerrada. Al volver al presupuesto, la app puede actualizar la vista si no hay cambios locales pendientes. Si hay un conflicto de sincronización, se conserva el borrador de la pestaña y se muestra el aviso habitual antes de cargar la versión de la nube.

## Clasificar gastos y recordar comercios

1. En el **SQL Editor** de tu proyecto, ejecuta `003_wallet_merchant_categories.sql` después de la migración `002_wallet_shortcut.sql` que ya usa Apple Pay.
2. Publica los archivos web de esta actualización. Conserva tu configuración de Supabase. Si la PWA instalada muestra la interfaz anterior, cierra todas sus ventanas y ábrela de nuevo.
3. Al abrir la app o mientras está visible, el aviso **Gastos de Apple Pay por clasificar** muestra los gastos que conservan la categoría provisional Apple Pay, incluidos los anteriores. Toca **Revisar**, elige el gasto, la categoría y el ítem. También puedes abrir la edición desde el lápiz de un gasto de Apple Pay en **Gastos**.
4. Deja marcada **Recordar categoría e ítem para este comercio** para aplicar esa elección a futuros pagos. Desmárcala para cambiar solo ese gasto. La regla es por cuenta y compara el nombre completo del comercio, ignorando mayúsculas, minúsculas y espacios repetidos. Una variante con texto adicional puede requerir una nueva clasificación. Si la categoría o el ítem ya no existe, los pagos vuelven a quedar por clasificar.

El aviso de la PWA se actualiza al volver a la aplicación y periódicamente mientras está abierta. El atajo ya instalado sigue enviando pagos con los mismos campos. Para recibir además un aviso de iPhone con la PWA cerrada, añade después de **Obtener contenido de URL** una acción para obtener el valor de diccionario `needs_category` de la respuesta. Si ese valor es verdadero, usa **Mostrar notificación** con «Tienes un gasto de Apple Pay por clasificar». También puedes mostrar una notificación de confirmación cuando `ok` sea verdadero y `duplicate` sea falso, si quieres enterarte de los pagos que se clasificaron automáticamente.
