// Sends requests and protects in-memory work when the login session changes.
let identity;
export const sessionIdentity=()=>identity;

function apiError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  if (status === 401 || code === 'network' || code === 'identity_changed') {
    document.getElementById('sign-in-again').hidden = false;
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (dialog && !dialog.querySelector('[data-auth-recovery]')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.authRecovery = '';
      button.textContent = 'Sign in again (new tab)';
      button.onclick = () => window.open(location.href,'_blank','noopener');
      dialog.append(button);
    }
  }
  return error;
}

async function send(path, options={}) {
  const {timeoutMs=30000,...requestOptions}=options;
  let response;
  try {
    response = await fetch('/api/' + path,{cache:'no-store',...requestOptions,signal:AbortSignal.timeout(timeoutMs)});
  } catch {
    throw apiError('Connection interrupted. Your changes may be pending. Check your connection and retry.',0,'network');
  }
  const type = response.headers.get('Content-Type') ?? '';
  if (response.status === 401 || type.toLowerCase().includes('text/html'))
    throw apiError('Sign in again, then return here and retry.',401,'sign_in');
  if (response.ok) {
    document.getElementById('sign-in-again').hidden=true;
    document.querySelectorAll('[data-auth-recovery]').forEach(button=>button.remove());
  }
  return response;
}

export async function connectSession() {
  const response = await send('session');
  if (!response.ok) throw apiError('Could not verify your session.',response.status);
  const session = await response.json().catch(()=>null);
  if (!session?.identity) throw apiError('Could not verify your session.',0);
  if (identity && identity !== session.identity)
    throw apiError('Your account changed. Sign in as the original account before retrying.',409,'identity_changed');
  identity = session.identity;
  document.getElementById('sign-in-again').hidden = true;
}

export async function api(path, body, method = 'POST', {timeoutMs=30000}={}) {
  if (!identity) await connectSession();
  const response = await send(path,body===undefined ? {
    headers:{'X-Recall-Session':identity},
  } : {
    method,timeoutMs,headers:{'Content-Type':'application/json','X-Recall-Session':identity},body:JSON.stringify(body),
  });
  const result = await response.json().catch(()=>null);
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw apiError('Ulang returned an unreadable response. Retry after checking your connection.',response.status,'malformed_response');
  if (!response.ok) throw apiError(result.error || 'Could not reach Ulang. Try again.',response.status,result.code);
  return result;
}

export async function download(path) {
  if (!identity) await connectSession();
  const response = await send(path,{headers:{'X-Recall-Session':identity}});
  if (!response.ok) {
    const result = await response.json().catch(()=>null);
    throw apiError(result?.error || 'Download failed.',response.status,result?.code);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'recall-backup';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
let configRequest;
export function getConfig() {
  configRequest ??= api('config').catch(error=>{configRequest=undefined;throw error;});
  return configRequest;
}

// Build metadata contains no identity or secrets. Failed checks never disturb a pending review.
export async function readBuildInfo() {
  const response=await fetch('/build-info.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))throw new Error('Build information unavailable.');
  const info=await response.json();
  if(typeof info.version!=='string'||typeof info.build!=='string')throw new Error('Invalid build information.');
  return info;
}
