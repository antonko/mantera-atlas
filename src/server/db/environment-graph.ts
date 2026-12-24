// UUID сервиса сохраняет существующую раскладку. Для соседа из другого
// окружения нужен отдельный узел, даже если на схеме уже есть тот же сервис.
export const environmentGraph = (param: '$1' | '$2') => `
configs AS (
 SELECT CASE WHEN se.environment=${param} THEN s.id ELSE se.node_id END AS id,
 s.id service_id, se.environment, s.slug, s.product_id, s.kind, se.web_exposure,
 s.links || se.environment_links AS links,
 CASE WHEN se.environment=${param} THEN s.name ELSE s.name || ' · ' || se.environment END AS name
 FROM services s JOIN service_environments se ON se.service_id=s.id
 WHERE s.archived_at IS NULL
), scoped_edges AS (
 SELECT a.id source_id, coalesce(b.id,g.target_id) target_id, g.target_type, g.relation_type, g.purpose,
 g.environment, g.target_environment
 FROM graph_edges g JOIN configs a ON a.service_id=g.source_id AND a.environment=g.environment
 LEFT JOIN configs b ON b.service_id=g.target_id AND b.environment=g.target_environment
 WHERE (g.environment=${param} OR g.target_environment=${param}) AND (g.target_environment IS NULL OR b.id IS NOT NULL)
)`;
