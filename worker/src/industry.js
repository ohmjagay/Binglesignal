// The industry lens: a small, bounded nudge that moves stories about the reader's own market up the ranking.
// "Where you work" in Brief settings is free text, so each industry lists the words a person might type (aliases)
// and the words that show up in stories about that market (keywords). `categories` are ids from public/taxonomy.js.
// Matching is by whole word, so a "CMS" software company is not mistaken for healthcare (CMS is also a US health agency).
// The boost is capped at 0.25 on the 0-to-1 fit score, so the lens tilts the brief and never overrides what the reader asked for.

export const INDUSTRIES = {
  healthcare: {
    aliases: ['healthcare', 'health care', 'health', 'hospital', 'hospitals', 'medical', 'medtech', 'biotech', 'pharma', 'pharmaceutical', 'life sciences', 'payer', 'clinic'],
    categories: ['health', 'pharma'],
    keywords: ['healthcare', 'health system', 'hospital', 'payer', 'fda', 'cms', 'medicare', 'medicaid', 'prior authorization', 'unitedhealth', 'clinical trial', 'biotech', 'medtech', 'telehealth', 'drugmaker'],
  },
  fintech: {
    aliases: ['fintech', 'finance', 'financial', 'bank', 'banking', 'insurance', 'insurtech', 'payments', 'lending', 'wealth', 'asset management', 'capital markets', 'investment'],
    categories: ['finance', 'fintech', 'markets'],
    keywords: ['fintech', 'bank', 'banking', 'payments', 'payment', 'credit', 'lending', 'insurance', 'neobank', 'interest rate', 'wealth management', 'asset manager', 'private credit'],
  },
  saas: {
    aliases: ['saas', 'software', 'b2b', 'cloud', 'enterprise software', 'developer tools', 'devops', 'platform', 'tech', 'technology'],
    categories: ['b2bc', 'ai', 'tech', 'software', 'saas'],
    keywords: ['saas', 'b2b', 'software', 'cloud', 'subscription', 'enterprise', 'developer', 'open source', 'api'],
  },
  cybersecurity: {
    aliases: ['cybersecurity', 'cyber', 'infosec', 'information security', 'security'],
    categories: ['cyber', 'privacy'],
    keywords: ['ransomware', 'breach', 'vulnerability', 'zero day', 'malware', 'phishing', 'cyberattack', 'cve', 'soc 2'],
  },
  energy: {
    aliases: ['energy', 'oil', 'gas', 'oil and gas', 'power', 'utility', 'utilities', 'renewables', 'solar', 'nuclear', 'cleantech'],
    categories: ['energy', 'climate'],
    keywords: ['energy', 'oil', 'opec', 'lng', 'natural gas', 'power grid', 'utility', 'renewable', 'solar', 'wind power', 'nuclear', 'hydrogen', 'battery', 'refinery'],
  },
  retail: {
    aliases: ['retail', 'ecommerce', 'e-commerce', 'consumer', 'consumer goods', 'cpg', 'd2c', 'marketplace', 'fashion', 'apparel'],
    categories: ['ecom', 'fashion'],
    keywords: ['retail', 'retailer', 'ecommerce', 'shopper', 'consumer spending', 'holiday sales', 'foot traffic', 'd2c', 'marketplace', 'inventory'],
  },
  manufacturing: {
    aliases: ['manufacturing', 'industrial', 'industrials', 'factory', 'machinery', 'automotive', 'auto', 'aerospace', 'semiconductor', 'hardware'],
    categories: ['mfg', 'auto', 'aviation'],
    keywords: ['manufacturing', 'manufacturer', 'factory', 'industrial', 'supply chain', 'nearshoring', 'reshoring', 'steel', 'machinery', 'assembly plant', 'semiconductor', 'tariff'],
  },
  logistics: {
    aliases: ['logistics', 'shipping', 'freight', 'trucking', 'transport', 'transportation', 'airline', 'aviation', 'rail', 'supply chain', 'delivery'],
    categories: ['aviation', 'auto', 'travel'],
    keywords: ['logistics', 'freight', 'shipping', 'trucking', 'port', 'airline', 'rail', 'supply chain', 'container', 'warehouse', 'last mile'],
  },
  realestate: {
    aliases: ['real estate', 'property', 'housing', 'construction', 'mortgage', 'reit', 'proptech', 'architecture'],
    categories: ['realestate'],
    keywords: ['real estate', 'housing', 'mortgage', 'property', 'construction', 'commercial real estate', 'reit', 'zoning', 'rent', 'homebuilder'],
  },
  government: {
    aliases: ['government', 'public sector', 'federal', 'state government', 'municipal', 'public policy', 'policy', 'regulator', 'regulatory', 'defense', 'defence', 'nonprofit'],
    categories: ['policy', 'defense'],
    keywords: ['government', 'federal', 'agency', 'procurement', 'regulation', 'regulator', 'congress', 'senate', 'executive order', 'public sector', 'municipal', 'appropriations'],
  },
  legal: {
    aliases: ['legal', 'law', 'law firm', 'compliance', 'litigation', 'attorney', 'counsel', 'regulatory affairs'],
    categories: ['law', 'policy'],
    keywords: ['court', 'lawsuit', 'ruling', 'antitrust', 'compliance', 'litigation', 'settlement', 'attorney general', 'class action', 'subpoena'],
  },
  media: {
    aliases: ['media', 'advertising', 'marketing', 'publishing', 'publisher', 'entertainment', 'streaming', 'adtech', 'brand', 'pr', 'communications'],
    categories: ['media', 'ott', 'hollywood'],
    keywords: ['media', 'advertising', 'advertiser', 'publisher', 'streaming', 'adtech', 'brand', 'audience', 'subscribers', 'newsroom'],
  },
  education: {
    aliases: ['education', 'edtech', 'university', 'school', 'schools', 'higher education', 'k-12', 'training', 'learning'],
    categories: ['edu'],
    keywords: ['education', 'edtech', 'university', 'school district', 'students', 'enrollment', 'tuition', 'higher education', 'curriculum'],
  },
  crypto: {
    aliases: ['crypto', 'blockchain', 'web3', 'bitcoin', 'digital assets', 'defi', 'stablecoin'],
    categories: ['crypto', 'fintech'],
    keywords: ['crypto', 'bitcoin', 'ethereum', 'blockchain', 'stablecoin', 'defi', 'token', 'exchange'],
  },
};

