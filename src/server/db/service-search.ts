// Одна строка на сервис даже при совпадении в нескольких конфигурациях.
// Параметры — позиции в подготовленном запросе, значения передаются отдельно.
export function serviceMatch(
  term: string,
  environment?: string,
  kubernetes = false,
) {
  return `LEFT JOIN LATERAL (
 SELECT se.environment
 FROM service_environments se JOIN services s ON s.id=se.service_id
 LEFT JOIN products p ON p.id=s.product_id
 LEFT JOIN LATERAL (
   SELECT bool_or(k.key=${term}) exact_key, string_agg(concat_ws(' ', k.key,k.url),' ') keys
   FROM external_keys k WHERE k.object_type='Service' AND k.object_id=s.id AND (k.environment IS NULL OR k.environment=se.environment)
 ) ek ON true
 WHERE c.object_type='Service' AND s.id=c.id ${environment ? 'AND se.environment=' + environment : ''}
 ${kubernetes ? 'AND EXISTS(SELECT 1 FROM service_clusters sc WHERE sc.service_id=se.service_id AND sc.environment=se.environment)' : ''}
 AND strpos(lower(concat_ws(' ',s.name,s.slug,s.description,s.kind,p.name,ek.keys,
 (SELECT string_agg(concat_ws(' ',e->>'name',e->>'version'),' ') FROM jsonb_array_elements(se.stack) e),
 (SELECT string_agg(concat_ws(' ',l->>'title',l->>'url'),' ') FROM jsonb_array_elements(se.environment_links) l)
 )),lower(${term}))>0
 ORDER BY coalesce(ek.exact_key,false) DESC, se.environment='production' DESC,se.environment LIMIT 1
 ) hit ON true`;
}
