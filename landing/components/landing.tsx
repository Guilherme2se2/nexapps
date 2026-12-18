'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import catalog from '../../src/bot-plans.json';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Activity, ArrowDown, ArrowRight, ArrowUpRight, BarChart3, Bot, Check, CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList, CreditCard, FileText, Headphones, LayoutDashboard, LifeBuoy, Menu, Package, Palette, ReceiptText, Settings2, ShieldCheck, ShoppingBag, Ticket, Wallet, X, Zap, type LucideIcon } from 'lucide-react';
const ChartVisual = dynamic(() => import('./charts').then(m=>m.ChartVisual), { ssr:false, loading:()=> <div className="chart-placeholder"/> });

type Plan = { id: string; name: string; price: number; durationDays: number; basePlanId: string };
type LandingData = { stats: { servers: number; sales: number; volume: number; delivered: number }; plans: Plan[] };
const catalogPlans: Plan[] = catalog.filter(p=>p.active).map(p=>({
  id:p.id, name:p.name, price:p.price, durationDays:p.durationDays, basePlanId:('basePlanId' in p ? p.basePlanId : p.id) || p.id
}));
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const nav = [['Início','#inicio'],['Recursos','#recursos'],['Como funciona','#como-funciona'],['Planos','#planos'],['FAQ','#faq']];
const labels = ['Visão geral','Produtos','Vendas','Configurações'];

function Brand() {
  return <a className="brand" href="#inicio" aria-label="Nex Pay, início"><img src="/assets/n.svg" alt="" width="38" height="38"/><span>Nex Pay</span></a>;
}

function Header() {
  const [open,setOpen] = useState(false);
  return <header className="site-header"><div className="wrap header-inner">
    <Brand/><nav className="desktop-nav" aria-label="Navegação principal">{nav.map(([label,href])=><a key={href} href={href}>{label}</a>)}</nav>
    <div className="header-actions"><a className="enter" href="/login">Entrar</a><a className="btn green" href="#planos">Começar agora <ArrowUpRight size={16}/></a></div>
    <button className="menu-toggle" aria-label={open?'Fechar menu':'Abrir menu'} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?<X size={22}/>:<Menu size={22}/>}</button>
    {open && <nav className="mobile-menu" aria-label="Navegação móvel">{[...nav,['Entrar','/login'],['Começar agora','#planos']].map(([label,href])=><a key={href} href={href} onClick={()=>setOpen(false)}>{label}</a>)}</nav>}
  </div></header>;
}

function BrandArtwork() {
  return <svg className="brand-artwork" viewBox="15 0 260 250" aria-hidden="true">
    <defs>
      <linearGradient id="n-face" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#b5ffcf"/><stop offset=".35" stopColor="#49e992"/><stop offset=".72" stopColor="#16a963"/><stop offset="1" stopColor="#087c49"/></linearGradient>
      <linearGradient id="n-edge" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#38ce81"/><stop offset="1" stopColor="#07512f"/></linearGradient>
    </defs>
    <g transform="translate(35 0) skewY(-7)">
      <path d="M36 214 60 62 78 71 54 223Z M95 73 155 164 187 166 126 76Z M183 55 210 55 229 64 202 64Z" fill="url(#n-edge)"/>
      <path d="M36 214 60 62H105L166 153 181 55H210L187 207H142L82 116 67 214Z" fill="url(#n-face)"/>
      <path d="M60 62H105L166 153M181 55H210M36 214H67L82 116" fill="none" stroke="#b4ffd1" strokeOpacity=".7" strokeWidth="1.5"/>
    </g>
  </svg>;
}

