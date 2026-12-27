// Consulta CNPJ → "CNPJ problemático": o que só a página usa (ordem, filtros, mensagem do WhatsApp e planilha Excel).
// Fica fora de src/lib/cnpjProblematico.js (as regras da lista) de propósito: mudança naquelas regras só aparece no site
// depois que o workflow "CNPJ problemático" relê o cnpj.db inteiro do Drive (28 GB), o que só se faz quando o Allan pede.
// O que está aqui vale na publicação seguinte, com a lista que já está guardada.
// Reexporta as regras, para a página e os testes importarem tudo daqui.

import { chaveMunicipio } from '../data/zonaDaMata.js';
import { telefonesDe } from './contatoCnpj.js';
import {
  anoCaso,
  anosDosCasos,
  CLASSES,
  dataBr,
  docMascarado,
  efeitoCaso,
  emailDeContador,
  FAIXAS,
  hoje,
  individual,
  nomeTitular,
  ORDEM_CLASSE,
  ORDEM_PRIORIDADE,
  PORTES,
  PRIORIDADES,
  rotuloCaso,
  semCpf,
  SITUACOES,
} from './cnpjProblematico.js';

export * from './cnpjProblematico.js';

// ---------------------------------------------------------------- lista na página

/** O caso mais recente do estabelecimento (pela data de efeito): os mais recentes vêm primeiro na lista */
const maisRecente = (r) => (r.casos || []).map(efeitoCaso).sort().pop() || '';

export function ordemProblematicos(a, b) {
  return (
    ORDEM_PRIORIDADE[a.prioridade] - ORDEM_PRIORIDADE[b.prioridade] ||
    ORDEM_CLASSE[a.classe] - ORDEM_CLASSE[b.classe] ||
    maisRecente(b).localeCompare(maisRecente(a)) ||
    a.cidade.localeCompare(b.cidade, 'pt-BR') ||
    a.razao.localeCompare(b.razao, 'pt-BR')
  );
}

const semAcento = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Texto em que a busca procura: CNPJ, nomes, sócios, e-mail, telefones e atividade */
export function textoBuscaProblematico(r, cnae = {}) {
  return semAcento(
    [r.cnpj, r.razao, r.fantasia, r.email, r.tel1, r.tel2, r.cnae, cnae[r.cnae], r.bairro, ...(r.socios || []).map((s) => s.nome)].filter(Boolean).join(' '),
  );
}

/**
 * CNPJ que a Receita deixou inapto (ou suspenso) por falta de declarações. É o motivo da situação cadastral, que a base
 * aberta publica ("OMISSAO DE DECLARACOES", "OMISSAO CONTUMAZ"...), e não uma dedução como o motivo das exclusões.
 */
export const porOmissao = (r) => r.situacao !== '02' && /\bomiss/.test(semAcento(r.motivoSituacao));

/**
 * Opções do filtro "Tipo de caso": as classes da lista e, logo depois de "Problema", a omissão de declaração, que é uma
 * parte dele (a empresa conta nos dois botões).
 */
export const TIPOS_DE_CASO = {
  problema: CLASSES.problema,
  omissao: 'Omissão de declaração',
  crescimento: CLASSES.crescimento,
  verificar: CLASSES.verificar,
};
export const ehDoTipo = (r, tipo) => (tipo === 'omissao' ? porOmissao(r) : r.classe === tipo);

/**
 * @param {{ empresas: any[], cnae?: Record<string, string> }} dados
 * @param {{ q?: string, cidade?: string, cidades?: string[] | null, classe?: string, caso?: string, prioridade?: string, telefone?: boolean, email?: boolean, semContador?: boolean }} f
 *   classe: uma chave de TIPOS_DE_CASO; caso: 'inapta' | 'simples' | 'mei' | 'simples-AAAA' | 'mei-AAAA'
 * @param {Map<any, string>} [indice]  texto de busca de cada registro (textoBuscaProblematico)
 */
