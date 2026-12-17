function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch (_) {
      result[key] = val;
    }
  }
  return result;
}

function extractRequestToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.['x-access-token'] || req.headers?.token;
  if (authHeader && typeof authHeader === 'string') {
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const tok = authHeader.slice(7).trim();
      if (tok) return tok;
    } else if (authHeader.trim()) {
      return authHeader.trim();
    }
  }

  const cookies = parseCookies(req.headers?.cookie);
  return cookies.token || cookies.nqa_token || cookies.authToken || null;
}

function setAuthCookie(res, token) {
  if (!res || typeof res.cookie !== 'function' || !token) return;
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

module.exports = {
  parseCookies,
  extractRequestToken,
  setAuthCookie,
};