function HeroArtwork() {
  return <div className="hero-artwork" aria-label="Fluxo ilustrativo de vendas">
    <div className="artwork-mark"><BrandArtwork/><span className="artwork-coordinate">NEX PAY / SISTEMA DE VENDAS</span></div>
    <div className="artwork-flow"><div className="flow-caption"><span className="flow-dot"/> Fluxo de venda</div>
      {([{icon:ShoppingBag,title:'Pedido criado',desc:'Produto selecionado'},{icon:CircleDollarSign,title:'Pix confirmado',desc:'Pagamento aprovado'},{icon:Package,title:'Entrega automática',desc:'Produto enviado ao cliente'}]).map(({icon:Icon,title,desc},i)=><div className="flow-row" key={title}>
        <span className="flow-icon"><Icon size={19}/></span><div><b>{title}</b><small>{desc}</small></div><span className="flow-number">0{i+1}</span>
      </div>)}
    </div>
  </div>;
}

function ProductWalkthrough() {
  const [active,setActive]=useState(0);
  const selected=features[active];
  return <section className="section walkthrough" id="recursos"><div className="wrap">
    <div className="section-heading"><p className="overline"><span/> Recursos</p><h2>Uma operação completa.</h2><p>Explore os recursos que conectam sua loja ao Discord.</p></div>
    <div className="walkthrough-grid"><div className="feature-list" aria-label="Explorar recursos">{features.map(({title,icon:Icon},i)=><button key={title} className={active===i?'active':''} aria-pressed={active===i} onClick={()=>setActive(i)}><Icon size={19}/><span>{title}</span><ArrowRight size={16}/></button>)}</div>
      <div className="feature-stage"><div className="stage-heading"><span className="stage-icon"><selected.icon size={23}/></span><div><h3>{selected.title}</h3><p>{selected.description}</p></div></div>
        <div className="stage-preview"><FeatureVisual kind={selected.kind}/></div><p className="fineprint">Interface ilustrativa</p>
      </div>
    </div>
  </div></section>;
}

function NitroArt() {
  return <svg className="nitro-art" viewBox="0 0 240 100" preserveAspectRatio="xMidYMid slice" aria-label="Arte ilustrativa do produto Nitro" role="img">
    <rect width="240" height="100" rx="8" fill="#29233e"/>
    <path d="M0 76 68 0h35L21 100H0zm93 24L173 0h29l-80 100z" fill="#3b3158"/>
    <path d="M94 32q11-7 23-7l3 5 7-5q13 0 24 7l8 34-15 8-6-8q-16 6-32 0l-6 8-15-8z" fill="#b59aff"/>
    <ellipse cx="109" cy="49" rx="5" ry="6" fill="#302447"/><ellipse cx="136" cy="49" rx="5" ry="6" fill="#302447"/>
  </svg>;
}

function DiscordDemo() {
  const [step,setStep] = useState(2);
  const [playing,setPlaying] = useState(true);
  const reduced = useReducedMotion();
  useEffect(()=>{ if(reduced || !playing) return; const id=window.setInterval(()=>setStep(s=>(s+1)%3),4500); return ()=>window.clearInterval(id); },[reduced,playing]);
  return <div className="discord-stage">
    <div className="discord-window">
      <div className="window-bar"><span className="window-dots"><i/><i/><i/></span><span>Loja do servidor</span><span/></div>
      <div className="discord-body"><aside className="discord-rail" aria-hidden="true"><img src="/assets/n.svg" alt=""/><span/><span/><span/></aside>
        <div className="discord-channel"><div className="channel-head"># <b>loja</b><span>Produtos digitais</span></div>
          <div className="message"><img className="bot-avatar" src="/assets/n.svg" alt=""/><div className="message-content">
            <div className="bot-name"><b className="typing">Nex Pay</b> <span>APP</span><small>Hoje</small></div>
            <div className="product-embed"><NitroArt/><strong>Nitro Mensal</strong><p>Assinatura digital para Discord.</p>
              <div className="embed-meta"><span>Preço <b>R$ 19,90</b></span><span>Estoque <b>Disponível</b></span></div>
            </div>
            <button className="demo-buy" onClick={()=>setStep(1)}>Comprar agora <ArrowRight size={13}/></button>
          </div></div>
        </div>
      </div>
    </div>
    <div className="demo-notices"><AnimatePresence>{step>0 && <motion.div className="demo-toast" key="payment" initial={reduced?false:{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}}><CheckCircle2 size={20}/><div><b>Pagamento aprovado</b><small>+ R$ 19,90 · Pix</small></div></motion.div>}{step>1 && <motion.div className="demo-toast" key="delivery" initial={reduced?false:{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}}><Package size={20}/><div><b>Entrega confirmada</b><small>Produto entregue com sucesso</small></div></motion.div>}</AnimatePresence></div>
    <div className="demo-caption">Demonstração interativa {!reduced && <button onClick={()=>setPlaying(!playing)}>{playing?'Pausar':'Reproduzir'}</button>}</div>
  </div>;
}

