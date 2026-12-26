import { useEffect, useId, useState } from 'react';
import { COMPANY_PROFILE, CONTACT_OPTIONS, whatsappLink } from '../data/servicesData.ts';
import { PROSPECTO_PDF } from '../lib/routes.ts';
import { openMailto, sendEmail } from '../lib/sendEmail.ts';
import { AvisoPrivacidade, btnPrimary, btnWhatsApp, CampoIsca, Container, Icon, SectionHeader, WhatsAppIcon } from './ui.tsx';

interface ContactSectionProps {
  defaultService?: string;
}

const PREFERENCES = ['WhatsApp', 'Ligação', 'Reunião online', 'Visita presencial'];

const inputCls =
  'w-full bg-white border border-slate-300 rounded-xl px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0478CA] focus:ring-2 focus:ring-[#0478CA]/20';
const labelCls = 'block text-[15px] font-semibold text-slate-800 mb-1.5';

export default function ContactSection({ defaultService }: ContactSectionProps) {
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const [name, setName] = useState('');
  const [organization, setOrganization] = useState('');
  const [cityState, setCityState] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  // vazio até a pessoa escolher (ou até a página já saber o assunto): não mandamos um serviço que ela não pediu
  const [serviceType, setServiceType] = useState(defaultService || '');
  const [preference, setPreference] = useState(PREFERENCES[0]);
  const [message, setMessage] = useState('');
  const [isca, setIsca] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  useEffect(() => {
    if (defaultService) setServiceType(defaultService);
  }, [defaultService]);

  const nomeServico = CONTACT_OPTIONS.find((o) => o.value === serviceType)?.label || '';
  // só vai na mensagem o que foi preenchido
  const preenchidos = [
    ['Nome', name],
    ['Empresa / órgão', organization],
    ['Cidade / UF', cityState],
    ['E-mail', email],
    ['Telefone', phone],
    ['Serviço', nomeServico],
  ]
    .map(([rotulo, v]) => [rotulo, v.trim()])
    .filter(([, v]) => v);
  const digitou = [name, organization, cityState, email, phone, message].some((v) => v.trim());
  const summary = [...preenchidos, ...(digitou ? [['Prefere ser atendido por', preference]] : [])]
    .map(([rotulo, v]) => `${rotulo}: ${v}`)
    .concat(message.trim() ? [`\nMensagem:\n${message.trim()}`] : [])
    .join('\n');
  const subject = `[Site Ágil CM] ${nomeServico || 'Contato'} - ${organization.trim() || name.trim()}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isca) return setStatus('error');
    setStatus('sending');
    try {
      await sendEmail({
        subject,
        name,
        email,
        message: message.trim() || '(sem mensagem)',
        fields: {
          ...Object.fromEntries(preenchidos.filter(([rotulo]) => rotulo !== 'Nome' && rotulo !== 'E-mail')),
          'Prefere ser atendido por': preference,
        },
      });
      setStatus('sent');
    } catch {
      setStatus('error');
    }
  };

  const whatsHref = whatsappLink(
    digitou
      ? `Olá! Vim pelo site da Ágil CM.\n${summary}`
      : nomeServico
        ? `Olá! Vim pelo site da Ágil CM e quero saber mais sobre: ${nomeServico}.`
        : 'Olá! Vim pelo site da Ágil CM e gostaria de atendimento.',
  );

  return (
    <section id="contato" aria-labelledby="titulo-contato" className="py-12 sm:py-16 bg-[#F4F7FB]">
      <Container>
        <SectionHeader
          id="titulo-contato"
          eyebrow="Fale com a gente"
          title="Peça seu orçamento ou agende uma conversa"
          lead="Respondemos em horário comercial: de segunda a sexta, das 8h às 18h, e aos sábados, das 8h às 12h."
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Canais diretos */}
          <address className="lg:col-span-4 not-italic space-y-4">
            <a
              href={whatsappLink('Olá! Vim pelo site da Ágil CM e gostaria de atendimento.')}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-4 p-5 rounded-2xl bg-white border border-slate-200 hover:border-[#128C4A] transition-colors"
            >
              <span className="w-12 h-12 rounded-xl bg-[#0E7A3F] text-white flex items-center justify-center shrink-0">
                <WhatsAppIcon className="w-6 h-6" />
              </span>
              <span>
                <span className="block text-sm text-slate-500">WhatsApp e telefone</span>
                <span className="block text-lg font-bold text-[#0F2053]">{COMPANY_PROFILE.phoneDisplay}</span>
              </span>
            </a>
            <a
              href={`mailto:${COMPANY_PROFILE.email}`}
              className="flex items-center gap-4 p-5 rounded-2xl bg-white border border-slate-200 hover:border-[#0478CA] transition-colors"
            >
              <span className="w-12 h-12 rounded-xl bg-[#0478CA] text-white flex items-center justify-center shrink-0">
                <Icon name="mail" className="w-6 h-6" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm text-slate-500">E-mail</span>
                <span className="block text-lg font-bold text-[#0F2053] break-all">{COMPANY_PROFILE.email}</span>
              </span>
            </a>
            <div className="flex items-center gap-4 p-5 rounded-2xl bg-white border border-slate-200">
              <span className="w-12 h-12 rounded-xl bg-[#0F2053] text-white flex items-center justify-center shrink-0">
                <Icon name="building" className="w-6 h-6" />
              </span>
              <span>
                <span className="block text-sm text-slate-500">Sede</span>
                <span className="block text-lg font-bold text-[#0F2053]">{COMPANY_PROFILE.city}</span>
                <span className="block text-sm text-slate-600">
                  {COMPANY_PROFILE.street} - {COMPANY_PROFILE.district}, {COMPANY_PROFILE.postalCode}
                </span>
                <span className="block text-sm text-slate-600">CNPJ {COMPANY_PROFILE.cnpj}</span>
                <a
                  href={COMPANY_PROFILE.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-block text-[15px] font-bold text-[#0369B3] hover:text-[#03609F] underline underline-offset-4"
                >
                  Ver no mapa
                </a>
              </span>
            </div>
            <a
              href={PROSPECTO_PDF}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-4 p-5 rounded-2xl bg-white border border-slate-200 hover:border-[#0478CA] transition-colors"
            >
              <span className="w-12 h-12 rounded-xl bg-[#EEF4FB] text-[#0369B3] flex items-center justify-center shrink-0">
                <Icon name="doc" className="w-6 h-6" />
              </span>
              <span>
                <span className="block text-sm text-slate-500">Todos os serviços em 4 páginas</span>
                <span className="block text-lg font-bold text-[#0F2053]">Prospecto em PDF</span>
              </span>
            </a>
          </address>

          {/* Formulário */}
          <form onSubmit={handleSubmit} className="relative lg:col-span-8 p-6 sm:p-8 rounded-2xl bg-white border border-slate-200 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor={id('nome')} className={labelCls}>
                  Seu nome
                </label>
                <input id={id('nome')} required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor={id('org')} className={labelCls}>
                  Empresa ou prefeitura
                </label>
                <input
                  id={id('org')}
                  autoComplete="organization"
                  placeholder="Nome da empresa ou do órgão"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor={id('tel')} className={labelCls}>
                  WhatsApp ou telefone
                </label>
                <input
                  id={id('tel')}
                  type="tel"
                  required
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="(32) 90000-0000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor={id('email')} className={labelCls}>
                  E-mail
                </label>
                <input
                  id={id('email')}
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="voce@empresa.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor={id('serv')} className={labelCls}>
                  Serviço de interesse
                </label>
                <select id={id('serv')} value={serviceType} onChange={(e) => setServiceType(e.target.value)} className={inputCls}>
                  <option value="">Escolha uma opção</option>
                  {CONTACT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={id('pref')} className={labelCls}>
                  Como prefere ser atendido?
                </label>
                <select id={id('pref')} value={preference} onChange={(e) => setPreference(e.target.value)} className={inputCls}>
                  {PREFERENCES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={id('cid')} className={labelCls}>
                  Cidade / UF
                </label>
                <input
                  id={id('cid')}
                  autoComplete="address-level2"
                  placeholder="Ex.: Cataguases, MG"
                  value={cityState}
                  onChange={(e) => setCityState(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={id('msg')} className={labelCls}>
                  Conte rapidamente o que precisa
                </label>
                <textarea id={id('msg')} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className={inputCls} />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <a href={whatsHref} target="_blank" rel="noopener noreferrer" className={`${btnWhatsApp} flex-1`}>
                <WhatsAppIcon className="w-5 h-5" />
                Enviar pelo WhatsApp
              </a>
              <button type="submit" disabled={status === 'sending'} className={`${btnPrimary} flex-1 disabled:opacity-60`}>
                {status === 'sending' ? 'Enviando…' : 'Enviar por e-mail'}
              </button>
            </div>

            <CampoIsca value={isca} onChange={setIsca} />
            <div className="space-y-1">
              <p className="text-sm text-slate-500">No envio por e-mail, você recebe uma cópia da mensagem.</p>
              <AvisoPrivacidade />
            </div>
            {status === 'sent' && (
              <p role="status" className="text-[15px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                Mensagem enviada! Uma cópia foi para {email}. Responderemos em breve.
              </p>
            )}
            {status === 'error' && (
              <p role="alert" className="text-[15px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                Não conseguimos enviar agora.{' '}
                <button type="button" onClick={() => openMailto(subject, summary, email)} className="font-bold underline cursor-pointer">
                  Abrir no seu e-mail
                </button>{' '}
                ou use o WhatsApp.
              </p>
            )}
          </form>
        </div>
      </Container>
    </section>
  );
}
