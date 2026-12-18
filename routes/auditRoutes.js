const express = require('express');
const { requireRoleAndAudit } = require('../middleware/requireRoleAndAudit');

function createAuditRouter(pool) {
  const router = express.Router();

  router.get(
    '/api/audit-logs',
    requireRoleAndAudit(pool, {
      allowedRoles: ['super_admin'],
      action: 'VIEW_AUDIT_LOGS',
      resourceType: 'audit_logs'
    }),
    async (req, res) => {
      try {
        const limit = Math.min(Math.max(parseInt(req.query.limit || '50', 10) || 50, 1), 200);
        const [rows] = await pool.query(
          `SELECT id, actor_user_id, actor_role, channel, attempted_action,
                  resource_type, resource_id, reason, http_method, request_path,
                  ip_address, metadata, created_at
           FROM audit_logs
           ORDER BY created_at DESC
           LIMIT ?`,
          [limit]
        );
        return res.json({ count: rows.length, logs: rows });
      } catch (err) {
        console.error('[AUDIT_READ_ERROR]', err.message);
        return res.status(500).json({ error: 'Failed to load audit logs' });
      }
    }
  );

  return router;
}

module.exports = createAuditRouter;