const features: {title:string; description:string; icon:LucideIcon; kind:string}[] = [
  {title:'Vendas automáticas',description:'Do pedido ao checkout, acompanhe cada etapa.',icon:ShoppingBag,kind:'checkout'},
  {title:'Pagamentos via Pix',description:'Gere cobranças e acompanhe a confirmação.',icon:CircleDollarSign,kind:'pix'},
  {title:'Gestão de estoque',description:'Organize itens e controle a disponibilidade.',icon:Package,kind:'stock'},
  {title:'Dashboard inteligente',description:'Consulte vendas e faturamento da sua conta.',icon:BarChart3,kind:'chart'},
  {title:'Sistema de tickets',description:'Atenda clientes em canais privados no Discord.',icon:Ticket,kind:'ticket'},
  {title:'Personalização',description:'Configure mensagens, painéis e a identidade da loja.',icon:Palette,kind:'color'},
  {title:'Cupons de desconto',description:'Crie códigos promocionais para seus produtos.',icon:CreditCard,kind:'coupon'},
  {title:'Logs e relatórios',description:'Consulte o histórico de pedidos e atividades.',icon:ClipboardList,kind:'logs'}
];

function FeatureVisual({kind}:{kind:string}) {
  if(kind==='chart') return <div className="mini-chart"><ChartVisual compact/></div>;
  if(kind==='pix') return <div className="mini-ui pix-visual"><svg viewBox="0 0 33 33" aria-label="QR ilustrativo"><rect width="33" height="33" fill="#dceee3"/>{Array.from({length:121},(_,i)=>((i*17+i%7*3)%11<5)?<rect key={i} x={(i%11)*3} y={Math.floor(i/11)*3} width="3" height="3" fill="#193c2a"/>:null)}</svg><span><b>Pix confirmado</b><small>Pagamento aprovado</small></span></div>;
  const content:Record<string,React.ReactNode> = {
    checkout:<><b>Resumo do pedido</b><span>Produto digital · 1 unidade <strong>R$ 19,90</strong></span><i>Pagamento via Pix</i></>,
    stock:<><span>Produto A <strong>24 disponíveis</strong></span><em/><span>Produto B <strong>8 disponíveis</strong></span><em/></>,
    ticket:<><b>Atendimento</b><span>Olá, como podemos ajudar?</span><i>Ticket aberto</i></>,
    color:<><b>Personalização</b><span>Cor do painel <strong>#36E58C</strong></span><div className="swatches"><i/><i/><i/><i/></div></>,
    coupon:<><b>Cupom de desconto</b><span>LOJA10 <strong>10%</strong></span><i>Ativo</i></>,
    logs:<><span>Pedido aprovado <strong>14:32</strong></span><span>Entrega concluída <strong>14:33</strong></span><span>Estoque atualizado <strong>14:34</strong></span></>
  };
  return <div className="mini-ui">{content[kind]}</div>;
}

