const express = require('express');
const { requireRoleAndAudit } = require('../middleware/requireRoleAndAudit');

function createAuditRouter(db) {
  const router = express.Router();

  router.get(
    '/api/audit-logs',
    requireRoleAndAudit(db, {
      allowedRoles: ['super_admin'],
      action: 'VIEW_AUDIT_LOGS',
      resourceType: 'audit_logs'
    }),
    async (req, res) => {
      try {
        const limit = Math.min(Math.max(parseInt(req.query.limit || '50', 10) || 50, 1), 200);
        const rows = await db('audit_logs')
          .select(
            'id',
            'actor_user_id',
            'actor_role',
            'channel',
            'attempted_action',
            'resource_type',
            'resource_id',
            'reason',
            'http_method',
            'request_path',
            'ip_address',
            'metadata',
            'created_at'
          )
          .orderBy('created_at', 'desc')
          .limit(limit);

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