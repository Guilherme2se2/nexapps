import type { Metadata } from 'next';
import { SupportContact } from '../../components/support-contact';
export const metadata: Metadata = { title: 'Central de ajuda' };
export default function Central() {
  return <main className="info-page wrap"><a className="inline-link" href="/">← Voltar à Vendeon Apps</a><h1>Central de ajuda</h1>
    <section id="contato"><h2>Fale com o suporte</h2><SupportContact/></section>
    <section><h2>Primeiros passos</h2><p>Entre com o Discord, escolha um plano e aguarde a confirmação do Pix. Em Meus Bots, configure sua instância e vincule o servidor.</p><a className="inline-link" href="/documentacao/">Consultar documentação →</a></section>
    <section id="atualizacoes"><h2>Atualizações</h2><p>Consulte a página de status para acompanhar a disponibilidade atual dos serviços.</p><a className="inline-link" href="/status">Status dos serviços →</a></section>
    <section id="termos"><h2>Termos de uso</h2><p>Os planos são vinculados à conta Discord utilizada na compra. Confira o preço e o período no checkout antes de confirmar o pagamento. Use o bot apenas em servidores onde tenha autorização.</p></section>
    <section id="privacidade"><h2>Política de privacidade</h2><p>O acesso usa a autorização do Discord. Dados da conta e informações necessárias ao pagamento são tratados para operar o login, a assinatura e os pedidos. Não compartilhe o token do bot com terceiros.</p></section>
    <section id="reembolso"><h2>Política de reembolso</h2><p>Para solicitar uma análise de reembolso, entre em contato pelos canais de atendimento acima e informe a referência da transação.</p><a className="inline-link" href="#contato">Canais de atendimento →</a></section>
  </main>;
}