function DashboardDemo() {
  const [tab,setTab] = useState(0);
  const [server,setServer] = useState('Minha loja');
  const reduced=useReducedMotion();
  return <section className="section dashboard-section"><div className="wrap">
    <div className="section-heading"><p className="overline"><span/> Painel administrativo</p><h2>O controle da sua loja nas suas mãos.</h2><p>Acompanhe suas vendas, gerencie produtos e configure seu bot de qualquer lugar.</p></div>
    <div className="demo-tabs" role="tablist" aria-label="Prévia da dashboard">{labels.map((label,i)=><button key={label} role="tab" aria-selected={tab===i} onClick={()=>setTab(i)}>{label}</button>)}</div>
    <div className="dashboard-demo"><aside className="dash-side"><Brand/><div className="server-select"><Bot size={16}/><select aria-label="Servidor da prévia" value={server} onChange={e=>setServer(e.target.value)}><option>Minha loja</option><option>Loja secundária</option></select><ChevronDown size={14}/></div>
      {labels.map((l,i)=><button key={l} className={i===tab?'selected':''} onClick={()=>setTab(i)}>{l}</button>)}
      <div className="bot-status"><i/> Bot online</div>
    </aside><div className="dash-content">
      <div className="dash-head"><h3>{labels[tab]}</h3><span>Prévia ilustrativa · {server}</span></div>
      <AnimatePresence mode="wait"><motion.div key={tab} initial={reduced?false:{opacity:0,y:5}} animate={{opacity:1,y:0}} exit={{opacity:0}} transition={{duration:.18}}>
        {tab===0?<><div className="dash-metrics">{[['Faturamento','R$ 1.284,50'],['Vendas','64'],['Ticket médio','R$ 20,07'],['Clientes','52']].map(([l,v])=><div key={l}><small>{l}</small><b>{v}</b></div>)}</div>
          <div className="dash-chart"><b>Faturamento</b><ChartVisual reduced={Boolean(reduced)}/></div>
          <div className="dash-row"><b>Últimas transações</b><span>Cliente · Pix aprovado</span></div><div className="dash-row"><b>Produtos mais vendidos</b><span>Nitro Mensal</span></div></>:
          tab===1?<div className="demo-table"><div><b>Produto</b><b>Estoque</b></div><div><span>Nitro Mensal</span><span>Disponível</span></div><div><span>Produto digital</span><span>Disponível</span></div></div>:
          tab===2?<div className="demo-table"><div><b>Pedido</b><b>Status</b></div><div><span>Pedido de exemplo</span><span>Pix aprovado</span></div><div><span>Entrega de exemplo</span><span>Concluída</span></div></div>:
          <div className="demo-table"><div><b>Configuração</b><b>Estado</b></div><div><span>Servidor Discord</span><span>Vinculado</span></div><div><span>Pagamentos Pix</span><span>Configurado</span></div></div>}
      </motion.div></AnimatePresence>
    </div></div>
  </div></section>;
}

const faq = [
  ['Como funciona o bot de vendas?','Você configura o bot no seu servidor, cadastra produtos e publica painéis de venda. O bot cria o carrinho e acompanha o pagamento Pix.'],
  ['Preciso saber programar?','A configuração é feita pelo painel e pelos comandos disponíveis no Discord. Você precisa criar e autorizar seu bot no portal do Discord.'],
  ['Como recebo o dinheiro das vendas?','Configure sua chave Pix na conta. Os recebimentos e saques disponíveis podem ser consultados no painel.'],
  ['Existe alguma taxa por venda?','A taxa da plataforma é de 5% sobre a venda. Custos do processador podem ser cobrados separadamente.'],
  ['Posso personalizar o nome e a foto do bot?','As opções disponíveis dependem das permissões e das regras do Discord. As configurações ficam na instância do bot.'],
  ['Como funciona a entrega automática?','Para produtos com entrega automática configurada, o bot envia o item ao comprador após a confirmação do pagamento.'],
  ['Posso cancelar minha assinatura?','A assinatura tem prazo definido. Para não renovar, deixe de realizar o próximo pagamento. Para dúvidas sobre uma compra, consulte a central.'],
  ['Quais formas de pagamento são aceitas?','O checkout dos planos utiliza Pix. Outras modalidades dependem da disponibilidade do processador.']
];