export function filtrarProblematicos(dados, f, indice) {
  const q = semAcento(f.q || '').trim();
  const dig = q.replace(/\D/g, '');
  const termos = q.split(/\s+/).filter(Boolean);
  // cidades: várias de uma vez (null ou ausente = todas; lista vazia = nenhuma)
  const cidades = Array.isArray(f.cidades) ? new Set(f.cidades.map(chaveMunicipio)) : null;
  return dados.empresas.filter((r) => {
    if (f.cidade && r.cidade !== f.cidade) return false;
    if (cidades && !cidades.has(chaveMunicipio(r.cidade))) return false;
    if (f.classe && !ehDoTipo(r, f.classe)) return false;
    if (f.prioridade && r.prioridade !== f.prioridade) return false;
    if (f.telefone && !(r.tel1 || r.tel2)) return false;
    if (f.email && !r.email) return false;
    if (f.semContador && emailDeContador(r.email)) return false;
    if (f.caso) {
      const [tipo, ano] = f.caso.split('-');
      if (!r.casos.some((c) => c.tipo === tipo && (!ano || anoCaso(c) === ano))) return false;
    }
    if (q) {
      if (dig.length >= 8 && r.cnpj.includes(dig)) return true;
      const t = indice?.get(r) ?? textoBuscaProblematico(r, dados.cnae);
      return termos.every((x) => t.includes(x));
    }
    return true;
  });
}

// ---------------------------------------------------------------- mensagem e envio pelo WhatsApp

/** Empresário individual ou MEI antigo: a razão social é o nome da pessoa, com o CPF no fim */
const ehPessoa = (r) => !(r.socios || []).length && /\d{11}\s*$/.test(String(r.razao || ''));

/** Primeiro nome de quem deve receber: o primeiro sócio pessoa física ou o titular do MEI; vazio se não houver */
export function primeiroNome(r) {
  const pessoa = (r.socios || []).find((x) => !x.pj)?.nome || (ehPessoa(r) ? nomeTitular(r.razao) : '');
  const n = String(pessoa || '')
    .trim()
    .split(/\s+/)[0];
  return n && n.length > 1 && !/\d/.test(n) ? n[0].toUpperCase() + n.slice(1).toLowerCase() : '';
}

/**
 * Mensagem do WhatsApp (com *negrito* e _itálico_ do WhatsApp), conforme o caso mais grave. Termina pedindo para
 * desconsiderar se o número não for da pessoa ou da empresa.
 * @param {any} r  o estabelecimento
 * @param {{ remetente?: string }} [o]  remetente: quem envia ("Allan"), para a apresentação
 */
