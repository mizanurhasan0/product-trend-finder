# Monitoring

Phase 1 ships container health checks (see `docker-compose.yml`) and the API readiness
endpoint `GET /api/v1/health`. Queue monitoring, system events and the admin health page are
built in Phase 7; Prometheus/Grafana are intentionally not added until there is a metric to
export. Do not add tooling here ahead of need.
