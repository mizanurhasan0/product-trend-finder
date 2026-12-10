-- System roles and permissions. Required for registration/authorization to work, so they ship
-- as a migration (idempotent) rather than optional seed data.
INSERT INTO roles (name, description, is_system) VALUES
  ('admin',   'Full platform administration', true),
  ('analyst', 'Read access to data sources, jobs and system health', true),
  ('user',    'Standard customer account', true)
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
INSERT INTO permissions (key, description) VALUES
  ('users:read',        'View users'),
  ('users:manage',      'Create, update, suspend users'),
  ('roles:manage',      'Manage roles and permissions'),
  ('sources:read',      'View data sources and connector health'),
  ('sources:manage',    'Configure data sources and credentials'),
  ('jobs:read',         'View collection jobs and queues'),
  ('jobs:manage',       'Retry or cancel jobs'),
  ('scoring:manage',    'Edit scoring configuration'),
  ('ai:manage',         'Configure AI providers and models'),
  ('audit:read',        'View audit logs'),
  ('system:read',       'View system monitoring'),
  ('catalog:manage',    'Manage categories and products'),
  ('countries:manage',  'Manage countries/markets')
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.name = 'admin'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.key IN ('sources:read', 'jobs:read', 'system:read')
WHERE r.name = 'analyst'
ON CONFLICT DO NOTHING;
