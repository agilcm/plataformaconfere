// Mapas do prospecto (SVG em milímetros), com a malha municipal do IBGE:
//   mapaRegiao   a Zona da Mata de perto (capa)
//   mapaEstado   os estados atendidos, com um ponto por município (última página)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CIDADES_MG, COORDS } from '../../src/data/coordenadasMunicipios.js';

const IBGE = 'https://servicodados.ibge.gov.br/api/v3/malhas';
const MALHAS = {
  municipios: `${IBGE}/estados/31?formato=application/vnd.geo+json&qualidade=intermediaria&intrarregiao=municipio`,
  estados: `${IBGE}/paises/BR?formato=application/vnd.geo+json&qualidade=intermediaria&intrarregiao=UF`,
};

/** Baixa a malha uma vez e guarda na pasta temporária */
async function malha(nome) {
  const arquivo = path.join(os.tmpdir(), `prospecto-malha-${nome}.json`);
  if (!fs.existsSync(arquivo)) {
    const r = await fetch(MALHAS[nome]);
    if (!r.ok) throw new Error(`IBGE não devolveu a malha "${nome}" (${r.status})`);
    fs.writeFileSync(arquivo, await r.text());
  }
  return JSON.parse(fs.readFileSync(arquivo, 'utf8')).features;
}

const CODIGO = new Map(CIDADES_MG);
/** Coordenadas da sede: em Minas pelo nome; fora de Minas, pelo código do IBGE */
const FORA_DE_MINAS = { 'Presidente Prudente': '3541406' };
const sede = (nome) => {
  const c = COORDS[CODIGO.get(nome) || FORA_DE_MINAS[nome]];
  if (!c) throw new Error(`Município sem coordenada: ${nome}`);
  return c;
};

/** Projeção simples (boa para uma região pequena): graus → milímetros */
const projecao = ({ oeste, norte, escala, latMedia }) => {
  const kx = escala * Math.cos((latMedia * Math.PI) / 180);
  return (lon, lat) => [(lon - oeste) * kx, (norte - lat) * escala];
};
const poligonos = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

/** Contorno em SVG; "minimo" (mm) junta pontos muito próximos para o arquivo ficar leve */
function contorno(geometria, xy, limite, minimo) {
  let d = '';
  let dentro = false;
  for (const p of poligonos(geometria))
    for (const anel of p) {
      let anterior = null;
      const pts = [];
      for (const [lon, lat] of anel) {
        const [x, y] = xy(lon, lat);
        if (x > -5 && x < limite.w + 5 && y > -5 && y < limite.h + 5) dentro = true;
        if (anterior && Math.hypot(x - anterior[0], y - anterior[1]) < minimo) continue;
        anterior = [x, y];
        pts.push(`${x.toFixed(2)} ${y.toFixed(2)}`);
      }
      if (pts.length > 2) d += `M${pts.join('L')}Z`;
    }
  return dentro ? d : '';
}

/** Centro do maior pedaço do município, onde o nome cabe melhor */
function centro(geometria, xy) {
  let melhor = { area: 0, x: 0, y: 0 };
  for (const [anel] of poligonos(geometria)) {
    let a = 0;
    let cx = 0;
    let cy = 0;
    const pts = anel.map(([lon, lat]) => xy(lon, lat));
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const k = x0 * y1 - x1 * y0;
      a += k;
      cx += (x0 + x1) * k;
      cy += (y0 + y1) * k;
    }
    if (Math.abs(a) > melhor.area) melhor = { area: Math.abs(a), x: cx / (3 * a), y: cy / (3 * a) };
  }
  return melhor;
}