export function mensagemProblematico(r, o = {}) {
  const nome = primeiroNome(r);
  const empresa = semCpf(r.razao);
  const cnpj = r.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  const s = r.simples || {};
  const inapta = r.casos.find((c) => c.tipo === 'inapta');
  const simples = r.casos.find((c) => c.tipo === 'simples');
  const mei = r.casos.find((c) => c.tipo === 'mei');
  const quando = (c) => dataBr(efeitoCaso(c));
  const futuro = (c) => efeitoCaso(c) > hoje();
  // já voltou ao Simples ou ao MEI depois da saída (vale o cadastro de hoje, mesmo numa lista gerada antes desta regra)
  const voltouSimples = Boolean(simples && s.opcao === 'S' && s.dataOpcao && s.dataOpcao > simples.data);
  const voltouMei = Boolean(mei && s.mei === 'S' && s.dataOpcaoMei && s.dataOpcaoMei > mei.data);
  const foraSimples = Boolean(simples && !voltouSimples);
  const foraMei = Boolean(mei && !voltouMei);
  // problema: inapto, ou fora do Simples ou do MEI por ato da Receita e ainda sem voltar
  const problema = Boolean(inapta || (foraSimples && simples.classe === 'problema') || (foraMei && mei.classe === 'problema' && !voltouSimples));
  // microempresa no Simples que veio do MEI: precisa de contabilidade
  const crescimento = foraMei && !inapta && !foraSimples && (mei.classe === 'crescimento' || voltouSimples);

  // o que aconteceu, juntando os casos (inapto, MEI e Simples) numa frase só
  const partes = [];
  if (inapta) partes.push(`está com o *CNPJ inapto*${/omiss/i.test(inapta.motivo) ? ' por falta de declarações' : ''}`);
  if (mei && simples && mei.data === simples.data) {
    if (voltouSimples) partes.push(`saiu do MEI e do Simples Nacional em ${quando(simples)} e já voltou ao Simples`);
    else if (futuro(simples)) partes.push(`tem a *exclusão do MEI e do Simples Nacional* marcada para ${quando(simples)}`);
    else partes.push(`está *fora do MEI e do Simples Nacional* desde ${quando(simples)}`);
  } else {
    if (mei) {
      if (voltouMei) partes.push(`saiu do MEI em ${quando(mei)} e já voltou ao MEI`);
      else if (mei.classe === 'crescimento')
        partes.push(
          `${futuro(mei) ? '*sai do MEI*' : '*saiu do MEI*'} em ${quando(mei)}${crescimento ? ` e ${futuro(mei) ? 'passa' : 'passou'} a ser microempresa no Simples` : ''}`,
        );
      else partes.push(futuro(mei) ? `tem o *desenquadramento do MEI* marcado para ${quando(mei)}` : `foi *desenquadrada do MEI* em ${quando(mei)}`);
    }
    if (simples) {
      if (voltouSimples) partes.push(`foi excluída do Simples Nacional em ${quando(simples)} e já voltou em ${dataBr(s.dataOpcao)}`);
      else if (futuro(simples)) partes.push(`tem a *exclusão do Simples Nacional* marcada para ${quando(simples)}`);
      else partes.push(`está *fora do Simples Nacional* desde ${quando(simples)}`);
    }
  }
  const fato = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}` : partes[0] || '';

  const pessoa = ehPessoa(r);
  // a quem a dívida pode chegar: no MEI e no empresário individual a empresa é a própria pessoa (cai direto no CPF);
  // na sociedade, pode chegar ao CPF dos sócios e do administrador
  const cpf = nome ? '*seu CPF*' : pessoa ? '*CPF do titular*' : '*CPF dos sócios*';
  const noCpf = pessoa ? `caem direto no ${cpf}` : `podem acabar no ${cpf}`;
  // saiu do MEI: passa a ter as declarações mensais de uma empresa comum (PGDAS-D no Simples; DCTFWeb e outras fora dele).
  // A multa mínima de cada uma vai de R$ 50 (PGDAS-D) a R$ 500 (DCTFWeb fora do Simples), por isso "conforme o regime"
  const regimeMei = foraMei
    ? `${crescimento ? 'Como microempresa, ela passa a precisar de contabilidade: são declarações todo mês (12 por ano), além das anuais' : 'Fora do MEI, ela passa a ter o regime de uma empresa comum, com uma declaração por mês (12 por ano)'}. Quem não entrega fica sujeito a multas e outras penalidades: conforme o regime e o faturamento, a multa de cada declaração em atraso pode chegar a *R$ 500*${
        crescimento ? (pessoa ? `, e ela cai direto no ${cpf}` : `, e ela pode acabar no ${cpf}`) : ''
      }.`
    : '';
  let risco = '';
  if (problema)
    risco = `${regimeMei ? 'Além disso, a pendência pode gerar' : 'Isso pode gerar multa,'} bloqueio de notas fiscais e impedir empréstimos e vendas para órgãos públicos. E o problema não fica só na empresa: ${
      pessoa
        ? `como a empresa está no ${nome ? 'seu nome' : 'nome do titular'}, as multas e dívidas dela caem direto no ${cpf}`
        : `multas e dívidas da empresa podem acabar no ${cpf}`
    }. Uma pendência assim também pode atrapalhar pedidos de auxílio ou de seguro-desemprego, e até a abertura de um MEI ou de outra empresa no futuro.`;
  else if (!crescimento && (voltouSimples || voltouMei))
    risco = `Que bom que isso já foi resolvido. Para não acontecer de novo, é importante manter as declarações e os impostos em dia: uma nova exclusão traz mais imposto e multas, e as dívidas da empresa ${noCpf}.`;
  else if (!crescimento)
    // "verificar": a saída pode ter sido pedido da própria empresa, então sem falar em pendência
    risco = `${foraMei ? '' : 'Fora do Simples, a empresa paga os impostos por outro regime, em geral mais caro, e tem mais declarações para entregar. '}Se a saída não foi planejada, vale conferir se compensa voltar ao Simples e se não ficou nada pendente, porque multas e dívidas da empresa ${noCpf}.`;

  let oferta;
  if (crescimento)
    oferta =
      'Oferecemos os *serviços contábeis* completos para microempresas: as declarações mensais e anuais, o cálculo dos impostos e a orientação para a empresa crescer sem multa.';
  else if (problema && inapta)
    oferta = `Fazemos a regularização completa: entregamos as declarações em atraso, parcelamos os débitos${foraSimples ? ', reativamos o CNPJ e pedimos a volta ao Simples' : ' e reativamos o CNPJ'}. Se a empresa não funciona mais, também cuidamos do encerramento.`;
  else if (problema)
    oferta = `${foraSimples && futuro(simples) ? 'Ainda dá tempo de resolver. ' : ''}Fazemos a regularização completa: declarações em atraso, parcelamento de débitos e o pedido de volta ao Simples${foraMei ? ' ou ao MEI' : ''}, que é feito em janeiro.`;
  else if (voltouSimples || voltouMei)
    oferta = 'Fazemos o acompanhamento mensal da contabilidade, das declarações e dos impostos, para a empresa ficar sempre em dia.';
  else oferta = 'Fazemos essa análise e, se for o caso, cuidamos da regularização e da contabilidade da empresa.';

  const remetente = String(o.remetente || '').trim();
  const quem = remetente ? `Aqui é ${remetente}, da *Ágil CM*, empresa de consultoria` : 'Somos da *Ágil CM*, empresa de consultoria';
  const sujeito = pessoa ? `a empresa *${empresa}*` : `a *${empresa}*`;
  const engano = pessoa ? (nome ? `de ${nome}` : `de ${empresa}`) : nome ? `de ${nome} ou da ${empresa}` : `da ${empresa}`;
  return [
    `Olá${nome ? `, ${nome}` : ''}, tudo bem?`,
    '',
    `${quem}. Numa consulta ao cadastro público da Receita Federal, vimos que ${sujeito} (CNPJ ${cnpj}) ${fato}.`,
    '',
    ...[regimeMei, risco].filter(Boolean).flatMap((p) => [p, '']),
    `${oferta} Posso te explicar como funciona? A conversa é sem compromisso.`,
    '',
    `_Se este número não for ${engano}, por favor desconsidere esta mensagem. Pedimos desculpas pelo incômodo._`,
  ].join('\n');
}

/** A mensagem sem as marcas de negrito e itálico do WhatsApp (para e-mail e planilha) */
export const semFormatacao = (t) => String(t || '').replace(/[*_]/g, '');

/**
 * Telefones para o WhatsApp: celular primeiro. Fixo também entra (muita empresa usa o WhatsApp Business no fixo), mas só
 * abre a conversa se o número tiver WhatsApp.
 */
export function telefonesWhatsApp(r) {
  return [...telefonesDe({ ddd_telefone_1: r.tel1, ddd_telefone_2: r.tel2 })].sort((a, b) => Number(b.celular) - Number(a.celular));
}

/** Link do WhatsApp com a mensagem pronta para o melhor telefone; vazio sem telefone */
export function linkWhatsAppProblematico(r, msg) {
  const t = telefonesWhatsApp(r)[0];
  return t ? `https://wa.me/55${t.numero}?text=${encodeURIComponent(msg)}` : '';
}

