import { useEffect, useId, useRef, useState } from 'react';
import { OPERATIONAL_SERVICES, COMPANY_PROFILE, whatsappLink } from '../data/servicesData.ts';
import { openMailto, sendEmail } from '../lib/sendEmail.ts';
import { AvisoPrivacidade, CampoIsca, SectionHeader } from './ui.tsx';

const MAX_STAFF = 50;

// Materiais não entram aqui (não têm área nem equipe): o pedido deles vai pelo formulário de contato
const SERVICOS = OPERATIONAL_SERVICES.filter((s) => s.category !== 'suprimentos');

const FREQ_LABELS = {
  daily: 'Todo dia útil (segunda a sexta)',
  weekly_3x: '3 vezes por semana',
  scale_12x36: 'Escala 12x36',
  planton_24_7: '24 horas, todos os dias',
} as const;
type Frequencia = keyof typeof FREQ_LABELS;

const ATALHOS_AREA = [
  { nome: 'Escritório', m2: 400 },
  { nome: 'Edifício ou órgão público', m2: 1800 },
  { nome: 'Praça ou galpão', m2: 6000 },
];

interface QuoteCalculatorProps {
  preselectedServiceId?: string;
  /** Leva ao formulário de contato com o serviço escolhido */
  onContact: (service?: string) => void;
}