function Plans({plans}:{plans:Plan[]}) {
  const [annual,setAnnual]=useState(false);
  const bases=['nexpay-bot-iniciante','nexpay-bot-profissional','nexpay-bot-enterprise'];
  const names=['Starter','Pro','Business'];
  return <section className="section" id="planos"><div className="wrap"><div className="section-heading"><p className="overline"><span/> Planos</p><h2>Um plano para cada fase da sua loja.</h2><p>Escolha a duração da sua assinatura e pague via Pix.</p></div>
    <div className="billing" aria-label="Período de cobrança"><button aria-pressed={!annual} onClick={()=>setAnnual(false)}>Mensal</button><button aria-pressed={annual} onClick={()=>setAnnual(true)}>Anual</button></div>
    <div className="plans-grid">{bases.map((id,i)=>{
      const plan=plans.find(p=>p.basePlanId===id && (annual?p.durationDays>30:p.durationDays===30));
      return <article className={'plan '+(i===1?'recommended':'')} key={id}><div className="plan-heading"><h3>{names[i]}</h3>{i===1&&<span>Recomendado</span>}</div>
        <p>{['Para começar sua loja.','Para uma operação recorrente.','Para operações em crescimento.'][i]}</p>
        <div className="plan-price">{plan?money(plan.price):'—'} <small>/ {annual?'ano':'mês'}</small></div>
        <ul>{['Bot de vendas no Discord','Pagamentos via Pix','Gestão de estoque e entrega','Tickets e cupons','Dashboard administrativa'].map(f=><li key={f}><Check size={15}/>{f}</li>)}</ul>
        {plan?<a className={'btn '+(i===1?'green':'border')} href={'/checkout?product='+encodeURIComponent(plan.id)}>Escolher plano <ArrowRight size={16}/></a>:<span className="unavailable">Plano indisponível</span>}
      </article>;
    })}</div><p className="fineprint">Os valores são os cadastrados no checkout. A assinatura é ativada após a confirmação do Pix.</p>
  </div></section>;
}

