'use client';

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUpRight, Bot, Check, ChevronDown, CircleDollarSign, CreditCard, Headphones, Menu, Package, ShieldCheck, ShoppingBag, Ticket, Wallet, X, Zap, type LucideIcon } from 'lucide-react';
import catalog from '../../src/bot-plans.json';

type Plan = { id:string; name:string; price:number; durationDays:number; basePlanId:string };
type LandingData = { plans:Plan[] };
const fallback:Plan[] = catalog.filter(p=>p.active).map(p=>({
  id:p.id,name:p.name,price:p.price,durationDays:p.durationDays,
  basePlanId:('basePlanId' in p ? p.basePlanId : p.id) || p.id
}));
const money=(n:number)=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const links=[['Recursos','#recursos'],['Como funciona','#como-funciona'],['Planos','#planos'],['FAQ','#faq']];

function Brand(){
  return <a className="brand" href="#inicio" aria-label="Nex Pay, início"><img src="/assets/n.svg" width="36" height="36" alt=""/><span>Nex Pay</span></a>;
}
function Header(){
  const [open,setOpen]=useState(false);
  return <header className="site-header"><div className="shell header-inner">
    <Brand/><nav className="desktop-nav" aria-label="Navegação principal">{links.map(([label,url])=><a key={url} href={url}>{label}</a>)}</nav>
    <div className="header-actions"><a className="login-link" href="/login">Entrar</a><a className="button primary small" href="#planos">Escolher plano <ArrowUpRight size={16}/></a></div>
    <button className="menu-toggle" onClick={()=>setOpen(!open)} aria-label={open?'Fechar menu':'Abrir menu'} aria-expanded={open}>{open?<X size={22}/>:<Menu size={22}/>}</button>
    {open&&<nav className="mobile-nav" aria-label="Navegação móvel">{[...links,['Entrar','/login']].map(([label,url])=><a key={url} href={url} onClick={()=>setOpen(false)}>{label}</a>)}</nav>}
  </div></header>;
}

const resources:{icon:LucideIcon; title:string; text:string}[]=[
  {icon:ShoppingBag,title:'Loja no Discord',text:'Cadastre produtos, organize painéis de vendas e receba pedidos no seu servidor.'},
  {icon:CircleDollarSign,title:'Pagamentos via Pix',text:'Gere cobranças e acompanhe a confirmação de cada pagamento.'},
  {icon:Package,title:'Entrega automática',text:'Configure o estoque e envie o produto digital ao comprador após a aprovação.'},
  {icon:Ticket,title:'Atendimento por tickets',text:'Crie categorias de atendimento e organize os chamados em canais privados.'},
  {icon:Wallet,title:'Controle financeiro',text:'Consulte vendas, saldo e solicitações de saque na dashboard.'},
  {icon:ShieldCheck,title:'Acesso por conta',text:'Gerencie suas instâncias com acesso vinculado à sua conta Discord.'}
];
const steps=[
  ['Escolha seu plano','Selecione a assinatura e conclua o pagamento via Pix.'],
  ['Configure o bot','Conecte sua aplicação Discord e ajuste as opções da sua loja.'],
  ['Publique e acompanhe','Publique seus produtos e acompanhe os pedidos pela dashboard.']
];
const questions=[
  ['Como funciona o bot de vendas?','Você configura o bot no servidor, cadastra produtos e publica painéis de venda. O bot acompanha o carrinho e a confirmação do pagamento.'],
  ['Preciso saber programar?','A configuração é feita pela dashboard e pelo Discord. Você precisa criar e autorizar seu bot no portal do Discord.'],
  ['Quais formas de pagamento estão disponíveis?','O checkout dos planos utiliza Pix.'],
  ['Existe uma taxa por venda?','A taxa da plataforma é de 5% sobre a venda. Custos do processador podem ser cobrados separadamente.'],
  ['Como recebo o dinheiro das vendas?','Configure sua chave Pix na conta e consulte os recebimentos e saques disponíveis no painel.'],
  ['Como funciona a entrega automática?','Para produtos com entrega automática configurada, o bot envia o item ao comprador após a confirmação do pagamento.'],
  ['Posso renovar minha assinatura?','Sim. A renovação preserva as configurações da instância.']
];

