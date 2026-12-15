<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/sky-monitor-logo.png">
    <img src="docs/logo/sky-monitor-logo-claro.png" width="420" alt="Sky Monitor">
  </picture>
</p>

<p align="center">
  Transforme um celular velho num painel para o gabinete do seu PC:<br>
  relógio, temperaturas, música e um personagem 3D que reage ao que você faz.
</p>

<p align="center">
  <a href="https://github.com/RickVilela/sky-monitor/releases/latest"><b>⬇ Baixar</b></a> ·
  <a href="https://rickvilela.github.io/sky-monitor/">Site</a> ·
  <a href="#suporte">Suporte</a> ·
  <a href="#apoie-o-projeto">Apoiar</a>
</p>

> [!WARNING]
> **Versão de testes (beta).** O Sky Monitor ainda pode ter erros. Se encontrar algum, use o botão **Enviar e-mail ao suporte** no Sky Studio (aba *Primeiros passos*): ele já manda o diagnóstico e os registros de erro.

---

## O que ele faz

- **Painel ao vivo** — CPU, GPU, memória, SSD e temperaturas (com o LibreHardwareMonitor).
- **Personagem 3D companheiro** — comemora quando você abre um jogo, reclama do calor, dorme quando você sai, lembra de beber água. Quatro personalidades: animado, fofo, sarcástico e calmo. Dá para **enviar o seu próprio personagem 3D** (.glb).
- **Visualizador de música** — o espectro e a dancinha seguem o som do Windows.
- **Avisos de apps** — não lidas do WhatsApp, Gmail, Discord e Telegram, e quando o Claude ou o ChatGPT terminam (pela extensão do navegador).
- **Clima, lembretes e Pomodoro** — liga só o que quiser.
- **Funciona sozinho** — abre com o Windows, apaga a tela quando o PC desliga e volta quando ele liga.
- **Qualquer tela** — Android ou iPhone, celular em pé, tablet ou TV deitada.

<p align="center">
  <img src="docs/img/painel-paisagem.webp" width="640" alt="Painel em tela deitada">
</p>

## Como instalar

**No PC (Windows 10 ou 11)**

1. [Baixe a última versão](https://github.com/RickVilela/sky-monitor/releases/latest) e descompacte numa pasta fixa (ex.: `Documentos\Sky Monitor`).
2. Dê dois cliques em **`instalar.bat`**. Se não houver Python, ele instala sozinho.
3. O **Sky Studio** abre na aba **Primeiros passos**: um checklist que se marca sozinho conforme cada parte começa a funcionar.

**No celular ou tablet Android**

1. Instale o [Fully Kiosk Browser](https://play.google.com/store/apps/details?id=de.ozerov.fully) (grátis).
2. Coloque o endereço mostrado no Studio como *Start URL*.
3. Siga o checklist do Fully no Studio.

**No iPhone ou iPad**

1. Abra o endereço mostrado no Studio no Safari.
2. Compartilhar → **Adicionar à Tela de Início**: ele abre em tela cheia, como um app.
3. Siga o checklist de iPhone no Studio (Bloqueio Automático, Acesso Guiado…).

> No iPhone, a página não consegue desligar a tela: quando o PC desliga, o painel fica todo preto.

> A versão grátis do Fully funciona. A licença **PLUS** (paga uma vez só) dá a melhor experiência: é ela que deixa a tela apagar de verdade quando o PC desliga.

<p align="center">
  <img src="docs/img/studio-passos.webp" width="720" alt="Sky Studio: Primeiros passos">
</p>

## Suporte

- **Já instalou:** no Sky Studio, abra *Primeiros passos* → **Enviar e-mail ao suporte**. O e-mail abre pronto com o diagnóstico do seu PC e os últimos erros do log — sem suas mensagens nem sua chave.
- **Não conseguiu instalar ou quer sugerir algo:** escreva para **henrique.vilela.f159@gmail.com**.

## Montagem no gabinete

- Fixe o celular com **fita dupla face 3M** (tipo VHB), longe da saída de ar quente da placa de vídeo.
- O **cabo USB fica ligado o tempo todo**, do PC ao celular — ele só carrega; os dados vão pelo Wi-Fi.
- **Recomendado:** ative a **proteção de carregamento** do celular (Samsung: *Bateria → Proteção da bateria*; iPhone: *Bateria → Carregamento → Limite de 80%*), para a bateria não ficar sempre em 100%.

## Segurança

O Studio só abre no próprio PC, sites maliciosos não conseguem comandá-lo e as atualizações automáticas só são instaladas se vierem do repositório oficial **com assinatura digital** do projeto. Detalhes e como reportar falhas em [SECURITY.md](SECURITY.md).

## Privacidade

Tudo roda no seu PC e na sua rede. Nada é enviado para servidores do projeto (eles não existem).
A extensão manda para o painel só a **contagem** de não lidas e o estado das respostas — nenhuma mensagem é lida.
O clima consulta o Open-Meteo apenas com o nome da cidade, e só se você ligar esse módulo.

## Apoie o projeto

O Sky Monitor é gratuito e de código aberto. Se ele deixou seu setup mais bonito, considere apoiar:

- **Pix:** veja o QR code no [site do projeto](https://rickvilela.github.io/sky-monitor/#apoiar)
- **GitHub Sponsors:** botão **Sponsor** no topo deste repositório

Também ajuda muito: deixar uma ⭐, abrir *issues* com bugs e ideias, e mandar fotos do seu setup.

## Para desenvolvedores

```
servidor.pyw        inicia o servidor sem janela (porta 8765)
updater.py          atualização automática (só instala .zip assinado)
tools/assinar_versao.py  assina o .zip de uma versão antes de publicar
server.py           rotas HTTP/WebSocket (Flask)
companion.py        o que o personagem percebe: jogos, uso, lembretes, clima
assistant_state.py  estado do assistente e preferências
assets/             painel (index.html) e Studio (editor.html)
assets/companion-brain.js   falas e reações por personalidade (fácil de traduzir)
integrations/browser/       extensão do Chrome/Edge
```

Rodar em modo de teste em outra porta: `set SKY_PORT=8799 && .venv\Scripts\python.exe server.py`

## Licença

Código sob [MIT](LICENSE). Modelos 3D, fontes e bibliotecas têm suas próprias licenças — veja [CREDITOS.md](CREDITOS.md).