/** Linhas da planilha Excel (uma por estabelecimento), com todos os dados */
export function linhasPlanilhaProblematicos(dados, lista, NSOC = 4) {
  const q = dados.qualificacao || {};
  const nat = dados.natureza || {};
  const cnae = dados.cnae || {};
  const fone = (n) => telefonesDe({ ddd_telefone_1: n })[0]?.texto || '';
  return lista.map((r) => {
    const s = r.simples || {};
    const linha = {
      Prioridade: PRIORIDADES[r.prioridade],
      'Tipo de caso': CLASSES[r.classe],
      'Omissão de declaração': porOmissao(r) ? 'Sim' : '',
      'Situação encontrada': r.casos.map(rotuloCaso).join('; '),
      'Motivo provável': r.casos.map((c) => c.motivo).join(' | '),
      CNPJ: r.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'),
      Município: r.cidade,
      'Matriz/filial': r.matriz ? 'Matriz' : 'Filial',
      'Razão social': semCpf(r.razao),
      'Nome fantasia': r.fantasia,
      'Telefone 1': fone(r.tel1),
      'Telefone 2': fone(r.tel2),
      Fax: fone(r.fax),
      'E-mail': r.email,
      'E-mail de contador': emailDeContador(r.email) ? 'Sim' : '',
      'Nº de sócios': (r.socios || []).length || '',
    };
    (r.socios || []).slice(0, NSOC).forEach((x, i) => {
      const n = i + 1;
      linha[`Sócio ${n} - nome`] = x.nome;
      linha[`Sócio ${n} - CPF/CNPJ`] = docMascarado(x.doc);
      linha[`Sócio ${n} - qualificação`] = q[x.qual] || x.qual;
      linha[`Sócio ${n} - entrada`] = dataBr(x.entrada);
      linha[`Sócio ${n} - faixa etária`] = x.pj ? '' : FAIXAS[x.faixa] || '';
      linha[`Sócio ${n} - representante legal`] = x.rep ? `${x.rep} (${(q[x.repQual] || x.repQual || '').toLowerCase()})` : '';
    });
    for (let n = (r.socios || []).length + 1; n <= NSOC; n++)
      for (const c of ['nome', 'CPF/CNPJ', 'qualificação', 'entrada', 'faixa etária', 'representante legal']) linha[`Sócio ${n} - ${c}`] = '';
    const resto = (r.socios || []).slice(NSOC);
    linha['Demais sócios'] =
      resto
        .slice(0, 20)
        .map((x) => `${x.nome} (${(q[x.qual] || x.qual).toLowerCase()})`)
        .join('; ') + (resto.length > 20 ? ` e mais ${resto.length - 20}` : '');
    linha['Titular do MEI/empresário'] = r.socios?.length ? '' : individual(nat[r.natureza]) ? nomeTitular(r.razao) : '';
    linha['Titular - CPF'] = r.titularCpf || '';
    Object.assign(linha, {
      Endereço: r.endereco,
      Bairro: r.bairro,
      CEP: r.cep ? r.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2') : '',
      'Atividade principal': r.cnae ? `${r.cnae} - ${cnae[r.cnae] || ''}` : '',
      'Atividades secundárias': (r.cnaes || []).map((c) => `${c} - ${cnae[c] || ''}`).join('; '),
      'Natureza jurídica': nat[r.natureza] || r.natureza,
      'Qualificação do responsável': q[r.qualResp] || '',
      Porte: PORTES[r.porte] || '',
      'Capital social': r.capital ?? '',
      'Situação cadastral': SITUACOES[r.situacao] || r.situacao,
      'Data da situação': dataBr(r.dataSituacao),
      'Motivo da situação': r.motivoSituacao || '',
      'Situação especial': r.situacaoEspecial || '',
      'Início da atividade': dataBr(r.abertura),
      'Optante do Simples hoje': s.opcao === 'S' ? 'Sim' : s.opcao === 'N' ? 'Não' : '',
      'Opção pelo Simples': dataBr(s.dataOpcao),
      'Exclusão do Simples': dataBr(s.dataExclusao),
      'MEI hoje': s.mei === 'S' ? 'Sim' : s.mei === 'N' ? 'Não' : '',
      'Opção pelo MEI': dataBr(s.dataOpcaoMei),
      'Exclusão do MEI': dataBr(s.dataExclusaoMei),
    });
    return linha;
  });
}

