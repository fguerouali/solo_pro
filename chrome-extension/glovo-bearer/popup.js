const statusEl = document.getElementById('status');
const metaEl = document.getElementById('meta');
const previewEl = document.getElementById('preview');
const copyBtn = document.getElementById('copy');

const mask = (token) => {
    if (!token) return 'Aucun jeton pour le moment.';
    if (token.length <= 10) return 'Jeton enregistré.';
    return `${token.slice(0, 4)}…${token.slice(-4)}`;
};

const render = (session) => {
    if (!session?.token) {
        statusEl.textContent = 'En attente d’une session sur portal.glovoapp.com';
        statusEl.className = 'status wait';
        metaEl.textContent = 'Ouvre Glovo Partner et laisse la page charger les commandes.';
        previewEl.textContent = 'Aucun jeton pour le moment.';
        copyBtn.disabled = true;
        copyBtn.dataset.token = '';
        return;
    }
    const when = session.capturedAt ? new Date(session.capturedAt).toLocaleString('fr-FR') : '';
    statusEl.textContent = 'Jeton récupéré';
    statusEl.className = 'status';
    metaEl.textContent = [when && `Capturé le ${when}`, session.vendorId && `Restaurant ${session.vendorId}`].filter(Boolean).join(' · ');
    previewEl.textContent = mask(session.token);
    copyBtn.disabled = false;
    copyBtn.dataset.token = session.token;
};

chrome.storage.local.get('glovoSession').then((stored) => render(stored.glovoSession));
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.glovoSession) render(changes.glovoSession.newValue);
});

copyBtn.addEventListener('click', async () => {
    const token = copyBtn.dataset.token || '';
    if (!token) return;
    await navigator.clipboard.writeText(token);
    copyBtn.textContent = 'Jeton copié';
    setTimeout(() => { copyBtn.textContent = 'Copier le jeton'; }, 1500);
});
