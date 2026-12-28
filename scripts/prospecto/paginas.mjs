// Textos e montagem das quatro páginas do prospecto. Tudo aqui já é afirmado no site; nada novo é prometido.
import { mapaEstado, mapaRegiao } from './mapa.mjs';

/** Nome que não pode ser quebrado no fim da linha */
const inteiro = (t) => t.replaceAll(' ', '&nbsp;');
const lista = (itens) => `<ul class="itens">${itens.map((i) => `<li>${i}</li>`).join('')}</ul>`;

/** QR code em fundo branco, com o endereço também clicável. Os desenhos estão prontos em qr.json (feitos uma vez com a biblioteca segno,
 *  correção M): se um endereço mudar, gere o desenho de novo. */
const codigo = (q, nome) =>
  `<a class="qr" href="${q.url}"><svg viewBox="-4 -4 ${q.lado + 8} ${q.lado + 8}" role="img" aria-label="QR code: ${nome}"><rect x="-4" y="-4" width="${q.lado + 8}" height="${q.lado + 8}" fill="#fff"/><path d="${q.d}" fill="#0F2053"/></svg></a>`;

export async function paginas({ EMPRESA, onde, qr, RAIZ }) {
  const t = onde.totais;
  const cidades = onde.municipios.map((m) => m.nome);
  const zap = `https://wa.me/${EMPRESA.phoneRaw}?text=${encodeURIComponent('Olá! Vi o prospecto da Ágil CM e quero saber mais.')}`;
  const site = (caminho = '') => `${EMPRESA.siteUrl}/${caminho}?utm_source=prospecto`;
  const [ano, mes] = onde.atualizadoEm.split('-');
  const quando = new Date(Date.UTC(+ano, +mes - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const pe = `<footer class="pe"><img src="file://${RAIZ}/public/brand/logo-texto.png" alt="Ágil CM Soluções Integradas"><a href="${zap}">WhatsApp ${EMPRESA.phoneDisplay}</a><a href="${site()}">www.${EMPRESA.domain}</a></footer>`;

  const regiao = await mapaRegiao({
    ganhos: cidades,
    casas: EMPRESA.cities.split(' e '),
    w: 210,
    h: 297,
    oeste: -43.36,
    leste: -41.26,
    norte: -18.97,
    rotulos: {
      'Astolfo Dutra': { texto: 'Astolfo|Dutra', em: [0, -0.4] },
      Cataguases: { em: [1.2, 5.6] },
      'Santa Bárbara': { ponto: [16.5, 106, 'start'], fora: true },
      Rodeiro: { em: [4.6, -2.8, 'start'], fora: true },
      Ubá: { em: [0, 1] },
      Guarani: { em: [0, 1] },
      Goianá: { em: [0, 1] },
      'Dores do Turvo': { texto: 'Dores|do Turvo', em: [0, -0.4] },
      'Abre Campo': { texto: 'Abre|Campo', em: [0, -0.4] },
      Sericita: { em: [-7.4, 1, 'end'], fora: true },
      'Pedra Bonita': { texto: 'Pedra|Bonita', em: [0.9, -0.6], menor: true },
      'Santa Margarida': { texto: 'Santa|Margarida', em: [-0.8, -1.2] },
      'São Pedro dos Ferros': { em: [8, -3, 'start'], fora: true },
      'Ponte Nova': { texto: 'Ponte|Nova', em: [0, -0.4] },
      'Dom Silvério': { em: [9, 1, 'start'], fora: true },
      Fervedouro: { em: [0, 1] },
      'Faria Lemos': { em: [0, 9.4], fora: true },
    },
    vizinhas: {
      Viçosa: [1.4, 0.9, 'start'],
      Muriaé: [1.4, 0.9, 'start'],
      Leopoldina: [1.4, 0.9, 'start'],
      Manhuaçu: [1.4, 0.9, 'start'],
    },
    estados: [
      { t: 'Astolfo Dutra|e Cataguases', lon: -42.49, lat: -21.299, classe: 'casa-nome', ancora: 'start' },
      { t: 'onde estamos', lon: -42.488, lat: -21.394, classe: 'casa-legenda', ancora: 'start' },
      { t: 'Espírito Santo', lon: -41.5, lat: -20.75 },
      { t: 'Rio de Janeiro', lon: -41.86, lat: -21.33 },
    ],
  });

  const estado = await mapaEstado({
    ganhos: cidades,
    w: 108,
    h: 97,
    oeste: -53.3,
    leste: -39.7,
    norte: -13.95,
    atendidos: ['MG', 'RJ', 'SP'],
    rotulos: [
      { t: 'Minas Gerais', lon: -45.6, lat: -17.4 },
      { t: 'São Paulo', lon: -49.0, lat: -22.6 },
      { t: 'Rio de Janeiro', lon: -42.1, lat: -23.6 },
      { t: 'Astolfo Dutra|e Cataguases', lon: -42.4, lat: -21.62, classe: 'sede-nome', ancora: 'start' },
      { t: 'Presidente|Prudente', lon: -51.39, lat: -21.55, classe: 'cidade' },
      { t: 'Itaobim', lon: -41.5, lat: -16.15, classe: 'cidade' },
      { t: 'Lagoa da Prata', lon: -45.9, lat: -19.95, classe: 'cidade', ancora: 'end' },
      { t: 'Aiuruoca', lon: -44.95, lat: -21.9, classe: 'cidade', ancora: 'end' },
      { t: 'Sete Lagoas', lon: -44.6, lat: -19.05, classe: 'cidade', ancora: 'end' },
    ],
  });

  const comNumero = onde.municipios
    .map((m) => inteiro(`${m.nome}${m.uf === 'MG' ? '' : ` (${m.uf})`}${m.processos > 1 ? ` <b>${m.processos}</b>` : ''}`))
    .join(', ');
  const maior = Math.max(...onde.categorias.map((c) => c.processos));
  const materiais = [...onde.categorias]
    .sort((a, b) => b.processos - a.processos)
    .map((c) => `<li><span>${c.nome}</span><i style="width:${((c.processos / maior) * 17).toFixed(1)}mm"></i><b>${c.processos}</b></li>`)
    .join('');

  const capa = `<section class="pagina capa">
  ${regiao.svg}
  <div class="miolo">
    <img class="logo" src="file://${RAIZ}/public/brand/logo-completo-branco.png" alt="Ágil CM Soluções Integradas">
    <h1>Equipe, materiais e consultoria para prefeituras e empresas</h1>
  </div>
  <p class="legenda"><i></i>Municípios da região onde já vencemos licitações</p>
  <p class="capa-contato"><a href="${zap}">${EMPRESA.phoneDisplay}</a><a href="${site()}">www.${EMPRESA.domain}</a></p>
</section>`;

  const bloco = (titulo, itens) => `<div><h3>${titulo}</h3>${lista(itens)}</div>`;
  const linha = (titulo, texto, cobranca) =>
    `<div class="linha"><h3>${titulo}</h3><div><p>${texto}</p>${cobranca ? `<p class="cobranca"><b>Como cobramos:</b> ${cobranca}</p>` : ''}</div></div>`;

  const prefeituras = `<section class="pagina">
  <div class="miolo">
    <h1>Para prefeituras</h1>
    <p class="abre">Equipe para cuidar dos prédios e das ruas, materiais com nota fiscal e consultoria para a folha e para a dívida com o INSS.</p>
    <h2>Equipe e materiais</h2>
    <p class="intro">Equipe própria, treinada e supervisionada. Materiais entregues no prazo, com nota fiscal.</p>
    <div class="tres">
      ${bloco('Limpeza, conservação e portaria', ['Limpeza e conservação predial', 'Portaria e controle de acesso', 'Recepção e apoio administrativo', 'Supervisão com checklist digital'])}
      ${bloco('Manutenção urbana e jardinagem', ['Capina e roçada mecanizada', 'Limpeza de terrenos e ruas', 'Poda de árvores e jardinagem', 'Plantio e cuidado de áreas verdes'])}
      ${bloco('Fornecimento de suprimentos', ['Alimentação e merenda escolar', 'Material escolar e pedagógico', 'Informática e eletrônicos', 'Limpeza, higiene e utilidades'])}
    </div>
    <h2>Folha de pagamento e dívida com o INSS</h2>
    ${linha('Estudo do GILRAT', 'O GILRAT é a parte do INSS patronal que cobre acidentes de trabalho. Estudamos a folha para saber se a alíquota do município pode cair de 2% para 1%. Se o estudo confirmar, a diferença pode ser compensada no recolhimento mensal, com seguro garantia. Antes do estudo, não prometemos redução.')}
    ${linha('Reparcelamento da dívida previdenciária', 'Levantamos os débitos, os parcelamentos em andamento, as multas e os juros. Comparamos as opções disponíveis e montamos a de melhores condições, com parcela que caiba no orçamento. Depois acompanhamos as parcelas e as certidões.')}
    ${linha('Consultoria de folha, RH e compliance', 'Conferimos a incidência de INSS, FGTS e IRRF, os graus de insalubridade e periculosidade, as horas extras e as médias. Corrigimos os erros e alinhamos as rotinas ao eSocial e ao Tribunal de Contas.')}
    <h2>Como funciona a consultoria</h2>
    <ol class="passos">
      <li><b>Reunião com a gestão</b>Ouvimos prefeito e secretários para entender o município.</li>
      <li><b>Coleta de dados</b>Folha, guias do INSS, parcelamentos e certidões.</li>
      <li><b>Estudo e parecer</b>Análise técnica e jurídica, com riscos e resultado esperado.</li>
      <li><b>Implantação</b>Executamos a solução e acompanhamos mês&nbsp;a&nbsp;mês.</li>
    </ol>
  </div>
  ${pe}
</section>`;

  const empresas = `<section class="pagina">
  <div class="miolo">
    <h1>Para empresas</h1>
    <p class="abre">Folha no prazo, impostos conferidos e sua empresa vendendo para prefeituras.</p>
    <div class="linhas">
    ${linha('Assessoria em licitações', `Nós também vendemos para o poder público: já vencemos ${t.processos} pregões e dispensas. Para a sua empresa, procuramos os editais todos os dias, cuidamos das certidões e dos cadastros, montamos a proposta, disputamos os lances e acompanhamos até o contrato e a nota de empenho. Operamos Compras.gov.br, Licitar Digital (AMM Licita), Portal de Compras Públicas, BLL, Licitanet e BNC.`, 'mensalidade fixa mais taxa de êxito sobre os contratos ganhos.')}
    ${linha('Folha de pagamento e departamento pessoal', 'Cuidamos de admissões, férias, 13º, afastamentos, rescisões e ponto, com conferência dupla. Enviamos eSocial, FGTS Digital, DCTFWeb e guias dentro do prazo.')}
    ${linha('Auditoria da folha e recuperação de impostos', 'Analisamos até 5 anos de folhas, guias e declarações para encontrar o que foi pago a mais. O valor pode ser compensado com tributos futuros ou restituído pela Receita Federal. Só trabalhamos com teses consolidadas.', 'o diagnóstico inicial não tem custo. Os honorários são apenas sobre o valor recuperado ou economizado.')}
    ${linha('Consultoria de RH', 'Plano de cargos e salários, política de benefícios, recrutamento e seleção. Revisamos jornadas, horas extras e documentos de admissão e desligamento para prevenir ações trabalhistas.')}
    ${linha('Equipe e materiais', 'Limpeza, portaria, recepção, jardinagem e fornecimento de materiais também para indústrias, condomínios e prédios comerciais.')}
    </div>
    <div class="gratis">
      <div>
        <h2>Grátis no nosso site, sem cadastro</h2>
        <p><a href="${site('licitacoes/')}"><b>Editais abertos em Minas Gerais.</b></a> Licitações com proposta aberta e o histórico de contratos das prefeituras, com dados oficiais do PNCP.</p>
        <p><a href="${site('diagnostico-licitacoes/')}"><b>Diagnóstico pelo CNPJ.</b></a> Mostra em quais licitações dos últimos 12 meses sua empresa ficou do 2º ao 5º lugar e por quanto perdeu.</p>
        <p class="endereco"><a href="${site('licitacoes/')}">www.${EMPRESA.domain}/licitacoes</a></p>
      </div>
      ${codigo(qr.licitacoes, 'painel de licitações no site')}
    </div>
  </div>
  ${pe}
</section>`;

  const contato = `<section class="pagina onde">
  <div class="miolo">
    <h1>Onde estamos</h1>
    <p class="abre">Somos de Astolfo Dutra, onde fica a sede, e de Cataguases, na Zona da Mata mineira. Atendemos MG, RJ, SP e, conforme o contrato, outros estados.</p>
    <div class="dois">
      ${estado}
      <div>
        <h2>Onde já vencemos licitações</h2>
        <p class="numero">${t.processos} pregões e dispensas em ${t.orgaos} órgãos públicos de ${t.municipios} municípios, de ${t.desde} a ${t.ate}.</p>
        <p>${comNumero}.</p>
      </div>
    </div>
    <h2>O que esses órgãos compraram</h2>
    <ul class="materiais">${materiais}</ul>
    <p class="nota">Os números contam licitações vencidas por município (sem número, uma) e por tipo de material; uma licitação pode ter mais de um tipo. Levantamento da Ágil CM nos termos de homologação e de adjudicação, ${quando}. Lista atualizada em <a href="${site('onde-atuamos/')}">www.${EMPRESA.domain}/onde-atuamos</a>.</p>
  </div>
  <div class="fale">
    <div>
      <h2>Fale com a gente</h2>
      <p class="telefone"><a href="${zap}">${EMPRESA.phoneDisplay}</a></p>
      <p>WhatsApp e telefone. De segunda a sexta, das 8h às 18h, e aos sábados, das 8h às 12h.</p>
      <p><a href="mailto:${EMPRESA.email}">${EMPRESA.email}</a></p>
      <p><a href="${EMPRESA.mapsUrl.replaceAll('&', '&amp;')}">${EMPRESA.street}, ${EMPRESA.district}<br>Astolfo Dutra, MG, CEP ${EMPRESA.postalCode}</a><br>Também em Cataguases, MG</p>
      <p class="registro">CNPJ ${EMPRESA.cnpj}, inscrição estadual ${EMPRESA.inscricaoEstadual}</p>
    </div>
    <figure>${codigo(qr.whatsapp, 'abrir conversa no WhatsApp')}<figcaption>WhatsApp</figcaption></figure>
    <figure>${codigo(qr.site, 'abrir o site da Ágil CM')}<figcaption>Site</figcaption></figure>
  </div>
</section>`;

  return [capa, prefeituras, empresas, contato].join('\n');
}