/**
 * A planilha inteira, em abas: Leia-me, Resumo (por cidade), Contatos (todos), Inaptas e uma aba por ano para as
 * exclusões do Simples e do MEI. Cada aba é { nome, linhas: objetos com as colunas }; as abas vazias saem.
 * @param {{ base: string, anos: string[], cidades: string[], qualificacao?: object, natureza?: object, cnae?: object }} dados
 * @param {any[]} lista  os estabelecimentos a exportar (o filtro da tela ou a lista toda)
 * @param {(cnpj: string) => string} [etapa]  etapa do funil de prospecção de cada CNPJ
 * @param {(r: any) => Record<string, any>} [extra]  colunas a mais no começo de cada linha (envio, mensagem, link do WhatsApp)
 */
export function abasPlanilhaProblematicos(dados, lista, etapa, extra) {
  const base = linhasPlanilhaProblematicos(dados, lista).map((l, i) => ({
    ...(extra ? extra(lista[i]) : {}),
    ...l,
    ...(etapa ? { 'Etapa da prospecção': etapa(lista[i].cnpj) } : {}),
  }));
  const caso = (tipo, ano) => (r) => r.casos.find((c) => c.tipo === tipo && (!ano || anoCaso(c) === ano));
  const anos = anosDosCasos(dados.anos, lista);
  const futuro = (a) => a > hoje().slice(0, 4);
  const aba = (nome, achar, rotuloData) => ({
    nome,
    linhas: lista
      .map((r, i) => [achar(r), base[i]])
      .filter(([c]) => c)
      .map(([c, l]) => ({ [rotuloData]: dataBr(efeitoCaso(c)), 'Tipo deste caso': CLASSES[c.classe], 'Motivo provável deste caso': c.motivo, ...l })),
  });
  const conta = (f) => lista.filter(f).length;
  const cidades = [...new Set([...(dados.cidades || []), ...lista.map((r) => r.cidade)])].filter((c) => lista.some((r) => r.cidade === c));
  const resumo = [...cidades, 'Total'].map((cid) => {
    const daqui = (r) => cid === 'Total' || r.cidade === cid;
    const linha = {
      Cidade: cid,
      Estabelecimentos: conta(daqui),
      'Prioridade alta': conta((r) => daqui(r) && r.prioridade === 'alta'),
      'Problema (ato administrativo)': conta((r) => daqui(r) && r.classe === 'problema'),
      'Crescimento (faturamento)': conta((r) => daqui(r) && r.classe === 'crescimento'),
      Inaptas: conta((r) => daqui(r) && caso('inapta')(r)),
      'Omissão de declaração': conta((r) => daqui(r) && porOmissao(r)),
    };
    for (const a of anos) linha[`${futuro(a) ? 'Saem' : 'Saíram'} do Simples ${a}`] = conta((r) => daqui(r) && caso('simples', a)(r));
    for (const a of anos) linha[`${futuro(a) ? 'Saem' : 'Saíram'} do MEI ${a}`] = conta((r) => daqui(r) && caso('mei', a)(r));
    linha['Com telefone'] = conta((r) => daqui(r) && (r.tel1 || r.tel2));
    linha['Com e-mail'] = conta((r) => daqui(r) && r.email);
    return linha;
  });
  const leiame = [
    [
      'O que é',
      `Empresas de ${(dados.cidades || []).join(', ')} com o CNPJ inapto ou que saíram (ou vão sair) do Simples ou do MEI em ${anos.join(', ')}. Base da Receita de ${String(
        dados.base || '',
      )
        .split('-')
        .reverse()
        .join('/')}.`,
    ],
    ['Contatos', 'Uma linha por estabelecimento, com todos os casos, ordenada por prioridade.'],
    ['Inaptas / Excluídas', 'As mesmas empresas separadas por situação, com a data e o motivo provável daquele caso.'],
    [
      'Problema (ato administrativo)',
      'CNPJ inapto; saída do MEI e do Simples na mesma data; exclusão do Simples com efeito em 1º de janeiro (exclusão anual de ofício por débitos); ou saída do MEI seguida de exclusão do Simples. Precisa de regularização.',
    ],
    [
      'Omissão de declaração',
      'Parte de "Problema": o CNPJ que a Receita declarou inapto porque a empresa parou de entregar declarações. Aqui o motivo não é deduzido: é o que está no cadastro da Receita (coluna "Motivo da situação"). Precisa entregar o que está em atraso e reativar o CNPJ, ou encerrar a empresa se ela parou.',
    ],
    [
      'Crescimento (faturamento)',
      'Saiu do MEI e continua no Simples como microempresa (faturamento acima do limite, entrada de sócio, filial ou atividade não permitida ao MEI). Precisa de contabilidade.',
    ],
    [
      'Verificar',
      'Exclusão no meio do ano (pedido da empresa ou ato de ofício), saída do MEI sem estar no Simples, ou empresa que já voltou ao Simples ou ao MEI depois da saída (o problema parece resolvido: ofereça acompanhamento). Confirme na Consulta Optantes do Portal do Simples.',
    ],
    [
      'Prioridade',
      'Alta: problema e com telefone ou e-mail que não é de contador. Média: problema com e-mail de contador, ou crescimento sem contador. Baixa: o resto.',
    ],
    ['Motivo', 'A Receita não publica o motivo da exclusão na base aberta; ele é deduzido pelo que aconteceu com a empresa.'],
    [
      'Datas',
      '"Saída em" e as abas por ano usam a data em que a saída vale: a Receita grava a saída de 1º de janeiro como 31/12 do ano anterior (o último dia no regime), e é essa data que aparece nas colunas "Exclusão do Simples" e "Exclusão do MEI". "Saem" são as saídas já marcadas para o próximo 1º de janeiro.',
    ],
    ['Ordem', 'Por prioridade, depois o tipo de caso e, dentro disso, os casos mais recentes primeiro.'],
    [
      'Sócios',
      'CPF mascarado como a Receita publica. Até 4 sócios em colunas; os demais em "Demais sócios". MEI e empresário individual não têm quadro de sócios: veja "Titular do MEI/empresário".',
    ],
    [
      'WhatsApp',
      'A coluna WhatsApp abre a conversa com a mensagem pronta (no celular ou no WhatsApp Web). "Enviado em" é a data em que alguém marcou o envio no site; marcar na planilha não volta para o site.',
    ],
    ['LGPD', 'Dados públicos da Receita, mas com nomes de pessoas: use só para oferecer o serviço e tire da lista quem pedir para não ser procurado.'],
  ].map(([Item, Explicação]) => ({ Item, Explicação }));
  return [
    { nome: 'Leia-me', linhas: leiame },
    { nome: 'Resumo', linhas: resumo },
    { nome: 'Contatos', linhas: base },
    aba('Inaptas', caso('inapta'), 'Inapta desde'),
    ...anos.map((a) => aba(`${futuro(a) ? 'Saem' : 'Saíram'} do Simples ${a}`, caso('simples', a), 'Saída em')),
    ...anos.map((a) => aba(`${futuro(a) ? 'Saem' : 'Saíram'} do MEI ${a}`, caso('mei', a), 'Saída em')),
  ].filter((x) => x.linhas.length);
}
