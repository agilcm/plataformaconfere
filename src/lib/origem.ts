// De onde veio o visitante (para saber qual divulgação trouxe o contato). Guarda na sessão a primeira origem vista:
//   - link marcado: ?origem=instagram, ?utm_source=...&utm_campaign=... (Google Ads: gclid; Meta: fbclid)
//   - ou o site de onde a pessoa clicou (Instagram, Facebook, Google...).
// Na hora do clique em qualquer link do WhatsApp, acrescenta "(Origem: ...)" ao fim da mensagem; o formulário de
// e-mail manda a mesma informação num campo próprio. Sem cookies e sem enviar nada a terceiros.
const CHAVE = 'agilcm:origem';

const SITES: [RegExp, string][] = [
  [/instagram\./, 'Instagram'],
  [/facebook\.|fb\.com|messenger\./, 'Facebook'],
  [/google\./, 'Google'],
  [/bing\.|duckduckgo\.|yahoo\./, 'Busca'],
  [/linkedin\.|lnkd\.in/, 'LinkedIn'],
  [/youtube\.|youtu\.be/, 'YouTube'],
  [/(^|\.)t\.co$|twitter\.|(^|\.)x\.com$/, 'X'],
  [/whatsapp\./, 'WhatsApp'],
];

/** Texto da origem a partir do endereço e do referer (vazio quando não há o que dizer) */
export function origemDe(endereco: string, referer: string, meuHost: string): string {
  let q: URLSearchParams;
  try {
    q = new URL(endereco).searchParams;
  } catch {
    q = new URLSearchParams();
  }
  const limpa = (s: string | null) =>
    (s || '')
      .replace(/[^\p{L}\p{N} ._/-]/gu, '')
      .trim()
      .slice(0, 60);
  const marcada = limpa(q.get('origem')) || limpa(q.get('utm_source'));
  if (marcada) {
    const extra = [limpa(q.get('utm_medium')), limpa(q.get('utm_campaign'))].filter(Boolean).join(' / ');
    return extra ? `${marcada} (${extra})` : marcada;
  }
  if (q.get('gclid')) return 'Google Ads';
  if (q.get('fbclid')) return 'Facebook/Instagram';
  try {
    const host = new URL(referer).hostname.replace(/^www\./, '');
    if (!host || host === meuHost.replace(/^www\./, '')) return '';
    return SITES.find(([re]) => re.test(host))?.[1] || host;
  } catch {
    return '';
  }
}

/** A origem guardada nesta sessão do navegador */
export function origemTexto(): string {
  try {
    return sessionStorage.getItem(CHAVE) || '';
  } catch {
    return '';
  }
}

/** Acrescenta a origem ao texto de um link do WhatsApp (uma vez só) */
export function comOrigem(href: string, origem: string): string {
  if (!origem) return href;
  const [base, query = ''] = href.split('?');
  const q = new URLSearchParams(query);
  const texto = q.get('text') || '';
  if (texto.includes('(Origem:')) return href;
  return `${base}?text=${encodeURIComponent(`${texto}${texto ? '\n\n' : ''}(Origem: ${origem})`)}`;
}

if (typeof window !== 'undefined') {
  try {
    if (!sessionStorage.getItem(CHAVE)) {
      const o = origemDe(location.href, document.referrer, location.hostname);
      if (o) sessionStorage.setItem(CHAVE, o);
    }
  } catch {
    /* navegador sem sessionStorage: segue sem origem */
  }
  // na fase de captura, antes de o navegador seguir o link
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="https://wa.me/"]') as HTMLAnchorElement | null;
      const o = origemTexto();
      if (a && o) a.href = comOrigem(a.href, o);
    },
    true,
  );
}
