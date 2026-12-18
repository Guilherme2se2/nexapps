import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Documentação' };
export default function Documentation() {
  return <main className="info-page wrap"><a className="inline-link" href="/">← Voltar à Vendeon Apps</a><h1>Documentação</h1>
    <section><h2>1. Acessar a conta</h2><p>Entre com sua conta Discord para acessar a dashboard e comprar uma assinatura.</p><a className="inline-link" href="/login">Entrar →</a></section>
    <section><h2>2. Configurar o bot</h2><p>Após a aprovação do Pix, abra Meus Bots. Configure o token do aplicativo Discord e o servidor na instância adquirida. Use o convite gerado para adicionar o bot.</p></section>
    <section><h2>3. Publicar produtos</h2><p>Cadastre os produtos na dashboard do bot e selecione o canal de publicação. Configure os pagamentos antes de receber pedidos.</p></section>
    <section><h2>4. Acompanhar pedidos</h2><p>Consulte vendas e entregas na dashboard. Para entrega automática, configure o estoque e o método de entrega do produto.</p></section>
  </main>;
}
