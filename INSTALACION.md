# Usuarios y perfiles del CRM C8

Extrae el ZIP sobre la carpeta del CRM que ya está vinculada a Supabase y Vercel. Copia las carpetas y sus archivos conservando el resto del proyecto, incluido `supabase/config.toml`. El `app.js` parte de la versión con autocompletado y descarga de Excel.

Desde PowerShell, en la carpeta del CRM, aplica primero el cambio de base y publica las dos funciones. Ejecuta cada línea cuando la anterior termine correctamente.

```powershell
npx.cmd supabase db query --remote --file .\perfiles.sql
npx.cmd supabase functions deploy c8-create-user
npx.cmd supabase functions deploy c8-reset-password
```

Después publica el frontend por el flujo de Vercel que ya usas. Si tu carpeta está vinculada a Vercel por CLI, puedes usar `npx.cmd vercel deploy --prod`.

Entra con ADMINC8 y abre **Usuarios**. Usa **Perfiles** para elegir entre uno y cuatro roles. Usa **Restablecer contraseña** para asignar una contraseña nueva. Tras volver a iniciar sesión, las cuentas con varios roles ven **Perfil activo**. Si ADMINC8 necesita administrar su propia cuenta desde esta pantalla, debe hacerlo desde otra cuenta con permiso de administrador.