export function Landing() {
  const [data,setData]=useState<LandingData|null>(null);
  const [catalogError,setCatalogError]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [health,setHealth]=useState<string>('checking');
  const [discordUrl,setDiscordUrl]=useState('/auth/discord?direct=1&return=%2F');
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/public/landing',{signal:controller.signal,cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then((result:LandingData)=>{
      if(!Array.isArray(result.plans) || !result.stats) throw Error();
      setData(result); setCatalogError(false);
    }).catch(()=>{if(!controller.signal.aborted) setCatalogError(true)});
    fetch('/api/status/health',{signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(d=>setHealth(d.status)).catch(()=>setHealth('unknown'));
    fetch('/api/public/config',{signal:controller.signal}).then(r=>r.json()).then(d=>{
      if(typeof d.supportInvite==='string' && /^https:\/\/(?:discord\.gg\/|(?:www\.)?discord\.com\/invite\/)[\w-]+\/?$/i.test(d.supportInvite)) setDiscordUrl(d.supportInvite);
    }).catch(()=>{});
    return ()=>controller.abort();
  },[attempt]);
  const stats=[['Servidores ativos',data?.stats.servers],['Vendas realizadas',data?.stats.sales],['Volume transacionado',data?money(data.stats.volume):undefined],['Produtos entregues',data?.stats.delivered]];
  return <><Header/><main id="inicio">
    <section className="hero"><div className="wrap hero-inner"><div className="hero-copy">
      <p className="status-pill"><i/> Plataforma de vendas para Discord</p>
      <h1>Sua loja no Discord.<br/><em>Vendas no automático.</em></h1>
      <p className="hero-description">Receba via Pix, entregue produtos e acompanhe sua operação em um só lugar com a Nex Pay.</p>
      <div className="hero-actions"><a className="btn green" href="#planos">Escolher um plano <ArrowRight size={17}/></a><a className="btn border" href="#demonstracao">Ver como funciona <ArrowDown size={16}/></a></div>
    </div><HeroArtwork/></div></section>
    <section className="stats-band" aria-label="Indicadores reais da plataforma"><div className="wrap stats-grid">{stats.map(([label,value])=><div key={label}><b>{value??'—'}</b><span>{label}</span></div>)}</div></section>
    <ProductWalkthrough/>
    <section className="section demo-section" id="demonstracao"><div className="wrap demo-layout"><div className="section-heading"><p className="overline"><span/> Na prática</p><h2>Da compra à entrega.</h2><p>Veja como o cliente recebe a confirmação de pagamento dentro do Discord.</p><a className="inline-link" href="#planos">Conhecer planos <ArrowRight size={16}/></a></div><DiscordDemo/></div></section>
    <DashboardDemo/>
    <section className="section" id="como-funciona"><div className="wrap"><div className="section-heading"><p className="overline"><span/> Como funciona</p><h2>Comece a vender em poucos minutos.</h2></div>
      <div className="steps">{[{icon:ReceiptText,t:'Escolha seu plano',d:'Selecione o plano ideal para sua operação.'},{icon:Settings2,t:'Configure sua loja',d:'Adicione o bot ao servidor, cadastre produtos e configure os pagamentos.'},{icon:Zap,t:'Comece a vender',d:'Publique seus produtos e deixe a automação cuidar dos pedidos.'}].map(({icon:Icon,t,d},i)=><article key={t}><div className="step-visual"><Icon size={28}/><span>0{i+1}</span></div><h3>{t}</h3><p>{d}</p></article>)}</div>
    </div></section>
    <Plans plans={data?.plans ?? catalogPlans}/>
    {catalogError && <div className="wrap catalog-notice" role="status">Exibindo os valores do catálogo. Não foi possível atualizar agora. <button onClick={()=>{setCatalogError(false);setAttempt(n=>n+1)}}>Tentar novamente</button></div>}
    <section className="section faq-section" id="faq"><div className="wrap faq-grid"><div className="section-heading"><p className="overline"><span/> FAQ</p><h2>Perguntas frequentes.</h2><a className="inline-link" href="/central">Central de ajuda <ArrowUpRight size={15}/></a></div>
      <div className="faq-list">{faq.map(([q,a])=><details key={q}><summary>{q}<ChevronDown size={18}/></summary><p>{a}</p></details>)}</div></div></section>
    <section className="final-cta"><div className="wrap cta-inner"><div><h2>Pronto para automatizar suas vendas?</h2><p>Transforme seu servidor do Discord em uma loja completa.</p></div><div className="hero-actions"><a className="btn green" href="#planos">Começar agora <ArrowRight size={16}/></a><a className="btn border" href={discordUrl}>Entrar no Discord <ArrowUpRight size={16}/></a></div></div></section>
  </main>
  <footer className="footer"><div className="wrap"><div className="footer-grid"><div><Brand/><p>Automação de vendas e pagamentos para lojas no Discord.</p><a href={discordUrl}>Discord <ArrowUpRight size={14}/></a></div>
    <div><b>Produto</b><a href="#recursos">Recursos</a><a href="#planos">Planos</a><a href="/dashboard.html">Dashboard</a><a href="/central#atualizacoes">Atualizações</a></div>
    <div><b>Suporte</b><a href={discordUrl}>Discord</a><a href="/documentacao">Documentação</a><a href="/central#contato">Central de ajuda</a><a href="/status">Status dos serviços</a></div>
    <div><b>Legal</b><a href="/central#termos">Termos de uso</a><a href="/central#privacidade">Privacidade</a><a href="/central#reembolso">Reembolso</a></div></div>
    <div className="footer-bottom"><span>© {new Date().getFullYear()} Nex Pay</span><a href="/status"><i className={health==='operational'?'online':''}/>{health==='operational'?'Serviços operacionais':health==='degraded'?'Serviços degradados':'Consultar status'}</a></div>
  </div></footer></>;
}



