export function chatRedactor(token: string) {
  const credentials = Object.entries(process.env)
    .filter(
      ([key, value]) =>
        value &&
        /SECRET|TOKEN|PASSWORD|API_KEY|ENCRYPTION_KEY|DATABASE_URL/.test(key),
    )
    .flatMap(([key, value]) => {
      if (!key.endsWith('DATABASE_URL')) return [value];
      try {
        const password = new URL(value ?? '').password;
        return [value, password, decodeURIComponent(password)];
      } catch {
        return [value];
      }
    });
  const exact = [...new Set([token, ...credentials])]
    .filter((value): value is string => !!value && value.length >= 4)
    .sort((a, b) => b.length - a.length);
  return (text: string) => {
    for (const secret of exact) text = text.replaceAll(secret, '[скрыто]');
    return text
      .replace(
        /\b(?:atlas_mcp_[\w-]+|sk-[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]{12,}|glpat-[\w-]{12,}|AKIA[A-Z0-9]{16})\b/g,
        '[скрыто]',
      )
      .replace(
        /-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/g,
        '[скрыто]',
      )
      .replace(
        /\b(password|passwd|api[_-]?key|access[_-]?token)\s*[=:]\s*[^\s,;]+/gi,
        '$1=[скрыто]',
      )
      .replace(/\bBearer\s+[\w.+/=-]+/gi, 'Bearer [скрыто]')
      .replace(/(\w+:\/\/)[^\s/@]+:[^\s/@]+@/g, '$1[скрыто]@');
  };
}
