'use client';
import { useEffect, useState } from 'react';

export function SupportContact() {
  const [contact,setContact]=useState<{invite?:string;email?:string}|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/public/config',{signal:controller.signal}).then(r=>r.json()).then(d=>{
      const invite=typeof d.supportInvite==='string' && /^https:\/\/(?:discord\.gg\/|(?:www\.)?discord\.com\/invite\/)[\w-]+\/?$/i.test(d.supportInvite)?d.supportInvite:undefined;
      const email=typeof d.supportEmail==='string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.supportEmail)?d.supportEmail:undefined;
      setContact({invite,email});
    }).catch(()=>setContact({}));
    return ()=>controller.abort();
  },[]);
  if(!contact) return <p>Consultando canais de atendimento…</p>;
  return <div>{contact.invite && <a className="inline-link" href={contact.invite}>Atendimento no Discord →</a>}{contact.email && <a className="inline-link" href={'mailto:'+contact.email}>Enviar e-mail →</a>}{!contact.invite&&!contact.email&&<p>Os canais de atendimento ainda não foram configurados.</p>}</div>;
}