// Pedido de orçamento de terceirização: não mostramos valores.
// Os dados vão por e-mail para a Ágil CM (com cópia para o visitante) e a equipe monta a proposta.
export default function QuoteCalculator({ preselectedServiceId, onContact }: QuoteCalculatorProps) {
  const serviceInputId = useId();
  const areaInputId = useId();
  const staffInputId = useId();
  const freqInputId = useId();

  const [serviceId, setServiceId] = useState(preselectedServiceId || SERVICOS[0].id);
  const [areaSize, setAreaSize] = useState<number>(800);
  const [staffCount, setStaffCount] = useState<number>(2);
  const [frequency, setFrequency] = useState<Frequencia>('daily');
  const [includesSupplies, setIncludesSupplies] = useState(true);
  const [dedicatedSupervisor, setDedicatedSupervisor] = useState(true);
  const [civilInsurance, setCivilInsurance] = useState(true);
  const [slaReporting, setSlaReporting] = useState(true);

  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [isca, setIsca] = useState('');
  const [mailStatus, setMailStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (preselectedServiceId) setServiceId(preselectedServiceId);
  }, [preselectedServiceId]);

  const selectedServiceObj = SERVICOS.find((s) => s.id === serviceId) || SERVICOS[0];

  const inclusions = [
    {
      label: 'Materiais e equipamentos',
      text: 'Produtos de limpeza regularizados na Anvisa, roçadeiras, enceradeiras e EPIs',
      included: includesSupplies,
      set: setIncludesSupplies,
    },
    {
      label: 'Supervisor volante',
      text: 'Visitas periódicas com checklist digital e reposição quando alguém falta',
      included: dedicatedSupervisor,
      set: setDedicatedSupervisor,
    },
    {
      label: 'Seguro de responsabilidade civil',
      text: 'Cobre danos causados a terceiros durante o serviço',
      included: civilInsurance,
      set: setCivilInsurance,
    },
    {
      label: 'Relatório mensal e certidões',
      text: 'Certidões negativas e comprovantes de eSocial, DCTFWeb e FGTS junto com a nota',
      included: slaReporting,
      set: setSlaReporting,
    },
  ];

  const resumo: [string, string][] = [
    ['Serviço', selectedServiceObj.title],
    ['Área', `${areaSize.toLocaleString('pt-BR')} m²`],
    ['Equipe', `${staffCount} ${staffCount === 1 ? 'profissional' : 'profissionais'}`],
    ['Frequência', FREQ_LABELS[frequency]],
    [
      'Incluir',
      inclusions
        .filter((i) => i.included)
        .map((i) => i.label)
        .join(', ') || 'Nada adicional',
    ],
  ];

  const subject = `[Pedido de orçamento] ${selectedServiceObj.title}${companyName ? ` - ${companyName}` : ''}`;

  const getRequestText = () =>
    `PEDIDO DE ORÇAMENTO - TERCEIRIZAÇÃO
Empresa / órgão: ${companyName || 'A informar'}
Responsável: ${contactName || 'A informar'}
E-mail: ${contactEmail || 'A informar'}
Telefone/WhatsApp: ${contactPhone || 'A informar'}

O QUE PRECISA SER FEITO
- Serviço: ${selectedServiceObj.title}
- Área aproximada: ${areaSize.toLocaleString('pt-BR')} m²
- Equipe desejada: ${staffCount} ${staffCount === 1 ? 'profissional' : 'profissionais'}
- Frequência: ${FREQ_LABELS[frequency]}
${inclusions.map((i) => `- ${i.label}: ${i.included ? 'Sim' : 'Não'}`).join('\n')}
${notes ? `- Observações: ${notes}\n` : ''}
Aguardo a análise e a proposta da Ágil CM.`;

  const validar = () => !formRef.current || formRef.current.reportValidity();

  const handleSendWhatsApp = () => {
    if (!validar()) return;
    window.open(whatsappLink(getRequestText()), '_blank', 'noopener,noreferrer');
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isca) return setMailStatus('error');
    setMailStatus('sending');
    try {
      await sendEmail({
        subject,
        name: contactName,
        email: contactEmail,
        message: getRequestText(),
        fields: { Empresa: companyName, ...(contactPhone.trim() ? { Telefone: contactPhone } : {}), Serviço: selectedServiceObj.title },
      });
      setMailStatus('sent');
    } catch {
      setMailStatus('error');
    }
  };

  const inputCls =
    'bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-base text-[#0F2053] placeholder-slate-400 focus:outline-none focus:border-[#0478CA] focus:ring-2 focus:ring-[#0478CA]/20';

  return (
    <section id="simular-orcamento" aria-labelledby="titulo-simular-orcamento" className="py-12 sm:py-16 bg-[#F4F7FB]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHeader
          id="titulo-simular-orcamento"
          eyebrow="Pedir orçamento"
          title="Peça o orçamento da sua terceirização"
          lead="Conte como é o serviço: área, equipe e frequência. Nossa equipe analisa e envia a proposta personalizada para o seu e-mail."
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Controls Column (Left) */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
            <h3 className="text-base font-bold font-display text-[#0F2053] mb-6 flex items-center justify-between border-b border-slate-200 pb-3">
              <span>1. Escolha o serviço</span>
            </h3>

            {/* Service selector */}
            <div className="mb-6">
              <label htmlFor={serviceInputId} className="block text-sm font-semibold text-slate-700 mb-2">
                Serviço
              </label>
              <select
                id={serviceInputId}
                value={serviceId}
                onChange={(e) => setServiceId(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm text-[#0F2053] focus:outline-none focus:border-[#0478CA]"
              >
                {SERVICOS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-sm text-slate-600">
                Precisa de materiais (merenda, escolar, informática)?{' '}
                <button
                  type="button"
                  onClick={() => onContact('Fornecimento de Suprimentos')}
                  className="font-bold text-[#0369B3] hover:text-[#03609F] underline underline-offset-2 cursor-pointer"
                >
                  Peça por aqui
                </button>
              </p>
            </div>

            {/* Area Size Slider & Presets */}
            <div className="mb-6">
              <div className="flex justify-between items-center mb-2">
                <label htmlFor={areaInputId} className="text-sm font-semibold text-slate-700">
                  Tamanho da área
                </label>
                <span className="text-sm font-bold font-display text-[#0F2053] tabular-nums">{areaSize.toLocaleString('pt-BR')} m²</span>
              </div>
              <input
                id={areaInputId}
                type="range"
                min="100"
                max="10000"
                step="50"
                value={areaSize}
                onChange={(e) => setAreaSize(Number(e.target.value))}
                className="w-full h-2 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-[#0478CA]"
              />
              <div className="flex flex-wrap items-center gap-2 mt-2.5 text-sm text-slate-600">
                <span>Atalhos:</span>
                {ATALHOS_AREA.map(({ nome, m2 }) => (
                  <button
                    key={m2}
                    type="button"
                    onClick={() => setAreaSize(m2)}
                    aria-pressed={areaSize === m2}
                    className={`px-2.5 py-1 bg-white border rounded hover:text-[#0F2053] cursor-pointer ${areaSize === m2 ? 'border-[#0478CA] text-[#0F2053]' : 'border-slate-300'}`}
                  >
                    {nome} ({m2.toLocaleString('pt-BR')} m²)
                  </button>
                ))}
              </div>
            </div>

            {/* Staff Count & Frequency */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
              <div>
                <label htmlFor={staffInputId} className="block text-sm font-semibold text-slate-700 mb-2">
                  Número de funcionários
                </label>
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => setStaffCount((prev) => Math.max(1, prev - 1))}
                    aria-label="Diminuir equipe"
                    className="w-10 h-10 flex items-center justify-center bg-white border border-slate-300 rounded-l-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    id={staffInputId}
                    type="number"
                    min="1"
                    max={MAX_STAFF}
                    value={staffCount}
                    onChange={(e) => setStaffCount(Math.min(MAX_STAFF, Math.max(1, Number(e.target.value) || 1)))}
                    className="w-full h-10 text-center bg-white border-y border-slate-300 text-sm font-semibold tabular-nums text-[#0F2053]"
                  />
                  <button
                    type="button"
                    onClick={() => setStaffCount((prev) => Math.min(MAX_STAFF, prev + 1))}
                    aria-label="Aumentar equipe"
                    className="w-10 h-10 flex items-center justify-center bg-white border border-slate-300 rounded-r-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor={freqInputId} className="block text-sm font-semibold text-slate-700 mb-2">
                  Frequência
                </label>
                <select
                  id={freqInputId}
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as Frequencia)}
                  className="w-full h-10 bg-white border border-slate-300 rounded-lg px-3 text-sm text-[#0F2053] focus:outline-none focus:border-[#0478CA]"
                >
                  {Object.entries(FREQ_LABELS).map(([id, nome]) => (
                    <option key={id} value={id}>
                      {nome}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Inclusions */}
            <div className="space-y-2.5 pt-4 border-t border-slate-200">
              <span className="block text-sm font-semibold text-[#0369B3] mb-2">O que você precisa</span>

              {inclusions.map((i) => (
                <label
                  key={i.label}
                  className="flex items-center justify-between p-3 bg-white border border-slate-200 rounded-lg cursor-pointer hover:border-slate-300 transition-colors"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#0F2053]">{i.label}</div>
                    <div className="text-sm text-slate-600">{i.text}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={i.included}
                    onChange={(e) => i.set(e.target.checked)}
                    className="w-5 h-5 shrink-0 ml-3 accent-[#0478CA] cursor-pointer"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Pedido (direita) */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
            <h3 className="text-xl font-bold font-display text-[#0F2053]">2. Receba a proposta</h3>
            <p className="mt-1 text-[15px] text-slate-600 leading-relaxed">
              Cada serviço depende da convenção coletiva, do local e da rotina: nossa equipe analisa e monta o orçamento.
            </p>

            <dl className="mt-5 p-4 rounded-xl bg-[#F4F7FB] border border-slate-200 space-y-1.5 text-[15px]">
              {resumo.map(([k, v]) => (
                <div key={k} className="flex gap-3">
                  <dt className="w-24 shrink-0 text-slate-500">{k}</dt>
                  <dd className="font-semibold text-[#0F2053] min-w-0">{v}</dd>
                </div>
              ))}
            </dl>

            <form ref={formRef} onSubmit={handleSendEmail} className="relative mt-6 space-y-3">
              <CampoIsca value={isca} onChange={setIsca} />
              <p className="text-sm font-semibold text-slate-700">Seus dados</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Empresa ou órgão"
                  aria-label="Empresa ou órgão"
                  autoComplete="organization"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className={inputCls}
                />
                <input
                  type="text"
                  required
                  placeholder="Seu nome"
                  aria-label="Seu nome"
                  autoComplete="name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <input
                type="email"
                required
                placeholder="Seu e-mail (a proposta chega aqui)"
                aria-label="Seu e-mail"
                autoComplete="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className={`w-full ${inputCls}`}
              />
              <input
                type="tel"
                placeholder="WhatsApp ou telefone (opcional)"
                aria-label="WhatsApp ou telefone"
                autoComplete="tel"
                inputMode="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className={`w-full ${inputCls}`}
              />
              <textarea
                rows={2}
                placeholder="Endereço do local, horários, data prevista de início, outras informações…"
                aria-label="Observações"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={`w-full ${inputCls}`}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="submit"
                  disabled={mailStatus === 'sending'}
                  className="w-full py-3.5 px-3 bg-[#0478CA] hover:bg-[#03609F] disabled:opacity-60 text-white font-bold text-[15px] whitespace-nowrap rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-md"
                >
                  {mailStatus === 'sending' ? 'Enviando…' : 'Enviar por e-mail'}
                </button>
                <button
                  type="button"
                  onClick={handleSendWhatsApp}
                  className="w-full py-3.5 px-3 bg-[#0E7A3F] hover:bg-[#0B6535] text-white font-bold text-[15px] whitespace-nowrap rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-md"
                >
                  Enviar pelo WhatsApp
                </button>
              </div>
              <p className="text-sm text-slate-500 text-center">No envio por e-mail, o pedido vai para {COMPANY_PROFILE.email} e você recebe uma cópia.</p>
              <AvisoPrivacidade className="text-center" />

              {mailStatus === 'sent' && (
                <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-[15px]">
                  Pedido enviado! Uma cópia foi para {contactEmail}. Nossa equipe vai analisar e retornar com a proposta.
                </div>
              )}
              {mailStatus === 'error' && (
                <div role="alert" className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-[15px]">
                  Não conseguimos enviar agora.{' '}
                  <button type="button" onClick={() => openMailto(subject, getRequestText(), contactEmail)} className="font-bold underline cursor-pointer">
                    Abrir no seu e-mail
                  </button>{' '}
                  ou use o WhatsApp.
                </div>
              )}
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
