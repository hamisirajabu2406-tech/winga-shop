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
async function recordUnauthorizedAudit(pool, entry) {
  const sql = `
    INSERT INTO audit_logs (
      actor_user_id, actor_role, channel, attempted_action,
      resource_type, resource_id, reason, http_method,
      request_path, ip_address, metadata
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const params = [
    entry.actorUserId ?? null,
    entry.actorRole || 'anonymous',
    entry.channel || 'web',
    entry.attemptedAction,
    entry.resourceType || 'route',
    entry.resourceId ? String(entry.resourceId) : null,
    entry.reason || 'MISSING_PERMISSION',
    entry.httpMethod || null,
    entry.requestPath || null,
    entry.ipAddress || null,
    JSON.stringify(sanitizeMetadata(entry.metadata))
  ];

  await pool.execute(sql, params);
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