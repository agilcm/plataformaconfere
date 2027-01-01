// Login do Google das planilhas (googleLogin.ts, drive.ts, googleToken.js): a tela de permissão só na primeira vez, e nenhuma
// janela enquanto a autorização de 1 hora valer, mesmo depois de recarregar ou em outra aba. O Google aqui é simulado.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { gzipSync } from 'node:zlib';
import { chaveDoTexto, cifrar } from '../src/lib/cofre.js';

// cada aba do navegador (ou página recarregada) tem a sua cópia dos módulos: import('...?aba=2') vale também para o que ele importa
registerHooks({
  resolve(qual, contexto, seguir) {
    const r = seguir(qual, contexto);
    const aba = contexto.parentURL && new URL(contexto.parentURL).searchParams.get('aba');
    return aba && r.url.startsWith('file:') && !r.url.includes('?') ? { ...r, url: `${r.url}?aba=${aba}` } : r;
  },
});
let abas = 0;
const abrirAba = async () => {
  const n = ++abas;
  const pasta = '../src/lib/privado';
  const [login, drive, guarda] = await Promise.all([
    import(`${pasta}/googleLogin.ts?aba=${n}`),
    import(`${pasta}/drive.ts?aba=${n}`),
    import(`${pasta}/googleToken.js?aba=${n}`),
  ]);
  return { ...login, ...drive, ...guarda };
};

const armazem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), tudo: () => [...m.values()].join('\n') };
};
const por = (nome, valor) => Object.defineProperty(globalThis, nome, { value: valor, configurable: true, writable: true });

const LOGIN_A = '11'.repeat(32);
const LOGIN_B = '22'.repeat(32);
let janelas; // o que foi pedido em cada janela do Google
let apps; // com qual Client ID cada janela abriu
let google; // o que o Google responde
const entrouNoPrivado = (chave) => sessionStorage.setItem('agilcm:privado:chave-login', chave);

beforeEach(() => {
  janelas = [];
  apps = [];
  google = { conta: 'compras@example.com', permitiu: true, erro: '', validos: new Set(), n: 0 };
  por('localStorage', armazem());
  por('sessionStorage', armazem());
  localStorage.setItem('agilcm:privado:clientId', 'teste.apps.googleusercontent.com');
  entrouNoPrivado(LOGIN_A);
  por('window', {
    google: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg) => ({
            requestAccessToken: () => {
              janelas.push({ prompt: cfg.prompt, conta: cfg.login_hint });
              apps.push(cfg.client_id);
              setTimeout(() => {
                if (google.erro) return cfg.error_callback({ type: google.erro });
                const t = `token-secreto-${++google.n}`;
                google.validos.add(t);
                cfg.callback({ access_token: t, expires_in: 3600 });
              }, 1);
            },
          }),
          hasGrantedAllScopes: () => google.permitiu,
        },
      },
    },
  });
  por('fetch', async (_url, o) => {
    const vale = google.validos.has(o.headers.Authorization.replace('Bearer ', ''));
    return new Response(JSON.stringify(vale ? { user: { displayName: 'Compras', emailAddress: google.conta } } : {}), { status: vale ? 200 : 401 });
  });
});

test('Google: permissão só na primeira vez; depois, sem janela na hora que vale e, para renovar, já na conta certa', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-28T09:00:00Z') });
  const { garantirGoogle } = await abrirAba();
  assert.equal(await garantirGoogle(), 'compras@example.com');
  // vazio = o Google só mostra a permissão se ela ainda não foi dada ('consent' mostrava toda vez)
  assert.deepEqual(janelas, [{ prompt: '', conta: undefined }]);
  for (let i = 0; i < 5; i++) {
    t.mock.timers.setTime(Date.parse('2026-12-28T09:00:00Z') + i * 10 * 60_000);
    assert.equal(await garantirGoogle(), 'compras@example.com');
  }
  assert.equal(janelas.length, 1);
  // a menos de 5 minutos do fim, renova antes de começar (não para no meio da criação)
  t.mock.timers.setTime(Date.parse('2026-12-28T09:55:30Z'));
  await garantirGoogle();
  assert.deepEqual(janelas.at(-1), { prompt: '', conta: 'compras@example.com' });
  assert.equal(janelas.length, 2);
});

test('Google: recarregar a página ou abrir outra aba com o mesmo login não abre janela', async () => {
  await (await abrirAba()).garantirGoogle();
  assert.equal(janelas.length, 1);
  const recarregada = await abrirAba();
  assert.equal(recarregada.conectado(), false);
  await recarregada.prepararGoogle();
  assert.equal(recarregada.conectado(), true);
  assert.equal(await recarregada.garantirGoogle(), 'compras@example.com');
  // outra aba: a sessão é nova, mas a pessoa entrou no Privado com a mesma senha
  por('sessionStorage', armazem());
  entrouNoPrivado(LOGIN_A);
  assert.equal(await (await abrirAba()).garantirGoogle(), 'compras@example.com');
  assert.equal(janelas.length, 1);
});

