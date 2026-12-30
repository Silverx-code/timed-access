const root = document.getElementById('app');
const pathParts = location.pathname.split('/').filter(Boolean);
const token = pathParts[0] === 't' ? pathParts[1] : null;

function render(markup) { root.innerHTML = markup; }

function timerMarkup() {
  return '<div class="timer-wrap"><span class="timer-label">Time remaining</span><span class="timer" id="timer">20:00</span></div>';
}

function startClock(ms) {
  const deadline = Date.now() + ms;
  const timer = document.getElementById('timer');
  const tick = () => {
    const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (seconds === 0) location.reload();
  };
  tick();
  setInterval(tick, 500);
}

async function copyValue(value, button) {
  try {
    await navigator.clipboard.writeText(value);
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = 'Copy'; }, 1400);
  } catch {
    button.textContent = 'Select text';
  }
}

async function loadInvite() {
  try {
    const response = await fetch(`/api${location.pathname}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!response.ok) {
      render(`<div class="error-card"><div class="error-icon">!</div><div class="eyebrow">INVITE UNAVAILABLE</div><h1>${response.status === 403 ? 'Your time is up.' : 'This link is invalid.'}</h1><p>${response.status === 403 ? 'This invite has expired and can no longer be used.' : 'Check that you opened the complete invite link.'}</p></div>`);
      return;
    }
    const data = await response.json();
    if (!data.started) {
      render('<div class="eyebrow">YOUR PERSONAL INVITE</div><h1>You have 20 minutes.</h1><p class="lede">The clock starts when you press the button. Once it starts, the time does not pause.</p><form method="post" action="' + location.pathname + '/start"><button class="button">Start my 20 minutes</button></form><p class="footnote">Your account details will be available during this window.</p>');
      return;
    }

    if (data.assigned) {
      render(`${timerMarkup()}<div class="eyebrow">ACCOUNT RESERVED FOR YOU</div><h1>Your account is ready.</h1><p class="lede">Use these details before your invite expires.</p><div class="credential"><span class="credential-label">Username</span><div class="credential-row"><span class="credential-value">${escapeHtml(data.assigned.name)}</span><button class="copy" type="button" data-copy="${escapeAttr(data.assigned.name)}">Copy</button></div></div><div class="credential"><span class="credential-label">Password</span><div class="credential-row"><span class="credential-value">${escapeHtml(data.assigned.password)}</span><button class="copy" type="button" data-copy="${escapeAttr(data.assigned.password)}">Copy</button></div></div><p class="status">This account is reserved for this invite.</p>`);
      root.querySelectorAll('[data-copy]').forEach(button => button.addEventListener('click', () => copyValue(button.dataset.copy, button)));
    } else {
      const choices = data.accounts.length
        ? data.accounts.map(name => `<form method="post" action="${location.pathname}/pick"><button class="account" name="name" value="${escapeAttr(name)}"><span>${escapeHtml(name)}</span><span class="arrow" aria-hidden="true">&gt;</span></button></form>`).join('')
        : '<p>All accounts have already been reserved. Please contact the person who sent your invite.</p>';
      render(`${timerMarkup()}<div class="eyebrow">CHOOSE YOUR ACCOUNT</div><h1>Pick one to continue.</h1><p class="lede">Your choice is reserved for this invite and cannot be changed.</p><div class="account-list">${choices}</div>`);
    }
    startClock(data.remainingMs);
  } catch {
    render('<div class="error-card"><div class="error-icon">!</div><div class="eyebrow">CONNECTION ISSUE</div><h1>Could not load your invite.</h1><p>Please check your connection and try again.</p><button class="button" id="retry">Try again</button></div>');
    document.getElementById('retry').addEventListener('click', loadInvite);
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function escapeAttr(value) { return escapeHtml(value); }

if (token) loadInvite();
