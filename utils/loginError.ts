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

/** Por qué no se pudo crear la cuenta, en simple. */
export function signupError(err: { status?: number; code?: string; message?: string }): string {
  if (err.code === 'user_already_exists' || err.code === 'email_exists' || /already (been )?registered/i.test(err.message ?? '')) return 'Ya existe una cuenta con ese correo. Inicia sesión.';
  if (err.code === 'weak_password') return 'Esa contraseña es muy fácil de adivinar. Usa una más larga, con letras y números.';
  if (err.code === 'email_address_invalid' || err.code === 'validation_failed') return 'Revisa el correo: parece mal escrito.';
  if (err.code === 'signup_disabled' || err.code === 'email_provider_disabled') return 'Por ahora no se pueden crear cuentas nuevas.';
  if (err.status === 429) return 'Demasiados intentos seguidos. Espera unos minutos y vuelve a intentarlo.';
  if (!err.status) return 'Sin conexión. Revisa tu internet e intenta de nuevo.';
  if (err.status >= 500) return 'El servicio no responde. Intenta de nuevo en un momento.';
  return 'No se pudo crear la cuenta. Intenta de nuevo.';
}