function Plans({plans}:{plans:Plan[]}){
  const [annual,setAnnual]=useState(false);
  const ids=['nexpay-bot-iniciante','nexpay-bot-profissional','nexpay-bot-enterprise'];
  return <section className="section plans-section" id="planos"><div className="shell">
    <div className="section-head plans-head"><div><p className="kicker">Assinaturas</p><h2>Escolha seu plano.</h2><p>Selecione o período e finalize a compra via Pix.</p></div>
      <div className="period" aria-label="Período de cobrança"><button aria-pressed={!annual} onClick={()=>setAnnual(false)}>Mensal</button><button aria-pressed={annual} onClick={()=>setAnnual(true)}>Anual</button></div></div>
    <div className="plan-grid">{ids.map((id,i)=>{
      const plan=plans.find(p=>p.basePlanId===id && (annual?p.durationDays>30:p.durationDays===30));
      return <article key={id} className={'plan-card'+(i===1?' featured':'')}>
        <div className="plan-top"><h3>{['Iniciante','Profissional','Enterprise'][i]}</h3>{i===1&&<span>Recomendado</span>}</div>
        <p className="plan-description">{['Para começar sua loja.','Para uma operação recorrente.','Para operações em crescimento.'][i]}</p>
        <div className="price">{plan?money(plan.price):'—'} <small>/ {annual?'ano':'mês'}</small></div>
        {plan?<a className={'button '+(i===1?'primary':'outline')} href={'/checkout?product='+encodeURIComponent(plan.id)}>Escolher plano <ArrowRight size={16}/></a>:<p>Plano indisponível</p>}
        <div className="plan-includes"><p>Recursos da plataforma</p>{['Bot de vendas no Discord','Pagamentos via Pix','Gestão de produtos e estoque','Tickets e dashboard'].map(f=><span key={f}><Check size={16}/>{f}</span>)}</div>
      </article>;
    })}</div><p className="plan-note">A assinatura é ativada após a confirmação do pagamento.</p>
  </div></section>;
}


export function Landing(){
  const [plans,setPlans]=useState<Plan[]>(fallback);
  const [support,setSupport]=useState('/central');
  const [health,setHealth]=useState('unknown');
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/public/landing',{signal:controller.signal,cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then((d:LandingData)=>{if(Array.isArray(d.plans))setPlans(d.plans)}).catch(()=>{});
    fetch('/api/public/config',{signal:controller.signal}).then(r=>r.json()).then(d=>{if(typeof d.supportInvite==='string' && /^https:\/\/(?:discord\.gg\/|(?:www\.)?discord\.com\/invite\/)[\w-]+\/?$/i.test(d.supportInvite))setSupport(d.supportInvite)}).catch(()=>{});
    fetch('/api/status/health',{signal:controller.signal}).then(r=>r.json()).then(d=>setHealth(d.status)).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  return <><Header/><main id="inicio">
    <section className="hero"><div className="shell hero-inner">
      <div className="hero-copy"><p className="eyebrow"><span/> Plataforma para Discord</p>
        <h1>Sua loja no Discord, <em>do pedido à entrega.</em></h1>
        <p className="hero-description">Uma plataforma para criar sua loja, receber via Pix e automatizar a entrega de produtos no seu servidor.</p>
        <div className="hero-actions"><a className="button primary" href="#planos">Conhecer planos <ArrowRight size={18}/></a><a className="button ghost" href="#como-funciona">Como funciona <ArrowDown size={16}/></a></div>
      </div>
      <div className="hero-art" aria-hidden="true"><img src="/assets/nex-hero.svg" alt=""/></div>
    </div></section>
    <div className="integration-strip"><div className="shell strip-inner"><span>Uma operação conectada</span><div><span><Bot size={19}/> Discord</span><span><CreditCard size={19}/> Pix</span><span><Zap size={19}/> Automação</span></div></div></div>
    <section className="section" id="recursos"><div className="shell"><div className="section-head"><p className="kicker">Recursos</p><h2>Da vitrine à entrega.</h2><p>Ferramentas para administrar sua loja em um só lugar.</p></div>
      <div className="resource-grid">{resources.map(({icon:Icon,title,text})=><article className="resource" key={title}><span className="resource-icon"><Icon size={23} strokeWidth={1.7}/></span><h3>{title}</h3><p>{text}</p></article>)}</div>
    </div></section>
    <section className="section steps-section" id="como-funciona"><div className="shell"><div className="section-head"><p className="kicker">Primeiros passos</p><h2>Como começar.</h2></div>
      <div className="steps">{steps.map(([title,text],i)=><article key={title}><span className="step-number">0{i+1}</span><h3>{title}</h3><p>{text}</p></article>)}</div>
    </div></section>
    <Plans plans={plans}/>
    <section className="section faq-section" id="faq"><div className="shell faq-layout"><div className="section-head"><p className="kicker">Suporte</p><h2>Perguntas frequentes.</h2><a className="text-link" href={support}><Headphones size={17}/> Falar com o suporte <ArrowUpRight size={15}/></a></div>
      <div className="faq-list">{questions.map(([q,a])=><details key={q}><summary>{q}<ChevronDown size={18}/></summary><p>{a}</p></details>)}</div>
    </div></section>
    <section className="closing"><div className="shell closing-inner"><div><h2>Pronto para abrir sua loja?</h2><p>Escolha um plano e configure seu bot.</p></div><a className="button primary" href="#planos">Ver planos <ArrowRight size={18}/></a></div></section>
  </main><footer className="footer"><div className="shell"><div className="footer-main"><Brand/><nav aria-label="Links do rodapé"><a href="#recursos">Recursos</a><a href="#planos">Planos</a><a href="/documentacao">Documentação</a><a href="/central">Central de ajuda</a><a href="/status">Status</a></nav></div>
    <div className="footer-bottom"><span>© {new Date().getFullYear()} Nex Pay</span><span>{health==='operational'?'Serviços operacionais':health==='degraded'?'Serviços degradados':'Consultar status dos serviços'}</span></div>
  </div></footer></>;
}

