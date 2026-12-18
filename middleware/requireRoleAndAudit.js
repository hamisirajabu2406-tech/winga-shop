function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || null;
}

function sanitizeMetadata(meta = {}) {
  const blockedKeys = new Set(['password', 'token', 'secret', 'otp', 'cookie', 'wa_auth_state']);
  const clean = {};
  for (const [k, v] of Object.entries(meta)) {
    if (!blockedKeys.has(String(k).toLowerCase())) {
      clean[k] = v;
    }
  }
  return clean;
}

/**
 * @param {object} pool - mysql2/promise pool
 * @param {object} entry
 */
async function recordUnauthorizedAudit(db, entry) {
  await db('audit_logs').insert({
    actor_user_id: entry.actorUserId ?? null,
    actor_role: entry.actorRole || 'anonymous',
    channel: entry.channel || 'web',
    attempted_action: entry.attemptedAction,
    resource_type: entry.resourceType || 'route',
    resource_id: entry.resourceId ? String(entry.resourceId) : null,
    reason: entry.reason || 'MISSING_PERMISSION',
    http_method: entry.httpMethod || null,
    request_path: entry.requestPath || null,
    ip_address: entry.ipAddress || null,
    metadata: JSON.stringify(sanitizeMetadata(entry.metadata))
  });
}

/**
 * Middleware ya kulinda routes za Express na kurekodi majaribio yasiyoruhusiwa.
 * @param {object} pool - mysql2/promise pool
 * @param {object} options - { allowedRoles: [], action: '', resourceType: 'route', getResourceId?: (req) => string|null }
 */
function requireRoleAndAudit(pool, options = {}) {
  const allowedRoles = options.allowedRoles || ['super_admin'];
  const action = options.action || 'UNAUTHORIZED_ACCESS';
  const resourceType = options.resourceType || 'route';

  return async (req, res, next) => {
    const user = req.user || req.session?.user || null;
    const actorRole = user?.role || 'anonymous';
    const actorUserId = user?.id ?? null;

    if (user && allowedRoles.includes(actorRole)) {
      return next();
    }

    const resourceId = typeof options.getResourceId === 'function'
      ? options.getResourceId(req)
      : (req.params?.id || null);

    try {
      await recordUnauthorizedAudit(pool, {
        actorUserId,
        actorRole,
        channel: 'web',
        attemptedAction: action,
        resourceType,
        resourceId,
        reason: user ? 'MISSING_PERMISSION' : 'UNAUTHENTICATED',
        httpMethod: req.method,
        requestPath: req.originalUrl || req.url,
        ipAddress: getClientIp(req),
        metadata: {
          requiredRoles: allowedRoles,
          userAgent: req.headers['user-agent'] || null
        }
      });
    } catch (err) {
      console.error('[AUDIT_LOG_ERROR]', err.message);
    }

    return res.status(403).json({
      error: 'Forbidden',
      message: 'Huna ruhusa ya kufanya kitendo hiki.'
    });
  };
}

module.exports = {
  recordUnauthorizedAudit,
  requireRoleAndAudit
};