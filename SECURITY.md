# Segurança

## Como o Sky Monitor protege o seu PC

- **O Sky Studio só abre no próprio PC.** Outros aparelhos da rede só conseguem ver o painel (relógio, uso de hardware, contagem de avisos) — nunca as configurações, a chave da extensão ou os registros.
- **Sites abertos no navegador não conseguem comandar o Sky Monitor.** Pedidos de outros sites são recusados (proteção contra CSRF e DNS rebinding) e o Studio não pode ser embutido em outras páginas (clickjacking).
- **Arquivos enviados são conferidos.** Só imagens e vídeos entram na biblioteca, e personagens 3D precisam ser `.glb` válidos; nomes de arquivo nunca saem das pastas do programa.
- **Atualizações assinadas.** O programa só instala versões baixadas do repositório oficial **e** assinadas digitalmente pela chave do projeto. Uma conta do GitHub invadida não basta para enviar código aos usuários.
- **A extensão** só lê o título das abas dos sites listados (para contar não lidas) e só conversa com o seu próprio PC.

## Encontrou uma falha?

Por favor, **não abra uma issue pública**. Escreva para **henrique.vilela.f159@gmail.com** com o assunto `[Sky Monitor] Segurança`, descrevendo o problema e como reproduzi-lo. Respondemos o quanto antes e damos o crédito na correção, se você quiser.
