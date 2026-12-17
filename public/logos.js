// Publisher logos next to every source name.
// The browser loads a small favicon straight from a favicon service: no Worker request, no cost to you. If the logo is missing or blocked, the coloured
// monogram underneath simply stays visible (icons.js removes a broken image). To serve the logos yourself instead (more private, nothing leaves your site):
//   node scripts/fetch-logos.mjs        then set  logoBase: '/logos/{d}.png'  in public/config.js
const DEFAULT_BASE = 'https://www.google.com/s2/favicons?sz=64&domain={d}';

// Names that must match the WHOLE name (short names would otherwise match half the alphabet).
const EXACT = {
  ap: 'apnews.com', apnews: 'apnews.com', associatedpress: 'apnews.com', wsj: 'wsj.com', ft: 'ft.com', npr: 'npr.org', pbs: 'pbs.org', nyt: 'nytimes.com', cnet: 'cnet.com',
  time: 'time.com', stat: 'statnews.com', sec: 'sec.gov', abc: 'abcnews.go.com', cbs: 'cbsnews.com', nbc: 'nbcnews.com', fox: 'foxnews.com', cnn: 'cnn.com', bbc: 'bbc.com',
  hackernews: 'news.ycombinator.com', ycombinator: 'ycombinator.com', hn: 'news.ycombinator.com', economist: 'economist.com', guardian: 'theguardian.com', verge: 'theverge.com',
};
// Names that START with these (so "Bloomberg Technology", "BBC Business", "CNBC Television" all resolve). Only distinctive brands belong here.
const PREFIX = {
  bbc: 'bbc.com', cnn: 'cnn.com', npr: 'npr.org', wsj: 'wsj.com', pbs: 'pbs.org', nyt: 'nytimes.com',
  bloomberg: 'bloomberg.com', reuters: 'reuters.com', cnbc: 'cnbc.com', thehill: 'thehill.com', hill: 'thehill.com', usatoday: 'usatoday.com', foxnews: 'foxnews.com', foxbusiness: 'foxbusiness.com',
  nbcnews: 'nbcnews.com', cbsnews: 'cbsnews.com', abcnews: 'abcnews.go.com', pbsnewshour: 'pbs.org', nytimes: 'nytimes.com', newyorktimes: 'nytimes.com', washingtonpost: 'washingtonpost.com',
  politico: 'politico.com', axios: 'axios.com', techcrunch: 'techcrunch.com', theverge: 'theverge.com', wired: 'wired.com', arstechnica: 'arstechnica.com', engadget: 'engadget.com',
  fortune: 'fortune.com', forbes: 'forbes.com', businessinsider: 'businessinsider.com', insider: 'businessinsider.com', financialtimes: 'ft.com', theguardian: 'theguardian.com',
  theeconomist: 'economist.com', marketwatch: 'marketwatch.com', barrons: 'barrons.com', yahoofinance: 'finance.yahoo.com', yahoonews: 'news.yahoo.com', statnews: 'statnews.com',
  mittechnologyreview: 'technologyreview.com', technologyreview: 'technologyreview.com', venturebeat: 'venturebeat.com', zdnet: 'zdnet.com', theinformation: 'theinformation.com',
  semafor: 'semafor.com', vox: 'vox.com', theatlantic: 'theatlantic.com', newyorker: 'newyorker.com', newsweek: 'newsweek.com', aljazeera: 'aljazeera.com', skynews: 'news.sky.com',
  euronews: 'euronews.com', france24: 'france24.com', telegraph: 'telegraph.co.uk', independent: 'independent.co.uk', thewallstreetjournal: 'wsj.com', wallstreetjournal: 'wsj.com',
  federalreserve: 'federalreserve.gov', whitehouse: 'whitehouse.gov', sciencenews: 'sciencenews.org', scientificamerican: 'scientificamerican.com', nature: 'nature.com',
  thenextweb: 'thenextweb.com', gizmodo: 'gizmodo.com', mashable: 'mashable.com', techradar: 'techradar.com', cointelegraph: 'cointelegraph.com', coindesk: 'coindesk.com',
  theblock: 'theblock.co', protocol: 'protocol.com', hbr: 'hbr.org', harvardbusinessreview: 'hbr.org', inc: 'inc.com', entrepreneur: 'entrepreneur.com', fastcompany: 'fastcompany.com',
  seekingalpha: 'seekingalpha.com', investopedia: 'investopedia.com', morningstar: 'morningstar.com', thestreet: 'thestreet.com', realclear: 'realclearpolitics.com', thedispatch: 'thedispatch.com',
  nbcbayarea: 'nbcbayarea.com', wbaltv: 'wbaltv.com', wsbtv: 'wsbtv.com', wral: 'wral.com', latimes: 'latimes.com', losangelestimes: 'latimes.com', chicagotribune: 'chicagotribune.com',
  bostonglobe: 'bostonglobe.com', sfchronicle: 'sfchronicle.com', houstonchronicle: 'houstonchronicle.com', dallasnews: 'dallasnews.com', seattletimes: 'seattletimes.com',
};
// Links that point at an aggregator or a video site say nothing about the publisher.
const NOT_A_PUBLISHER = new Set(['news.google.com', 'google.com', 'feedproxy.google.com', 'youtube.com', 'youtu.be', 'bit.ly', 't.co', 'flipboard.com', 'msn.com', 'news.yahoo.com.invalid']);
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'gov', 'ac', 'net', 'edu']);

export const norm = (name) => String(name || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');

export function hostDomain(url) {
  try {
    const u = new URL(String(url));
    if (!/^https?:$/.test(u.protocol)) return '';
    let host = u.hostname.toLowerCase().replace(/^(www|m|amp|mobile)\./, '');
    if (!host.includes('.') || /^\d+(\.\d+){3}$/.test(host) || NOT_A_PUBLISHER.has(host)) return '';
    const parts = host.split('.');
    if (parts.length > 2) {
      const tld = parts[parts.length - 1], sld = parts[parts.length - 2];
      host = tld.length === 2 && SECOND_LEVEL.has(sld) ? parts.slice(-3).join('.') : parts.slice(-2).join('.');
    }
    return NOT_A_PUBLISHER.has(host) ? '' : host;
  } catch { return ''; }
}

// The publisher's domain for a source name (and, if the name is unknown, for the article link). '' means "no logo": the monogram is used.
export function logoDomain(name, url = '', { video = false } = {}) {
  const n = norm(name), bare = n.replace(/^the/, '');
  if (EXACT[n] || EXACT[bare]) return EXACT[n] || EXACT[bare];
  if (PREFIX[n] || PREFIX[bare]) return PREFIX[n] || PREFIX[bare];
  let best = '';
  for (const key of Object.keys(PREFIX)) if ((n.startsWith(key) || bare.startsWith(key)) && key.length > best.length) best = key;
  if (best) return PREFIX[best];
  return video ? '' : hostDomain(url);   // a YouTube link says nothing about the channel's own site
}

export function logoUrl(domain) {
  const base = (typeof globalThis !== 'undefined' && globalThis.BS?.logoBase) || DEFAULT_BASE;
  return base.includes('{d}') ? base.replace('{d}', encodeURIComponent(domain)) : base + encodeURIComponent(domain);
}

// Every domain we know by name (used by scripts/fetch-logos.mjs to download the logos once and host them yourself).
export const KNOWN_DOMAINS = [...new Set([...Object.values(EXACT), ...Object.values(PREFIX)])].sort();
