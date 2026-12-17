export const INDUSTRIES = {
  healthcare: {
    categories: ['health', 'pharma'],
    keywords: ['healthcare', 'hospital', 'payer', 'fda', 'cms', 'medicare', 'medicaid', 'prior authorization', 'unitedhealth'],
  },
  fintech: {
    categories: ['finance', 'fintech', 'markets'],
    keywords: ['fintech', 'bank', 'banking', 'payments', 'payment', 'credit', 'lending', 'insurance'],
  },
  saas: {
    categories: ['ai', 'tech', 'software', 'saas'],
    keywords: ['saas', 'b2b', 'software', 'cloud', 'subscription', 'enterprise'],
  },
};

const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function industryFor(profile) {
  const industry = normalize(profile?.industry);
  if (!industry) return null;
  for (const [slug, config] of Object.entries(INDUSTRIES)) {
    if (industry === slug || industry.includes(slug) || config.keywords.some((keyword) => industry.includes(normalize(keyword)))) return config;
  }
  return null;
}

export function industryBoost(profile, candidate) {
  const config = industryFor(profile);
  if (!config) return 0;
  const categories = new Set((candidate?.categories || []).map(normalize));
  const text = normalize(candidate?.text || candidate?.headline || candidate?.summary);
  const categoryMatch = config.categories.some((category) => categories.has(normalize(category)));
  const keywordMatches = config.keywords.filter((keyword) => text.includes(normalize(keyword))).length;
  if (!categoryMatch && !keywordMatches) return 0;
  return Math.min(0.25, (categoryMatch ? 0.15 : 0) + Math.min(0.10, keywordMatches * 0.025));
}