const texto = (x, y, t, classe, ancora = 'middle') =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="${classe}" text-anchor="${ancora}">${t
    .split('|')
    .map((l, i) => `<tspan x="${x.toFixed(1)}" dy="${i ? '1.05em' : 0}">${l}</tspan>`)
    .join('')}</text>`;

/**
 * Zona da Mata de perto. Municípios com licitação vencida em azul, a sede em destaque.
 * @param {{ ganhos: string[], w: number, h: number, oeste: number, leste: number, norte: number, rotulos: Record<string, { texto?: string, em?: [number, number, string?], ponto?: [number, number, string], fora?: boolean, menor?: boolean }>, vizinhas: Record<string, [number, number, string]>, estados: { t: string, lon: number, lat: number, classe?: string, ancora?: string }[] }} o
 */
export async function mapaRegiao({ ganhos, w, h, oeste, leste, norte, rotulos, vizinhas, estados }) {
  const escalaX = w / (leste - oeste);
  const latMedia = -20.9;
  const escala = escalaX / Math.cos((latMedia * Math.PI) / 180);
  const xy = projecao({ oeste, norte, escala, latMedia });
  const codigos = new Map(ganhos.filter((n) => CODIGO.has(n)).map((n) => [CODIGO.get(n), n]));
  let base = '';
  let azul = '';
  let casa = '';
  const vistos = new Map();
  for (const f of await malha('municipios')) {
    const d = contorno(f.geometry, xy, { w, h }, 0.25);
    if (!d) continue;
    const nome = codigos.get(f.properties.codarea);
    if (nome === 'Astolfo Dutra') casa = d;
    else if (nome) azul += d;
    else base += d;
    if (nome) vistos.set(nome, centro(f.geometry, xy));
  }
  const marcas = [];
  for (const [nome, r] of Object.entries(rotulos)) {
    if (!vistos.has(nome)) throw new Error(`${nome} está fora do recorte da capa`);
    // "em" desloca a partir do centro do município; "ponto" é uma posição fixa na página
    const { x, y } = r.ponto ? { x: 0, y: 0 } : vistos.get(nome);
    const [dx = 0, dy = 0, ancora = 'middle'] = r.ponto || r.em || [];
    marcas.push(
      texto(
        x + dx,
        y + dy,
        r.texto || nome,
        nome === 'Astolfo Dutra' ? 'casa-nome' : r.fora ? 'fora-nome' : r.menor ? 'ganho-nome menor' : 'ganho-nome',
        ancora,
      ),
    );
  }
  for (const [nome, [dx, dy, ancora]] of Object.entries(vizinhas)) {
    const [lat, lon] = sede(nome);
    const [x, y] = xy(lon, lat);
    marcas.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r=".55" class="viz-ponto"/>`, texto(x + dx, y + dy, nome, 'viz-nome', ancora));
  }
  for (const { t, lon, lat, classe = 'estado-nome', ancora } of estados) {
    const [x, y] = xy(lon, lat);
    marcas.push(texto(x, y, t, classe, ancora));
  }
  return {
    svg: `<svg class="mapa-regiao" viewBox="0 0 ${w} ${h}" style="width:${w}mm;height:${h}mm" role="img" aria-label="Mapa da Zona da Mata mineira com os municípios onde a Ágil CM já venceu licitações">
<path d="${base}" class="terra"/><path d="${azul}" class="ganho"/><path d="${casa}" class="casa"/>${marcas.join('')}</svg>`,
    fora: ganhos.filter((n) => !vistos.has(n)),
  };
}

/** Os estados atendidos: um ponto em cada município com licitação vencida e a sede em destaque */
export async function mapaEstado({ ganhos, w, h, oeste, norte, leste, atendidos, rotulos }) {
  const latMedia = -19.5;
  const escala = w / (leste - oeste) / Math.cos((latMedia * Math.PI) / 180);
  const xy = projecao({ oeste, norte, escala, latMedia });
  const SIGLA = { 31: 'MG', 33: 'RJ', 35: 'SP' };
  let dentro = '';
  for (const f of await malha('estados')) if (atendidos.includes(SIGLA[f.properties.codarea])) dentro += contorno(f.geometry, xy, { w, h }, 0.3);
  const pontos = ganhos
    .map((n) => {
      const [lat, lon] = sede(n);
      const [x, y] = xy(lon, lat);
      return n === 'Astolfo Dutra' ? '' : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.15" class="ponto"/>`;
    })
    .join('');
  const [latS, lonS] = sede('Astolfo Dutra');
  const [xs, ys] = xy(lonS, latS);
  const nomes = rotulos.map(({ t, lon, lat, classe = 'uf', ancora }) => {
    const [x, y] = xy(lon, lat);
    return texto(x, y, t, classe, ancora);
  });
  return `<svg class="mapa-estado" viewBox="0 0 ${w} ${h}" style="width:${w}mm;height:${h}mm" role="img" aria-label="Mapa de Minas Gerais, Rio de Janeiro e São Paulo com a sede da Ágil CM em Astolfo Dutra e os municípios onde já venceu licitações">
<path d="${dentro}" class="atendido"/>${pontos}
<circle cx="${xs.toFixed(1)}" cy="${ys.toFixed(1)}" r="2.1" class="sede-ponto"/>${nomes.join('')}</svg>`;
}
