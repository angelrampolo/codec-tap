export function runtimeConfig(env, status) {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT debe ser un entero entre 1 y 65535.');
  const publicUrl = env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : '');
  if (publicUrl) {
    let url;
    try { url = new URL(publicUrl); } catch { throw Error('PUBLIC_URL debe ser una URL HTTP/HTTPS válida.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw Error('PUBLIC_URL debe contener solo el origen, sin rutas, credenciales ni parámetros.');
    if (env.NODE_ENV === 'production' && status === 'active' && url.protocol !== 'https:') throw Error('La convocatoria de producción requiere PUBLIC_URL con HTTPS.');
  }
  if (env.TRUST_PROXY && !['0', '1'].includes(env.TRUST_PROXY)) throw Error('TRUST_PROXY debe ser 0 o 1.');
  if (status === 'active' && (!env.DATABASE_URL || (env.ADMIN_TOKEN || '').length < 32 || !publicUrl)) throw Error('Un estudio activo necesita DATABASE_URL, dominio público y ADMIN_TOKEN (32 caracteres como mínimo).');
  return { port, publicUrl, trustProxy: env.TRUST_PROXY === '1' };
}
