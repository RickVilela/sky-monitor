(() => {
  function activeControl(selectors) {
    return [...document.querySelectorAll(selectors)].some(node => !node.disabled && node.getClientRects().length);
  }

  function status() {
    // Sites de mensagens: a contagem de não lidas vem do título da aba, ex.: "(3) WhatsApp".
    if (['web.whatsapp.com','mail.google.com','discord.com','web.telegram.org'].includes(location.hostname)) {
      const title = document.title.match(/[\[(](\d+)\+?[\])]/);
      return {count:title ? Number(title[1]) : 0};
    }
    const attention = activeControl(
      '[role="alertdialog"] button[data-testid*="approve"], button[data-testid="tool-approval-allow"], ' +
      'button[data-testid="permission-approve"], button[data-testid="permission-allow"], ' +
      'button[aria-label="Allow tool use"], button[aria-label="Approve action"]'
    );
    if (attention) return {status:'attention'};
    const working = activeControl(
      'button[data-testid="stop-button"], button[data-testid="stop-generation"], button[data-testid="cancel-response"], ' +
      'button[aria-label="Stop generating"], button[aria-label="Stop response"], button[aria-label="Parar de gerar"], ' +
      'button[aria-label="Parar resposta"], button[aria-label="Parar de responder"], ' +
      'button[aria-label="Interromper resposta"], button[aria-label="Stop streaming"], ' +
      '[data-is-streaming="true"], [data-streaming="true"], [data-state="in_progress"][data-testid*="task"]'
    );
    return {status:working ? 'working' : 'idle'};
  }

  let current, sentAt = 0, waitForReady = 0, lastSignature = '';
  function sample() {
    const update = status();
    const now = Date.now();
    if (update.status === 'idle' && current === 'working') {
      if (!waitForReady) waitForReady = now;
      if (now-waitForReady < 1300) return;
      update.status = 'ready';
    } else if (update.status === 'idle' && current === 'ready') {
      update.status = 'ready';
    } else waitForReady = 0;
    current = update.status;
    const signature = JSON.stringify(update);
    if (signature !== lastSignature || now-sentAt >= 10000) {
      const changed = signature !== lastSignature;
      lastSignature = signature;
      sentAt = now;
      try {chrome.runtime.sendMessage({type:'sky-event', changed, ...update}).catch(() => {});}
      catch (_) {}
    }
  }

  let pending = false;
  const observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => {pending = false; sample();},320);
  });
  observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,
    attributeFilter:['aria-label','disabled','data-state','data-is-streaming','data-streaming']});
  setInterval(sample,1000);
  document.addEventListener('visibilitychange',sample);
  sample();
})();