test('Google: a autorização guardada é cifrada, só abre com o login do Privado e some no Sair', async () => {
  const aba = await abrirAba();
  await aba.garantirGoogle();
  assert.ok(!localStorage.tudo().includes('token-secreto') && !sessionStorage.tudo().includes('token-secreto'));
  assert.equal((await aba.lerGoogle()).token, 'token-secreto-1');
  assert.equal(await aba.lerGoogle(Date.now() + 3600_000), null, 'vencida');
  entrouNoPrivado(LOGIN_B);
  assert.equal(await aba.lerGoogle(), null, 'outro login');
  por('sessionStorage', armazem());
  assert.equal(await aba.lerGoogle(), null, 'sem login');
  entrouNoPrivado(LOGIN_A);
  aba.esquecerGoogle();
  assert.equal(await aba.lerGoogle(), null, 'depois do Sair');
  assert.equal(aba.contaDoGoogle(), 'compras@example.com');
});

test('Google: sem o login do Privado (Painel de Licitações), vale só na própria aba', async () => {
  por('sessionStorage', armazem());
  await (await abrirAba()).garantirGoogle();
  assert.ok(!localStorage.tudo().includes('token-secreto'));
  await (await abrirAba()).garantirGoogle();
  assert.equal(janelas.length, 1, 'recarregar não pede de novo');
  por('sessionStorage', armazem());
  await (await abrirAba()).garantirGoogle();
  assert.deepEqual(janelas.at(-1), { prompt: '', conta: 'compras@example.com' });
  assert.equal(janelas.length, 2, 'outra aba, sem login, pede');
});

test('Google: acesso cancelado no meio da hora: o mesmo clique já abre a janela', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-28T09:00:00Z') });
  const { garantirGoogle } = await abrirAba();
  await garantirGoogle();
  google.validos.clear();
  t.mock.timers.setTime(Date.parse('2026-12-28T09:20:00Z'));
  assert.equal(await garantirGoogle(), 'compras@example.com');
  assert.deepEqual(janelas.at(-1), { prompt: '', conta: 'compras@example.com' });
  assert.equal(janelas.length, 2);
});

test('Google: acesso cancelado na conta pede de novo; o que outra aba renovou é aproveitado', async () => {
  const aba = await abrirAba();
  await aba.garantirGoogle();
  google.validos.clear();
  const outra = await abrirAba();
  assert.equal(await outra.garantirGoogle(), 'compras@example.com');
  assert.equal(janelas.length, 2);
  // a primeira aba ainda tem a autorização recusada na memória: usa a nova, sem janela
  assert.equal((await aba.usuario()).email, 'compras@example.com');
  assert.deepEqual(await aba.listarFilhos('pasta'), []);
  assert.equal(janelas.length, 2);
});

test('Google: leitura automática (fora de um clique) nunca abre janela', async () => {
  const { garantirGoogle } = await abrirAba();
  await assert.rejects(garantirGoogle({ semJanela: true }), { status: 401 });
  assert.equal(janelas.length, 0);
  await garantirGoogle();
  assert.equal(await garantirGoogle({ semJanela: true }), 'compras@example.com');
  assert.equal(janelas.length, 1);
});

test('Google: "usar outra" mostra a escolha da conta e lembra a nova', async () => {
  const { garantirGoogle, contaDoGoogle } = await abrirAba();
  await garantirGoogle();
  google.conta = 'outra@example.com';
  assert.equal(await garantirGoogle({ trocar: true }), 'outra@example.com');
  assert.deepEqual(janelas.at(-1), { prompt: 'select_account', conta: undefined });
  assert.equal(contaDoGoogle(), 'outra@example.com');
  assert.equal(await garantirGoogle(), 'outra@example.com');
  assert.equal(janelas.length, 2);
});

test('Google: sem marcar a permissão do Drive, avisa e mostra a tela de permissão na próxima', async () => {
  const { garantirGoogle } = await abrirAba();
  google.permitiu = false;
  await assert.rejects(garantirGoogle(), /marque a permissão/);
  google.permitiu = true;
  await garantirGoogle();
  assert.deepEqual(
    janelas.map((j) => j.prompt),
    ['', 'consent'],
  );
});

test('Google: janela bloqueada ou fechada diz o que fazer; dois pedidos juntos abrem uma janela só', async () => {
  const { garantirGoogle } = await abrirAba();
  google.erro = 'popup_failed_to_open';
  await assert.rejects(garantirGoogle(), /bloqueou a janela.*pop-ups/);
  google.erro = 'popup_closed';
  await assert.rejects(garantirGoogle(), /fechada antes de terminar/);
  google.erro = '';
  janelas = [];
  assert.deepEqual(await Promise.all([garantirGoogle(), garantirGoogle()]), ['compras@example.com', 'compras@example.com']);
  assert.equal(janelas.length, 1);
});

test('Google: sem o Client ID neste navegador, diz para entrar no Privado', async () => {
  localStorage.removeItem('agilcm:privado:clientId');
  await assert.rejects((await abrirAba()).garantirGoogle(), /Falta o login do Google neste navegador\. Entre no Privado/);
  assert.equal(janelas.length, 0);
});

