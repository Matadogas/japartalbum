// Runs on the japartalbum site. It tells the page the extension is installed
// and passes "fill" requests from the page to the background worker.
document.documentElement.dataset.jpaExt = chrome.runtime.getManifest().version;

window.addEventListener('message', e => {
  if (e.source !== window || e.origin !== location.origin) return;
  const d = e.data;
  if (!d || d.source !== 'jpa-site' || d.type !== 'fill' || !d.payload) return;
  const port = chrome.runtime.connect({name: 'jpa-fill'});
  port.onMessage.addListener(m => window.postMessage(Object.assign({source: 'jpa-ext'}, m), location.origin));
  port.onDisconnect.addListener(() => {
    if (chrome.runtime.lastError) {
      window.postMessage({source: 'jpa-ext', type: 'result', result: {error: 'The extension stopped. Reload this page and try again.'}}, location.origin);
    }
  });
  port.postMessage({type: 'fill', payload: d.payload});
});