const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Whole-word (and simple plural) match of a phrase inside already-normalised text.
const hasPhrase = (text, phrase) => {
  const p = normalize(phrase);
  if (!p) return false;
  const padded = ` ${text} `;
  return padded.includes(` ${p} `) || padded.includes(` ${p}s `) || padded.includes(` ${p}es `);
};

// Which industries does what the reader typed point to? Usually one; "healthcare fintech" points to two.
export function industriesFor(profile) {
  const typed = normalize(profile?.industry);
  if (!typed) return [];
  return Object.entries(INDUSTRIES)
    .filter(([slug, config]) => hasPhrase(typed, slug) || config.aliases.some((alias) => hasPhrase(typed, alias)))
    .map(([, config]) => config);
}

// 0 to 0.25: +0.15 when the story is filed under one of the industry's categories, +0.025 for each keyword it mentions (up to 0.10).
// With two industries the stronger one counts: the boosts are never added together.
export function industryBoost(profile, candidate) {
  const configs = industriesFor(profile);
  if (!configs.length) return 0;
  const categories = new Set((candidate?.categories || []).map(normalize));
  const text = normalize(candidate?.text || candidate?.headline || candidate?.summary);
  let best = 0;
  for (const config of configs) {
    const categoryMatch = config.categories.some((category) => categories.has(normalize(category)));
    const keywordMatches = config.keywords.filter((keyword) => hasPhrase(text, keyword)).length;
    if (!categoryMatch && !keywordMatches) continue;
    best = Math.max(best, Math.min(0.25, (categoryMatch ? 0.15 : 0) + Math.min(0.1, keywordMatches * 0.025)));
  }
  return best;
}
