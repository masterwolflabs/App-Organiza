/** Por qué no se pudo entrar, en simple. Solo culpa a la contraseña cuando el servidor dijo que estaba mala. */
export function loginError(err: { status?: number; code?: string; name?: string }, wrong: string): string {
  if (err.code === 'invalid_credentials') return wrong;
  if (err.status === 429) return 'Demasiados intentos seguidos. Espera unos minutos y vuelve a intentarlo.';
  if (err.code === 'email_not_confirmed') return 'Falta confirmar tu correo: abre el enlace que te enviamos al crear la cuenta.';
  if (err.code === 'user_banned') return 'Esta cuenta está desactivada.';
  // Sin respuesta del servidor: internet cortado (status 0) o el servicio caído (5xx).
  if (!err.status) return 'Sin conexión. Revisa tu internet e intenta de nuevo.';
  if (err.status >= 500) return 'El servicio no responde. Intenta de nuevo en un momento.';
  return err.status === 400 && !err.code ? wrong : 'No se pudo entrar. Intenta de nuevo.';
}
