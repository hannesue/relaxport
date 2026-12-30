// First visit on a phone: offer to add the app to the home screen
const $ = id => document.getElementById(id);
const seen = () => { try { return localStorage.getItem('installSeen'); } catch { return null; } };
const done = () => { $('install').hidden = true; try { localStorage.setItem('installSeen', '1'); } catch { /* ask again next time */ } };
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const android = /android/i.test(navigator.userAgent);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone || window.Capacitor;
let prompt = null;

function show() {
  if (installed || seen() || !(ios || android)) return;
  $('iText').textContent = prompt ? 'One tap and it opens like an app.'
    : ios ? 'Tap the Share button in your browser, then “Add to Home Screen”.'
    : 'Open the ⋮ menu, then “Add to Home screen”.';
  $('iYes').textContent = prompt ? 'Install' : 'Got it';
  $('install').hidden = false;
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; show(); });
addEventListener('appinstalled', done);
$('iYes').onclick = async () => { if (prompt) await prompt.prompt(); done(); };
$('iNo').onclick = done;
setTimeout(() => { if ($('install').hidden) show(); }, ios ? 1200 : 3500);
