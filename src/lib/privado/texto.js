// Conserto de texto: acentos que chegaram "dobrados" (UTF-8 lido como Windows-1252, como "DESCARTÃ\u0081VEL" ou
// "ComposiÃ§Ã£o"). Volta os bytes ao que eram e lê de novo como UTF-8; se não der, devolve o texto como estava.
const CP1252 = {
  '€': 0x80,
  '‚': 0x82,
  ƒ: 0x83,
  '„': 0x84,
  '…': 0x85,
  '†': 0x86,
  '‡': 0x87,
  ˆ: 0x88,
  '‰': 0x89,
  Š: 0x8a,
  '‹': 0x8b,
  Œ: 0x8c,
  Ž: 0x8e,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '˜': 0x98,
  '™': 0x99,
  š: 0x9a,
  '›': 0x9b,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f,
};
/** @param {string} s */
export function consertarAcentos(s) {
  const t = String(s ?? '');
  if (!/[ÃÂ]/.test(t)) return t;
  const bytes = [];
  for (const c of t) {
    const o = c.codePointAt(0);
    if (o < 256) bytes.push(o);
    else if (CP1252[c] != null) bytes.push(CP1252[c]);
    else return t;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return t;
  }
}