// a lista da equipe com o Client ID (prospeccao/google.bin), cifrada como a publicação grava
const LISTAS = 'cd'.repeat(32);
const ID_1 = '111111111111-aaaa1111.apps.googleusercontent.com';
const ID_2 = '222222222222-bbbb2222.apps.googleusercontent.com';
const CLIENT = 'agilcm:privado:clientId';
async function publicarClientId(clientId, chave = LISTAS) {
  const bin = await cifrar(gzipSync(JSON.stringify({ versao: 1, clientId })), await chaveDoTexto(chave));
  const doGoogle = globalThis.fetch;
  const pedidos = [];
  por('fetch', async (url, o) => {
    if (!/\/prospeccao\//.test(url)) return doGoogle(url, o);
    pedidos.push(String(url).replace(/\?.*/, ''));
    return new Response(bin);
  });
  return pedidos;
}

test('Google: quem entra no Privado recebe o Client ID da equipe, sem colar nada, e a janela já abre com ele', async () => {
  localStorage.removeItem(CLIENT);
  sessionStorage.setItem('agilcm:prospeccao:chave', LISTAS);
  const pedidos = await publicarClientId(ID_1);
  const { receberClientId, garantirGoogle } = await abrirAba();
  assert.deepEqual(await Promise.all([receberClientId(), receberClientId()]), [ID_1, ID_1]);
  assert.deepEqual(pedidos, ['/prospeccao/google.bin'], 'baixa uma vez só');
  assert.equal(localStorage.getItem(CLIENT), ID_1);
  assert.equal(await garantirGoogle(), 'compras@example.com');
  assert.deepEqual(apps, [ID_1]);
  // e o próprio clique busca, se a pessoa clicar antes de ele chegar
  localStorage.removeItem(CLIENT);
  await (await abrirAba()).garantirGoogle({ trocar: true });
  assert.deepEqual(apps, [ID_1, ID_1]);
});

test('Google: o app mudou na lista, o navegador troca sozinho; o Client ID digitado à mão fica', async () => {
  localStorage.removeItem(CLIENT);
  sessionStorage.setItem('agilcm:prospeccao:chave', LISTAS);
  await publicarClientId(ID_1);
  await (await abrirAba()).receberClientId();
  await publicarClientId(ID_2);
  assert.equal(await (await abrirAba()).receberClientId(), ID_2);
  (await abrirAba()).salvarClientId('333333333333-cccc.apps.googleusercontent.com');
  assert.equal(await (await abrirAba()).receberClientId(), '333333333333-cccc.apps.googleusercontent.com');
  // apagou o dele: volta o da equipe
  (await abrirAba()).salvarClientId('');
  assert.equal(await (await abrirAba()).receberClientId(), ID_2);
  // quem já tinha colado o mesmo da equipe também passa a acompanhar a lista
  localStorage.removeItem('agilcm:privado:clientId-equipe');
  await (await abrirAba()).receberClientId();
  await publicarClientId(ID_1);
  assert.equal(await (await abrirAba()).receberClientId(), ID_1);
});

test('Google: fora do Privado não baixa nada; com outra chave ou com um código que não é do Google, não guarda', async () => {
  localStorage.removeItem(CLIENT);
  sessionStorage.removeItem('agilcm:privado:chave-login');
  const pedidos = await publicarClientId(ID_1);
  assert.equal(await (await abrirAba()).receberClientId(), '');
  assert.deepEqual(pedidos, []);
  sessionStorage.setItem('agilcm:prospeccao:chave', 'ab'.repeat(32));
  assert.equal(await (await abrirAba()).receberClientId(), '');
  sessionStorage.setItem('agilcm:prospeccao:chave', LISTAS);
  await publicarClientId('https://site.exemplo/qualquer');
  const aba = await abrirAba();
  assert.equal(await aba.receberClientId(), '');
  assert.equal(localStorage.getItem(CLIENT), null);
  // não veio agora: tenta de novo na mesma página
  await publicarClientId(ID_1);
  assert.equal(await aba.receberClientId(), ID_1);
});

test('Google: conta sem acesso à pasta recebe um aviso claro, não o código do erro', async () => {
  const { garantirGoogle, listarFilhos } = await abrirAba();
  await garantirGoogle();
  por('fetch', async () => new Response('{"error":{"message":"File not found: ."}}', { status: 404 }));
  await assert.rejects(listarFilhos('pasta'), { status: 404, message: /não enxerga a pasta/ });
});

test('link da planilha: abre na conta certa quando há mais de uma no navegador', async () => {
  const { linkNaConta } = await abrirAba();
  assert.equal(
    linkNaConta('https://docs.google.com/spreadsheets/d/abc/edit?usp=drivesdk', 'compras@example.com'),
    'https://docs.google.com/spreadsheets/d/abc/edit?usp=drivesdk&authuser=compras%40example.com',
  );
  assert.equal(linkNaConta('https://docs.google.com/spreadsheets/d/abc/edit', ''), 'https://docs.google.com/spreadsheets/d/abc/edit');
  assert.equal(linkNaConta('https://www.example.com/x', 'compras@example.com'), 'https://www.example.com/x');
  assert.equal(linkNaConta('', 'compras@example.com'), '');
});
